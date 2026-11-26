/* Traceur : pseudo, file d'attente locale, envoi par lots vers /api/event — UNIQUEMENT si le suivi est actif.
   Mode donné par la page : <meta name="bj-suivi" content="…"> réécrit par serveur_public.py :
     force -> suivi imposé (URL publique des amis) ; on / off -> défaut du serveur, l'interrupteur du menu l'emporte
     (mémorisé dans bj-suivi) ; aucun (page servie sans collecteur) -> rien, pas d'interrupteur.
   Suivi coupé : aucune requête, pas de pseudo demandé, rien en file. Ne collecte que le jeu ; aucune IP ni empreinte.
   Expose window.TRACK (méthodes sans effet quand le suivi est coupé). */
(function () {
  var K_ID = 'bj-pid', K_PSEUDO = 'bj-pseudo', K_Q = 'bj-queue', K_MODE = 'bj-suivi', MAXQ = 3000, BATCH = 60;
  var ls = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  };
  function rid() {
    var a = new Uint8Array(12), s = '';
    try { crypto.getRandomValues(a); } catch (e) { for (var i = 0; i < 12; i++) a[i] = Math.random() * 256; }
    for (var j = 0; j < a.length; j++) s += ('0' + a[j].toString(36)).slice(-2);
    return s.slice(0, 20);
  }
  var pid = ls.get(K_ID); if (!pid || !/^[a-z0-9]{12,32}$/.test(pid)) { pid = rid(); ls.set(K_ID, pid); }
  var pseudo = ls.get(K_PSEUDO) || '';
  var sid = rid().slice(0, 10), t0 = Date.now(), seq = 0, sending = false, ended = false;
  var queue = []; try { queue = JSON.parse(ls.get(K_Q) || '[]'); if (!Array.isArray(queue)) queue = []; } catch (e) { queue = []; }
  var mobile = /Mobi|iPhone|iPad|Android/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && Math.min(screen.width, screen.height) < 900);
  var meta = function (n) { var m = document.querySelector('meta[name="' + n + '"]'); return m ? m.getAttribute('content') : ''; };
  var MODE_SRV = meta('bj-suivi') || 'aucun', PSEUDO_DEF = meta('bj-pseudo') || '';
  function enabled() {
    if (MODE_SRV === 'force') return true;
    if (MODE_SRV !== 'on' && MODE_SRV !== 'off') return false;
    var u = ls.get(K_MODE); return u ? u === 'on' : MODE_SRV === 'on';
  }
  var active = false;
  var online = /^https?:$/.test(location.protocol);

  function persist() { if (queue.length > MAXQ) queue = queue.slice(-MAXQ); ls.set(K_Q, JSON.stringify(queue)); }
  function ev(t, data) {
    if (!active) return;
    var e = { t: t, ts: Date.now(), sid: sid, n: ++seq };
    for (var k in data) if (data[k] !== undefined) e[k] = data[k];
    queue.push(e); persist();
    if (queue.length >= 25) flush();
  }
  function body(n) { return JSON.stringify({ v: 1, pid: pid, pseudo: pseudo, events: queue.slice(0, n) }); }
  function flush(beacon) {
    if (!active || !online || !pseudo || !queue.length || (sending && !beacon)) return;
    var n = Math.min(BATCH, queue.length), b = body(n);
    while (b.length > 60000 && n > 1) { n = Math.ceil(n / 2); b = body(n); }
    if (beacon && navigator.sendBeacon) {
      if (navigator.sendBeacon('api/event', new Blob([b], { type: 'text/plain' }))) { queue = queue.slice(n); persist(); }
      return;
    }
    sending = true;
    fetch('api/event', { method: 'POST', body: b, keepalive: true, headers: { 'Content-Type': 'text/plain' } })
      .then(function (r) {
        sending = false;
        if (r.ok || r.status === 400) { queue = queue.slice(n); persist(); if (queue.length) setTimeout(flush, 300); }
      })
      .catch(function () { sending = false; });
  }
  setInterval(flush, 8000);
  addEventListener('online', function () { flush(); });

  function endSession(why) {
    if (!active || ended) return; ended = true;
    ev('session_end', { duree: Math.round((Date.now() - t0) / 1000), raison: why });
    flush(true);
  }
  document.addEventListener('visibilitychange', function () {
    if (!active) return;
    if (document.visibilityState === 'hidden') { ev('session_end', { duree: Math.round((Date.now() - t0) / 1000), raison: 'cache' }); flush(true); }
    else if (ended === false) ev('session_start', { mobile: mobile, w: innerWidth, h: innerHeight, source: 'retour' });
  });
  addEventListener('pagehide', function () { endSession('fermeture'); });

  /* ---------- pseudo + consentement ---------- */
  function askPseudo(done) {
    var wrap = document.createElement('div');
    wrap.id = 'pseudoBox';
    wrap.setAttribute('style', 'position:fixed;inset:0;z-index:30;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(7,9,13,.94)');
    wrap.innerHTML =
      '<form class="intro-card" style="max-width:420px;padding:22px 20px;gap:12px;display:flex;flex-direction:column">' +
      '<h1 style="font-family:\'Playfair Display\',Georgia,serif;color:var(--gold);margin:0;font-size:28px">Ton pseudo</h1>' +
      '<label for="pseudoIn" style="color:var(--muted);font-size:15px">Comment Luigi doit t\'appeler ?</label>' +
      '<input id="pseudoIn" maxlength="20" autocomplete="nickname" autocapitalize="words" required ' +
      'value="' + PSEUDO_DEF.replace(/"/g, '') + '" style="font:700 20px Inter,sans-serif;padding:14px;border-radius:12px;border:1px solid var(--line);background:rgba(255,255,255,.06);color:var(--ink);outline:none">' +
      '<p style="margin:0;font-size:13px;line-height:1.45;color:var(--muted)">Tes parties sont enregistrées (pseudo, mains, décisions) pour qu\'Eliot puisse te chambrer.</p>' +
      '<button class="act primary" type="submit" style="width:100%;min-height:52px">Valider</button>' +
      (MODE_SRV === 'force' ? '' : '<button class="act ghost" type="button" id="pseudoNo" style="width:100%">Ne pas enregistrer mes parties</button>') + '</form>';
    document.body.appendChild(wrap);
    var inp = wrap.querySelector('#pseudoIn');
    setTimeout(function () { try { inp.focus(); } catch (e) {} }, 300);
    wrap.querySelector('form').onsubmit = function (e) {
      e.preventDefault();
      var v = (inp.value || '').normalize('NFKC').replace(/[^\p{L}\p{N}_\- ]/gu, '').trim().slice(0, 20);
      if (!v) { inp.focus(); return; }
      pseudo = v; ls.set(K_PSEUDO, v); wrap.remove();
      ev('pseudo', {}); done && done();
    };
    var no = wrap.querySelector('#pseudoNo'); if (no) no.onclick = function () { wrap.remove(); TRACK.setMode(false); };
    // Les touches du jeu ne doivent pas réagir pendant la saisie.
    wrap.addEventListener('keydown', function (e) { e.stopPropagation(); }, true);
  }

  /* ---------- API appelée par le jeu ---------- */
  var ready = null, lastBet = null;
  function cards(cs) { return cs.map(function (c) { return c.r + c.s; }); }
  function handType(cs) {
    var BJ = window.BJ;
    if (cs.length === 2 && BJ.isPair(cs)) return 'paire';
    return BJ.handValue(cs).soft ? 'souple' : 'dure';
  }
  var TRACK = {
    start: function () {
      active = enabled();
      if (!active) { queue = []; return; }
      var go = function () { ev('session_start', { mobile: mobile, w: innerWidth, h: innerHeight }); flush(); };
      if (pseudo) go(); else askPseudo(go);
    },
    // interrupteur du menu (sans effet si le serveur impose le suivi ou s'il n'y a pas de collecteur)
    canToggle: function () { return MODE_SRV === 'on' || MODE_SRV === 'off'; },
    isOn: function () { return active; },
    setMode: function (on) {
      if (!TRACK.canToggle()) return active;
      ls.set(K_MODE, on ? 'on' : 'off');
      if (on && !active) { active = true; ended = false; var go = function () { ev('session_start', { mobile: mobile, w: innerWidth, h: innerHeight, source: 'interrupteur' }); flush(); }; if (pseudo) go(); else askPseudo(go); }
      else if (!on && active) { ev('session_end', { duree: Math.round((Date.now() - t0) / 1000), raison: 'suivi coupé' }); flush(true); active = false; queue = []; persist(); }
      if (TRACK.onchange) TRACK.onchange(active);
      return active;
    },
    mode: function () { return MODE_SRV; },
    ev: ev,
    flush: flush,
    bankroll: function (depart) { ev('bankroll', { depart: depart }); },
    roundStart: function (mise, banque) {
      if (lastBet !== null && lastBet !== mise) ev('bet_change', { de: lastBet, a: mise, banque: banque });
      lastBet = mise;
      ev('round_start', { mise: mise, banque: banque });
    },
    deal: function (cs, up) { ev('deal', { joueur: cards(cs), up: up }); },
    ready: function (idx, len) { var k = idx + ':' + len; if (!ready || ready.k !== k) ready = { k: k, t: performance.now() }; },
    decision: function (o) {
      var BJ = window.BJ, hv = BJ.handValue(o.cards), evs = {};
      try { evs = window.ODDS.analyze(o.cards, o.up, o.cd, o.cs).actions; } catch (e) {}
      var r = function (k) { return evs[k] ? Math.round(evs[k].ev * 10000) / 10000 : undefined; };
      ev('decision', {
        main: o.idx, nb_mains: o.n, cartes: cards(o.cards), total: hv.t, souple: !!hv.soft,
        paire: o.cards.length === 2 && BJ.isPair(o.cards), type_main: handType(o.cards), up: o.up,
        choix: o.choix, optimal: o.optimal, joue: o.joue, erreur: o.choix !== o.optimal, corrige: o.choix !== o.joue,
        reflexion_ms: ready ? Math.round(performance.now() - ready.t) : undefined,
        peut_doubler: !!o.cd, peut_separer: !!o.cs, mise: o.bet, conseil: !!o.hint,
        ev_choix: r(o.choix), ev_optimal: r(o.optimal), ev_joue: r(o.joue)
      });
      ready = null;
    },
    roundEnd: function (hands, dealer, net, banque) {
      var BJ = window.BJ;
      var res = hands.map(function (h) { return h.res === 'lose' && h.bust ? 'bust' : ({ win: 'gain', lose: 'perte', push: 'push', bj: 'blackjack' })[h.res] || h.res; });
      ev('round_end', { resultats: res, issue: net > 0 ? 'gain' : net < 0 ? 'perte' : 'push', gain: net, banque_apres: banque,
        croupier: cards(dealer), croupier_total: BJ.handValue(dealer).t, nb_mains: hands.length,
        mise: hands.reduce(function (a, h) { return a + h.bet; }, 0) });
    },
    quiz: function (o) { ev('quiz', { mode: o.mode, cartes: cards(o.cards), up: o.up, choix: o.choix, optimal: o.optimal, erreur: o.choix !== o.optimal, type_main: handType(o.cards) }); },
    faillite: function (depart, mains) { ev('faillite', { depart: depart, mains: mains }); flush(); }
  };
  window.TRACK = TRACK;
})();
