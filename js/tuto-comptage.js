/* Tutoriel du comptage (Apprendre → « Tutoriel du comptage ») : 8 étapes guidées et interactives.
   Overlay autonome (son CSS est injecté ici). Dépend de window.COMPTAGE (js/comptage.js) et window.BJ (js/strategy.js) ;
   lit COMPTEUR.unite() et window.__S.bank (lecture seule) pour le tableau de mises.
   Rien n'est envoyé sur le réseau (ni fetch, ni TRACK), même avec le suivi ON. La banque (bj-trainer-v2) n'est jamais touchée :
   l'étape 8 joue des manches fictives dans l'overlay, avec un vrai sabot de 4 paquets mélangé.
   Progression : localStorage « bj-tuto-comptage » = { v, etape, ok: {n: true}, passe: {n: true}, niv8, fini }.
   API : window.TUTO_CMP = { open(n?), close(), ouvert(), etat() } (+ crochets de test _q(), _vite, _etape()). */
(function () {
  'use strict';
  var C = window.COMPTAGE, BJ = window.BJ;
  var KEY = 'bj-tuto-comptage';
  var LS = {
    get: function (k, d) { try { var v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  };
  var P = Object.assign({ v: 1, etape: 0, ok: {}, passe: {}, niv8: 0, fini: false }, LS.get(KEY, {}) || {});
  if (!P.ok || typeof P.ok !== 'object') P.ok = {};
  if (!P.passe || typeof P.passe !== 'object') P.passe = {};
  if (!(P.etape >= 0 && P.etape < 8)) P.etape = 0;
  function save() { LS.set(KEY, P); }

  /* ---------- outils ---------- */
  /* LA stratégie du jeu (COMPTAGE.STRATEGIE) : Hi-Lo, vrai compte, rampe RAMPE_DEFAUT (1/2/4/6/8 unités), unité selon le bankroll,
     Illustrious 18, assurance à +3. Le tutoriel n'enseigne qu'elle. */
  var RAMPE = C.RAMPE_DEFAUT;
  var PALIERS = RAMPE.map(function (r) { return r.vc; });          // 1..5 : un vrai compte représentatif par palier
  var UNITES = RAMPE.map(function (r) { return r.unites; });       // 1, 2, 4, 6, 8
  function unitesPour(vc) { return C.unitesPour(vc, RAMPE); }
  /* mise de la stratégie en euros, sur le bankroll réel (100 € d'exemple si la partie n'est pas lancée, comme la banque de départ) */
  function bankRef() { var S = window.__S; return S && S.bank >= 5 ? S.bank : 100; }
  function miseEur(vc) { return C.miseStrategie(vc, bankRef()); }
  function optionsMise() { return PALIERS.map(function (v, i) { return [miseEur(v), UNITES[i]]; }); }
  var RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'], SUITS = ['♠', '♥', '♦', '♣'];
  var LAB = { J: 'V', Q: 'D', K: 'R' };
  var NOMS = { H: 'tirer', S: 'rester', D: 'doubler', P: 'séparer' };
  var BOUT = { H: 'Tirer', S: 'Rester', D: 'Doubler', P: 'Séparer' };
  function rnd(n) { return Math.floor(Math.random() * n); }
  function pick(a) { return a[rnd(a.length)]; }
  function carte(r, s) { return { r: r, s: s || pick(SUITS) }; }
  function carteAuHasard() { return carte(pick(RANKS)); }
  function hilo(c) { return C.tag('hilo', c); }
  function fr(x) { return String(Math.round(x * 100) / 100).replace('.', ','); }
  function signe(x) { x = Math.round(x * 100) / 100; return (x > 0 ? '+' : x < 0 ? '−' : '') + fr(Math.abs(x)); }
  function eur(x) { return fr(x) + ' €'; }
  function melange(a) { for (var i = a.length - 1; i > 0; i--) { var j = rnd(i + 1), t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function sabotNeuf(paquets) {
    var s = [];
    for (var p = 0; p < paquets; p++) for (var i = 0; i < RANKS.length; i++) for (var k = 0; k < 4; k++) s.push({ r: RANKS[i], s: SUITS[k] });
    return melange(s);
  }
  function lireNombre(v) {
    v = String(v == null ? '' : v).trim().replace('−', '-').replace('–', '-').replace(',', '.');
    if (!/^[+-]?\d+(\.\d+)?$/.test(v)) return null;
    return Number(v);
  }
  function carteHTML(c, cls) {
    var red = c.s === '♥' || c.s === '♦';
    return '<span class="tc-c' + (red ? ' red' : '') + (cls ? ' ' + cls : '') + '" aria-label="' + (LAB[c.r] || c.r) + c.s + '"><b>' + (LAB[c.r] || c.r) + '</b><i>' + c.s + '</i></span>';
  }
  function dosHTML() { return '<span class="tc-c dos" aria-label="carte cachée"></span>'; }
  function valHTML(v) { return '<em class="tc-v ' + (v > 0 ? 'p' : v < 0 ? 'm' : 'z') + '">' + (v > 0 ? '+1' : v < 0 ? '−1' : '0') + '</em>'; }
  function upNom(v) { return v === 11 ? 'As' : String(v); }

  /* minuteries de l'étape en cours (séquences qui s'arrêtent, jamais de boucle) */
  var timers = [];
  var api;
  function later(fn, ms) { timers.push(setTimeout(fn, Math.max(1, ms * ((api && api._vite) || 1)))); }
  function clearT() { timers.forEach(clearTimeout); timers = []; }

  /* question en cours, pour les tests : { type, attendu } */
  var Q = null;
  function setQ(type, attendu) { Q = { type: type, attendu: attendu }; }

  /* ---------- CSS ---------- */
  var css = `
#tcmp{position:fixed;inset:0;z-index:30;display:flex;align-items:center;justify-content:center;padding:12px;padding-top:calc(12px + env(safe-area-inset-top));padding-bottom:calc(12px + env(safe-area-inset-bottom));background:rgba(7,9,13,.9);color:var(--ink,#f3efe6);font-family:Inter,system-ui,sans-serif}
#tcmp.hidden{display:none}
#tcmp .tc-card{width:min(700px,100%);max-height:calc(var(--vvh,100dvh) - 24px - env(safe-area-inset-top) - env(safe-area-inset-bottom));display:flex;flex-direction:column;background:rgba(12,16,24,.98);border:1px solid var(--line,rgba(255,255,255,.1));border-radius:20px;box-shadow:0 40px 120px rgba(0,0,0,.7);overflow:hidden}
#tcmp .tc-head{padding:14px 18px 10px;border-bottom:1px solid var(--line,rgba(255,255,255,.1))}
#tcmp .tc-top{display:flex;align-items:center;gap:10px}
#tcmp .tc-kick{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:12px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:var(--muted,#a9b0bb)}
#tcmp .tc-x{width:44px;height:44px;border-radius:12px;border:1px solid var(--line,rgba(255,255,255,.1));background:rgba(255,255,255,.05);color:var(--ink,#f3efe6);font-size:20px;cursor:pointer;flex:none}
#tcmp .tc-prog{display:grid;grid-template-columns:repeat(8,1fr);gap:5px;margin-top:10px}
#tcmp .tc-prog button{height:30px;border-radius:8px;border:1px solid var(--line,rgba(255,255,255,.1));background:rgba(255,255,255,.04);color:var(--muted,#a9b0bb);font:700 12px Inter,system-ui,sans-serif;cursor:pointer;padding:0}
#tcmp .tc-prog button.ok{background:rgba(233,196,106,.22);border-color:rgba(233,196,106,.6);color:var(--gold,#e9c46a)}
#tcmp .tc-prog button.pass{border-style:dashed}
#tcmp .tc-prog button.cur{outline:2px solid var(--ink,#f3efe6);outline-offset:1px;color:var(--ink,#f3efe6)}
#tcmp .tc-prog button:disabled{opacity:.35;cursor:default}
#tcmp .tc-body{flex:1 1 auto;overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;touch-action:pan-y;padding:6px 20px 16px;font-size:16px;line-height:1.5;color:#d8dbe0}
#tcmp h2{font-family:"Playfair Display",Georgia,serif;color:var(--gold,#e9c46a);font-size:26px;line-height:1.2;margin:10px 0 10px}
#tcmp h3{font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:var(--gold,#e9c46a);margin:18px 0 8px}
#tcmp p{margin:0 0 10px}
#tcmp b{color:var(--ink,#f3efe6)}
#tcmp .tc-box{background:rgba(255,255,255,.05);border:1px solid var(--line,rgba(255,255,255,.1));border-radius:14px;padding:12px 14px;margin:10px 0}
#tcmp .tc-ex{border-color:rgba(233,196,106,.35)}
#tcmp .tc-muted{color:var(--muted,#a9b0bb);font-size:14px}
#tcmp table.tc-t{width:100%;border-collapse:collapse;font-size:15px;font-variant-numeric:tabular-nums}
#tcmp .tc-t th,#tcmp .tc-t td{padding:7px 6px;border-bottom:1px solid var(--line,rgba(255,255,255,.1));text-align:left}
#tcmp .tc-t td.nw{white-space:nowrap}
#tcmp .tc-t th{vertical-align:bottom;font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--muted,#a9b0bb);font-weight:700}
#tcmp .tc-t tr.hl td{background:rgba(233,196,106,.14);color:var(--ink,#f3efe6);font-weight:700}
#tcmp .tc-pos{color:var(--good,#3ddc84)} #tcmp .tc-neg{color:#ff9a9d}
#tcmp .tc-c{display:inline-flex;flex-direction:column;align-items:center;justify-content:center;width:46px;height:66px;border-radius:8px;background:#f6f3ec;color:#14161b;box-shadow:0 4px 12px rgba(0,0,0,.4);margin:2px;vertical-align:middle;line-height:1;flex:none}
#tcmp .tc-c b{color:inherit;font:800 21px Inter,system-ui,sans-serif}
#tcmp .tc-c i{font-style:normal;font-size:17px;margin-top:3px}
#tcmp .tc-c.red{color:#c8242b}
#tcmp .tc-c.dos{background:repeating-linear-gradient(45deg,#6b1e24 0 6px,#86272e 6px 12px);border:2px solid #f6f3ec}
#tcmp .tc-c.big{width:84px;height:118px;border-radius:12px}
#tcmp .tc-c.big b{font-size:38px} #tcmp .tc-c.big i{font-size:30px}
#tcmp .tc-c.in{animation:tcIn .18s ease-out}
@keyframes tcIn{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:none}}
#tcmp .tc-v{display:inline-block;min-width:30px;text-align:center;font-style:normal;font-weight:800;font-size:13px;border-radius:999px;padding:1px 6px;margin:0 2px}
#tcmp .tc-v.p{background:rgba(61,220,132,.18);color:var(--good,#3ddc84)}
#tcmp .tc-v.z{background:rgba(255,255,255,.1);color:#cfd3da}
#tcmp .tc-v.m{background:rgba(255,90,95,.18);color:#ff9a9d}
#tcmp .tc-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:8px 0}
#tcmp .tc-seq{display:flex;flex-wrap:wrap;gap:6px 4px;align-items:flex-end}
#tcmp .tc-seq>span{display:inline-flex;flex-direction:column;align-items:center;gap:3px}
#tcmp .tc-b{min-height:44px;min-width:44px;padding:10px 16px;border-radius:12px;border:1px solid var(--line,rgba(255,255,255,.1));background:rgba(255,255,255,.07);color:var(--ink,#f3efe6);font:700 16px Inter,system-ui,sans-serif;cursor:pointer;touch-action:manipulation}
#tcmp .tc-b:disabled{opacity:.4;cursor:default}
#tcmp .tc-b.gold{background:var(--gold,#e9c46a);color:#1b1406;border-color:transparent}
#tcmp .tc-b.ghost{background:transparent}
#tcmp .tc-b.sel{outline:2px solid var(--gold,#e9c46a)}
#tcmp .tc-b.bon{background:rgba(61,220,132,.2);border-color:var(--good,#3ddc84)}
#tcmp .tc-b.faux{background:rgba(255,90,95,.18);border-color:var(--bad,#ff5a5f)}
#tcmp .tc-opts{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px;margin:8px 0}
#tcmp .tc-opts.col{grid-template-columns:1fr}
#tcmp .tc-opts .tc-b{text-align:center}
#tcmp .tc-opts.col .tc-b{text-align:left;font-weight:600}
#tcmp .tc-step{display:inline-flex;align-items:center;gap:6px}
#tcmp .tc-step input{width:76px;min-height:44px;border-radius:12px;border:1px solid var(--line,rgba(255,255,255,.1));background:rgba(0,0,0,.35);color:var(--ink,#f3efe6);font:800 20px Inter,system-ui,sans-serif;text-align:center}
#tcmp .tc-fb{min-height:24px;margin:8px 0;font-size:15px}
#tcmp .tc-fb.ok{color:var(--good,#3ddc84)} #tcmp .tc-fb.ko{color:#ff9a9d}
#tcmp .tc-fb b{color:inherit}
#tcmp .tc-win{margin:12px 0;padding:12px 14px;border-radius:14px;background:rgba(61,220,132,.12);border:1px solid rgba(61,220,132,.45);color:var(--ink,#f3efe6);font-weight:600}
#tcmp .tc-stage{display:flex;flex-direction:column;align-items:center;gap:8px;padding:14px 8px;min-height:190px;justify-content:center}
#tcmp .tc-pair{display:flex;gap:10px}
#tcmp .tc-live{font-size:22px;font-weight:800;font-variant-numeric:tabular-nums}
#tcmp .tc-pill{display:inline-block;padding:3px 10px;border-radius:999px;background:rgba(255,255,255,.07);border:1px solid var(--line,rgba(255,255,255,.1));font-size:13px;font-weight:700;color:var(--muted,#a9b0bb)}
#tcmp .tc-pill.on{color:#1b1406;background:var(--gold,#e9c46a);border-color:transparent}
#tcmp .tc-pill.done{color:var(--good,#3ddc84);border-color:rgba(61,220,132,.5)}
#tcmp .tc-hud{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:14px;color:var(--muted,#a9b0bb);font-variant-numeric:tabular-nums}
#tcmp .tc-hud b{font-size:16px}
#tcmp .tc-table{background:radial-gradient(ellipse at top,#14523a,#0d3526);border:1px solid rgba(255,255,255,.12);border-radius:16px;padding:10px 12px;margin:10px 0}
#tcmp .tc-table small{display:block;font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:rgba(255,255,255,.65);font-weight:700;margin-top:4px}
#tcmp .tc-hand{display:inline-flex;flex-wrap:wrap;align-items:center;gap:0;padding:4px;border-radius:10px;margin-right:6px}
#tcmp .tc-hand.act{outline:2px solid var(--gold,#e9c46a)}
#tcmp .tc-hand em{font-style:normal;font-weight:800;margin-left:6px;color:#fff}
#tcmp .tc-foot{display:flex;align-items:center;gap:8px;padding:12px 18px;border-top:1px solid var(--line,rgba(255,255,255,.1));background:rgba(12,16,24,.98)}
#tcmp .tc-foot .sp{flex:1}
#tcmp .tc-dots{display:flex;gap:6px;justify-content:center;margin:8px 0}
#tcmp .tc-dots i{width:9px;height:9px;border-radius:50%;background:rgba(255,255,255,.2)}
#tcmp .tc-dots i.on{background:var(--gold,#e9c46a)}
@media (max-width:560px){
  #tcmp{padding:6px;padding-top:calc(6px + env(safe-area-inset-top));padding-bottom:calc(6px + env(safe-area-inset-bottom))}
  #tcmp .tc-card{max-height:calc(var(--vvh,100dvh) - 12px - env(safe-area-inset-top) - env(safe-area-inset-bottom));border-radius:16px}
  #tcmp .tc-head{padding:10px 12px 8px}
  #tcmp .tc-body{padding:4px 14px 14px;font-size:16px}
  #tcmp h2{font-size:22px}
  #tcmp .tc-c{width:40px;height:58px} #tcmp .tc-c b{font-size:18px} #tcmp .tc-c i{font-size:15px}
  #tcmp .tc-c.big{width:72px;height:102px} #tcmp .tc-c.big b{font-size:32px}
  #tcmp .tc-foot{padding:10px 12px}
  #tcmp .tc-foot .tc-b{padding:10px 12px;font-size:15px}
  #tcmp .tc-opts{grid-template-columns:repeat(auto-fit,minmax(96px,1fr))}
  #tcmp .tc-t{font-size:14px} #tcmp .tc-t th,#tcmp .tc-t td{padding:7px 4px}
}`;

  /* ---------- squelette ---------- */
  var el = null, bodyEl = null, cur = 0;
  function $(id) { return document.getElementById(id); }
  function build() {
    if (el) return;
    var s = document.createElement('style'); s.id = 'tcmp-css'; s.textContent = css; document.head.appendChild(s);
    el = document.createElement('div'); el.id = 'tcmp'; el.className = 'hidden';
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Tutoriel du comptage');
    el.innerHTML = '<div class="tc-card"><div class="tc-head"><div class="tc-top"><div class="tc-kick" id="tcKick"></div>' +
      '<button class="tc-x" id="tcClose" aria-label="Fermer le tutoriel">✕</button></div><div class="tc-prog" id="tcProg"></div></div>' +
      '<div class="tc-body" id="tcBody"></div>' +
      '<div class="tc-foot"><button class="tc-b ghost" id="tcPrev">Précédent</button><span class="sp"></span>' +
      '<button class="tc-b ghost" id="tcSkip">Passer</button><button class="tc-b gold" id="tcNext" disabled>Suivant</button></div></div>';
    document.body.appendChild(el);
    bodyEl = $('tcBody');
    $('tcClose').onclick = close;
    $('tcPrev').onclick = function () { if (cur > 0) go(cur - 1); };
    $('tcSkip').onclick = function () { if (!P.ok[cur]) P.passe[cur] = true; save(); if (cur < 7) go(cur + 1); else { P.fini = true; save(); close(); } };
    $('tcNext').onclick = function () { if (!P.ok[cur]) return; if (cur < 7) go(cur + 1); else { P.fini = true; save(); close(); } };
    // le jeu ne reçoit aucune touche pendant le tutoriel ; Entrée valide le champ, Échap ferme
    window.addEventListener('keydown', function (e) {
      if (!ouvert()) return;
      e.stopImmediatePropagation();
      if (e.key === 'Escape') { e.preventDefault(); close(); return; }
      if (e.key === 'Enter' && e.target && e.target.tagName === 'INPUT') {
        e.preventDefault();
        var ok = e.target.closest('.tc-step') && e.target.closest('.tc-step').querySelector('.tc-ok');
        if (ok && !ok.disabled) ok.click();
      }
    }, true);
  }
  var TITRES = ['À quoi sert le compte', 'La valeur des cartes', 'Additionner', 'Les paires qui s\'annulent',
    'Compte courant et vrai compte', 'Combien miser', 'Assurance et déviations', 'Une vraie manche'];
  function header() {
    $('tcKick').textContent = 'Comptage · Étape ' + (cur + 1) + ' sur 8 · ' + TITRES[cur];
    var max = 0; for (var i = 0; i < 8; i++) if (P.ok[i] || P.passe[i]) max = i + 1;
    max = Math.max(max, P.etape);
    var h = '';
    for (var j = 0; j < 8; j++) {
      h += '<button data-i="' + j + '" class="' + (P.ok[j] ? 'ok' : P.passe[j] ? 'pass' : '') + (j === cur ? ' cur' : '') + '"' + (j > max ? ' disabled' : '') +
        ' aria-label="Étape ' + (j + 1) + ' : ' + TITRES[j] + (P.ok[j] ? ' (réussie)' : P.passe[j] ? ' (passée)' : '') + '">' + (j + 1) + '</button>';
    }
    $('tcProg').innerHTML = h;
    $('tcProg').querySelectorAll('button').forEach(function (b) { b.onclick = function () { go(+b.dataset.i); }; });
    $('tcPrev').disabled = cur === 0;
    $('tcNext').disabled = !P.ok[cur];
    $('tcNext').textContent = cur === 7 ? 'Terminer' : 'Suivant';
    $('tcSkip').textContent = cur === 7 ? 'Fermer' : 'Passer';
  }
  function reussir() {
    if (!P.ok[cur]) { P.ok[cur] = true; delete P.passe[cur]; save(); }
    header();
    var w = bodyEl.querySelector('.tc-win');
    if (!w) {
      w = document.createElement('div'); w.className = 'tc-win';
      w.textContent = cur === 7 ? 'Tutoriel terminé. Tu sais compter, miser et dévier : passe au mode comptage avec « Cacher le compte ».' : 'Étape réussie. Tu peux passer à la suite avec « Suivant ».';
      var zone = bodyEl.querySelector('.tc-exo') || bodyEl; zone.appendChild(w);
    }
    if (cur === 7) {
      var b = document.createElement('button'); b.className = 'tc-b gold'; b.id = 'tcGoCount'; b.style.marginTop = '8px';
      var bc = $('btnCompteur'), deja = bc && bc.classList.contains('on');
      b.textContent = deja ? 'Fermer et jouer en comptant' : 'Activer le mode comptage et jouer';
      b.onclick = function () { P.fini = true; save(); close(); if (bc && !bc.classList.contains('on')) bc.click(); };
      w.appendChild(document.createElement('br')); w.appendChild(b);
    }
    vue(w, 'end');
    $('tcNext').focus({ preventScroll: true });
  }
  function go(n) {
    clearT(); Q = null;
    cur = Math.max(0, Math.min(7, n)); P.etape = cur; save();
    header();
    bodyEl.innerHTML = '';
    bodyEl.scrollTop = 0;
    ETAPES[cur](bodyEl);
    if (P.ok[cur]) {
      var d = document.createElement('p'); d.className = 'tc-muted'; d.textContent = 'Étape déjà réussie : tu peux refaire l\'exercice ou passer à la suite.';
      bodyEl.insertBefore(d, bodyEl.firstChild);
    }
  }
  function ouvert() { return !!el && !el.classList.contains('hidden'); }
  function open(n) {
    build();
    el.classList.remove('hidden');
    go(typeof n === 'number' ? n : P.etape);
  }
  function close() {
    clearT(); Q = null;
    if (el) el.classList.add('hidden');
  }

  /* ---------- composants d'exercice ---------- */
  function exo(body, titre) {
    var d = document.createElement('div'); d.className = 'tc-exo';
    d.innerHTML = '<h3>' + (titre || 'Exercice') + '</h3>';
    body.appendChild(d); return d;
  }
  function div(parent, cls, html) { var d = document.createElement('div'); if (cls) d.className = cls; if (html != null) d.innerHTML = html; parent.appendChild(d); return d; }
  /* champ numérique avec −1 / +1 (le clavier numérique de l'iPhone n'a pas de signe moins) */
  function stepper(parent, label, onOk, def) {
    var w = div(parent, 'tc-row');
    w.innerHTML = '<label class="tc-muted" for="tcIn">' + label + '</label><span class="tc-step"><button class="tc-b" data-d="-1" aria-label="moins 1">−</button>' +
      '<input id="tcIn" type="text" inputmode="numeric" autocomplete="off" value="' + (def || 0) + '"><button class="tc-b" data-d="1" aria-label="plus 1">+</button>' +
      '<button class="tc-b gold tc-ok" id="tcOk">Valider</button></span>';
    var inp = w.querySelector('input');
    w.querySelectorAll('[data-d]').forEach(function (b) {
      b.onclick = function () { var v = lireNombre(inp.value) || 0; inp.value = signeSimple(Math.round(v) + (+b.dataset.d)); };
    });
    w.querySelector('.tc-ok').onclick = function () {
      var v = lireNombre(inp.value);
      if (v === null) { inp.focus(); return; }
      onOk(v, w);
    };
    return w;
  }
  function vue(x, bloc) { try { x.scrollIntoView({ block: bloc || 'nearest', behavior: 'auto' }); } catch (e) {} }
  function signeSimple(v) { return (v > 0 ? '+' : '') + v; }
  /* questions à choix multiple, une par une ; réussi quand toutes sont justes (on peut corriger après une erreur) */
  function mcq(parent, list, onDone) {
    var i = 0, box = div(parent, 'tc-box');
    function show() {
      var q = list[i];
      box.innerHTML = '<div class="tc-muted">Question ' + (i + 1) + ' sur ' + list.length + '</div><p><b>' + q.q + '</b></p><div class="tc-opts col"></div><div class="tc-fb"></div>';
      var o = box.querySelector('.tc-opts'), fb = box.querySelector('.tc-fb');
      setQ('choix', q.ok);
      q.opts.forEach(function (op) {
        var b = document.createElement('button'); b.className = 'tc-b tc-opt'; b.dataset.v = op.v; b.textContent = op.t; o.appendChild(b);
        b.onclick = function () {
          if (op.v === q.ok) {
            b.classList.add('bon'); fb.className = 'tc-fb ok'; fb.innerHTML = 'Juste. ' + q.why;
            o.querySelectorAll('button').forEach(function (x) { x.disabled = true; });
            if (i < list.length - 1) {
              var n = document.createElement('button'); n.className = 'tc-b gold'; n.id = 'tcQNext'; n.textContent = 'Question suivante';
              n.onclick = function () { i++; show(); }; box.appendChild(n); setQ('suivante', null);
            } else { Q = null; onDone(); }
          } else {
            b.classList.add('faux'); b.disabled = true; fb.className = 'tc-fb ko'; fb.innerHTML = 'Pas tout à fait. ' + (op.pourquoi || q.indice || 'Relis l\'explication et réessaie.');
          }
        };
      });
    }
    show();
  }
  /* séquence de cartes qui défilent (une ou deux à la fois), puis saisie du compte */
  function defile(stage, groupes, ms, visible, fin) {
    var k = 0, total = 0;
    stage.innerHTML = '<div class="tc-pair" id="tcSlot"></div><div class="tc-muted" id="tcCnt"></div><div class="tc-live" id="tcLive"></div>';
    setQ('attente', null);
    vue(stage, 'center');
    function tick() {
      if (k >= groupes.length) { $('tcSlot').innerHTML = '<span class="tc-muted">Fin des cartes</span>'; $('tcLive').textContent = ''; fin(total); return; }
      var g = groupes[k];
      g.forEach(function (c) { total += hilo(c); });
      $('tcSlot').innerHTML = g.map(function (c) { return carteHTML(c, 'big in'); }).join('');
      $('tcCnt').textContent = (g.length > 1 ? 'Paire ' : 'Carte ') + (k + 1) + ' sur ' + groupes.length;
      $('tcLive').innerHTML = visible ? 'Compte : ' + signe(total) + (g.length > 1 ? ' <span class="tc-muted">(cette paire : ' + signe(g.reduce(function (a, c) { return a + hilo(c); }, 0)) + ')</span>' : '') : '';
      k++;
      later(tick, ms);
    }
    tick();
  }
  function correction(groupes) {
    var t = 0;
    return '<div class="tc-seq">' + groupes.map(function (g) {
      return g.map(function (c) { var v = hilo(c); t += v; return '<span>' + carteHTML(c) + valHTML(v) + '<small class="tc-muted">' + signe(t) + '</small></span>'; }).join('');
    }).join('') + '</div>';
  }

  /* ---------- les 8 étapes ---------- */
  var ETAPES = [];

  // 1. À quoi sert le compte
  ETAPES[0] = function (b) {
    var av = function (vc) { return C.avantageEstime ? C.avantageEstime(vc) : -0.005 + 0.005 * vc; };
    var lignes = '';
    for (var v = 0; v <= 5; v++) {
      var a = av(v) * 100;
      lignes += '<tr><td>' + (v ? '+' + v : '0') + '</td><td class="' + (a > 0 ? 'tc-pos' : a < 0 ? 'tc-neg' : '') + '">' + (a > 0 ? '+' : a < 0 ? '−' : '') + fr(Math.abs(a)) + ' %</td><td>' +
        (a < 0 ? 'Luigi a l\'avantage' : a === 0 ? 'Égalité' : 'Tu as l\'avantage') + '</td></tr>';
    }
    var pA = 80 * 5 * 0.005, gA = 20 * 5 * 0.015, gB = 20 * 30 * 0.015;
    b.innerHTML = '<h2>À quoi sert le compte</h2>' +
      '<p>Sur une main normale, Luigi gagne en moyenne environ <b>0,5 %</b> de ce que tu mises. Sur 1 000 € misés, il garde environ 5 €.</p>' +
      '<p>Mais le sabot change au fil des cartes. Quand il reste beaucoup de <b>10 et d\'As</b>, c\'est <b>toi</b> qui as l\'avantage : tu reçois plus de blackjacks (payés 3 contre 2), et Luigi saute plus souvent car il doit tirer jusqu\'à 17.</p>' +
      '<p>Le compte te dit quand ça arrive. Chaque point de <b>vrai compte</b> (tu le calculeras à l\'étape 5) vaut environ <b>+0,5 %</b> pour toi.</p>' +
      '<div class="tc-box"><table class="tc-t"><thead><tr><th>Vrai compte</th><th>Ton avantage</th><th></th></tr></thead><tbody>' + lignes + '</tbody></table></div>' +
      '<p><b>Le gain vient uniquement de l\'écart de mises.</b> Tu mises peu quand le sabot est mauvais, beaucoup quand il est bon. Tu ne gagnes pas plus de mains : tu gagnes plus d\'argent sur les bonnes.</p>' +
      '<div class="tc-box tc-ex"><b>Exemple sur 100 manches</b> : 80 à vrai compte 0 (−0,5 %), 20 à vrai compte +4 (+1,5 %).<br>' +
      'Toujours 5 € : 80 × 5 € × 0,5 % = ' + eur(pA) + ' perdus, 20 × 5 € × 1,5 % = ' + eur(gA) + ' gagnés. Bilan : <b class="tc-neg">' + signe(gA - pA) + ' €</b>.<br>' +
      '5 € au compte 0, 30 € à +4 : ' + eur(pA) + ' perdus, 20 × 30 € × 1,5 % = ' + eur(gB) + ' gagnés. Bilan : <b class="tc-pos">' + signe(gB - pA) + ' €</b>.</div>';
    var x = exo(b, 'Exercice : trois questions');
    mcq(x, [
      { q: 'Sans compter, sur 1 000 € misés, combien Luigi garde-t-il en moyenne ?', ok: '5',
        opts: [{ t: 'Rien, le jeu est équitable', v: '0', pourquoi: 'La maison a un petit avantage, environ 0,5 %.' }, { t: 'Environ 5 €', v: '5' }, { t: 'Environ 50 €', v: '50', pourquoi: '50 € ferait 5 %, c\'est dix fois trop. C\'est environ 0,5 %.' }],
        why: '0,5 % de 1 000 € = 5 €.' },
      { q: 'Le vrai compte est de +3. Qui a l\'avantage ?', ok: 'toi',
        opts: [{ t: 'Luigi, comme toujours', v: 'luigi', pourquoi: 'Chaque point vaut environ +0,5 % : à +3, −0,5 % + 1,5 %, le signe change.' }, { t: 'Toi, d\'environ +1 %', v: 'toi' }, { t: 'Personne, le compte ne change rien', v: 'rien', pourquoi: 'Le compte change l\'avantage d\'environ 0,5 % par point.' }],
        why: '−0,5 % + 3 × 0,5 % = +1 %.' },
      { q: 'D\'où vient le gain d\'un compteur ?', ok: 'ecart',
        opts: [{ t: 'Il gagne beaucoup plus de mains', v: 'mains', pourquoi: 'Il gagne à peu près autant de mains que les autres.' }, { t: 'Il mise gros seulement quand le sabot est bon', v: 'ecart' }, { t: 'Il devine la prochaine carte', v: 'devine', pourquoi: 'Personne ne devine une carte : on sait juste si le reste du sabot est riche en grosses cartes.' }],
        why: 'C\'est l\'écart entre petites et grosses mises qui rapporte.' }
    ], reussir);
  };

  // 2. Valeur des cartes
  ETAPES[1] = function (b) {
    var ex = function (rs) { return rs.map(function (r) { return carteHTML(carte(r)); }).join(''); };
    b.innerHTML = '<h2>La valeur des cartes</h2>' +
      '<p>On utilise le système le plus simple, le <b>Hi-Lo</b>. Chaque carte qui sort vaut +1, 0 ou −1. Tu n\'additionnes que ces petites valeurs, jamais les points des cartes.</p>' +
      '<div class="tc-box"><div class="tc-row">' + valHTML(1) + ' <b>2, 3, 4, 5, 6</b> : les petites.</div><div class="tc-row">' + ex(['2', '3', '4', '5', '6']) + '</div>' +
      '<p class="tc-muted">Quand une petite sort, il en reste moins : le sabot devient plus riche en grosses. Bon pour toi, donc +1.</p></div>' +
      '<div class="tc-box"><div class="tc-row">' + valHTML(0) + ' <b>7, 8, 9</b> : neutres, tu les ignores.</div><div class="tc-row">' + ex(['7', '8', '9']) + '</div></div>' +
      '<div class="tc-box"><div class="tc-row">' + valHTML(-1) + ' <b>10, V, D, R, As</b> : les grosses.</div><div class="tc-row">' + ex(['10', 'J', 'Q', 'K', 'A']) + '</div>' +
      '<p class="tc-muted">Quand une grosse sort, le sabot s\'appauvrit : −1. V = Valet, D = Dame, R = Roi.</p></div>';
    var x = exo(b, 'Exercice : 10 bonnes réponses d\'affilée');
    var serie = 0, BUT = 10, c = null, bloque = false;
    var st = div(x, 'tc-stage'), fb = div(x, 'tc-fb'), prog = div(x, 'tc-muted');
    var o = div(x, 'tc-opts');
    [[1, '+1'], [0, '0'], [-1, '−1']].forEach(function (p) {
      var bt = document.createElement('button'); bt.className = 'tc-b tc-opt'; bt.dataset.v = String(p[0]); bt.textContent = p[1]; o.appendChild(bt);
      bt.onclick = function () { if (!bloque) rep(p[0]); };
    });
    function nouvelle() {
      var prev = c; do { c = carteAuHasard(); } while (prev && prev.r === c.r);
      st.innerHTML = carteHTML(c, 'big in') + '<div class="tc-muted">Combien vaut cette carte ?</div>';
      setQ('valeur', hilo(c));
      prog.textContent = 'Série : ' + serie + ' sur ' + BUT;
    }
    function rep(v) {
      var bon = hilo(c);
      if (v === bon) { serie++; fb.className = 'tc-fb ok'; fb.innerHTML = 'Juste : ' + (LAB[c.r] || c.r) + ' vaut ' + signe(bon) + '.'; }
      else { serie = 0; fb.className = 'tc-fb ko'; fb.innerHTML = 'Non : ' + (LAB[c.r] || c.r) + ' vaut <b>' + signe(bon) + '</b>' + (bon > 0 ? ' (petite carte, 2 à 6).' : bon < 0 ? ' (grosse carte, 10 à As).' : ' (7, 8 et 9 sont neutres).') + ' La série repart de zéro.'; }
      if (serie >= BUT) { prog.textContent = 'Série : ' + serie + ' sur ' + BUT; o.querySelectorAll('button').forEach(function (z) { z.disabled = true; }); Q = null; reussir(); return; }
      nouvelle();
    }
    nouvelle();
  };

  // 3. Additionner
  ETAPES[2] = function (b) {
    var exemple = [carte('5'), carte('K'), carte('2'), carte('8'), carte('A'), carte('3'), carte('4')];
    b.innerHTML = '<h2>Additionner</h2>' +
      '<p>Le <b>compte courant</b> part de 0 quand Luigi mélange. À chaque carte qui sort, tu ajoutes sa valeur. Tu ne retiens qu\'un seul nombre.</p>' +
      '<div class="tc-box tc-ex"><b>Exemple</b> : sous chaque carte, sa valeur, puis le compte après elle.' + correction(exemple.map(function (c) { return [c]; })) +
      '<p class="tc-muted" style="margin-top:8px">5 donne +1, le Roi ramène à 0, le 2 remonte à +1, le 8 ne change rien, l\'As redescend à 0, puis 3 et 4 : +2.</p></div>' +
      '<p>D\'abord une série avec le compte affiché, pour prendre le rythme. Ensuite le compte est caché : tu tapes ton total à la fin.</p>';
    var x = exo(b, 'Exercice : 2 comptes justes d\'affilée, compte caché');
    var tour = 0, justes = 0;
    var info = div(x, 'tc-muted'), st = div(x, 'tc-stage'), zone = div(x), fb = div(x, 'tc-fb');
    function pret() {
      var vis = tour === 0;
      info.textContent = vis ? 'Série d\'essai : le compte est affiché.' : 'Compte caché · réussites d\'affilée : ' + justes + ' sur 2';
      st.innerHTML = '<span class="tc-muted">' + (vis ? '8 cartes vont passer, une par une.' : (8 + 2 * Math.min(tour, 2)) + ' cartes vont passer. Compte dans ta tête.') + '</span>';
      zone.innerHTML = '<button class="tc-b gold" id="tcGo">' + (tour === 0 ? 'Lancer les cartes' : 'Lancer la série suivante') + '</button>';
      setQ('go', null);
      $('tcGo').onclick = lancer;
    }
    function lancer() {
      var vis = tour === 0, n = vis ? 8 : 8 + 2 * Math.min(tour, 2), g = [];
      for (var i = 0; i < n; i++) g.push([carteAuHasard()]);
      zone.innerHTML = ''; fb.textContent = '';
      defile(st, g, vis ? 1500 : 1300, vis, function (total) {
        stepper(zone, 'Ton compte', function (v) {
          zone.innerHTML = '';
          var ok = v === total;
          fb.className = 'tc-fb ' + (ok ? 'ok' : 'ko');
          fb.innerHTML = (ok ? 'Exact : ' + signe(total) + '.' : 'Le compte était <b>' + signe(total) + '</b>, tu as dit ' + signe(v) + '. Regarde où ça a dérapé :') + correction(g);
          if (!vis) justes = ok ? justes + 1 : 0;
          tour++;
          if (justes >= 2) { info.textContent = 'Compte caché · réussites d\'affilée : 2 sur 2'; st.innerHTML = ''; Q = null; reussir(); return; }
          pret();
        });
        setQ('compte', total);
        $('tcIn').focus({ preventScroll: true });
      });
    }
    pret();
  };

  // 4. Paires qui s'annulent
  ETAPES[3] = function (b) {
    var P1 = [[carte('5'), carte('K')], [carte('3'), carte('4')], [carte('Q'), carte('A')], [carte('8'), carte('6')]];
    b.innerHTML = '<h2>Les paires qui s\'annulent</h2>' +
      '<p>À table, les cartes arrivent souvent par deux. Astuce : une petite (+1) et une grosse (−1) <b>s\'annulent</b>. Tu ne touches pas à ton compte, tu passes à la suite.</p>' +
      '<div class="tc-box tc-ex"><b>Exemples</b>' +
      P1.map(function (p) { var s = hilo(p[0]) + hilo(p[1]); return '<div class="tc-row">' + carteHTML(p[0]) + carteHTML(p[1]) + ' <span>= <b>' + signe(s) + '</b> ' + (s === 0 ? '<span class="tc-muted">(elles s\'annulent)</span>' : '') + '</span></div>'; }).join('') +
      '</div><p>Tu regardes la paire d\'un coup et tu ajoutes un seul nombre : −2, −1, 0, +1 ou +2. Les cartes vont de plus en plus vite.</p>';
    var x = exo(b, 'Exercice : 3 niveaux de vitesse');
    var NIV = [{ ms: 2200, n: 6, nom: 'Lent' }, { ms: 1500, n: 7, nom: 'Moyen' }, { ms: 1000, n: 8, nom: 'Rapide' }], niv = 0;
    var pills = div(x, 'tc-row'), st = div(x, 'tc-stage'), zone = div(x), fb = div(x, 'tc-fb');
    function rendPills() { pills.innerHTML = NIV.map(function (n, i) { return '<span class="tc-pill' + (i < niv ? ' done' : i === niv ? ' on' : '') + '">' + n.nom + '</span>'; }).join(''); }
    function pret() {
      rendPills();
      st.innerHTML = '<span class="tc-muted">Niveau ' + NIV[niv].nom.toLowerCase() + ' : ' + NIV[niv].n + ' paires, compte caché.</span>';
      zone.innerHTML = '<button class="tc-b gold" id="tcGo">Lancer les paires</button>'; setQ('go', null);
      $('tcGo').onclick = lancer;
    }
    function lancer() {
      var g = []; for (var i = 0; i < NIV[niv].n; i++) g.push([carteAuHasard(), carteAuHasard()]);
      zone.innerHTML = ''; fb.textContent = '';
      defile(st, g, NIV[niv].ms, false, function (total) {
        stepper(zone, 'Ton compte', function (v) {
          zone.innerHTML = '';
          var ok = v === total;
          fb.className = 'tc-fb ' + (ok ? 'ok' : 'ko');
          fb.innerHTML = (ok ? 'Exact : ' + signe(total) + '.' : 'Le compte était <b>' + signe(total) + '</b>, tu as dit ' + signe(v) + '. On refait ce niveau.') + correction(g);
          if (ok) niv++;
          if (niv >= NIV.length) { rendPills(); st.innerHTML = ''; Q = null; reussir(); return; }
          pret();
        });
        setQ('compte', total);
        $('tcIn').focus({ preventScroll: true });
      });
    }
    pret();
  };

  // 5. Compte courant et vrai compte
  ETAPES[4] = function (b) {
    var exs = [[6, 3], [6, 1.5], [-5, 2], [3, 4], [9, 2.5]];
    b.innerHTML = '<h2>Compte courant et vrai compte</h2>' +
      '<p>Un compte courant de +6 ne veut pas dire la même chose avec 4 paquets ou 1 seul paquet devant toi. Dans 1 paquet, 6 grosses cartes en trop, c\'est énorme ; dans 4 paquets, c\'est dilué.</p>' +
      '<p>D\'où le <b>vrai compte</b> : <b>compte courant ÷ paquets restants</b>. Un paquet, c\'est 52 cartes. Chez Luigi, le chiffre « Sabot » en haut de l\'écran donne les cartes restantes : 104 cartes, c\'est 2 paquets.</p>' +
      '<p>On garde la partie entière, sans arrondir au-dessus : +2,8 devient +2, et −1,5 devient −1. C\'est la règle utilisée par les tableaux de déviations.</p>' +
      '<div class="tc-box tc-ex"><table class="tc-t"><thead><tr><th>Compte courant</th><th>Paquets restants</th><th>Calcul</th><th>Vrai compte</th></tr></thead><tbody>' +
      exs.map(function (e) { var q = e[0] / e[1]; return '<tr><td>' + signe(e[0]) + '</td><td>' + fr(e[1]) + '</td><td>' + signe(e[0]) + ' ÷ ' + fr(e[1]) + ' = ' + signe(q) + '</td><td><b>' + signe(C.tronque(q)) + '</b></td></tr>'; }).join('') +
      '</tbody></table></div>';
    var x = exo(b, 'Exercice : 4 bonnes réponses d\'affilée');
    var serie = 0, BUT = 4, q = null;
    var box = div(x, 'tc-box'), zone = div(x), fb = div(x, 'tc-fb'), prog = div(x, 'tc-muted');
    function nouvelle() {
      var prev = q;
      do {
        var rc = pick([-8, -6, -5, -4, -3, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12]);
        var parCartes = Math.random() < 0.4;
        var cartes = parCartes ? pick([52, 78, 104, 130, 156, 182, 208]) : Math.round(pick([1, 1.5, 2, 2.5, 3, 3.5, 4]) * 52);
        q = { rc: rc, cartes: cartes, parCartes: parCartes, vc: C.tronque(rc / C.paquetsRestants(cartes)) };
      } while (prev && prev.rc === q.rc && prev.cartes === q.cartes);
      box.innerHTML = '<p style="margin:0">Compte courant <b>' + signe(q.rc) + '</b>. ' + (q.parCartes ? 'Il reste <b>' + q.cartes + ' cartes</b> dans le sabot.' : 'Il reste <b>' + fr(q.cartes / 52) + ' paquets</b>.') + '</p><p class="tc-muted" style="margin:4px 0 0">Quel est le vrai compte ?</p>';
      zone.innerHTML = '';
      stepper(zone, 'Vrai compte', rep);
      setQ('vc', q.vc);
      prog.textContent = 'Série : ' + serie + ' sur ' + BUT;
    }
    function rep(v) {
      var p = q.cartes / 52, calc = signe(q.rc) + ' ÷ ' + fr(p) + ' = ' + signe(q.rc / p) + ', partie entière ' + signe(q.vc);
      if (v === q.vc) { serie++; fb.className = 'tc-fb ok'; fb.innerHTML = 'Juste : ' + (q.parCartes ? q.cartes + ' cartes = ' + fr(p) + ' paquets, ' : '') + calc + '.'; }
      else { serie = 0; fb.className = 'tc-fb ko'; fb.innerHTML = 'Non : ' + (q.parCartes ? q.cartes + ' ÷ 52 = ' + fr(p) + ' paquets, puis ' : '') + calc + '. La série repart de zéro.'; }
      if (serie >= BUT) { prog.textContent = 'Série : ' + serie + ' sur ' + BUT; zone.innerHTML = ''; Q = null; reussir(); return; }
      nouvelle();
    }
    nouvelle();
  };

  // 6. Combien miser
  function bankActuelle() { var S = window.__S; return S && S.bank >= 5 ? S.bank : 0; }
  function uniteJeu() { return C.uniteSelonBanque(bankRef()); }
  ETAPES[5] = function (b) {
    var bank = bankActuelle(), u = uniteJeu(), ref = bankRef();
    var avt = function (vc) { return (C.avantageEstime ? C.avantageEstime(vc) : -0.005 + 0.005 * vc) * 100; };
    var lignes = RAMPE.map(function (r, i) { return [i === 0 ? '≤ +' + r.vc : i === RAMPE.length - 1 ? '≥ +' + r.vc : '+' + r.vc, r.vc, r.unites]; }).map(function (l) {
      var a = avt(l[1]);
      return '<tr><td class="nw">' + l[0] + '</td><td class="nw">' + l[2] + ' unité' + (l[2] > 1 ? 's' : '') + '</td><td><b>' + eur(miseEur(l[1])) + '</b></td><td class="' + (a > 0 ? 'tc-pos' : a < 0 ? 'tc-neg' : '') + '">' + (l[1] === 1 ? '0 % ou moins' : '+' + fr(a) + ' %') + '</td></tr>';
    }).join('');
    b.innerHTML = '<h2>Combien miser</h2>' +
      '<p>Tout le gain vient d\'ici. On mise en <b>unités</b> : une unité, c\'est ta mise de base, quand le sabot est neutre ou mauvais.</p>' +
      '<div class="tc-box tc-ex"><p style="margin:0">' + (bank ? 'Ton bankroll : <b>' + eur(bank) + '</b>.' : 'Lance une partie pour que le tableau prenne ton vrai bankroll. En attendant, exemple avec <b>100 €</b>, la banque de départ.') + ' Ton unité chez Luigi : <b>' + eur(u) + '</b>' + ' (1/' + Math.round(ref / u) + ' du bankroll).</p>' +
      '<p class="tc-muted" style="margin:6px 0 0">On vise une unité d\'environ 1/750 du bankroll, arrondie à 5 € près car les mises vont de 5 en 5. ' +
        (ref / 750 < 5 ? 'Ici, 1/750 ferait ' + eur(Math.round(ref / 750 * 100) / 100) + ' : ton unité monte à 5 €, parce que c\'est la mise minimale chez Luigi.' : 'Elle ne descend jamais sous 5 €, la mise minimale chez Luigi.') +
        '</p></div>' +
      '<div class="tc-box"><table class="tc-t"><thead><tr><th>Vrai compte</th><th>Mise</th><th>En euros</th><th>Ton avantage</th></tr></thead><tbody>' + lignes + '</tbody></table></div>' +
      '<p><b>Dès que le compte retombe, tu reviens à 1 unité.</b> La mise suit le vrai compte du moment, pas la manche d\'avant, ni tes gains ou tes pertes.</p>' +
      '<p class="tc-muted">Pourquoi pas plus ? Même à +5, tu perds encore près d\'une manche sur deux. ' + (ref / u >= 200 ? 'Avec 8 unités au maximum, une mauvaise série ne te met pas à sec.' : 'Attention : avec ' + eur(ref) + ', 8 unités font ' + eur(Math.min(8 * u, Math.floor(ref / 5) * 5)) + ', soit ' + Math.round(Math.min(8 * u, ref) / ref * 100) + ' % de ton bankroll. Une mauvaise série à compte élevé peut te mettre à sec : le comptage ne paie vraiment qu\'avec un bankroll de plusieurs centaines d\'unités.') + ' La mise ne dépasse jamais ce qui te reste.</p>';
    var x = exo(b, 'Exercice : 5 bonnes mises d\'affilée');
    var serie = 0, BUT = 5, q = null, k = 0;
    var box = div(x, 'tc-box'), o = div(x, 'tc-opts'), fb = div(x, 'tc-fb'), prog = div(x, 'tc-muted');
    optionsMise().forEach(function (op) {
      var bt = document.createElement('button'); bt.className = 'tc-b tc-opt'; bt.dataset.v = String(op[0]); bt.innerHTML = eur(op[0]) + '<br><small class="tc-muted">' + op[1] + ' u.</small>'; o.appendChild(bt);
      bt.onclick = function () { rep(op[0]); };
    });
    function nouvelle() {
      var type = k % 5 === 3 ? 'retombe' : k % 5 === 4 ? 'rc' : 'vc', prev = q;
      do {
        if (type === 'vc') q = { type: type, vc: pick([-3, -1, 0, 1, 2, 3, 4, 5, 6, 7]) };
        else if (type === 'retombe') { var avant = pick([3, 4, 5, 6]); q = { type: type, avant: avant, vc: pick([-1, 0, 1]) }; }
        else { var paq = pick([1, 1.5, 2, 2.5, 3]), rc = pick([3, 4, 5, 6, 8, 9, 10, 12]); q = { type: type, rc: rc, paq: paq, vc: C.tronque(rc / paq) }; }
      } while (prev && prev.type === q.type && prev.vc === q.vc);
      q.u = unitesPour(q.vc); q.eur = miseEur(q.vc);
      box.innerHTML = '<p style="margin:0">' + (q.type === 'vc' ? 'Vrai compte <b>' + signe(q.vc) + '</b>. Combien mises-tu ?' :
        q.type === 'retombe' ? 'Tu viens de miser ' + eur(miseEur(q.avant)) + ' à vrai compte ' + signe(q.avant) + '. Le vrai compte retombe à <b>' + signe(q.vc) + '</b>. Prochaine mise ?' :
        'Compte courant <b>' + signe(q.rc) + '</b>, il reste <b>' + fr(q.paq) + ' paquets</b>. Combien mises-tu ?') + '</p>';
      setQ('mise', q.eur);
      o.querySelectorAll('button').forEach(function (z) { z.classList.remove('bon', 'faux'); z.disabled = false; });
      prog.textContent = 'Série : ' + serie + ' sur ' + BUT;
      k++;
    }
    function rep(n) {
      var exp = q.type === 'rc' ? signe(q.rc) + ' ÷ ' + fr(q.paq) + ' = ' + signe(q.rc / q.paq) + ', vrai compte ' + signe(q.vc) + ' : ' : 'Vrai compte ' + signe(q.vc) + ' : ';
      exp += q.u + ' unité' + (q.u > 1 ? 's' : '') + ', soit ' + eur(q.eur) + '.';
      if (q.type === 'retombe') exp += ' Le compte est retombé, tu reviens à 1 unité.';
      if (n === q.eur) { serie++; fb.className = 'tc-fb ok'; fb.innerHTML = 'Juste. ' + exp; }
      else { serie = 0; fb.className = 'tc-fb ko'; fb.innerHTML = 'Non. ' + exp + ' La série repart de zéro.'; }
      if (serie >= BUT) { prog.textContent = 'Série : ' + serie + ' sur ' + BUT; o.querySelectorAll('button').forEach(function (z) { z.disabled = true; }); Q = null; reussir(); return; }
      nouvelle();
    }
    nouvelle();
  };

  // 7. Assurance et déviations
  var DEV7 = [
    { id: 'assurance', main: ['10', '8'], up: 'A', pourquoi: 'Luigi montre un As et te propose l\'assurance : tu paies la moitié de ta mise, elle rapporte 2 contre 1 s\'il a blackjack. Sans compter, refuse toujours. À +3 ou plus, il reste assez de 10 pour qu\'elle rapporte : prends-la.' },
    { id: '16v10', main: ['10', '6'], up: '10', pourquoi: 'La plus utile de toutes. Sans compter, tu tires sur 16 contre 10. Dès que le vrai compte est à 0 ou plus, reste : il y a assez de grosses cartes pour que tirer te fasse sauter trop souvent.' },
    { id: '15v10', main: ['10', '5'], up: '10', pourquoi: 'Même idée qu\'avec 16, mais il faut un sabot nettement plus riche : reste à +4 ou plus.' },
    { id: '12v3', main: ['10', '2'], up: '3', pourquoi: 'Avec un sabot riche, Luigi saute plus souvent avec son 3, et tirer sur 12 devient risqué : reste à +2 ou plus.' },
    { id: '12v2', main: ['10', '2'], up: '2', pourquoi: 'Pareil contre un 2, mais il faut +3 ou plus pour rester.' },
    { id: '11vA', main: ['6', '5'], up: 'A', pourquoi: 'Sans compter, tu tires sur 11 contre un As chez Luigi. Dès +1, double : tu as plus de chances de tirer un 10.' },
    { id: '9v2', main: ['5', '4'], up: '2', pourquoi: 'Sans compter, tu tires sur 9 contre 2. Dès +1, double.' },
    { id: '10v10', main: ['6', '4'], up: '10', pourquoi: 'Sans compter, tu tires sur 10 contre 10. À +4 ou plus, double.' },
    { id: '10-10v6', main: ['K', 'Q'], up: '6', pourquoi: 'Sans compter, ne sépare jamais deux 10 : 20 est une très bonne main. À +4 ou plus contre un 6, sépare : Luigi va souvent sauter et chaque 10 a de bonnes chances de refaire 20.' },
    { id: '10-10v5', main: ['J', '10'], up: '5', pourquoi: 'Même chose contre un 5, à partir de +5.' },
    { id: '13v2', main: ['10', '3'], up: '2', pourquoi: 'L\'inverse : sans compter tu restes sur 13 contre 2. Si le sabot est pauvre en grosses cartes (vrai compte −2 ou moins), tire : tu sautes rarement.' },
    { id: '12v4', main: ['10', '2'], up: '4', pourquoi: 'Sans compter tu restes sur 12 contre 4. Dès que le vrai compte passe sous 0, tire.' }
  ];
  function titreDev(d) {
    if (d.id === 'assurance') return 'Assurance';
    var cs = d.main.map(function (r) { return carte(r); });
    return (BJ.isPair(cs) ? '10-10' : BJ.handValue(cs).t) + ' contre ' + upNom(BJ.val(carte(d.up)));
  }
  function devDe(id) { for (var i = 0; i < C.DEVIATIONS.length; i++) if (C.DEVIATIONS[i].id === id) return C.DEVIATIONS[i]; return null; }
  ETAPES[6] = function (b) {
    b.innerHTML = '<h2>Assurance et déviations</h2>' +
      '<p>Le compte change parfois le bon coup. Ces changements s\'appellent des <b>déviations</b> : la stratégie de base dit une chose, mais avec un vrai compte au-delà d\'un certain seuil, un autre coup devient meilleur.</p>' +
      '<p>Le jeu suit la liste classique des « Illustrious 18 ». Inutile de tout retenir d\'un coup : ces quelques-unes, avec l\'assurance, font l\'essentiel du gain. On les voit une par une.</p>';
    var car = div(b, 'tc-box tc-ex'), i = 0;
    function montre() {
      var d = DEV7[i], dv = devDe(d.id), up = carte(d.up), cartes = d.main.map(function (r) { return carte(r); });
      var upV = BJ.val(up), hv = BJ.handValue(cartes);
      var sans, avec;
      if (d.id === 'assurance') { sans = 'refuser l\'assurance'; avec = 'la prendre si vrai compte ≥ +3'; }
      else {
        var r = C.decision(cartes, upV, dv.sens === '>=' ? dv.indice : dv.indice - 1, { canDouble: true, canSplit: true });
        var base = C.decision(cartes, upV, dv.sens === '>=' ? dv.indice - 1 : dv.indice, { canDouble: true, canSplit: true }).compte;
        sans = NOMS[base]; avec = NOMS[r.compte] + ' si vrai compte ' + (dv.sens === '>=' ? '≥ ' : '< ') + signe(dv.indice);
      }
      car.innerHTML = '<div class="tc-muted">Déviation ' + (i + 1) + ' sur ' + DEV7.length + '</div>' +
        '<p style="margin:4px 0"><b>' + titreDev(d) + '</b></p>' +
        '<div class="tc-row"><span class="tc-muted">Luigi</span>' + carteHTML(up) + '<span class="tc-muted" style="margin-left:10px">Toi</span>' + cartes.map(function (c) { return carteHTML(c); }).join('') + '</div>' +
        '<p style="margin:6px 0">Sans compter : <b>' + sans + '</b>. En comptant : <b>' + avec + '</b>.</p>' +
        '<p class="tc-muted" style="margin:0 0 8px">' + d.pourquoi + '</p>' +
        '<div class="tc-row"><button class="tc-b" id="tcDevPrev"' + (i === 0 ? ' disabled' : '') + '>Précédente</button><button class="tc-b" id="tcDevNext"' + (i === DEV7.length - 1 ? ' disabled' : '') + '>Déviation suivante</button></div>';
      $('tcDevPrev').onclick = function () { i--; montre(); };
      $('tcDevNext').onclick = function () { i++; montre(); };
    }
    montre();
    var x = exo(b, 'Exercice : 5 bonnes décisions d\'affilée');
    var serie = 0, BUT = 5, q = null, k = 0;
    var box = div(x, 'tc-box'), o = div(x, 'tc-opts'), fb = div(x, 'tc-fb'), prog = div(x, 'tc-muted');
    function nouvelle() {
      var prev = q, d, dv;
      do { d = pick(DEV7); } while (prev && prev.d === d);
      dv = devDe(d.id);
      // une fois sur deux le seuil est atteint, sinon on reste juste en dessous
      var declenche = k % 2 === 0 ? Math.random() < 0.7 : Math.random() < 0.4;
      var vc = dv.sens === '>=' ? (declenche ? dv.indice + rnd(2) : dv.indice - 1 - rnd(2)) : (declenche ? dv.indice - 1 - rnd(2) : dv.indice + rnd(2));
      var up = carte(d.up), cartes = d.main.map(function (r) { return carte(r); }), upV = BJ.val(up);
      q = { d: d, vc: vc, up: up, cartes: cartes, upV: upV };
      if (d.id === 'assurance') { q.att = C.assurance(vc).prendre ? 'I' : 'N'; q.choix = ['I', 'N']; }
      else { q.res = C.decision(cartes, upV, vc, { canDouble: true, canSplit: true }); q.att = q.res.compte; q.choix = BJ.isPair(cartes) ? ['H', 'S', 'D', 'P'] : ['H', 'S', 'D']; }
      box.innerHTML = '<div class="tc-row"><span class="tc-muted">Luigi</span>' + carteHTML(up) + '<span class="tc-muted" style="margin-left:10px">Toi</span>' + cartes.map(function (c) { return carteHTML(c); }).join('') + '</div>' +
        '<p style="margin:6px 0 0">Vrai compte <b>' + signe(vc) + '</b>. ' + (d.id === 'assurance' ? 'Luigi propose l\'assurance. Tu la prends ?' : 'Que fais-tu ?') + '</p>';
      o.innerHTML = '';
      q.choix.forEach(function (a) {
        var bt = document.createElement('button'); bt.className = 'tc-b tc-opt'; bt.dataset.v = a;
        bt.textContent = a === 'I' ? 'Prendre l\'assurance' : a === 'N' ? 'Refuser' : BOUT[a]; o.appendChild(bt);
        bt.onclick = function () { rep(a); };
      });
      setQ('coup', q.att);
      prog.textContent = 'Série : ' + serie + ' sur ' + BUT;
      k++;
    }
    function rep(a) {
      var dv = devDe(q.d.id), exp;
      if (q.d.id === 'assurance') exp = 'Vrai compte ' + signe(q.vc) + (q.att === 'I' ? ' : au moins +3, prends l\'assurance.' : ' : sous +3, refuse l\'assurance.');
      else exp = titreDev(q.d) + ' : ' + NOMS[dv.action] + ' si vrai compte ' + (dv.sens === '>=' ? '≥ ' : '< ') + signe(dv.indice) + '. Ici, vrai compte ' + signe(q.vc) + ' : ' + NOMS[q.att] + (q.res.deviation ? ' (déviation).' : ' (stratégie de base).');
      if (a === q.att) { serie++; fb.className = 'tc-fb ok'; fb.innerHTML = 'Juste. ' + exp; }
      else { serie = 0; fb.className = 'tc-fb ko'; fb.innerHTML = 'Non. ' + exp + ' La série repart de zéro.'; }
      if (serie >= BUT) { prog.textContent = 'Série : ' + serie + ' sur ' + BUT; o.innerHTML = ''; Q = null; reussir(); return; }
      nouvelle();
    }
    nouvelle();
  };

  // 8. Une vraie manche (fictive : ta banque n'est pas touchée)
  var NIVEAUX = [
    { nom: 'Guidé', txt: 'Le compte courant et le vrai compte sont affichés. Tu choisis la mise et les coups.' },
    { nom: 'Semi', txt: 'Le compte courant reste affiché, mais pas le vrai compte : à toi de diviser par les paquets restants.' },
    { nom: 'Seul', txt: 'Plus rien n\'est affiché. À la fin de chaque manche, tu tapes ton compte courant.' }
  ];
  var MANCHES = 3, ERR_MAX = 1, PAQUETS = 4, PEN = 0.5;
  var M = null;
  ETAPES[7] = function (b) {
    b.innerHTML = '<h2>Une vraie manche</h2>' +
      '<p>Tu joues maintenant des manches complètes contre Luigi, avec un vrai sabot de 4 paquets mélangé. Le jeu est <b>fictif</b> : ta banque n\'est pas touchée.</p>' +
      '<p>Trois niveaux, de plus en plus seul. Chaque niveau fait ' + MANCHES + ' manches ; tu le réussis avec au plus ' + ERR_MAX + ' erreur (mise, coup, assurance ou compte).</p>';
    var x = exo(b, 'Exercice : réussir le niveau Seul');
    M = { x: x, niv: Math.min(P.niv8 || 0, 2) };
    M.tabs = div(x, 'tc-row'); M.zone = div(x);
    tabs8(); intro8();
  };
  function tabs8() {
    M.tabs.innerHTML = NIVEAUX.map(function (n, i) {
      var fait = (P.niv8 || 0) > i || (i === 2 && P.ok[7]);
      return '<button class="tc-b' + (i === M.niv ? ' sel' : '') + (fait ? ' bon' : '') + '" data-n="' + i + '"' + (i > (P.niv8 || 0) ? ' disabled' : '') + '>' + n.nom + (fait ? ' ✓' : '') + '</button>';
    }).join('');
    M.tabs.querySelectorAll('button').forEach(function (bt) { bt.onclick = function () { clearT(); M.niv = +bt.dataset.n; tabs8(); intro8(); }; });
  }
  function intro8() {
    M.zone.innerHTML = '<p><b>Niveau ' + NIVEAUX[M.niv].nom + '</b> : ' + NIVEAUX[M.niv].txt + '</p><button class="tc-b gold" id="tcGo">Commencer le niveau</button>';
    setQ('go', null);
    $('tcGo').onclick = debutNiveau;
  }
  function debutNiveau() {
    // sabot réel mélangé ; des cartes sont déjà sorties avant toi, pour partir d'un compte parlant
    var s, rc, sorties, essais = 0, positif = Math.random() < 0.75;
    do {
      s = sabotNeuf(PAQUETS); sorties = 30 + rnd(50); rc = 0;
      for (var i = 0; i < sorties; i++) rc += hilo(s.pop());
      essais++;
    } while (essais < 80 && !(positif ? rc >= 5 : rc <= -4));
    M.shoe = s; M.rc = rc; M.manche = 0; M.err = 0; M.depart = { sorties: sorties, rc: rc }; M.net = 0;
    M.zone.innerHTML = '';
    M.hudEl = div(M.zone, 'tc-hud');
    M.tableEl = div(M.zone, 'tc-table');
    M.prompt = div(M.zone);
    M.fb = div(M.zone, 'tc-fb');
    M.msg = '<b>' + sorties + ' cartes</b> sont déjà sorties depuis le mélange : le compte courant est de <b>' + signe(rc) + '</b>. Continue à partir de là.';
    nouvelleManche();
  }
  function tc8() { return C.tronque(M.rc / C.paquetsRestants(M.shoe.length)); }
  function tire(visible) { var c = M.shoe.pop(); if (visible !== false) M.rc += hilo(c); return c; }
  function hud8() {
    var paq = M.shoe.length / 52, h = '<span>Niveau <b>' + NIVEAUX[M.niv].nom + '</b></span><span>Manche <b>' + Math.min(M.manche, MANCHES) + '</b> sur ' + MANCHES + '</span>' +
      '<span>Erreurs <b>' + M.err + '</b></span><span>Sabot <b>' + M.shoe.length + '</b> cartes</span>';
    if (M.niv <= 1) h += '<span>Compte courant <b>' + signe(M.rc) + '</b></span>';
    if (M.niv === 0) h += '<span>Paquets restants <b>' + fr(Math.round(paq * 10) / 10) + '</b></span><span>Vrai compte <b>' + signe(tc8()) + '</b></span>';
    M.hudEl.innerHTML = h;
  }
  function table8() {
    var m = M.m, h = '<small>Luigi</small><div class="tc-hand">';
    if (m && m.dealer.length) {
      h += m.dealer.map(function (c, i) { return i === 1 && !m.revele ? dosHTML() : carteHTML(c); }).join('');
      if (m.revele) h += '<em>' + BJ.handValue(m.dealer).t + '</em>';
    }
    h += '</div><small>Toi' + (m && m.mise ? ' · mise ' + eur(m.mise) : '') + '</small><div>';
    if (m) m.mains.forEach(function (mn, i) {
      var hv = BJ.handValue(mn.cartes);
      h += '<span class="tc-hand' + (i === m.active && m.phase === 'coup' ? ' act' : '') + '">' + mn.cartes.map(function (c) { return carteHTML(c); }).join('') +
        '<em>' + (hv.t > 21 ? 'sauté' : (hv.soft && hv.t < 21 ? 'souple ' : '') + hv.t) + (mn.double ? ' · doublé' : '') + '</em></span>';
    });
    h += '</div>';
    M.tableEl.innerHTML = h;
  }
  function erreur(txt) { M.err++; M.fb.className = 'tc-fb ko'; M.fb.innerHTML = txt; }
  function bien(txt) { M.fb.className = 'tc-fb ok'; M.fb.innerHTML = txt; }
  function boutons(list, onClick) {
    var o = div(M.prompt, 'tc-opts');
    later(function () { vue(M.tableEl, 'start'); vue(o); }, 0);
    list.forEach(function (it) {
      var bt = document.createElement('button'); bt.className = 'tc-b tc-opt'; bt.dataset.v = String(it[0]); bt.innerHTML = it[1]; o.appendChild(bt);
      bt.onclick = function () { onClick(it[0]); };
    });
  }
  function nouvelleManche() {
    M.manche++;
    M.u = uniteJeu();
    var info = M.msg || '';
    M.msg = '';
    if (M.shoe.length < PAQUETS * 52 * (1 - PEN)) {
      M.shoe = sabotNeuf(PAQUETS); M.rc = 0;
      info = 'Luigi a mélangé le sabot : le compte repart de <b>0</b>.';
    }
    M.fb.className = 'tc-fb'; M.fb.innerHTML = '';
    M.m = { phase: 'mise', dealer: [], mains: [], active: 0, revele: false, mise: 0, ins: 0 };
    hud8(); table8();
    var vc = tc8(), att = miseEur(vc), attU = unitesPour(vc);
    M.prompt.innerHTML = (info ? '<p>' + info + '</p>' : '') + '<p><b>Ta mise ?</b> ' + (M.niv === 0 ? '<span class="tc-muted">Vrai compte ' + signe(vc) + ' : regarde le tableau de l\'étape 6.</span>' : '') + '</p>';
    boutons(optionsMise().map(function (op) { return [op[0], eur(op[0]) + '<br><small class="tc-muted">' + op[1] + ' u.</small>']; }), function (n) {
      var exp = 'Vrai compte ' + signe(vc) + ' : ' + attU + ' unité' + (attU > 1 ? 's' : '') + ' (' + eur(att) + ').';
      if (n === att) bien('Bonne mise. ' + exp); else erreur('Mise : ' + exp + ' Tu as misé ' + eur(n) + '.');
      M.m.mise = n; distribuer();
    });
    setQ('mise', att);
    if (M.niv === 0) {
      var t = '<div class="tc-muted">≤ +1 : 1 u · +2 : 2 u · +3 : 4 u · +4 : 6 u · ≥ +5 : 8 u</div>';
      M.prompt.insertAdjacentHTML('beforeend', t);
    }
  }
  function distribuer() {
    var m = M.m;
    var p1 = tire(), d1 = tire(), p2 = tire(), d2 = tire(false);
    m.mains = [{ cartes: [p1, p2], mise: m.mise, fini: false }];
    m.dealer = [d1, d2];
    m.phase = 'deal';
    hud8(); table8();
    if (BJ.val(d1) === 11) assurance8(); else apresAssurance();
  }
  function assurance8() {
    var vc = tc8(), att = C.assurance(vc).prendre ? 1 : 0;
    M.prompt.innerHTML = '<p><b>Luigi montre un As : assurance ?</b></p>';
    boutons([[1, 'Prendre l\'assurance'], [0, 'Refuser']], function (v) {
      var exp = 'Vrai compte ' + signe(vc) + (att ? ' : au moins +3, il fallait la prendre.' : ' : sous +3, il fallait refuser.');
      if (v === att) bien('Assurance : bon choix. ' + exp); else erreur('Assurance : ' + exp);
      M.m.ins = v ? M.m.mise / 2 : 0;
      apresAssurance();
    });
    setQ('assurance', att);
  }
  function apresAssurance() {
    var m = M.m, dBJ = BJ.isBJ(m.dealer), pBJ = BJ.isBJ(m.mains[0].cartes), upV = BJ.val(m.dealer[0]);
    if ((upV >= 10 && dBJ) || pBJ) { revele(); m.mains[0].fini = true; return finManche(); }
    m.phase = 'coup'; m.active = 0;
    demandeCoup();
  }
  function revele() { var m = M.m; if (!m.revele) { m.revele = true; M.rc += hilo(m.dealer[1]); } }
  function demandeCoup() {
    var m = M.m;
    while (m.active < m.mains.length && m.mains[m.active].fini) m.active++;
    if (m.active >= m.mains.length) return jeuLuigi();
    var mn = m.mains[m.active], hv = BJ.handValue(mn.cartes);
    if (hv.t >= 21) { mn.fini = true; return demandeCoup(); }
    hud8(); table8();
    var upV = BJ.val(m.dealer[0]), cd = mn.cartes.length === 2, cs = BJ.isPair(mn.cartes) && m.mains.length < 4;
    var vc = tc8(), d = C.decision(mn.cartes, upV, vc, { canDouble: cd, canSplit: cs });
    M.prompt.innerHTML = '<p><b>' + (m.mains.length > 1 ? 'Main ' + (m.active + 1) + ' : ' : '') + 'que fais-tu ?</b> <span class="tc-muted">' + BJ.describeHand(mn.cartes) + ' contre ' + upNom(upV) + '</span></p>';
    var acts = ['H', 'S']; if (cd) acts.push('D'); if (cs) acts.push('P');
    boutons(acts.map(function (a) { return [a, BOUT[a]]; }), function (a) {
      var pourquoi = d.deviation ? ' (' + d.deviation.libelle + ', vrai compte ' + signe(vc) + ')' : d.pertinente ? ' (sous le seuil : ' + d.pertinente.libelle + ', vrai compte ' + signe(vc) + ')' : ' (stratégie de base)';
      if (a === d.compte) bien('Bon coup : ' + NOMS[a] + (d.deviation ? pourquoi : '') + '.');
      else erreur('Coup : il fallait ' + NOMS[d.compte] + pourquoi + '. Tu as choisi ' + NOMS[a] + '.');
      joue(a);
    });
    setQ('coup', d.compte);
  }
  function joue(a) {
    var m = M.m, mn = m.mains[m.active];
    if (a === 'S') mn.fini = true;
    else if (a === 'H') { mn.cartes.push(tire()); if (BJ.handValue(mn.cartes).t >= 21) mn.fini = true; }
    else if (a === 'D') { mn.mise *= 2; mn.double = true; mn.cartes.push(tire()); mn.fini = true; }
    else if (a === 'P') {
      var as = mn.cartes[0].r === 'A', n2 = { cartes: [mn.cartes.pop()], mise: mn.mise, fini: false };
      mn.cartes.push(tire()); n2.cartes.push(tire());
      if (as) { mn.fini = true; n2.fini = true; }
      m.mains.splice(m.active + 1, 0, n2);
    }
    demandeCoup();
  }
  function jeuLuigi() {
    var m = M.m;
    revele();
    var vivantes = m.mains.some(function (mn) { return BJ.handValue(mn.cartes).t <= 21; });
    if (vivantes) while (BJ.handValue(m.dealer).t < 17) m.dealer.push(tire());
    finManche();
  }
  function finManche() {
    var m = M.m, d = BJ.handValue(m.dealer), dBJ = BJ.isBJ(m.dealer), net = 0, res = [];
    m.phase = 'fin';
    if (m.ins) net += dBJ ? m.ins * 2 : -m.ins;
    m.mains.forEach(function (mn) {
      var p = BJ.handValue(mn.cartes), pBJ = m.mains.length === 1 && BJ.isBJ(mn.cartes), g;
      if (pBJ && !dBJ) { g = mn.mise * 1.5; res.push('blackjack'); }
      else if (dBJ) { g = pBJ ? 0 : -mn.mise; res.push(pBJ ? 'égalité' : 'blackjack de Luigi'); }
      else if (p.t > 21) { g = -mn.mise; res.push('sauté'); }
      else if (d.t > 21) { g = mn.mise; res.push('Luigi saute'); }
      else if (p.t > d.t) { g = mn.mise; res.push('gagné'); }
      else if (p.t < d.t) { g = -mn.mise; res.push('perdu'); }
      else { g = 0; res.push('égalité'); }
      net += g;
    });
    M.net += net;
    hud8(); table8();
    var txt = '<p><b>' + res.join(', ') + '</b> : ' + (net > 0 ? '+' : net < 0 ? '−' : '') + eur(Math.abs(net)) + ' <span class="tc-muted">(fictif)</span></p>';
    if (M.niv === 2) {
      M.prompt.innerHTML = txt + '<p>Toutes les cartes de la manche sont visibles. <b>Quel est ton compte courant ?</b></p>';
      stepper(M.prompt, 'Compte courant', function (v) {
        var fbPrev = M.fb.innerHTML;
        if (v === M.rc) bien((fbPrev && M.fb.className.indexOf('ko') < 0 ? '' : '') + 'Compte exact : ' + signe(M.rc) + '.');
        else erreur('Compte : c\'était ' + signe(M.rc) + ', tu as dit ' + signe(v) + '. Repars de ' + signe(M.rc) + '.');
        bilan('');
      });
      setQ('compte', M.rc);
    } else bilan(txt);
  }
  function bilan(txt) {
    hud8();
    var fini = M.manche >= MANCHES, trop = M.err > ERR_MAX;
    M.prompt.innerHTML = txt;
    if (trop) {
      M.prompt.insertAdjacentHTML('beforeend', '<p class="tc-fb ko">' + M.err + ' erreurs sur ce niveau : il en faut ' + ERR_MAX + ' au plus. On recommence avec un nouveau sabot.</p><button class="tc-b gold" id="tcGo">Recommencer le niveau</button>');
      setQ('go', null); $('tcGo').onclick = debutNiveau; return;
    }
    if (!fini) {
      M.prompt.insertAdjacentHTML('beforeend', '<button class="tc-b gold" id="tcGo">Manche suivante</button>');
      setQ('go', null); $('tcGo').onclick = nouvelleManche; return;
    }
    // niveau réussi
    P.niv8 = Math.max(P.niv8 || 0, M.niv + 1); save();
    var dernier = M.niv === 2;
    M.prompt.insertAdjacentHTML('beforeend', '<p class="tc-fb ok">Niveau ' + NIVEAUX[M.niv].nom + ' réussi, avec ' + M.err + ' erreur' + (M.err > 1 ? 's' : '') + '.</p>' +
      (dernier ? '' : '<button class="tc-b gold" id="tcGo">Niveau suivant : ' + NIVEAUX[M.niv + 1].nom + '</button>'));
    if (!dernier) { M.niv++; tabs8(); M.niv--; setQ('go', null); $('tcGo').onclick = function () { M.niv++; tabs8(); intro8(); }; }
    else { tabs8(); Q = null; reussir(); }
  }

  /* ---------- branchement ---------- */
  api = {
    open: open, close: close, ouvert: ouvert,
    etat: function () { return JSON.parse(JSON.stringify(P)); },
    _q: function () { return Q; }, _vite: 1, _etape: function () { return cur; },
    _m: function () { return M && M.m ? { rc: M.rc, vc: tc8(), err: M.err, manche: M.manche, niv: M.niv, phase: M.m.phase } : null; }
  };
  window.TUTO_CMP = api;
  function brancher() {
    var bt = document.getElementById('btnTutoCmp');
    if (bt) bt.addEventListener('click', function () { open(); });
    if (/[?&]tutocmp=1/.test(location.search)) open();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', brancher); else brancher();
})();
