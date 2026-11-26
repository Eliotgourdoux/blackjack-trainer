/* Menus déroulants du HUD : regroupe les boutons de #hud .tools en trois menus
   (Apprendre, Stats, Réglages). Les boutons existants sont DÉPLACÉS (ids et handlers
   conservés). Bureau : chaque menu s'ouvre sous son bouton. Mobile (≤ 760 px) : les
   trois groupes deviennent trois sections titrées dans le panneau ☰ existant. */
(function () {
  'use strict';
  var tools = document.querySelector('#hud .tools');
  if (!tools) return;

  var GROUPS = [
    { id: 'Learn', label: 'Apprendre', items: ['btnHint', 'btnQuiz', 'btnHelp', 'btnTutoHud', 'btnTutoCmp', 'btnSuivreMenu', 'btnCompteur'] },
    { id: 'Stats', label: 'Stats', items: ['btnOdds', 'btnInstinct', 'btnErr', 'btnCmpStats', 'btnSimu', 'btnTableStats'] },
    { id: 'Prefs', label: 'Réglages', items: ['btnView', 'btnSpeed', 'btnMusic', 'btnSound', 'btnAnim', 'btnCorr', 'btnBranch', 'btnTap', 'btnSuivi', 'btnSeats', 'btnSpectMenu'] }
  ];
  // interrupteurs : état dérivé de .on ; « inv » = .on signifie coupé (Son → Muet)
  var SWITCH = { btnHint: 1, btnOdds: 1, btnMusic: 1, btnSound: 'inv', btnAnim: 1, btnTap: 1, btnCorr: 1, btnBranch: 1, btnSuivi: 1, btnCompteur: 1 };
  // actions qui ferment le menu après le clic
  var ACTION = { btnQuiz: 1, btnTutoCmp: 1, btnTutoHud: 1, btnHelp: 1, btnErr: 1, btnInstinct: 1 };

  var css = document.createElement('style');
  css.id = 'menus-css';
  css.textContent = [
    '#hud .tools{align-items:center}',
    '.mgrp{position:relative}',
    '.mtrig{display:inline-flex;align-items:center;gap:7px;min-height:36px}',
    '.mtrig::after{content:"";width:6px;height:6px;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:translateY(-2px) rotate(45deg);opacity:.7;transition:transform .15s}',
    '.mtrig[aria-expanded="true"]{color:var(--ink);border-color:rgba(233,196,106,.55)}',
    '.mtrig[aria-expanded="true"]::after{transform:translateY(1px) rotate(225deg)}',
    '.mtitle{display:none}',
    '.mpanel{position:absolute;top:calc(100% + 6px);left:0;min-width:232px;display:flex;flex-direction:column;gap:2px;padding:6px;background:rgba(12,16,24,.96);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border:1px solid var(--line);border-radius:14px;box-shadow:0 24px 60px rgba(0,0,0,.55);z-index:10}',
    '.mgrp:not(.open) .mpanel{display:none}',
    '.mpanel .tbtn{display:flex;align-items:center;justify-content:space-between;gap:14px;width:100%;min-height:44px;padding:10px 12px;border:0;border-radius:9px;background:transparent;backdrop-filter:none;-webkit-backdrop-filter:none;color:var(--ink);font-size:14px;font-weight:600;text-align:left;white-space:nowrap}',
    '.mpanel .tbtn:hover,.mpanel .tbtn:focus-visible{background:rgba(255,255,255,.07);outline:none}',
    '.mpanel .tbtn.on{background:transparent;color:var(--ink)}',
    '.mpanel .tbtn.on:hover{background:rgba(255,255,255,.07)}',
    /* voyant + libellé d'état, dérivés de .on */
    '.mpanel .tbtn[data-sw]::after{content:"coupé";flex:none;display:inline-flex;align-items:center;gap:7px;font-size:12px;font-weight:600;color:var(--muted);padding-left:15px;background:radial-gradient(circle at 4px 50%,rgba(255,255,255,.28) 3.5px,transparent 4.5px)}',
    '.mpanel .tbtn[data-sw="1"].on::after,.mpanel .tbtn[data-sw="inv"]:not(.on)::after{content:"activé";color:var(--gold);background:radial-gradient(circle at 4px 50%,var(--gold) 3.5px,transparent 4.5px)}',
    /* le texte de Suivi contient déjà l\'état : on ne garde que le voyant */
    '#btnSuivi[data-sw]::after,#btnSuivi[data-sw].on::after{content:"";width:8px;height:8px;padding:0;border-radius:50%;background:rgba(255,255,255,.28)}',
    '#btnSuivi[data-sw].on::after{background:var(--gold)}',
    '#btnSpeed::before{content:"Vitesse";color:var(--ink)}',
    '#btnSpeed{color:var(--gold)!important}',
    '#btnView::after{content:"changer";font-size:12px;color:var(--muted)}',
    '.msep{height:1px;background:var(--line);margin:4px 6px}',
    /* bureau : seconde ligne sous le titre, alignée à gauche, loin de Luigi (centre) */
    '@media (min-width:761px){',
    '  #hud .tools{order:3;flex:0 0 100%;margin:0;flex-wrap:nowrap;pointer-events:none}',
    '  #hud .tools>*{pointer-events:auto}',
    '}',
    /* fenêtre étroite : cartouches de stats compacts pour dégager le chapeau de Luigi */
    '@media (min-width:761px) and (max-width:1000px){',
    '  #hud .stat{min-width:0;padding:4px 9px}',
    '  #hud .stat small{letter-spacing:.08em}',
    '  #hud .stat b{font-size:15px}',
    '}',
    /* mobile : trois sections titrées dans le panneau ☰ */
    '@media (max-width:760px){',
    '  #hud.more .tools{display:flex!important;flex-direction:column;flex-wrap:nowrap;align-items:stretch;gap:4px;max-height:calc(100dvh - 134px - env(safe-area-inset-top) - env(safe-area-inset-bottom));overflow-y:auto;overscroll-behavior:contain}',
    '  .mtrig{display:none!important}',
    '  .mtitle{display:block;font-size:10px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:var(--muted);padding:8px 4px 6px}',
    '  .mgrp+.mgrp .mtitle{border-top:1px solid var(--line);padding-top:12px;margin-top:4px}',
    '  .mgrp .mpanel,.mgrp:not(.open) .mpanel{position:static;display:grid!important;grid-template-columns:1fr 1fr;gap:8px;min-width:0;padding:0;background:none;border:0;box-shadow:none;backdrop-filter:none;-webkit-backdrop-filter:none}',
    '  #hud.more .tools .mpanel .tbtn{min-height:50px;font-size:15px;padding:8px 12px;background:rgba(255,255,255,.05);border:1px solid var(--line);border-radius:12px;white-space:normal;gap:8px}',
    '  #hud.more .tools .mpanel .tbtn.on{background:rgba(233,196,106,.1);border-color:rgba(233,196,106,.45)}',
    '  #hud.more .tools .mpanel .tbtn[data-sw="inv"].on{background:rgba(255,255,255,.05);border-color:var(--line)}',
    '  .mpanel .tbtn[data-sw]::after{font-size:11px;padding-left:13px}',
    '  #btnView::after{content:none}',
    '  .msep{display:none}',
    '}'
  ].join('\n');
  document.head.appendChild(css);

  var groups = [];
  GROUPS.forEach(function (g) {
    var wrap = document.createElement('div');
    wrap.className = 'mgrp'; wrap.id = 'mgrp' + g.id;
    var trig = document.createElement('button');
    trig.type = 'button';
    trig.className = 'tbtn mtrig'; // .tbtn pour le style ; masqué sur mobile
    trig.id = 'menu' + g.id;
    trig.textContent = g.label;
    trig.setAttribute('aria-haspopup', 'true');
    trig.setAttribute('aria-expanded', 'false');
    var title = document.createElement('div');
    title.className = 'mtitle'; title.textContent = g.label;
    var panel = document.createElement('div');
    panel.className = 'mpanel'; panel.id = 'mpanel' + g.id;
    panel.setAttribute('role', 'group');
    panel.setAttribute('aria-label', g.label);
    trig.setAttribute('aria-controls', panel.id);
    wrap.appendChild(trig); wrap.appendChild(title); wrap.appendChild(panel);
    tools.appendChild(wrap);
    groups.push({ wrap: wrap, trig: trig, panel: panel, items: g.items });
  });

  function place(id) {
    for (var i = 0; i < groups.length; i++) {
      var g = groups[i];
      var k = g.items.indexOf(id);
      if (k < 0) continue;
      var b = document.getElementById(id);
      if (!b || b.parentNode === g.panel) return;
      if (SWITCH[id]) b.setAttribute('data-sw', SWITCH[id] === 'inv' ? 'inv' : '1');
      // insérer à sa place dans l'ordre prévu
      var before = null;
      for (var j = k + 1; j < g.items.length && !before; j++) {
        var n = document.getElementById(g.items[j]);
        if (n && n.parentNode === g.panel) before = n;
      }
      g.panel.insertBefore(b, before);
      return;
    }
  }
  function placeAll() { GROUPS.forEach(function (g) { g.items.forEach(place); }); }
  placeAll();
  // #btnInstinct est créé par branches.js (synchrone, avant ce script) ; au cas où il
  // arriverait plus tard, on le range dès son apparition.
  if (!document.getElementById('btnInstinct') && window.MutationObserver) {
    var mo = new MutationObserver(function () {
      if (document.getElementById('btnInstinct')) { place('btnInstinct'); mo.disconnect(); }
    });
    mo.observe(document.body, { childList: true, subtree: true });
  }
  // séparateur entre l'affichage (Vue, vitesse) et l'audio / les options
  var pref = groups[2].panel, mus = document.getElementById('btnMusic');
  if (mus && mus.parentNode === pref) {
    var sep = document.createElement('div'); sep.className = 'msep'; sep.setAttribute('aria-hidden', 'true');
    pref.insertBefore(sep, mus);
  }

  var mobile = function () { return window.innerWidth <= 760; };

  function close(g) {
    g.wrap.classList.remove('open');
    g.trig.setAttribute('aria-expanded', 'false');
  }
  function closeAll(except) { groups.forEach(function (g) { if (g !== except) close(g); }); }
  function open(g) {
    closeAll(g);
    g.wrap.classList.add('open');
    g.trig.setAttribute('aria-expanded', 'true');
    // ne jamais dépasser à droite de l'écran
    g.panel.style.left = ''; g.panel.style.right = '';
    var r = g.panel.getBoundingClientRect();
    if (r.right > window.innerWidth - 8) { g.panel.style.left = 'auto'; g.panel.style.right = '0'; }
  }
  function anyOpen() { return groups.some(function (g) { return g.wrap.classList.contains('open'); }); }

  groups.forEach(function (g) {
    g.trig.addEventListener('click', function (e) {
      if (g.wrap.classList.contains('open')) close(g); else open(g);
      if (e.detail) g.trig.blur(); // clic souris : Espace reste au jeu
    });
    g.panel.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('.tbtn');
      if (!b || !g.panel.contains(b)) return;
      if (e.detail) b.blur();
      if (ACTION[b.id]) { closeAll(); return; }
      // mobile : le jeu ferme ☰ à chaque clic d'un .tbtn ; on le rouvre pour un interrupteur
      if (mobile() && !ACTION[b.id]) {
        setTimeout(function () {
          var hud = document.getElementById('hud'), more = document.getElementById('btnMore');
          if (!hud || hud.classList.contains('more')) return;
          if (!document.getElementById('intro') || !document.getElementById('intro').classList.contains('hidden')) return;
          hud.classList.add('more');
          if (more) { more.textContent = '✕'; more.setAttribute('aria-expanded', 'true'); }
        }, 0);
      }
    });
  });

  // clic / toucher à l'extérieur
  document.addEventListener('pointerdown', function (e) {
    if (!anyOpen()) return;
    if (e.target.closest && e.target.closest('.mgrp')) return;
    closeAll();
  }, true);
  // Échap ferme le menu ouvert sans déclencher l'action Échap du jeu
  window.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' && e.code !== 'Escape') return;
    if (!anyOpen()) return;
    var g = groups.filter(function (x) { return x.wrap.classList.contains('open'); })[0];
    closeAll();
    e.preventDefault(); e.stopImmediatePropagation();
    if (g && g.panel.contains(document.activeElement)) g.trig.focus();
  }, true);
  // passage bureau ↔ mobile : rien d'ouvert
  window.addEventListener('resize', function () { if (mobile()) closeAll(); });
})();
