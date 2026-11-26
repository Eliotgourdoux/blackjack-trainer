/* Stratégie de base du blackjack — 4 jeux, S17, DAS, resplit 4 mains, pas d'abandon.
   Script classique : expose window.BJ (et module.exports pour Node). */
(function (root) {
  'use strict';

  var RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  var SUITS = ['♠', '♥', '♦', '♣'];
  var UPS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

  /* Probabilité (en %) que le croupier saute, S17 4 jeux, sachant qu'il n'a pas
     blackjack (il a déjà vérifié avec As ou 10, c'est ce qui compte quand tu décides). */
  var BUST = { 2: 35, 3: 38, 4: 40, 5: 43, 6: 42, 7: 26, 8: 24, 9: 23, 10: 23, 11: 17 };

  var ACTION_NAMES = { H: 'Tirer', S: 'Rester', D: 'Doubler', P: 'Séparer' };

  function val(card) {
    var r = card.r;
    if (r === 'A') return 11;
    if (r === 'J' || r === 'Q' || r === 'K') return 10;
    return parseInt(r, 10);
  }

  function handValue(cards) {
    var t = 0, aces = 0;
    for (var i = 0; i < cards.length; i++) {
      var v = val(cards[i]);
      if (v === 11) aces++;
      t += v;
    }
    while (t > 21 && aces > 0) { t -= 10; aces--; }
    return { t: t, soft: aces > 0 };
  }

  function isBJ(cards) {
    return cards.length === 2 && handValue(cards).t === 21;
  }

  function isPair(cards) {
    return cards.length === 2 && val(cards[0]) === val(cards[1]);
  }

  function inList(x, list) { return list.indexOf(x) !== -1; }

  /* Paires : ensemble des cartes croupier contre lesquelles on sépare (DAS). */
  var PAIR_SPLIT = {
    2: [2, 3, 4, 5, 6, 7],
    3: [2, 3, 4, 5, 6, 7],
    4: [5, 6],
    5: [],
    6: [2, 3, 4, 5, 6],
    7: [2, 3, 4, 5, 6, 7],
    8: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    9: [2, 3, 4, 5, 6, 8, 9],
    10: [],
    11: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
  };

  function hardAction(t, up) {
    if (t <= 8) return 'H';
    if (t === 9) return (up >= 3 && up <= 6) ? 'Dh' : 'H';
    if (t === 10) return up <= 9 ? 'Dh' : 'H';
    if (t === 11) return up <= 10 ? 'Dh' : 'H';
    if (t === 12) return (up >= 4 && up <= 6) ? 'S' : 'H';
    if (t <= 16) return up <= 6 ? 'S' : 'H';
    return 'S';
  }

  function softAction(t, up) {
    // t = total souple (12..21)
    if (t <= 12) return 'H';
    if (t === 13 || t === 14) return (up === 5 || up === 6) ? 'Dh' : 'H';
    if (t === 15 || t === 16) return (up >= 4 && up <= 6) ? 'Dh' : 'H';
    if (t === 17) return (up >= 3 && up <= 6) ? 'Dh' : 'H';
    if (t === 18) {
      if (up >= 3 && up <= 6) return 'Ds';
      if (up === 2 || up === 7 || up === 8) return 'S';
      return 'H';
    }
    return 'S';
  }

  function rawAction(cards, up, allowSplit) {
    if (allowSplit === undefined) allowSplit = true;
    if (allowSplit && isPair(cards)) {
      var pv = val(cards[0]);
      if (inList(up, PAIR_SPLIT[pv])) return 'P';
    }
    var hv = handValue(cards);
    if (hv.t > 21) return 'S';
    return hv.soft ? softAction(hv.t, up) : hardAction(hv.t, up);
  }

  function optimal(cards, up, canDouble, canSplit) {
    var dbl = !!canDouble && cards.length === 2;
    var raw = rawAction(cards, up, !!canSplit);
    if (raw === 'Dh') return dbl ? 'D' : 'H';
    if (raw === 'Ds') return dbl ? 'D' : 'S';
    return raw;
  }

  function rankLabel(card) {
    return card.r;
  }

  function describeHand(cards) {
    if (!cards || !cards.length) return '';
    if (isBJ(cards)) return 'Blackjack';
    if (isPair(cards)) {
      var v = val(cards[0]);
      return v === 11 ? "Paire d'As" : 'Paire de ' + v;
    }
    var hv = handValue(cards);
    if (hv.t > 21) return hv.t + ' (sauté)';
    if (hv.soft) {
      var comp;
      if (cards.length === 2) {
        var other = val(cards[0]) === 11 ? cards[1] : cards[0];
        comp = 'A-' + (val(other) === 11 ? 'A' : val(other));
      } else {
        comp = cards.map(rankLabel).join('-');
      }
      return hv.t + ' souple (' + comp + ')';
    }
    return hv.t + ' dur';
  }

  function upName(up) {
    return up === 11 ? 'As' : String(up);
  }

  /* ---------- Explications ---------- */

  function vs(up) { return 'contre un ' + upName(up); }
  function bustTxt(up) { return 'le croupier ' + vs(up).replace('contre un', 'avec un') + ' saute environ ' + BUST[up] + ' %'; }
  function weak(up) { return up >= 2 && up <= 6; }

  function explainPair(pv, up, act) {
    var b = BUST[up];
    if (pv === 11) {
      return "Sépare toujours les As : ensemble ils ne font qu'un 12 souple médiocre, séparés chacun démarre à 11 et une figure donne 21. Ici, tu ne reçois qu'une carte par As, mais le coup reste nettement gagnant.";
    }
    if (pv === 8) {
      if (up >= 9) return 'Sépare toujours les 8, même ' + vs(up) + " : 16 est la pire main du jeu. Tu ne vas pas forcément gagner, mais séparer te fait perdre moins qu'en gardant 16.";
      return 'Sépare toujours les 8 : 16 est la pire main du jeu, alors que deux mains qui partent de 8 ont de vraies chances. ' + (weak(up) ? 'En plus, ' + bustTxt(up) + '.' : 'Contre un ' + upName(up) + ', chaque 8 vise 18 et bat souvent le 17 probable du croupier.');
    }
    if (pv === 10) {
      return 'Ne sépare jamais les 10 : 20 gagne la grande majorité du temps, même ' + vs(up) + '. Casser 20 pour deux mains qui partent de 10, c\'est jeter une main presque gagnante.';
    }
    if (pv === 5) {
      if (act === 'D') return 'Ne sépare jamais les 5 : traite-les comme un 10 dur. Double ' + vs(up) + ' : une carte de valeur 10 (près d\'un tiers du sabot) te donne 20.';
      if (up >= 10) return 'Ne sépare jamais les 5 : c\'est un 10 dur. ' + (up === 11 ? 'Contre un As' : 'Contre un 10') + ', le croupier est trop fort pour doubler, donc tu tires.';
      return 'Ne sépare jamais les 5 : c\'est un 10 dur. Tu doublerais avec deux cartes, mais ici tu ne peux pas doubler, donc tu tires sans risque de sauter.';
    }
    if (pv === 9) {
      if (up === 7) return 'Exception à retenir : 9-9 contre un 7, reste. Le croupier finit le plus souvent à 17, que ton 18 bat déjà ; séparer gâcherait cette main.';
      if (up >= 10) return 'Reste sur 18 ' + vs(up) + ' : séparer donnerait deux mains de 9 face à un croupier fort. Ton 18 n\'est pas idéal, mais c\'est le moindre mal.';
      if (weak(up)) return 'Sépare : ' + bustTxt(up) + ', donc deux mains qui partent de 9 rapportent plus qu\'un seul 18.';
      return 'Sépare ' + vs(up) + ' : ' + (up === 8 ? 'le croupier vise 18, ton 18 ferait au mieux égalité' : 'le croupier vise 19, ton 18 perdrait souvent') + '. Deux mains qui partent de 9 font mieux.';
    }
    if (pv === 4) {
      if (act === 'P') return 'Sépare les 4 ' + vs(up) + ' : avec le doublement après séparation, un 6 ou un 7 sur chaque 4 se double, et ' + bustTxt(up) + '.';
      return 'Ne sépare pas les 4 ' + vs(up) + ' : ce n\'est rentable que contre 5 ou 6. Tu as 8, tu ne peux pas sauter, donc tu tires.';
    }
    if (pv === 6) {
      if (act === 'P') return 'Sépare : 12 est une mauvaise main, et ' + bustTxt(up) + '. Deux mains qui partent de 6, avec le doublement après séparation, rapportent plus.';
      return 'Ne sépare pas les 6 ' + vs(up) + ' : le croupier est fort, inutile de mettre deux mises sur des mains faibles. Tire sur ton 12.';
    }
    // 2, 3, 7
    var tot = pv * 2;
    if (act === 'P') {
      if (up === 7) return 'Sépare les ' + pv + ' contre un 7 : le croupier finit souvent à 17, et ' + (pv === 7 ? '14 perd presque toujours face à lui, alors que chaque 7 vise 17 ou plus.' : 'chaque main qui part de ' + pv + ' a le temps de construire mieux que ' + tot + '.');
      return 'Sépare les ' + pv + ' ' + vs(up) + ' : ' + bustTxt(up) + ', et ' + tot + ' est une main faible. Deux mains qui partent de ' + pv + ', avec doublement possible, rapportent plus.';
    }
    return 'Ne sépare pas les ' + pv + ' ' + vs(up) + ' : le croupier est fort, ne multiplie pas les mises sur des mains faibles. Tire sur ton ' + tot + '.';
  }

  function explainSoft(cards, t, up, raw, act) {
    var n = cards.length;
    var b = BUST[up];
    var name = t + ' souple';
    if (t === 21) return n === 2 ? 'Blackjack : payé 3:2, il n\'y a rien à faire.' : '21 : reste, tu ne peux pas faire mieux.';
    if (t === 19 || t === 20) {
      if (t === 19 && up === 6) return 'Reste sur 19 souple, même contre un 6 : avec un croupier qui reste sur 17 souple, doubler ne rapporte pas assez. 19 gagne déjà souvent.';
      return 'Reste : ' + name + ' est déjà une main forte ' + vs(up) + ', tirer risque surtout de la dégrader.';
    }
    if (t === 18) {
      if (raw === 'Ds') {
        if (act === 'D') return 'Double : ' + bustTxt(up) + ', et 18 souple ne peut pas sauter sur une carte. C\'est le moment de mettre plus d\'argent sur la table.';
        return 'Avec deux cartes tu doublerais ici, mais ' + (n > 2 ? 'avec trois cartes ou plus' : 'sans possibilité de doubler') + ' le coup de repli est de rester : 18 bat souvent un croupier faible qui saute ' + b + ' % du temps.';
      }
      if (raw === 'S') return 'Reste : ' + vs(up) + ', le croupier finit souvent à 17 ou 18, que ton 18 bat ou égale.' + (up === 2 ? ' Contre un 2, il ne saute pas assez (' + b + ' %) pour justifier un double.' : '');
      return 'Exception à retenir : 18 souple ' + vs(up) + ', tire. Le croupier fera souvent 19 ou 20, ton 18 perd trop ; et grâce à l\'As compté 11, une carte ne peut pas te faire sauter.';
    }
    if (t <= 12) return 'Tire : 12 souple ne peut pas sauter sur une carte, et c\'est une main bien trop faible pour rester.';
    // 13..17
    if (raw === 'Dh') {
      if (act === 'D') return 'Double : ' + bustTxt(up) + ', et avec ' + name + ' tu ne peux pas sauter en tirant une carte. Doubler profite de la faiblesse du croupier.';
      return 'Avec deux cartes tu doublerais ' + name + ' ' + vs(up) + ', mais ' + (n > 2 ? 'avec trois cartes ou plus' : 'sans possibilité de doubler') + ' tu tires : l\'As compté 11 te protège du saut sur la prochaine carte.';
    }
    var range = (t <= 14) ? 'contre 5 ou 6' : (t <= 16 ? 'contre 4, 5 ou 6' : 'contre 3 à 6');
    if (weak(up)) return 'Tire : ' + name + ' ne se double que ' + range + '. ' + vs(up).replace('contre un', 'Contre un') + ', ta main a trop peu de chances de finir haute pour que doubler soit rentable, et une carte ne peut pas te faire sauter.';
    return 'Tire : ' + name + ' est trop faible pour rester ' + vs(up) + ', et une carte ne peut pas te faire sauter. Doubler contre un croupier fort serait une erreur.';
  }

  function explainHard(cards, t, up, raw, act) {
    var n = cards.length;
    var b = BUST[up];
    var noDbl = (n > 2 ? 'avec trois cartes ou plus tu ne peux plus doubler' : 'tu ne peux pas doubler ici');
    if (t > 21) return 'Main sautée : tu as dépassé 21.';
    if (t === 21) return '21 : reste, tu ne peux pas faire mieux.';
    if (t <= 8) return 'Tire : avec ' + t + ' tu ne peux pas sauter, aucune raison de rester.' + (t === 8 && weak(up) ? ' Même face à un croupier faible, 8 ne vaut pas un double.' : '');
    if (t === 9) {
      if (raw === 'Dh') return act === 'D' ? 'Double : ' + bustTxt(up) + ', et une figure te donne 19. 9 contre 3 à 6 est un double rentable.' : 'Tu doublerais 9 ' + vs(up) + ', mais ' + noDbl + ' : tire, tu ne peux pas sauter.';
      if (up === 2) return 'Tire, ne double pas : 9 contre un 2 ne se double pas, le 2 saute moins (' + b + ' %) que les cartes 3 à 6. Tu ne peux pas sauter, donc tu tires.';
      return 'Tire : ' + vs(up) + ' le croupier est fort, doubler 9 ne rapporte pas. Tu ne peux pas sauter.';
    }
    if (t === 10) {
      if (raw === 'Dh') return act === 'D' ? 'Double : 10 ' + vs(up) + ', une carte de valeur 10 (près d\'un tiers du sabot) te donne 20. Ta main de départ est meilleure que celle du croupier.' : 'Tu doublerais 10 ' + vs(up) + ', mais ' + noDbl + ' : tire, tu ne peux pas sauter.';
      return 'Ne double pas 10 ' + vs(up) + ' : le croupier a trop souvent une main forte. Tire, tu ne peux pas sauter.';
    }
    if (t === 11) {
      if (raw === 'Dh') return act === 'D' ? 'Double : 11 est la meilleure main pour doubler, chaque carte de valeur 10 te donne 21' + (up === 10 ? ', même contre un 10.' : '.') : 'Tu doublerais 11 ' + vs(up) + ', mais ' + noDbl + ' : tire, tu ne peux pas sauter.';
      return 'Exception à retenir : 11 contre un As, tire sans doubler. Quand le croupier reste sur 17 souple, son As ne saute qu\'environ ' + b + ' % du temps, et la marge pour doubler disparaît.';
    }
    if (t === 12) {
      if (raw === 'S') return 'Reste : ' + bustTxt(up) + ', laisse-le prendre le risque. Avec 12, une carte de valeur 10 te ferait sauter.';
      if (up === 2 || up === 3) return 'Exception à retenir : 12 ' + vs(up) + ', tire. Seules les cartes de valeur 10 te font sauter (environ 31 %), et le croupier ne saute que ' + b + ' % du temps, trop peu pour rester.';
      return 'Tire : ' + vs(up) + ' le croupier finit souvent à 17 ou plus, rester sur 12 perd presque à coup sûr. Le risque de sauter (environ 31 %) est le moindre mal.';
    }
    if (t <= 16) {
      if (raw === 'S') return 'Reste : avec ' + t + ' tu sautes souvent en tirant, et ' + bustTxt(up) + '. Laisse-le prendre le risque.';
      var extra = (t === 16 && up >= 10 && !isPair(cards)) ? ' Sans abandon, tirer reste un peu meilleur que rester, même si les deux perdent souvent.' : '';
      return 'Tire : ' + vs(up) + ' le croupier ne saute qu\'environ ' + b + ' % du temps et finit souvent à 17 ou plus. Rester sur ' + t + ' perd trop souvent, même si tu risques de sauter.' + extra;
    }
    if (t === 17 && up >= 8) return 'Reste, même ' + vs(up) + ' : 17 est une main faible, mais tirer te ferait sauter plus de 6 fois sur 10.';
    return 'Reste : ' + t + ' est assez haut, tirer te ferait sauter trop souvent.';
  }

  function explain(cards, up, canDouble, canSplit) {
    if (!cards || !cards.length) return 'Aucune carte en main.';
    var act = optimal(cards, up, canDouble, canSplit);
    var hv = handValue(cards);
    var prefix = '';
    if (isPair(cards)) {
      var pv = val(cards[0]);
      if (canSplit) return explainPair(pv, up, act);
      if (rawAction(cards, up, true) === 'P') prefix = 'Séparer serait le bon coup, mais ce n\'est plus possible ici. ';
    }
    var raw = rawAction(cards, up, false);
    var txt = hv.soft ? explainSoft(cards, hv.t, up, raw, act) : explainHard(cards, hv.t, up, raw, act);
    return (prefix + txt) || 'Joue ' + ACTION_NAMES[act].toLowerCase() + '.';
  }

  /* ---------- Tableau ---------- */

  var SHORT = { H: 'T', S: 'R', Dh: 'D', Ds: 'DR', P: 'SP' };

  function C(r) { return { r: r, s: '♠' }; }

  function headRow(label) {
    var h = '<tr><th>' + label + '</th>';
    for (var i = 0; i < UPS.length; i++) h += '<th>' + upName(UPS[i]) + '</th>';
    return h + '</tr>';
  }

  function rowHTML(label, cards) {
    var h = '<tr><th>' + label + '</th>';
    for (var i = 0; i < UPS.length; i++) {
      var a = rawAction(cards, UPS[i], true);
      h += '<td class="c-' + a + '">' + SHORT[a] + '</td>';
    }
    return h + '</tr>';
  }

  function chartHTML() {
    var h = '<div class="chart">';
    // Durs
    h += '<table><caption>Totaux durs</caption>' + headRow('Ta main');
    h += rowHTML('5-8', [C('2'), C('6')]);
    var hardHands = { 9: ['2', '7'], 10: ['2', '8'], 11: ['2', '9'], 12: ['10', '2'], 13: ['10', '3'], 14: ['10', '4'], 15: ['10', '5'], 16: ['10', '6'] };
    for (var t = 9; t <= 16; t++) h += rowHTML(String(t), hardHands[t].map(C));
    h += rowHTML('17+', [C('10'), C('7')]);
    h += '</table>';
    // Souples
    h += '<table><caption>Mains souples</caption>' + headRow('Ta main');
    for (var x = 2; x <= 9; x++) h += rowHTML('A-' + x, [C('A'), C(String(x))]);
    h += '</table>';
    // Paires
    h += '<table><caption>Paires</caption>' + headRow('Ta main');
    for (var p = 2; p <= 10; p++) h += rowHTML(p + '-' + p, [C(String(p)), C(String(p))]);
    h += rowHTML('A-A', [C('A'), C('A')]);
    h += '</table>';
    h += '<div class="legend">' +
      '<span class="c-H">T</span> Tirer ' +
      '<span class="c-S">R</span> Rester ' +
      '<span class="c-Dh">D</span> Doubler, sinon tirer ' +
      '<span class="c-Ds">DR</span> Doubler, sinon rester ' +
      '<span class="c-P">SP</span> Séparer' +
      '</div>';
    return h + '</div>';
  }

  /* ---------- Textes d'introduction ---------- */

  function bustBlock() {
    var h = '<div class="bust">';
    for (var i = 0; i < UPS.length; i++) {
      var u = UPS[i];
      h += '<div class="bust-row"><span>' + upName(u) + '</span><i style="--w:' + BUST[u] + '%"></i><em>' + BUST[u] + ' %</em></div>';
    }
    return h + '</div>';
  }

  function introHTML() {
    var rules =
      '<h3>Le but</h3>' +
      '<p>Tu joues contre le croupier, pas contre les autres joueurs. Tu gagnes si ta main finit plus proche de 21 que la sienne sans dépasser, ou si le croupier saute. Au-delà de 21, tu perds immédiatement, même si le croupier saute ensuite.</p>' +
      '<h3>La valeur des cartes</h3>' +
      '<ul><li>De 2 à 10 : leur valeur.</li><li>Valet, Dame, Roi : 10.</li><li>As : 11, ou 1 si 11 te ferait dépasser 21.</li></ul>' +
      '<p>Une main est <b>souple</b> quand un As y compte pour 11 : A-6 fait 17 souple. Tu ne peux pas sauter en tirant une carte, car l\'As repasse à 1 si besoin. Sinon, la main est <b>dure</b> : 10-6 fait 16 dur.</p>' +
      '<h3>Le blackjack</h3>' +
      '<p>Un As et une carte de valeur 10 dès les deux premières cartes : c\'est un blackjack, payé <b>3 pour 2</b> (15 € pour 10 € misés). Il bat un 21 fait en trois cartes ou plus.</p>' +
      '<h3>Le déroulé d\'une main</h3>' +
      '<ul><li>Tu mises, puis tu reçois deux cartes visibles. Le croupier en prend une visible et une cachée.</li>' +
      '<li>Si sa carte visible est un As ou un 10, il vérifie tout de suite s\'il a blackjack. S\'il l\'a, la main s\'arrête.</li>' +
      '<li>Tu joues ta main jusqu\'à rester ou sauter.</li>' +
      '<li>Le croupier retourne sa carte cachée et tire jusqu\'à 17 au moins. Il n\'a aucun choix.</li></ul>' +
      '<h3>Tes quatre actions</h3>' +
      '<ul><li><b>Tirer</b> : prendre une carte de plus.</li>' +
      '<li><b>Rester</b> : garder ta main telle quelle.</li>' +
      '<li><b>Doubler</b> : doubler ta mise et recevoir exactement une carte, puis c\'est fini. Seulement sur tes deux premières cartes.</li>' +
      '<li><b>Séparer</b> : avec une paire, faire deux mains séparées, chacune avec ta mise de départ.</li></ul>' +
      '<h3>Les règles de cette table</h3>' +
      '<ul><li>4 jeux complets de 52 cartes, soit 208 cartes. Le sabot est remélangé dès que la moitié a été distribuée.</li>' +
      '<li>Le croupier reste sur tous les 17, y compris 17 souple.</li>' +
      '<li>Doublement autorisé sur deux cartes quelconques, et après une séparation.</li>' +
      '<li>Séparation possible jusqu\'à 4 mains. Deux cartes de valeur 10 (comme 10 et Roi) forment une paire.</li>' +
      '<li>As séparés : une seule carte par As, et un As suivi d\'une figure compte 21, pas blackjack.</li>' +
      '<li>Pas d\'abandon, pas d\'assurance.</li></ul>';

    var best =
      '<h3>Le principe qui explique presque tout</h3>' +
      '<p>Le croupier n\'a pas le choix : il tire jusqu\'à 17. Avec une carte faible (2 à 6), il doit souvent tirer plusieurs fois et saute beaucoup. Avec une carte forte (7 à As), il finit souvent entre 17 et 21. Toute la stratégie découle de cette différence.</p>' +
      bustBlock() +
      '<p><small>Probabilité que le croupier saute selon sa carte visible, 4 jeux, sachant qu\'il n\'a pas blackjack.</small></p>' +
      '<p>Contre un croupier faible, prends peu de risques et laisse-le sauter. Contre un croupier fort, tu dois améliorer ta main, même en risquant de sauter.</p>' +
      '<h3>Les mains dures</h3>' +
      '<ul><li>8 ou moins : tire toujours.</li>' +
      '<li>12 à 16 : reste contre 2 à 6, tire contre 7 à As. Exception : 12 contre 2 ou 3, tire.</li>' +
      '<li>17 et plus : reste toujours.</li></ul>' +
      '<h3>Les doubles</h3>' +
      '<ul><li>11 : double contre tout sauf l\'As.</li>' +
      '<li>10 : double contre 2 à 9.</li>' +
      '<li>9 : double contre 3 à 6.</li>' +
      '<li>Si tu as déjà trois cartes, tu ne peux plus doubler : tire à la place (ou reste avec 18 souple).</li></ul>' +
      '<h3>Les mains souples</h3>' +
      '<ul><li>A-2 à A-6 : double contre les cartes faibles (5-6 pour A-2 et A-3, 4 à 6 pour A-4 et A-5, 3 à 6 pour A-6), sinon tire.</li>' +
      '<li>A-7 (18 souple) : double contre 3 à 6, reste contre 2, 7 et 8, tire contre 9, 10 et As.</li>' +
      '<li>A-8 et A-9 : reste toujours.</li></ul>' +
      '<h3>Les paires</h3>' +
      '<ul><li>Sépare toujours les As et les 8.</li>' +
      '<li>Ne sépare jamais les 10 ni les 5 (joue les 5 comme un 10 dur).</li>' +
      '<li>2-2, 3-3, 7-7 : sépare contre 2 à 7.</li>' +
      '<li>6-6 : sépare contre 2 à 6. 4-4 : sépare seulement contre 5 et 6.</li>' +
      '<li>9-9 : sépare contre 2 à 9 sauf contre 7, où tu restes sur 18.</li></ul>' +
      '<h3>Jamais d\'assurance</h3>' +
      '<p>L\'assurance est un pari perdant sur le blackjack du croupier. Cette table ne la propose pas, et c\'est très bien ainsi.</p>' +
      '<p><small>Bien appliquée, cette stratégie ramène l\'avantage du casino à environ 0,5 %.</small></p>';

    return { rules: rules, best: best };
  }

  var BJ = {
    RANKS: RANKS,
    SUITS: SUITS,
    BUST: BUST,
    ACTION_NAMES: ACTION_NAMES,
    val: val,
    handValue: handValue,
    isBJ: isBJ,
    isPair: isPair,
    rawAction: rawAction,
    optimal: optimal,
    describeHand: describeHand,
    upName: upName,
    explain: explain,
    chartHTML: chartHTML,
    introHTML: introHTML
  };

  if (typeof window !== 'undefined') window.BJ = BJ;
  if (typeof module !== 'undefined' && module.exports) module.exports = BJ;
})(typeof window !== 'undefined' ? window : this);
