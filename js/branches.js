/* Deux branches en fin de manche et score d'instinct (toutes les versions du jeu).
   Aucun envoi réseau ici : l'événement « contrefactuel » est confié à window.TRACK, qui n'envoie rien si le suivi est coupé.
   - À la première décision de la manche où le coup JOUÉ s'écarte de la stratégie de base, le jeu
     rejoue en coulisse le coup optimal avec les vraies cartes suivantes du sabot (même ordre, carte cachée
     de Luigi et tirages compris). Rien n'est montré avant la fin de la manche.
   - Rejeu exact pour une main seule sans séparation ; sinon on garde seulement l'espérance.
   - Score d'instinct cumulé (localStorage bj-instinct) + événement JSONL « contrefactuel ».
   Expose window.BRANCHES. Le calcul du rejeu (simulate) vient du moteur du jeu (index.html). */
(function () {
  var K = 'bj-instinct';
  // reprise des anciennes clés de la version « amis » séparée (même origine), sans rien écraser
  try { ['instinct', 'mains'].forEach(function (k) { var o = localStorage.getItem('bj-amis-' + k); if (o !== null && localStorage.getItem('bj-' + k) === null) localStorage.setItem('bj-' + k, o); }); } catch (e) {}
  function load() { try { var o = JSON.parse(localStorage.getItem(K)); if (o && typeof o.n === 'number') return o; } catch (e) {} return { n: 0, rejoues: 0, paye: 0, egal: 0, perdu: 0, reel: 0, optimal: 0, dev: 0 }; }
  var tot = load(), sess = { n: 0, rejoues: 0, paye: 0, egal: 0, perdu: 0, reel: 0, optimal: 0, dev: 0 };
  function save() { try { localStorage.setItem(K, JSON.stringify(tot)); } catch (e) {} }
  var dev = null, log = [], first = true, cur = null;
  // compteur de mains jouées (manches) : session + total sur cet appareil
  var KM = 'bj-mains', mainsTot = 0, mainsSess = 0;
  try { mainsTot = +localStorage.getItem(KM) || 0; } catch (e) {}
  var N = function (k) { return window.BJ.ACTION_NAMES[k] || k; };
  var eur = function (x, sign) {
    var v = Math.round(x * 100) / 100, s = Math.abs(v).toLocaleString('fr-FR', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 }) + ' €';
    return (sign === false ? '' : v > 0 ? '+' : v < 0 ? '−' : '') + s;
  };
  var ct = function (c) { return (c.r === 'J' ? 'V' : c.r === 'Q' ? 'D' : c.r === 'K' ? 'R' : c.r) + c.s; };
  var tl = function (cs) { var t = window.BJ.handValue(cs).t; return t > 21 ? 'sauté' : t; };
  var issue = function (net) { return net > 0 ? 'Gagné' : net < 0 ? 'Perdu' : 'Égalité'; };

  /* ---------- styles ---------- */
  var css = document.createElement('style');
  css.textContent =
    '#branches{left:50%;top:50%;transform:translate(-50%,-50%);width:min(460px,calc(100vw - 24px));max-height:calc(100dvh - 140px);overflow:auto;padding:18px}' +
    '#branches h3,#instinct h3{margin:0 0 10px;font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:var(--gold)}' +
    '#branches .sim{margin-bottom:10px}' +
    '#instinct{left:50%;top:50%;transform:translate(-50%,-50%);width:min(480px,calc(100vw - 24px));max-height:calc(100dvh - 40px);overflow:auto;padding:20px}' +
    '.ins-score{display:flex;align-items:baseline;gap:12px;margin:2px 0 6px}.ins-score b{font:900 44px "Playfair Display",Georgia,serif;color:var(--gold)}' +
    '.ins-verdict{font-size:17px;font-weight:700;margin:0 0 12px}' +
    '.ins-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:0 0 12px}.ins-grid div{background:rgba(255,255,255,.05);border-radius:12px;padding:9px 11px}' +
    '.ins-grid small{display:block;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}.ins-grid b{font-size:18px}' +
    '.ins-note{font-size:13px;line-height:1.45;color:var(--muted);margin:0 0 12px}' +
    '@media (max-width:760px){#branches{top:calc(64px + env(safe-area-inset-top));transform:translateX(-50%);max-height:calc(100dvh - 300px)}}';
  document.head.appendChild(css);

  /* ---------- panneaux ---------- */
  var br = document.createElement('div');
  br.className = 'panel hidden'; br.id = 'branches';
  document.body.appendChild(br);
  var ins = document.createElement('div');
  ins.className = 'panel hidden'; ins.id = 'instinct';
  document.body.appendChild(ins);
  // Bouton « Instinct » dans le menu (avant « Tuto »)
  var tools = document.querySelector('#hud .tools'), tuto = document.getElementById('btnTutoHud');
  if (tools) {
    var b = document.createElement('button');
    b.className = 'tbtn x'; b.id = 'btnInstinct'; b.textContent = 'Mes stats'; b.title = 'Mains jouées et instinct contre les probabilités';
    tools.insertBefore(b, tuto || null);
    b.onclick = function () { showInstinct(); };
  }

  function score(o) {
    if (!o.rejoues) return null;
    return Math.round(100 * (o.paye + 0.5 * o.egal) / o.rejoues);
  }
  function instinctHTML(o, titre) {
    var sc = score(o);
    var verdict = !o.rejoues ? 'Pas encore de coup hors stratégie rejoué.' :
      o.reel > o.optimal ? 'L\'instinct a battu les probabilités.' : o.reel < o.optimal ? 'Les probabilités gagnent.' : 'Match nul entre l\'instinct et les probabilités.';
    var bruit = o.rejoues < 30 ? 'Sur ' + o.rejoues + ' manche' + (o.rejoues > 1 ? 's' : '') + ', le résultat réel est surtout du hasard : seul l\'écart d\'espérance dit si les choix étaient bons.' :
      'Le résultat réel reste bruité ; l\'écart d\'espérance mesure la qualité des choix.';
    return '<h3>' + titre + '</h3>' +
      (sc === null ? '' : '<div class="ins-score"><b>' + sc + '</b><span style="color:var(--muted)">/ 100 · instinct</span></div>') +
      '<p class="ins-verdict">' + verdict + '</p>' +
      '<div class="ins-grid">' +
      '<div><small>Coups hors stratégie</small><b>' + o.n + '</b></div>' +
      '<div><small>Rejoués avec les vraies cartes</small><b>' + o.rejoues + '</b></div>' +
      '<div><small>Ton choix a payé</small><b>' + o.paye + ' fois</b></div>' +
      '<div><small>L\'optimal aurait mieux fait</small><b>' + o.perdu + ' fois</b></div>' +
      '<div><small>Gain réel de tes choix</small><b>' + eur(o.reel) + '</b></div>' +
      '<div><small>Avec le coup optimal</small><b>' + eur(o.optimal) + '</b></div>' +
      '</div>' +
      '<p class="ins-note"><b>Écart d\'espérance cumulé : ' + eur(o.dev) + '</b> (ce que tes écarts coûtent en moyenne, sur tous les coups hors stratégie). ' + bruit + '</p>' +
      '<p class="ins-note">Score : part des manches rejouées où ton choix a fait mieux que l\'optimal (une égalité compte pour moitié).</p>';
  }
  function showInstinct() {
    ins.innerHTML = '<h3>Mains jouées</h3><div class="ins-grid"><div><small>Cette session</small><b>' + mainsSess + '</b></div><div><small>Au total</small><b>' + mainsTot + '</b></div></div>' +
      instinctHTML(sess, 'Instinct · cette session') + '<div style="height:8px"></div>' + instinctHTML(tot, 'Instinct · depuis le début') +
      '<div class="row"><button class="act primary" id="insClose">Fermer</button></div>';
    ins.classList.remove('hidden');
    document.getElementById('insClose').onclick = function () { ins.classList.add('hidden'); };
  }

  function add(o, x) {
    o.n++; o.dev += x.deltaEv;
    if (x.cf) { o.rejoues++; o.reel += x.net; o.optimal += x.cf.net; if (x.net > x.cf.net) o.paye++; else if (x.net < x.cf.net) o.perdu++; else o.egal++; }
  }

  // affichage de la comparaison en fin de manche (Réglages, clé bj-branches) : défaut OFF (12/11), activable ; le calcul et les stats restent actifs
  var aff = false; try { aff = localStorage.getItem('bj-branches') === '1'; } catch (e) {}
  var BRANCHES = {
    // début de manche : on oublie la manche précédente et on range le panneau
    reset: function () { dev = null; first = true; cur = null; br.classList.add('hidden'); },
    // o = {h, up, choix, optimal, joue, cd, cs, nbMains, cf (rejeu du coup optimal ou null), pred (rejeu du coup joué)}
    onDecision: function (o) {
      // journal de contrôle (tests) : prédiction du rejeu pour la 1re décision de la manche
      if (first) { first = false; if (o.pred) { cur = { pred: o.pred.net, joue: o.joue, optimal: o.optimal, ok: o.pred.ok, mains: o.nbMains }; log.push(cur); } }
      if (dev || o.joue === o.optimal) return;
      var evs = {};
      try { evs = window.ODDS.analyze(o.h.cards, o.up, o.cd, o.cs).actions; } catch (e) {}
      var ej = evs[o.joue] ? evs[o.joue].ev : null, eo = evs[o.optimal] ? evs[o.optimal].ev : null;
      dev = { choix: o.joue, optimal: o.optimal, cartes: o.h.cards.map(ct), up: o.up, mise: o.h.bet,
        evJ: ej, evO: eo, cf: o.cf && o.cf.ok ? o.cf : null, raison: o.cf ? (o.cf.ok ? '' : 'sabot') : 'separation' };
    },
    // assurance : branche exacte (la carte cachée décide), comptée dans le score d'instinct ; rien n'est envoyé
    onAssurance: function (o) {   // o = { prise, optimal ('I'|'N'), mise, net (gain réel de l'assurance), netAutre, ev, evAutre }
      if ((o.prise ? 'I' : 'N') === o.optimal) return;
      var x = { net: o.net, cf: { net: o.netAutre, ok: true }, deltaEv: o.ev - o.evAutre };
      add(sess, x); add(tot, x); save();
    },
    // fin de manche : comparaison des deux branches
    roundEnd: function (net, hands, dealer) {
      mainsSess++; mainsTot++; try { localStorage.setItem(KM, String(mainsTot)); } catch (e) {}
      if (cur) { cur.reel = net; cur.mainsFin = hands.length; cur = null; }
      if (!dev) return;
      var d = dev, x = { net: net, cf: d.cf, deltaEv: (d.evJ !== null && d.evO !== null) ? (d.evJ - d.evO) * d.mise : 0 };
      add(sess, x); add(tot, x); save();
      var e = { choix: d.choix, optimal: d.optimal, cartes: d.cartes, up: d.up, mise: d.mise, gain: net,
        rejoue: !!d.cf, ev_choix: d.evJ === null ? undefined : Math.round(d.evJ * 10000) / 10000,
        ev_optimal: d.evO === null ? undefined : Math.round(d.evO * 10000) / 10000,
        delta_ev: Math.round(x.deltaEv * 100) / 100, issue: net > 0 ? 'gain' : net < 0 ? 'perte' : 'push',
        cartes_reelles: hands[0].cards.map(ct).slice(0, 12), croupier: dealer.map(ct).slice(0, 12) };
      if (d.cf) {
        e.gain_optimal = d.cf.net; e.delta = net - d.cf.net;
        e.issue_optimal = d.cf.net > 0 ? 'gain' : d.cf.net < 0 ? 'perte' : 'push';
        e.cartes_optimal = d.cf.hands[0].cards.map(ct).slice(0, 12); e.croupier_optimal = d.cf.dealer.map(ct).slice(0, 12);
      } else e.raison = d.raison;
      if (window.TRACK) window.TRACK.ev('contrefactuel', e);
      if (!aff) { dev = null; return; }   // option coupée : rien n'est montré
      // affichage
      var real = hands[0], col = function (best, titre, act, cards, dc, n) {
        var cls = n > 0 ? 'w' : n < 0 ? 'l' : 'p';
        return '<div class="' + (best ? 'best' : '') + '"><small>' + titre + ' · ' + N(act) + '</small><strong class="' + cls + '">' + issue(n) + ' ' + (n ? eur(n) : '') + '</strong>' +
          cards.map(ct).join(' ') + ' = ' + tl(cards) + '<br><span style="color:var(--muted)">Luigi : ' + dc.map(ct).join(' ') + ' = ' + (window.BJ.handValue(dc).t > 21 ? 'saute' : window.BJ.handValue(dc).t) + '</span></div>';
      };
      var html = '<h3>Ton choix contre le coup optimal</h3>';
      if (d.cf) html += '<div class="sim">' + col(false, 'Ton choix', d.choix, real.cards, dealer, net) + col(true, 'Coup optimal', d.optimal, d.cf.hands[0].cards, d.cf.dealer, d.cf.net) + '</div>';
      else html += '<p class="ins-note">' + (d.raison === 'separation' ? 'Manche avec séparation : trop de mains pour la rejouer honnêtement, voici seulement l\'espérance.' : 'Plus assez de cartes dans le sabot pour rejouer cette manche.') + '</p>';
      if (d.evJ !== null && d.evO !== null) {
        var gap = (d.evO - d.evJ) * d.mise;
        html += '<p class="ins-note"><b>Espérance</b> sur ' + eur(d.mise, false) + ' misés : ' + N(d.optimal) + ' <b style="color:var(--good)">' + eur(d.evO * d.mise) + '</b> · ' + N(d.choix) + ' <b style="color:#ff9a9d">' + eur(d.evJ * d.mise) + '</b>. ' +
          (d.cf ? (net > d.cf.net ? 'Le résultat t\'a donné raison, mais le choix coûte ' + eur(gap, false) + ' en moyenne.' : net < d.cf.net ? 'Le résultat et le choix donnent tort à l\'instinct.' : 'Même résultat cette fois ; en moyenne, ton choix coûte ' + eur(gap, false) + '.') : 'Ton choix coûte ' + eur(gap, false) + ' en moyenne.') + '</p>';
      }
      var sc = score(sess);
      html += '<p class="ins-note">Instinct cette session : ' + (sc === null ? '—' : '<b>' + sc + ' / 100</b>') + ' · <button class="linkbtn" id="brMore">Détail</button></p>' +
        '<div class="row"><button class="act primary" id="brClose">OK</button></div>';
      br.innerHTML = html; br.classList.remove('hidden');
      document.getElementById('brClose').onclick = function () { br.classList.add('hidden'); };
      document.getElementById('brMore').onclick = function () { br.classList.add('hidden'); showInstinct(); };
      dev = null;
    },
    // fin de session (faillite) : résumé dans l'écran de fin
    summaryHTML: function () { return sess.n ? instinctHTML(sess, 'Ton instinct cette session') : ''; },
    show: showInstinct,
    affiche: function () { return aff; },
    setAffiche: function (v) { aff = !!v; try { localStorage.setItem('bj-branches', aff ? '1' : '0'); } catch (e) {} if (!aff) br.classList.add('hidden'); },
    mains: function () { return { session: mainsSess, total: mainsTot }; },
    _log: log, _tot: function () { return tot; }, _sess: function () { return sess; }
  };
  window.BRANCHES = BRANCHES;
})();
