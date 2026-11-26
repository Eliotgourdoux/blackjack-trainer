/* Probabilités exactes d'une décision au blackjack.
   Modèle : sabot de composition standard (approximation « jeu infini », écart < 1 % avec 4 jeux),
   croupier reste sur tous les 17, il a déjà vérifié le blackjack (As ou 10 visible).
   Expose window.ODDS = { analyze, dealerDist, html }. */
(function () {
  var CARDS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  var P = { 2: 1 / 13, 3: 1 / 13, 4: 1 / 13, 5: 1 / 13, 6: 1 / 13, 7: 1 / 13, 8: 1 / 13, 9: 1 / 13, 10: 4 / 13, 11: 1 / 13 };

  // s = nombre d'As comptés 11
  function add(t, s, c) {
    t += c; if (c === 11) s++;
    while (t > 21 && s) { t -= 10; s--; }
    return [t, s];
  }

  // Distribution finale du croupier : index 0..4 = 17..21, 5 = saute
  var dmemo = {};
  function dealerFrom(t, s) {
    if (t > 21) return [0, 0, 0, 0, 0, 1];
    if (t >= 17) { var f = [0, 0, 0, 0, 0, 0]; f[t - 17] = 1; return f; }
    var k = t + '_' + s; if (dmemo[k]) return dmemo[k];
    var r = [0, 0, 0, 0, 0, 0];
    CARDS.forEach(function (c) {
      var n = add(t, s, c), d = dealerFrom(n[0], n[1]);
      for (var i = 0; i < 6; i++) r[i] += P[c] * d[i];
    });
    return (dmemo[k] = r);
  }
  function dealerDist(up) {
    var w = CARDS.map(function (c) {
      if (up === 10 && c === 11) return 0;
      if (up === 11 && c === 10) return 0;
      return P[c];
    });
    var z = w.reduce(function (a, b) { return a + b; }, 0);
    var r = [0, 0, 0, 0, 0, 0], u = add(0, 0, up);
    CARDS.forEach(function (c, i) {
      if (!w[i]) return;
      var n = add(u[0], u[1], c), d = dealerFrom(n[0], n[1]);
      for (var j = 0; j < 6; j++) r[j] += w[i] / z * d[j];
    });
    return r;
  }

  function ev(o) { return o.w - o.l; }
  function acc(r, o, p) { r.w += p * o.w; r.p += p * o.p; r.l += p * o.l; }
  function standO(t, D) {
    if (t > 21) return { w: 0, p: 0, l: 1 };
    var w = D[5], p = 0, l = 0;
    for (var i = 0; i < 5; i++) { var dt = 17 + i; if (t > dt) w += D[i]; else if (t === dt) p += D[i]; else l += D[i]; }
    return { w: w, p: p, l: l };
  }
  // Tirer une carte puis jouer au mieux (tirer / rester)
  function hitO(t, s, D, memo) {
    var k = t + '_' + s; if (memo[k]) return memo[k];
    var r = { w: 0, p: 0, l: 0 };
    CARDS.forEach(function (c) {
      var n = add(t, s, c);
      acc(r, n[0] > 21 ? { w: 0, p: 0, l: 1 } : bestHS(n[0], n[1], D, memo), P[c]);
    });
    return (memo[k] = r);
  }
  function bestHS(t, s, D, memo) {
    var st = standO(t, D); if (t >= 21) return st;
    var h = hitO(t, s, D, memo);
    return ev(h) > ev(st) ? h : st;
  }
  function doubleO(t, s, D) {
    var r = { w: 0, p: 0, l: 0 };
    CARDS.forEach(function (c) { acc(r, standO(add(t, s, c)[0], D), P[c]); });
    return r;
  }
  // Une main issue d'une séparation (doublement permis, sans re-séparation ; As : une carte)
  function splitHand(v, D, memo) {
    var u = add(0, 0, v), r = { w: 0, p: 0, l: 0, e: 0 };
    CARDS.forEach(function (c) {
      var n = add(u[0], u[1], c), t = n[0], s = n[1], o, e;
      if (v === 11) { o = standO(t, D); e = ev(o); }
      else {
        var st = standO(t, D), h = t >= 21 ? st : hitO(t, s, D, memo), d = doubleO(t, s, D);
        o = st; e = ev(st);
        if (ev(h) > e) { o = h; e = ev(h); }
        if (2 * ev(d) > e) { o = d; e = 2 * ev(d); }
      }
      acc(r, o, P[c]); r.e += P[c] * e;
    });
    return r;
  }

  function analyze(cards, up, canDouble, canSplit) {
    var D = dealerDist(up), memo = {}, t = 0, s = 0;
    cards.forEach(function (c) { var n = add(t, s, window.BJ.val(c)); t = n[0]; s = n[1]; });
    var a = {};
    var st = standO(t, D); a.S = { w: st.w, p: st.p, l: st.l, ev: ev(st) };
    var h = hitO(t, s, D, memo); a.H = { w: h.w, p: h.p, l: h.l, ev: ev(h) };
    if (canDouble) { var d = doubleO(t, s, D); a.D = { w: d.w, p: d.p, l: d.l, ev: 2 * ev(d) }; }
    if (canSplit) { var sp = splitHand(window.BJ.val(cards[0]), D, memo); a.P = { w: sp.w, p: sp.p, l: sp.l, ev: 2 * sp.e }; }
    var bustNext = 0;
    CARDS.forEach(function (c) { if (add(t, s, c)[0] > 21) bustNext += P[c]; });
    return { total: t, soft: s > 0, dealer: D, actions: a, bustNext: bustNext };
  }

  var pct = function (x) { return Math.round(x * 100) + ' %'; };
  var eur = function (x) {
    var v = Math.round(x * 100) / 100;
    return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
  };

  // best = coup optimal (stratégie de base), chosen = coup du joueur (optionnel)
  function html(cards, up, canDouble, canSplit, bet, best, chosen) {
    var A = analyze(cards, up, canDouble, canSplit), N = window.BJ.ACTION_NAMES;
    var order = ['H', 'S', 'D', 'P'].filter(function (k) { return A.actions[k]; });
    var rows = order.map(function (k) {
      var o = A.actions[k], cls = k === best ? 'best' : (k === chosen ? 'chosen' : '');
      var note = k === 'D' ? '<small>mise ×2</small>' : k === 'P' ? '<small>2 mains</small>' : '';
      return '<tr class="' + cls + '"><th>' + N[k] + note + '</th><td>' + pct(o.w) + '</td><td>' + pct(o.p) + '</td><td>' + pct(o.l) +
        '</td><td class="ev ' + (o.ev >= 0 ? 'pos' : 'neg') + '">' + eur(o.ev * bet) + '</td></tr>';
    }).join('');
    var D = A.dealer, upTxt = window.BJ.upName(up);
    var dealer = '<div class="odds-dealer"><b>' + upTxt + ' visible</b> : Luigi saute <b>' + pct(D[5]) + '</b>' +
      [17, 18, 19, 20, 21].map(function (v, i) { return ' · ' + v + ' : ' + pct(D[i]); }).join('') + '</div>';
    var lines = [];
    if (A.total < 21) lines.push('Si tu tires, risque de sauter sur la prochaine carte : <b>' + pct(A.bustNext) + '</b>.');
    if (best && A.actions[best]) {
      var other = chosen && chosen !== best && A.actions[chosen] ? chosen : null;
      if (other) {
        var gap = (A.actions[best].ev - A.actions[other].ev) * bet;
        if (Math.abs(gap) < 0.05 * Math.max(1, bet / 10))
          lines.push('Ici, les deux coups se valent presque : moins de 0,5 % d\'écart. Le coup optimal ne gagne que de justesse.');
        else
          lines.push('Ton choix te coûte en moyenne <b>' + eur(-Math.abs(gap)).replace('−', '') + '</b> de plus à chaque fois que cette situation revient, sur une mise de ' + bet.toLocaleString('fr-FR') + ' €.');
      }
    }
    return '<div class="odds">' + dealer +
      '<table><thead><tr><th></th><th>Gagne</th><th>Égalité</th><th>Perd</th><th>Gain moyen</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      (lines.length ? '<p>' + lines.join(' ') + '</p>' : '') +
      '<small class="odds-foot">Gain moyen = ce que le coup rapporte ou coûte en moyenne pour ta mise de ' + bet.toLocaleString('fr-FR') + ' €, si tu joues ensuite au mieux.</small></div>';
  }

  // Règle courte à retenir pour la famille de main concernée
  function tip(cards) {
    var BJ = window.BJ, hv = BJ.handValue(cards), t = hv.t;
    if (cards.length === 2 && BJ.isPair(cards)) {
      var v = BJ.val(cards[0]);
      return {
        11: 'Paire d\'As : toujours séparer.', 8: 'Paire de 8 : toujours séparer.', 10: 'Paire de 10 ou de figures : ne jamais séparer, reste sur 20.',
        5: 'Paire de 5 : ne jamais séparer, joue-la comme un 10 (double contre 2 à 9).', 9: 'Paire de 9 : séparer contre 2 à 9 sauf 7 ; reste contre 7, 10 et As.',
        7: 'Paire de 7 : séparer contre 2 à 7, sinon tirer.', 6: 'Paire de 6 : séparer contre 2 à 6, sinon tirer.',
        4: 'Paire de 4 : séparer seulement contre 5 et 6, sinon tirer.', 3: 'Paires de 2 et de 3 : séparer contre 2 à 7, sinon tirer.', 2: 'Paires de 2 et de 3 : séparer contre 2 à 7, sinon tirer.'
      }[v];
    }
    if (hv.soft) {
      if (t >= 19) return 'Souple 19 ou plus (A-8, A-9) : toujours rester.';
      if (t === 18) return 'A-7 (18 souple) : doubler contre 3 à 6, rester contre 2, 7, 8, tirer contre 9, 10, As.';
      if (t === 17) return 'A-6 (17 souple) : doubler contre 3 à 6, sinon tirer. Ne reste jamais sur 17 souple.';
      if (t >= 15) return 'A-4 et A-5 : doubler contre 4 à 6, sinon tirer.';
      if (t >= 13) return 'A-2 et A-3 : doubler contre 5 et 6, sinon tirer.';
      return 'Souple 12 : tirer.';
    }
    if (t >= 17) return '17 dur et plus : toujours rester.';
    if (t >= 13) return '13 à 16 : rester contre 2 à 6, tirer contre 7 à As.';
    if (t === 12) return '12 : rester seulement contre 4, 5 et 6. Contre 2 et 3, on tire.';
    if (t === 11) return '11 : doubler contre tout, sauf l\'As (tirer).';
    if (t === 10) return '10 : doubler contre 2 à 9, tirer contre 10 et As.';
    if (t === 9) return '9 : doubler contre 3 à 6, sinon tirer.';
    return '8 ou moins : toujours tirer.';
  }

  var ODDS = { analyze: analyze, dealerDist: dealerDist, html: html, tip: tip };
  if (typeof window !== 'undefined') window.ODDS = ODDS;
  if (typeof module !== 'undefined') module.exports = ODDS;
})();
