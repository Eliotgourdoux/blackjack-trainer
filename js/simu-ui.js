/* Écran « Simulation » : systèmes de mise, comptage de cartes, exercice de comptage.
   Script classique (defer, après menus.js). Injecte son <style> et son overlay #simu.
   Calcul dans un Web Worker (js/simu-worker.js, contrat docs/INTERFACE-COMPTAGE-SIMU.md) ;
   repli : SIMU.run sur le fil principal, puis bouchon si le moteur est absent.
   Aucun appel réseau, jamais TRACK. Ouverture : #btnSimu ou ?simu=1. Fermeture : ✕ ou Échap. */
(function () {
  'use strict';
  if (window.SIMU_UI) return;

  var LS_EXO = 'bj-compte-exo';
  var NOMS_MISE = {
    fibonacci: 'Fibonacci progressif', plate: 'Mise plate', martingale: 'Martingale',
    martingale_inv: 'Martingale inversée', dalembert: "D'Alembert", labouchere: 'Labouchère',
    paroli: 'Paroli', '1326': '1-3-2-6'
  };
  /* Une seule stratégie de comptage dans tout le jeu (COMPTAGE.STRATEGIE, décision d'Eliot 04/11) : Hi-Lo, vrai compte,
     rampe 1-2-4-6-8 unités, unité selon le bankroll, Illustrious 18, assurance à +3. Aucun réglage de variante ici. */
  var TAGS_HILO = { A: -1, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1, 7: 0, 8: 0, 9: 0, 10: -1, J: -1, Q: -1, K: -1 };
  var ACTIONS = { H: 'Tirer', S: 'Rester', D: 'Doubler', P: 'Séparer', R: 'Abandonner', I: 'Assurance' };

  /* ---------------- utilitaires ---------------- */
  function el(tag, attrs, html) {
    var e = document.createElement(tag);
    if (attrs) for (var k in attrs) { if (k === 'class') e.className = attrs[k]; else e.setAttribute(k, attrs[k]); }
    if (html != null) e.innerHTML = html;
    return e;
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function num(x) { return typeof x === 'number' && isFinite(x); }
  function moins(s) { return s.replace(/^-/, '−').replace(/ -/g, ' −'); }
  function nf(x, d) {
    if (!num(x)) return '—';
    return moins(x.toLocaleString('fr-FR', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }));
  }
  function eur(x, d, signe) {
    if (!num(x)) return '—';
    var dd = d != null ? d : (Math.abs(x) < 100 && Math.round(x) !== x ? 2 : 0);
    return (signe && x > 0 ? '+' : '') + nf(x, dd) + ' €';
  }
  // pourcentage d'une fraction 0–1
  function pc(x, d) { return num(x) ? nf(x * 100, d == null ? 1 : d) + ' %' : '—'; }
  // pourcentage déjà en % (evParMain, avantage…)
  function pp(x, d, signe) { return num(x) ? (signe && x > 0 ? '+' : '') + nf(x, d == null ? 2 : d) + ' %' : '—'; }
  function frac(x) { if (!num(x)) return NaN; return x > 1.0000001 ? x / 100 : x; } // tolère 0–1 ou 0–100
  function signe(x) { return x > 0 ? '+' + x : moins(String(x)); }
  function tagDe(r) {
    if (window.COMPTAGE && COMPTAGE.tag) return COMPTAGE.tag('hilo', r);
    return TAGS_HILO[r] || 0;
  }

  function carteTxt(c) {
    if (c == null) return { r: '?', s: '', rouge: false };
    if (typeof c === 'string') { var m = c.match(/^(10|[AJQK2-9])(.*)$/); return { r: m ? m[1] : c, s: m ? m[2] : '', rouge: /[♥♦hdHD]/.test(c.slice(-1)) }; }
    var s = c.s || '';
    var map = { H: '♥', D: '♦', S: '♠', C: '♣', h: '♥', d: '♦', s: '♠', c: '♣' };
    s = map[s] || s;
    return { r: String(c.r), s: s, rouge: s === '♥' || s === '♦' };
  }
  function carteHTML(c, grand) {
    var t = carteTxt(c);
    return '<span class="su-c' + (t.rouge ? ' red' : '') + (grand ? ' big' : '') + '">' + esc(t.r) + '<i>' + esc(t.s) + '</i></span>';
  }
  function mainsHTML(x) {
    if (!x || !x.length) return '<span class="su-mut">—</span>';
    if (Array.isArray(x[0])) return x.map(function (h) { return '<span class="su-hand">' + h.map(function (c) { return carteHTML(c); }).join('') + '</span>'; }).join('');
    return '<span class="su-hand">' + x.map(function (c) { return carteHTML(c); }).join('') + '</span>';
  }
  function nbCartes(x) { if (!x) return 0; if (Array.isArray(x[0])) return x.reduce(function (a, h) { return a + h.length; }, 0); return x.length; }
  function ticks(min, max, n) {
    if (!(max > min)) { max = min + 1; }
    var span = max - min, step = Math.pow(10, Math.floor(Math.log(span / n) / Math.LN10)), err = span / n / step;
    if (err >= 7.5) step *= 10; else if (err >= 3) step *= 5; else if (err >= 1.5) step *= 2;
    var t = [], v = Math.ceil(min / step) * step;
    for (var i = 0; v <= max + step * 1e-9 && i < 50; i++, v += step) t.push(+v.toFixed(10));
    return t;
  }
  function court(x) { // libellé d'axe compact
    var a = Math.abs(x);
    if (a >= 1e6) return nf(x / 1e6, 1) + ' M';
    if (a >= 1e4) return nf(x / 1e3, 0) + ' k';
    return nf(x, a < 10 && Math.round(x) !== x ? 1 : 0);
  }
  function lsGet(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

  /* ---------------- style ---------------- */
  var css = el('style', { id: 'simu-css' });
  css.textContent = [
    '#simu{position:fixed;inset:0;z-index:40;display:flex;flex-direction:column;background:#07090d;color:var(--ink,#f3efe6);font-family:Inter,system-ui,sans-serif;touch-action:pan-y;overscroll-behavior:contain}',
    '#simu.hidden{display:none!important}',
    '#simu *{box-sizing:border-box}',
    '#simu .su-head{flex:0 0 auto;display:flex;align-items:center;gap:12px;padding:calc(10px + env(safe-area-inset-top)) 16px 0;max-width:900px;width:100%;margin:0 auto}',
    '#simu h1{font-family:"Playfair Display",Georgia,serif;font-weight:900;color:var(--gold,#e9c46a);font-size:clamp(22px,4vw,30px);margin:0;flex:1;letter-spacing:.02em}',
    '#simu .su-x{width:44px;height:44px;border-radius:12px;border:1px solid var(--line);background:rgba(255,255,255,.05);font-size:18px;color:var(--ink)}',
    '#simu .su-x:hover{background:rgba(255,255,255,.12)}',
    '#simu .su-tabs{flex:0 0 auto;display:flex;gap:2px;border-bottom:1px solid var(--line);max-width:900px;width:100%;margin:6px auto 0;padding:0 12px;overflow-x:auto;-webkit-overflow-scrolling:touch;scrollbar-width:none}',
    '#simu .su-tabs::-webkit-scrollbar{display:none}',
    '#simu .tab{min-height:44px;white-space:nowrap}',
    '#simu .su-scroll{flex:1 1 auto;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch;touch-action:pan-y;overscroll-behavior:contain}',
    '#simu .su-body{max-width:900px;margin:0 auto;padding:16px 16px calc(40px + env(safe-area-inset-bottom));line-height:1.5;font-size:15px;color:#d8dbe0}',
    '#simu .su-pane.hidden{display:none}',
    '#simu h2{font-family:"Playfair Display",Georgia,serif;color:var(--gold);font-size:20px;margin:26px 0 8px}',
    '#simu h2:first-child{margin-top:0}',
    '#simu h3{font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:var(--gold);margin:22px 0 8px;font-weight:800}',
    '#simu p{margin:6px 0 10px}',
    '#simu b{color:var(--ink)}',
    '#simu .su-mut{color:var(--muted,#a9b0bb)}',
    '#simu .su-intro{color:var(--muted);margin:0 0 14px;max-width:640px}',
    /* formulaire */
    '#simu .su-form{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:10px 14px}',
    '#simu .su-f{display:flex;flex-direction:column;gap:4px;min-width:0}',
    '#simu .su-f>span{font-size:12px;font-weight:700;color:var(--muted);letter-spacing:.02em}',
    '#simu .su-f>small{font-size:11.5px;color:var(--muted);line-height:1.35}',
    '#simu .su-f.wide{grid-column:1/-1}',
    '#simu input[type=number],#simu input[type=text],#simu select{width:100%;min-height:44px;background:rgba(255,255,255,.06);border:1px solid var(--line);border-radius:10px;color:var(--ink);font:600 16px Inter,system-ui,sans-serif;padding:8px 10px;outline:none;-webkit-appearance:none;appearance:none}',
    '#simu select{background-image:linear-gradient(45deg,transparent 50%,var(--muted) 50%),linear-gradient(135deg,var(--muted) 50%,transparent 50%);background-position:calc(100% - 18px) 50%,calc(100% - 13px) 50%;background-size:5px 5px;background-repeat:no-repeat;padding-right:30px}',
    '#simu select option{background:#10141c;color:var(--ink)}',
    '#simu input:focus,#simu select:focus{border-color:rgba(233,196,106,.7)}',
    '#simu input[type=range]{width:100%;min-height:44px;accent-color:var(--gold);touch-action:pan-y}',
    '#simu .su-chk{display:flex;align-items:center;gap:10px;min-height:44px;font-size:14px;cursor:pointer}',
    '#simu .su-chk input{width:22px;height:22px;accent-color:var(--gold);flex:none}',
    '#simu .su-chk.off{opacity:.45;cursor:default}',
    '#simu .su-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:14px 0}',
    '#simu .act{min-height:44px;min-width:0}',
    '#simu .su-row .act{flex:0 0 auto;padding:11px 18px}',
    '#simu .su-mini{min-height:44px;min-width:44px;padding:8px 12px;border-radius:10px;border:1px solid var(--line);background:rgba(255,255,255,.05);font-weight:700;font-size:14px}',
    '#simu .su-mini:hover:not(:disabled){background:rgba(255,255,255,.12)}',
    '#simu .su-mini:disabled{opacity:.3;cursor:default}',
    '#simu .su-mini.on{border-color:var(--gold);color:var(--gold)}',
    '#simu details{border-top:1px solid var(--line);margin-top:14px}',
    '#simu summary{min-height:44px;display:flex;align-items:center;cursor:pointer;font-weight:700;color:var(--ink);list-style:none}',
    '#simu summary::-webkit-details-marker{display:none}',
    '#simu summary::before{content:"";width:6px;height:6px;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:rotate(-45deg);margin-right:12px;transition:transform .15s}',
    '#simu details[open]>summary::before{transform:rotate(45deg)}',
    /* stratégie unique */
    '#simu .su-strat{margin:4px 0 14px;font-size:14px;line-height:1.5}',
    '#simu .su-strat b{color:var(--gold)}',
    '#simu .su-devl{margin:6px 0 0;padding-left:18px;font-size:13px;line-height:1.55;color:var(--muted)}',
    /* déviations */
    /* progression */
    '#simu .su-prog{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:6px 0 4px}',
    '#simu .su-bar{flex:1 1 200px;height:8px;border-radius:6px;background:rgba(255,255,255,.08);overflow:hidden}',
    '#simu .su-bar i{display:block;height:100%;width:0;background:linear-gradient(90deg,#d9a93f,#f4d58d);transition:width .2s}',
    '#simu .su-prog span{font-size:13px;color:var(--muted);font-variant-numeric:tabular-nums}',
    /* résultats */
    '#simu .su-res{border-top:1px solid var(--line);margin-top:18px;padding-top:6px}',
    '#simu .su-kv{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:0 24px}',
    '#simu .su-kv div{display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding:9px 0;border-bottom:1px solid rgba(255,255,255,.06);font-size:14px}',
    '#simu .su-kv div span{color:var(--muted)}',
    '#simu .su-kv div b{font-variant-numeric:tabular-nums;text-align:right;white-space:nowrap}',
    '#simu .pos{color:var(--good,#3ddc84)!important}#simu .neg{color:#ff9a9d!important}',
    '#simu .su-verdict{border-left:3px solid var(--gold);padding:4px 0 4px 14px;margin:16px 0;font-size:16px;line-height:1.55;color:var(--ink)}',
    '#simu .su-note{font-size:12.5px;color:var(--muted);line-height:1.45}',
    '#simu .su-stub{color:#ffb0b2;font-size:13px;margin:8px 0}',
    '#simu .su-chart{width:100%;margin:6px 0 4px}',
    '#simu .su-chart svg{display:block;width:100%;height:auto;overflow:visible}',
    '#simu .su-chart text{font:11px Inter,system-ui,sans-serif;fill:#a9b0bb}',
    '#simu .su-legend{display:flex;gap:16px;flex-wrap:wrap;font-size:12px;color:var(--muted);margin:2px 0 8px}',
    '#simu .su-legend i{display:inline-block;width:16px;height:3px;border-radius:2px;vertical-align:middle;margin-right:6px}',
    '#simu table.su-t{width:100%;border-collapse:collapse;font-size:14px;font-variant-numeric:tabular-nums}',
    '#simu .su-tw{overflow-x:auto;-webkit-overflow-scrolling:touch}',
    '#simu table.su-t td{white-space:nowrap}',
    '#simu table.su-t th,#simu table.su-t td{padding:8px 6px;border-bottom:1px solid var(--line);text-align:right}',
    '#simu table.su-t th:first-child,#simu table.su-t td:first-child{text-align:left}',
    '#simu table.su-t thead th{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);font-weight:700}',
    '#simu table.su-t tbody th{font-weight:600;color:#cfd3da}',
    '#simu .su-limites{border:1px solid rgba(255,90,95,.35);border-radius:12px;padding:12px 14px;margin:14px 0}',
    '#simu .su-limites ul{margin:6px 0;padding-left:18px}#simu .su-limites li{margin:5px 0}',
    /* pas à pas */
    '#simu .su-step{border:1px solid var(--line);border-radius:14px;padding:12px 14px;margin:8px 0}',
    '#simu .su-step-h{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
    '#simu .su-step-h strong{flex:1;font-size:15px;min-width:120px}',
    '#simu .su-step-g{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:4px 18px;margin:10px 0}',
    '#simu .su-step-g div{display:flex;justify-content:space-between;gap:8px;font-size:14px;padding:5px 0;border-bottom:1px solid rgba(255,255,255,.05)}',
    '#simu .su-step-g span{color:var(--muted)}',
    '#simu .su-cards{display:flex;flex-wrap:wrap;gap:10px 20px;margin:8px 0}',
    '#simu .su-cards>div{display:flex;flex-direction:column;gap:4px}',
    '#simu .su-cards small{font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--muted);font-weight:700}',
    '#simu .su-hand{display:inline-flex;gap:4px;margin:0 12px 6px 0}',
    '#simu .su-tabs .tab .s{display:none}',
    '@media (max-width:480px){#simu .su-tabs .tab .l{display:none}#simu .su-tabs .tab .s{display:inline}#simu .su-tabs .tab{flex:1;padding:10px 8px}}',
    '#simu .su-c{display:inline-flex;align-items:center;justify-content:center;gap:1px;min-width:30px;height:40px;padding:0 4px;border-radius:6px;background:#fbf9f3;color:#15151b;font:900 16px "Playfair Display",Georgia,serif;box-shadow:0 2px 6px rgba(0,0,0,.4)}',
    '#simu .su-c i{font-style:normal;font-size:13px;font-family:Inter,system-ui,sans-serif}',
    '#simu .su-c.red{color:#c1121f}',
    '#simu .su-c.big{min-width:120px;height:168px;font-size:56px;border-radius:14px;flex-direction:column;gap:4px}',
    '#simu .su-c.big i{font-size:40px}',
    '#simu .su-fibo{display:flex;flex-wrap:wrap;gap:4px;margin:6px 0}',
    '#simu .su-fibo span{min-width:44px;padding:5px 6px;border-radius:8px;background:rgba(255,255,255,.05);text-align:center;font-size:13px;font-variant-numeric:tabular-nums;color:var(--muted)}',
    '#simu .su-fibo span.cur{background:var(--gold);color:#1b1406;font-weight:800}',
    '#simu .su-res-w{color:var(--good)}#simu .su-res-l{color:#ff9a9d}#simu .su-res-p{color:#cfd3da}',
    /* exercice */
    '#simu .su-exo-stage{display:flex;flex-direction:column;align-items:center;gap:12px;padding:18px 0;min-height:240px;justify-content:center}',
    '#simu .su-exo-cnt{font-size:13px;color:var(--muted);font-variant-numeric:tabular-nums}',
    '#simu .su-answer{display:flex;align-items:center;gap:8px;justify-content:center}',
    '#simu .su-answer input{width:110px;text-align:center;font-size:22px;font-weight:800}',
    '#simu .su-answer .su-mini{font-size:20px;width:52px}',
    '#simu .su-seq{display:flex;flex-wrap:wrap;gap:4px;margin:8px 0}',
    '#simu .su-seq span{display:inline-flex;flex-direction:column;align-items:center;font-size:11px;color:var(--muted)}',
    '#simu .su-seq .su-c{min-width:28px;height:36px;font-size:14px}',
    '@media (max-width:600px){',
    '  #simu .su-form{grid-template-columns:1fr}',
    '  #simu .su-kv{grid-template-columns:1fr}',
    '  #simu .su-row .act{flex:1 1 auto}',
    '  #simu .su-step-h strong{flex:1 1 100%;order:-1}',
    '  #simu .su-step-h .su-mini{flex:1 1 0}',
    '  #simu .su-c.big{min-width:100px;height:140px;font-size:46px}',
    '}'
  ].join('\n');
  document.head.appendChild(css);

  /* ---------------- structure ---------------- */
  var root = el('div', { id: 'simu', class: 'hidden', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Simulation', tabindex: '-1' });
  root.innerHTML =
    '<div class="su-head"><h1>Simulation</h1><button type="button" class="su-x" id="simuClose" aria-label="Fermer">✕</button></div>' +
    '<div class="su-tabs" role="tablist">' +
      '<button type="button" class="tab on" data-tab="mise" role="tab"><span class="l">Systèmes de mise</span><span class="s">Systèmes</span></button>' +
      '<button type="button" class="tab" data-tab="compte" role="tab"><span class="l">Comptage de cartes</span><span class="s">Comptage</span></button>' +
      '<button type="button" class="tab" data-tab="exo" role="tab"><span class="l">S\'entraîner à compter</span><span class="s">S\'entraîner</span></button>' +
    '</div>' +
    '<div class="su-scroll" id="simuScroll"><div class="su-body">' +
      '<section class="su-pane" id="suPaneMise"></section>' +
      '<section class="su-pane hidden" id="suPaneCompte"></section>' +
      '<section class="su-pane hidden" id="suPaneExo"></section>' +
    '</div></div>';
  function q(s) { return root.querySelector(s); }
  function qa(s) { return Array.prototype.slice.call(root.querySelectorAll(s)); }

  /* ---------------- champs ---------------- */
  function champ(f) {
    var h = '<label class="su-f' + (f.wide ? ' wide' : '') + '" data-f="' + f.id + '"><span>' + esc(f.label) + '</span>';
    if (f.type === 'sel') {
      h += '<select id="' + f.id + '">' + f.opts.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(f.val) ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>';
    } else if (f.type === 'range') {
      h = '<label class="su-f' + (f.wide ? ' wide' : '') + '" data-f="' + f.id + '"><span>' + esc(f.label) + ' : <b id="' + f.id + 'V"></b></span>';
      h += '<input type="range" id="' + f.id + '" min="' + f.min + '" max="' + f.max + '" step="' + (f.step || 1) + '" value="' + f.val + '">';
    } else {
      h += '<input type="number" id="' + f.id + '" inputmode="decimal" value="' + f.val + '"' + (f.min != null ? ' min="' + f.min + '"' : '') + (f.max != null ? ' max="' + f.max + '"' : '') + ' step="' + (f.step || 1) + '">';
    }
    if (f.hint) h += '<small>' + f.hint + '</small>';
    return h + '</label>';
  }
  function v(id) { var e = document.getElementById(id); if (!e) return null; if (e.type === 'checkbox') return e.checked; return e.value; }
  function n(id, def) { var x = parseFloat(String(v(id)).replace(',', '.')); return isFinite(x) ? x : def; }

  var OPTS_MISE = Object.keys(NOMS_MISE).map(function (k) { return [k, NOMS_MISE[k]]; });
  // Fibonacci en premier (défaut), plate ensuite
  OPTS_MISE.sort(function (a, b) { var o = ['fibonacci', 'plate']; return (o.indexOf(a[0]) + 1 || 9) - (o.indexOf(b[0]) + 1 || 9); });

  /* ================= Onglet 1 : systèmes de mise ================= */
  var paneMise = q('#suPaneMise');
  paneMise.innerHTML =
    '<p class="su-intro">Chaque session part de la même banque et suit le système choisi jusqu\'à la ruine, l\'objectif, le stop loss ou la dernière manche. Mêmes règles que Luigi : S17, blackjack 3:2, double après séparation, sans assurance ni abandon.</p>' +
    '<div class="su-form">' +
      champ({ id: 'smSys', label: 'Système', type: 'sel', val: 'fibonacci', opts: OPTS_MISE }) +
      champ({ id: 'smMise', label: 'Mise de départ (unité, €)', val: 5, min: 1, step: 1 }) +
      champ({ id: 'smBanque', label: 'Banque de départ (€)', val: 200, min: 10, step: 10 }) +
      champ({ id: 'smApres', label: 'Progression', type: 'sel', val: 'perte', opts: [['perte', 'Monter après une perte'], ['gain', 'Monter après un gain']] }) +
      champ({ id: 'smRecul', label: 'Recul Fibonacci après un gain (crans)', val: 2, min: 1, max: 5 }) +
      champ({ id: 'smPlafond', label: 'Plafond de table (€)', val: 500, min: 5, step: 5 }) +
      champ({ id: 'smWin', label: 'Stop win : objectif de gain (€)', val: 100, min: 0, step: 10, hint: '0 = pas d\'objectif.' }) +
      champ({ id: 'smLoss', label: 'Stop loss : perte maximale (€)', val: 200, min: 0, step: 10, hint: 'Égal à la banque = jouer jusqu\'à la ruine.' }) +
      champ({ id: 'smMains', label: 'Manches max par session', val: 200, min: 10, step: 10 }) +
      champ({ id: 'smSessions', label: 'Nombre de sessions', val: 5000, min: 10, max: 20000, step: 100 }) +
      champ({ id: 'smJoueur', label: 'Joueur', type: 'sel', val: 'base', opts: [['base', 'Stratégie de base'], ['instinct', 'Instinct (avec erreurs)']] }) +
      champ({ id: 'smErreur', label: 'Taux d\'erreur de l\'instinct (%)', val: 10, min: 0, max: 100, step: 1 }) +
      champ({ id: 'smPaquets', label: 'Paquets', type: 'sel', val: 4, opts: [[1, '1'], [2, '2'], [4, '4'], [6, '6'], [8, '8']] }) +
      champ({ id: 'smPene', label: 'Pénétration', type: 'range', val: 50, min: 25, max: 90, step: 5 }) +
      champ({ id: 'smSeed', label: 'Graine', val: 42, min: 0, step: 1, hint: 'Même graine = mêmes cartes.' }) +
    '</div>' +
    '<div class="su-row"><button type="button" class="act primary" id="smGo">Lancer</button><button type="button" class="act hidden" id="smStop">Arrêter</button></div>' +
    '<div class="su-prog hidden" id="smProg"><div class="su-bar"><i></i></div><span></span></div>' +
    '<div class="su-res hidden" id="smRes"></div>';

  function majChampsMise() {
    var sys = v('smSys');
    paneMise.querySelector('[data-f=smRecul]').classList.toggle('hidden', sys !== 'fibonacci');
    paneMise.querySelector('[data-f=smApres]').classList.toggle('hidden', sys === 'plate');
    paneMise.querySelector('[data-f=smErreur]').classList.toggle('hidden', v('smJoueur') !== 'instinct');
    q('#smPeneV').textContent = v('smPene') + ' %';
  }

  function paramsMise(systeme) {
    var mise = Math.max(1, n('smMise', 5)), banque = Math.max(mise, n('smBanque', 200));
    return {
      mode: 'systeme', seed: Math.round(n('smSeed', 42)), sessions: Math.round(Math.min(20000, Math.max(10, n('smSessions', 1000)))),
      mainsMax: Math.round(Math.max(1, n('smMains', 200))), banque: banque, mise: mise, systeme: systeme || v('smSys'),
      progression: { apres: v('smApres'), reculFibo: Math.round(n('smRecul', 2)) },
      plafond: Math.max(mise, n('smPlafond', 500)), stopWin: Math.max(0, n('smWin', 0)), stopLoss: Math.max(0, n('smLoss', banque)),
      joueur: { type: v('smJoueur'), erreur: Math.min(1, Math.max(0, n('smErreur', 10) / 100)) },
      regles: { paquets: +v('smPaquets') || 4, penetration: n('smPene', 50) / 100 },
      echantillon: 25
    };
  }

  /* ================= Onglet 2 : comptage ================= */
  var paneCompte = q('#suPaneCompte');
  paneCompte.innerHTML =
    '<p class="su-intro">Le joueur compte les cartes et suit la stratégie de comptage du jeu, la même partout. La comparaison relance la même graine en mise plate et en Fibonacci, puis à 50 % de pénétration.</p>' +
    '<p class="su-strat" id="scStrat">Stratégie : chargement…</p>' +
    '<div class="su-form">' +
      champ({ id: 'scBanque', label: 'Banque de départ (€)', val: 1000, min: 50, step: 50 }) +
      champ({ id: 'scPene', label: 'Pénétration', type: 'range', val: 75, min: 50, max: 85, step: 5 }) +
      champ({ id: 'scPaquets', label: 'Paquets', type: 'sel', val: 4, opts: [[1, '1'], [2, '2'], [4, '4'], [6, '6'], [8, '8']] }) +
      champ({ id: 'scSessions', label: 'Sessions', val: 500, min: 10, max: 5000, step: 50 }) +
      champ({ id: 'scMains', label: 'Manches par session', val: 1000, min: 50, step: 50 }) +
      champ({ id: 'scSeed', label: 'Graine', val: 7, min: 0, step: 1 }) +
    '</div>' +
    '<details id="scDevBox"><summary>Les déviations appliquées</summary><div id="scDevs"><p class="su-mut">Chargement…</p></div></details>' +
    '<div class="su-row"><button type="button" class="act primary" id="scGo">Lancer</button><button type="button" class="act hidden" id="scStop">Arrêter</button></div>' +
    '<div class="su-prog hidden" id="scProg"><div class="su-bar"><i></i></div><span></span></div>' +
    '<div class="su-res hidden" id="scRes"></div>';

  function strategie() { return window.COMPTAGE && COMPTAGE.STRATEGIE ? COMPTAGE.STRATEGIE : null; }
  function uniteDe(banque) { return window.COMPTAGE && COMPTAGE.uniteSelonBanque ? COMPTAGE.uniteSelonBanque(banque) : 5; }
  function libStrategie() {
    var S = strategie();
    return S && S.libelle ? S.libelle : 'Hi-Lo, vrai compte, rampe 1-2-4-6-8 unités, unité selon le bankroll, Illustrious 18, assurance à +3';
  }
  function dessineStrat() {
    var banque = Math.max(50, n('scBanque', 1000)), u = uniteDe(banque);
    q('#scStrat').innerHTML = 'Stratégie : ' + esc(libStrategie()) + '. Avec ' + eur(banque, 0) + ', l\'unité vaut <b>' + eur(u, 0) +
      '</b> : de ' + eur(u, 0) + ' à ' + eur(8 * u, 0) + ' par manche. Elle se recalcule sur la banque à chaque manche.';
  }
  function dessineDevs() {
    var box = q('#scDevs');
    if (!window.COMPTAGE || !COMPTAGE.DEVIATIONS) { box.innerHTML = '<p class="su-mut">Module de comptage en cours de chargement.</p>'; return; }
    var S = strategie() || {}, g = S.groupe || 'I18', A = num(S.assuranceA) ? S.assuranceA : 3;
    var L = COMPTAGE.DEVIATIONS.filter(function (d) { return d.groupe === g && d.applicable !== false; });
    box.innerHTML = '<ul class="su-devl">' + L.map(function (d) { return '<li>' + esc(moins(d.libelle)) + '</li>'; }).join('') +
      '<li>As de Luigi : assurance si vrai compte ≥ +' + A + ', refusée sinon.</li></ul>';
  }
  function majChampsCompte() {
    q('#scPeneV').textContent = v('scPene') + ' %';
    dessineStrat();
  }
  function paramsCompte(over) {
    var banque = Math.max(50, n('scBanque', 1000)), u = uniteDe(banque);
    var p = {
      mode: 'comptage', seed: Math.round(n('scSeed', 7)), sessions: Math.round(Math.min(5000, Math.max(10, n('scSessions', 200)))),
      mainsMax: Math.round(Math.max(10, n('scMains', 500))), banque: banque, mise: u, systeme: 'plate',
      progression: { apres: 'perte', reculFibo: 2 }, stopWin: 0, stopLoss: banque,
      joueur: { type: 'base', erreur: 0 }, regles: { paquets: +v('scPaquets') || 4, penetration: n('scPene', 75) / 100 },
      echantillon: 25
    };
    if (over) for (var k in over) p[k] = over[k];
    return p;
  }

  /* ================= Onglet 3 : exercice ================= */
  var paneExo = q('#suPaneExo');
  paneExo.innerHTML =
    '<p class="su-intro">Les cartes défilent une par une. Tenez le compte Hi-Lo de tête, puis donnez le total à la fin. Le compte part de 0.</p>' +
    '<div class="su-form">' +
      champ({ id: 'seSrc', label: 'Cartes', type: 'sel', val: 'paquet', opts: [['paquet', 'Un paquet entier (52)'], ['n', 'Nombre de cartes au choix']] }) +
      champ({ id: 'seN', label: 'Nombre de cartes', val: 20, min: 5, max: 312, step: 1 }) +
      champ({ id: 'seVit', label: 'Vitesse', type: 'range', val: 1, min: 0.3, max: 2.5, step: 0.1 }) +
    '</div>' +
    '<div id="seTags" class="su-note"></div>' +
    '<div class="su-row"><button type="button" class="act primary" id="seGo">Commencer</button><button type="button" class="act hidden" id="seStop">Arrêter</button></div>' +
    '<div class="su-exo-stage hidden" id="seStage"></div>' +
    '<div id="seRes"></div>' +
    '<p class="su-note" id="seBest"></p>';

  function majChampsExo() {
    paneExo.querySelector('[data-f=seN]').classList.toggle('hidden', v('seSrc') !== 'n');
    q('#seVitV').textContent = nf(+v('seVit'), 1) + ' s par carte';
    var groupes = {};
    ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'].forEach(function (r) { var t = tagDe(r); (groupes[t] = groupes[t] || []).push(r); });
    q('#seTags').innerHTML = 'Valeurs Hi-Lo : ' + Object.keys(groupes).map(Number).sort(function (a, b) { return b - a; }).map(function (t) { return '<b>' + signe(t) + '</b> ' + groupes[t].join(', '); }).join(' · ');
    afficheRecord();
  }
  function afficheRecord() {
    var b = lsGet(LS_EXO);
    if (!b || !b.essais) { q('#seBest').textContent = 'Aucun essai enregistré.'; return; }
    var t = 'Essais : ' + b.essais + ', comptes justes : ' + (b.justes || 0) + ', meilleure série : ' + (b.meilleureSerie || 0) + '.';
    if (b.record) t += ' Record : ' + b.record.cartes + ' cartes justes à ' + nf(b.record.vitesse, 1) + ' s par carte.';
    q('#seBest').textContent = t;
  }

  var exo = { timer: 0, cartes: [], i: 0, on: false };
  function sabotExo(nb) {
    var R = (window.BJ && BJ.RANKS) || ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'], S = (window.BJ && BJ.SUITS) || ['♠', '♥', '♦', '♣'];
    var paquets = Math.max(1, Math.ceil(nb / 52)), c = [];
    for (var p = 0; p < paquets; p++) for (var s = 0; s < 4; s++) for (var r = 0; r < 13; r++) c.push({ r: R[r], s: S[s] });
    for (var i = c.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = c[i]; c[i] = c[j]; c[j] = t; }
    return c.slice(0, nb);
  }
  function exoStart() {
    exoStop(true);
    var nb = v('seSrc') === 'paquet' ? 52 : Math.round(Math.min(312, Math.max(5, n('seN', 20))));
    exo = { timer: 0, cartes: sabotExo(nb), i: 0, on: true, sys: 'hilo', vit: +v('seVit') || 1 };
    q('#seRes').innerHTML = '';
    q('#seStage').classList.remove('hidden');
    q('#seGo').textContent = 'Recommencer';
    q('#seStop').classList.remove('hidden');
    exoTick();
  }
  function exoTick() {
    if (!exo.on) return;
    if (exo.i >= exo.cartes.length) { exoFin(); return; }
    q('#seStage').innerHTML = carteHTML(exo.cartes[exo.i], true) + '<div class="su-exo-cnt">Carte ' + (exo.i + 1) + ' sur ' + exo.cartes.length + '</div>';
    exo.i++;
    exo.timer = setTimeout(exoTick, Math.round(exo.vit * 1000));
  }
  function exoStop(silence) {
    clearTimeout(exo.timer); exo.timer = 0;
    var etait = exo.on; exo.on = false;
    q('#seStop').classList.add('hidden');
    if (!silence && etait) { q('#seStage').innerHTML = '<div class="su-mut">Exercice arrêté après ' + exo.i + ' cartes.</div>'; }
  }
  function exoFin() {
    exo.on = false; clearTimeout(exo.timer);
    q('#seStop').classList.add('hidden');
    q('#seStage').innerHTML =
      '<div class="su-exo-cnt">' + exo.cartes.length + ' cartes vues. Quel est votre compte ?</div>' +
      '<div class="su-answer"><button type="button" class="su-mini" id="seMoins" aria-label="Moins un">−</button>' +
      '<input type="text" id="seVal" inputmode="numeric" autocomplete="off" value="0" aria-label="Votre compte">' +
      '<button type="button" class="su-mini" id="sePlus" aria-label="Plus un">+</button></div>' +
      '<button type="button" class="act primary" id="seOk">Valider</button>';
    var inp = q('#seVal');
    function lit() { var x = parseInt(String(inp.value).replace('−', '-'), 10); return isFinite(x) ? x : 0; }
    q('#seMoins').onclick = function () { inp.value = moins(String(lit() - 1)); };
    q('#sePlus').onclick = function () { inp.value = String(lit() + 1).replace(/^-/, '−'); };
    q('#seOk').onclick = function () { exoCorrige(lit()); };
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); exoCorrige(lit()); } });
    try { inp.focus({ preventScroll: true }); inp.select(); } catch (e) {}
  }
  function exoCorrige(rep) {
    var sys = 'hilo', rc = 0;
    var seq = exo.cartes.map(function (c) { var t = tagDe(c.r); rc += t; return { c: c, t: t, rc: rc }; });
    var ecart = rep - rc, juste = ecart === 0;
    var b = lsGet(LS_EXO) || { essais: 0, justes: 0, serie: 0, meilleureSerie: 0, record: null };
    b.essais++; if (juste) { b.justes++; b.serie++; } else b.serie = 0;
    b.meilleureSerie = Math.max(b.meilleureSerie || 0, b.serie);
    var nouveau = false;
    if (juste && exo.cartes.length >= 20) {
      var r = b.record;
      if (!r || exo.vit < r.vitesse - 1e-9 || (Math.abs(exo.vit - r.vitesse) < 1e-9 && exo.cartes.length > r.cartes)) { b.record = { cartes: exo.cartes.length, vitesse: exo.vit, systeme: sys, date: new Date().toISOString().slice(0, 10) }; nouveau = true; }
    }
    lsSet(LS_EXO, b);
    q('#seStage').classList.add('hidden');
    // rang de la première erreur possible : où le compte réel croise la réponse pour la dernière fois n'a pas de sens ; on montre la suite complète
    q('#seRes').innerHTML =
      '<p class="su-verdict" id="seVerdict">' + (juste ? '<span class="pos">Compte exact.</span> ' : '<span class="neg">Écart de ' + signe(ecart) + '.</span> ') +
      'Vrai compte : <b>' + signe(rc) + '</b>, votre réponse : <b>' + signe(rep) + '</b>, sur ' + exo.cartes.length + ' cartes à ' + nf(exo.vit, 1) + ' s par carte.' +
      (nouveau ? ' Nouveau record.' : '') + '</p>' +
      '<details><summary>Revoir la suite (valeur et compte après chaque carte)</summary><div class="su-seq">' +
      seq.map(function (x) { return '<span>' + carteHTML(x.c) + signe(x.t) + '<b>' + signe(x.rc) + '</b></span>'; }).join('') + '</div></details>';
    afficheRecord();
  }

  /* ================= moteur : worker, repli, bouchon ================= */
  var moteur = { worker: null, casse: false, jobs: null, cb: null };
  function chargeScript(src) {
    return new Promise(function (ok) {
      var s = el('script'); s.src = src; s.onload = function () { ok(true); }; s.onerror = function () { ok(false); }; document.head.appendChild(s);
    });
  }
  var chargeComptage = null;
  function assureComptage() {
    if (window.COMPTAGE) return Promise.resolve(true);
    if (!chargeComptage) chargeComptage = chargeScript('js/comptage.js').then(function (ok) { if (!ok) chargeComptage = null; return !!window.COMPTAGE; });
    return chargeComptage;
  }
  function nouveauWorker() {
    if (moteur.casse || typeof Worker === 'undefined') return null;
    if (moteur.worker) return moteur.worker;
    try { moteur.worker = new Worker('js/simu-worker.js'); } catch (e) { moteur.casse = true; return null; }
    moteur.worker.onmessage = function (e) { var d = e.data || {}; if (moteur.cb) moteur.cb(d); };
    moteur.worker.onerror = function (e) {
      // script absent ou erreur de chargement : on passe au repli
      if (e && e.preventDefault) e.preventDefault();
      var cb = moteur.cb; moteur.casse = true; try { moteur.worker.terminate(); } catch (x) {} moteur.worker = null;
      if (cb) cb({ type: 'casse', message: (e && e.message) || 'worker indisponible' });
    };
    return moteur.worker;
  }
  var jobSeq = 0;
  // lance un calcul ; rappels onProg(fait,total) et onFin(err, resultat)
  function calcule(params, onProg, onFin) {
    var id = ++jobSeq, fini = false;
    function fin(err, r) { if (fini) return; fini = true; moteur.cb = null; onFin(err, r); }
    var w = nouveauWorker();
    if (w) {
      moteur.cb = function (d) {
        if (d.type === 'casse') { repli(params, onProg, fin); return; }
        if (d.id !== id) return;
        if (d.type === 'progress') onProg(d.fait, d.total);
        else if (d.type === 'result') fin(null, d.resultat);
        else if (d.type === 'erreur') fin(d.message || 'erreur du moteur');
      };
      w.postMessage({ type: 'run', id: id, params: params });
      return { annule: function () { fini = true; moteur.cb = null; try { w.terminate(); } catch (e) {} moteur.worker = null; } };
    }
    var h = { stop: false };
    repli(params, onProg, function (e, r) { if (!h.stop) fin(e, r); });
    return { annule: function () { h.stop = true; fini = true; } };
  }
  var chargeMoteur = null;
  function repli(params, onProg, fin) {
    if (!chargeMoteur) chargeMoteur = assureComptage().then(function () { return window.SIMU ? true : chargeScript('js/simu-moteur.js'); });
    chargeMoteur.then(function () {
      setTimeout(function () {
        if (window.SIMU && SIMU.run) {
          try { fin(null, SIMU.run(params, function (f, t) { onProg(f, t); })); } catch (e) { fin(String(e && e.message || e)); }
        } else bouchon(params, onProg, fin);
      }, 30);
    });
  }
  function bouchon(p, onProg, fin) {
    // résultats fictifs, même forme que le contrat, pour la mise en page seulement
    var rnd = (function (a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; })(p.seed || 1);
    var S = p.sessions, fins = [], courbes = [], k = 0, totMise = 0, totNet = 0, ruines = 0, obj = 0, man = [];
    (function lot() {
      for (var c = 0; c < 50 && k < S; c++, k++) {
        var b = p.banque, cb = [b], mise = p.mise;
        for (var m = 0; m < p.mainsMax && b > 0; m++) {
          var x = rnd(), net = x < 0.43 ? mise : x < 0.52 ? 0 : -mise; if (x < 0.045) net = mise * 1.5;
          b += net; totMise += mise; totNet += net;
          if (k === 0) man.push({ n: m + 1, mise: mise, cartesJoueur: [{ r: '10', s: '♠' }, { r: '7', s: '♥' }], cartesLuigi: [{ r: '9', s: '♦' }, { r: 'K', s: '♣' }], resultat: net > 0 ? 'gain' : net < 0 ? 'perte' : 'égalité', net: net, banque: b, etat: '', rc: m % 7 - 3, vc: (m % 7 - 3) / 2, paquetsRestants: 3, decision: 'S', deviation: null });
          if (p.stopWin && b >= p.banque + p.stopWin) { obj++; break; }
          cb.push(b);
        }
        if (b <= 0) ruines++;
        fins.push(b - p.banque); if (courbes.length < 25) courbes.push(cb);
      }
      onProg(k, S);
      if (k < S) { setTimeout(lot, 0); return; }
      fins.sort(function (a, b) { return a - b; });
      var mn = fins[0], mx = fins[fins.length - 1], nb = 20, bornes = [], comptes = [];
      for (var i = 0; i <= nb; i++) bornes.push(mn + (mx - mn) * i / nb);
      for (i = 0; i < nb; i++) comptes.push(0);
      fins.forEach(function (f) { comptes[Math.min(nb - 1, Math.floor((f - mn) / ((mx - mn) || 1) * nb))]++; });
      var moy = fins.reduce(function (a, b) { return a + b; }, 0) / S, L = 0; courbes.forEach(function (c) { L = Math.max(L, c.length); });
      var cm = []; for (i = 0; i < L; i++) { var s = 0, nn = 0; courbes.forEach(function (c) { s += c[Math.min(i, c.length - 1)]; nn++; }); cm.push(s / nn); }
      var r = { bouchon: true, params: p, sessions: S, ruine: ruines / S, objectif: obj / S, gainMoyen: moy, gainMedian: fins[S >> 1], ecartType: 0, totalMise: totMise, totalNet: totNet, evParMain: totNet / totMise * 100, pireSerie: 9, miseMax: p.mise * 8, dureeMoy: p.mainsMax * 0.8, histo: { bornes: bornes, comptes: comptes }, courbes: courbes, courbeMoyenne: cm, perteEsperee1000: -totNet / totMise * 1000 * p.mise, exemple: { manches: man } };
      if (p.mode === 'comptage') r.comptage = { avantage: 0.6, marge95: 0.4, gainPour100: 3, ecartTypePour100: 110, N0: 30000, pireCreux: -400, histoVC: { '-3': 40, '-2': 80, '-1': 160, '0': 400, '1': 160, '2': 80, '3': 40 }, partAvantage: 0.3 };
      fin(null, r);
    })();
  }

  /* lance une série de calculs (séquentiels) avec une barre commune */
  var lot = null;
  function lanceLot(pref, jobs, onFin) {
    if (lot) lot.annule();
    var prog = q('#' + pref + 'Prog'), barre = prog.querySelector('i'), txt = prog.querySelector('span');
    var go = q('#' + pref + 'Go'), stop = q('#' + pref + 'Stop');
    var poids = jobs.map(function (j) { return j.params.sessions * j.params.mainsMax; }), tot = poids.reduce(function (a, b) { return a + b; }, 0);
    var res = {}, i = 0, fait = 0, t0 = performance.now(), courant = null, l = { annule: function () { if (courant) courant.annule(); fini('Calcul arrêté.'); } };
    lot = l;
    prog.classList.remove('hidden'); stop.classList.remove('hidden'); go.disabled = true; go.textContent = 'Calcul en cours…';
    function affiche(part) {
      var x = Math.min(1, (fait + part) / tot);
      barre.style.width = (x * 100).toFixed(1) + '%';
      txt.textContent = jobs[i] ? jobs[i].label + ' · ' + Math.round(x * 100) + ' %' : '';
    }
    function fini(msg) {
      if (lot === l) lot = null;
      go.disabled = false; go.textContent = 'Relancer'; stop.classList.add('hidden');
      if (msg) { txt.textContent = msg; barre.style.width = '0'; }
      else { prog.classList.add('hidden'); }
    }
    function suivant() {
      if (lot !== l) return;
      if (i >= jobs.length) { fini(); onFin(res, (performance.now() - t0) / 1000); return; }
      var j = jobs[i]; affiche(0);
      courant = calcule(j.params, function (f, t) { if (lot === l) affiche(t ? f / t * poids[i] : 0); }, function (err, r) {
        if (lot !== l) return;
        if (err) { fini('Erreur : ' + err); return; }
        res[j.key] = r; fait += poids[i]; i++; suivant();
      });
    }
    stop.onclick = function () { l.annule(); };
    suivant();
  }

  /* ================= graphiques SVG ================= */
  var graphes = []; // {box, fn} redessinés au redimensionnement
  function graphe(box, fn) { graphes.push({ box: box, fn: fn }); fn(box); }
  function largeur(box) { return Math.max(260, Math.min(860, box.clientWidth || (root.clientWidth - 32) || 340)); }
  window.addEventListener('resize', function () {
    if (root.classList.contains('hidden')) return;
    clearTimeout(graphe.t); graphe.t = setTimeout(function () { graphes = graphes.filter(function (g) { return root.contains(g.box); }); graphes.forEach(function (g) { g.fn(g.box); }); }, 150);
  });

  function courbesSVG(box, courbes, moyenne, banque, opt) {
    opt = opt || {};
    var W = largeur(box), H = W < 500 ? 236 : 276, ml = 48, mr = 10, mt = 10, mb = 42;
    var L = 0, mn = Infinity, mx = -Infinity;
    courbes.concat(moyenne ? [moyenne] : []).forEach(function (c) { L = Math.max(L, c.length); c.forEach(function (x) { if (x < mn) mn = x; if (x > mx) mx = x; }); });
    if (!L) { box.innerHTML = '<p class="su-mut">Pas de courbe.</p>'; return; }
    mn = Math.min(mn, 0, banque); mx = Math.max(mx, banque);
    var yt = ticks(mn, mx, 5); mn = Math.min(mn, yt[0]); mx = Math.max(mx, yt[yt.length - 1]);
    var xt = ticks(0, L - 1, W < 500 ? 4 : 6);
    function X(i) { return ml + (W - ml - mr) * (L > 1 ? i / (L - 1) : 0); }
    function Y(y) { return mt + (H - mt - mb) * (1 - (y - mn) / ((mx - mn) || 1)); }
    function path(c) {
      var pas = Math.max(1, Math.floor(c.length / 400)), d = '';
      for (var i = 0; i < c.length; i += pas) d += (d ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(c[i]).toFixed(1);
      if ((c.length - 1) % pas) d += 'L' + X(c.length - 1).toFixed(1) + ' ' + Y(c[c.length - 1]).toFixed(1);
      return d;
    }
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="' + esc(opt.aria || 'Courbes de banque') + '">';
    yt.forEach(function (t) { s += '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + Y(t) + '" y2="' + Y(t) + '" stroke="rgba(255,255,255,.07)"/><text x="' + (ml - 6) + '" y="' + (Y(t) + 4) + '" text-anchor="end">' + court(t) + '</text>'; });
    xt.forEach(function (t) { s += '<text x="' + X(t) + '" y="' + (H - 24) + '" text-anchor="middle">' + court(t) + '</text>'; });
    if (mn <= 0) s += '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + Y(0) + '" y2="' + Y(0) + '" stroke="rgba(255,90,95,.6)"/>';
    s += '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + Y(banque) + '" y2="' + Y(banque) + '" stroke="rgba(255,255,255,.35)" stroke-dasharray="4 4"/>';
    courbes.forEach(function (c) {
      var f = c[c.length - 1], col = f > banque ? 'rgba(61,220,132,.45)' : f <= 0 ? 'rgba(255,90,95,.45)' : 'rgba(169,176,187,.4)';
      s += '<path d="' + path(c) + '" fill="none" stroke="' + col + '" stroke-width="1.2"/>';
    });
    if (opt.marque != null && courbes[0]) { var mi = Math.min(opt.marque, courbes[0].length - 1); s += '<circle cx="' + X(mi) + '" cy="' + Y(courbes[0][mi]) + '" r="4" fill="#e9c46a"/>'; }
    if (moyenne && moyenne.length) s += '<path d="' + path(moyenne) + '" fill="none" stroke="#e9c46a" stroke-width="2.6"/>';
    s += '<text x="' + ((ml + W - mr) / 2) + '" y="' + (H - 4) + '" text-anchor="middle">' + (opt.xLabel || 'manches jouées') + '</text>';
    box.innerHTML = s + '</svg>';
  }
  function legendeCourbes() {
    return '<div class="su-legend"><span><i style="background:#e9c46a"></i>moyenne</span><span><i style="background:rgba(61,220,132,.8)"></i>finit en gain</span><span><i style="background:rgba(169,176,187,.8)"></i>finit en perte</span><span><i style="background:rgba(255,90,95,.8)"></i>ruine</span><span><i style="background:rgba(255,255,255,.5)"></i>banque de départ (pointillés)</span></div>';
  }
  // barres : items [{x (libellé), y (valeur), col}] ; yFmt
  function barresSVG(box, items, opt) {
    opt = opt || {};
    var W = largeur(box), H = W < 500 ? 190 : 220, ml = 40, mr = 8, mt = 10, mb = 34;
    var mx = Math.max.apply(null, items.map(function (i) { return i.y; }).concat([1e-9]));
    var yt = ticks(0, mx, 4); mx = Math.max(mx, yt[yt.length - 1]);
    var bw = (W - ml - mr) / Math.max(1, items.length);
    function Y(y) { return mt + (H - mt - mb) * (1 - y / mx); }
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="' + esc(opt.aria || 'Histogramme') + '">';
    yt.forEach(function (t) { s += '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + Y(t) + '" y2="' + Y(t) + '" stroke="rgba(255,255,255,.07)"/><text x="' + (ml - 6) + '" y="' + (Y(t) + 4) + '" text-anchor="end">' + (opt.yFmt ? opt.yFmt(t) : court(t)) + '</text>'; });
    var every = Math.max(1, Math.ceil(items.length / Math.floor((W - ml) / 46)));
    items.forEach(function (it, i) {
      var x = ml + i * bw, h = Y(0) - Y(it.y);
      s += '<rect x="' + (x + 1).toFixed(1) + '" y="' + Y(it.y).toFixed(1) + '" width="' + Math.max(1, bw - 2).toFixed(1) + '" height="' + Math.max(0, h).toFixed(1) + '" rx="2" fill="' + (it.col || '#a9b0bb') + '"><title>' + esc(it.titre || it.x) + '</title></rect>';
      if (i % every === 0 || it.forceLbl) s += '<text x="' + (x + bw / 2).toFixed(1) + '" y="' + (H - 16) + '" text-anchor="middle">' + esc(it.x) + '</text>';
    });
    if (opt.xLabel) s += '<text x="' + (W - mr) + '" y="' + (H - 2) + '" text-anchor="end">' + esc(opt.xLabel) + '</text>';
    box.innerHTML = s + '</svg>';
  }
  function histoResultats(box, r) {
    var h = r.histo || {}, B = h.bornes || [], C = h.comptes || [], tot = C.reduce(function (a, b) { return a + b; }, 0) || 1;
    var items = C.map(function (c, i) {
      var a = B[i], b = B[i + 1] != null ? B[i + 1] : (B.length > 1 ? a + (B[1] - B[0]) : a), mil = (a + b) / 2;
      return { x: court(Math.round(a)), y: c / tot, col: b <= 0 ? (a <= -r.params.banque + 1e-9 ? 'rgba(255,90,95,.85)' : 'rgba(255,154,157,.6)') : a >= 0 ? 'rgba(61,220,132,.7)' : 'rgba(233,196,106,.7)', titre: court(a) + ' à ' + court(b) + ' € : ' + c + ' sessions', mil: mil };
    });
    barresSVG(box, items, { yFmt: function (t) { return nf(t * 100, 0) + ' %'; }, xLabel: 'résultat final (€)', aria: 'Histogramme des résultats finaux' });
  }

  /* ================= rendu : systèmes de mise ================= */
  function kv(rows) {
    return '<div class="su-kv">' + rows.filter(Boolean).map(function (r) { return '<div><span>' + r[0] + '</span><b class="' + (r[2] || '') + '">' + r[1] + '</b></div>'; }).join('') + '</div>';
  }
  function cls(x) { return !num(x) ? '' : x > 0 ? 'pos' : x < 0 ? 'neg' : ''; }
  function partGain(r) {
    if (num(r.partGagnante)) return r.partGagnante;
    if (num(r.partGain)) return frac(r.partGain);
    if (num(r.gagnantes)) return frac(r.gagnantes);
    var h = r.histo || {}, B = h.bornes || [], C = h.comptes || [], tot = 0, g = 0;
    C.forEach(function (c, i) { tot += c; if (B[i] >= 0 && (B[i] > 0 || (B[i + 1] || 0) > 0)) g += c; });
    return tot ? g / tot : NaN;
  }
  function bandeauBouchon(r) { return r && r.bouchon ? '<p class="su-stub">Moteur de simulation absent : résultats fictifs, pour la mise en page uniquement.</p>' : ''; }

  function rendMise(res, duree) {
    var r = res.sys, pl = res.plate || (r.params.systeme === 'plate' ? r : null), p = r.params, box = q('#smRes');
    graphes = graphes.filter(function (g) { return !box.contains(g.box); });
    // marge à 95 % de net / misé : écart-type des gains de session × √sessions / total misé
    var bruit = r.totalMise && num(r.ecartType) ? 1.96 * r.ecartType * Math.sqrt(r.sessions) / r.totalMise * 100 : NaN;
    var nom = NOMS_MISE[p.systeme] || p.systeme, ev = r.evParMain, gain = partGain(r), ruine = frac(r.ruine), obj = frac(r.objectif);
    var verdict = 'Sur ' + nf(r.sessions) + ' sessions de ' + nf(p.mainsMax) + ' manches au plus, ' + pc(gain, 0) + ' finissent en gain' +
      (num(r.gainMedian) && r.gainMedian > 0 && num(r.gainMoyen) && r.gainMoyen < r.gainMedian ? ' (souvent de petits gains)' : '') + ', ' + pc(ruine, 1) + ' en ruine. ' +
      'Espérance ' + pp(ev, 2, true) + (num(bruit) ? ' ± ' + pp(bruit, 2) : '') + ' par manche : ' + (p.systeme === 'plate' ? 'c\'est l\'avantage de la maison, sans système pour le masquer.' : 'le système change la forme du risque, pas l\'espérance.');
    if (num(ev) && num(bruit) && ev > -bruit) verdict += ' L\'écart avec l\'avantage théorique de la maison (environ −0,3 % pour ces règles, mesuré sur 8 millions de mains en mise plate) tient au hasard de l\'échantillon : augmentez le nombre de sessions pour le resserrer.';
    if (pl && pl !== r) verdict += ' En mise plate, la même graine donne ' + pp(pl.evParMain, 2, true) + ' par manche et ' + pc(frac(pl.ruine), 1) + ' de ruine.';
    var h = bandeauBouchon(r) +
      '<h2>' + esc(nom) + '</h2>' +
      '<p class="su-verdict" id="smVerdict">' + verdict + '</p>' +
      kv([
        ['Probabilité de ruine', pc(ruine, 1), ruine > 0.05 ? 'neg' : ''],
        ['Probabilité d\'atteindre l\'objectif', p.stopWin ? pc(obj, 1) : 'sans objectif'],
        ['Sessions finies en gain', pc(gain, 1)],
        p.stopLoss && p.stopLoss < p.banque ? ['Stop loss atteint', pc(r.stopLossAtteint, 1)] : null,
        ['Gain moyen par session', eur(r.gainMoyen, 2, true), cls(r.gainMoyen)],
        ['Gain médian par session', eur(r.gainMedian, 2, true), cls(r.gainMedian)],
        ['Espérance par manche (net / misé)', pp(ev, 2, true), cls(ev)],
        ['Avantage de la maison mesuré', pp(num(ev) ? -ev : NaN, 2)],
        ['Pire série de défaites', nf(r.pireSerie) + ' manches'],
        ['Mise maximale atteinte', eur(r.miseMax)],
        ['Durée moyenne d\'une session', nf(r.dureeMoy, 0) + ' manches'],
        ['Total misé', eur(r.totalMise, 0)],
        ['Calcul', nf(duree, 1) + ' s']
      ]) +
      '<h3>Résultats finaux des sessions</h3><div class="su-chart" id="smHisto"></div>' +
      '<h3>25 courbes de banque et la moyenne</h3><div class="su-chart" id="smCourbes"></div>' + legendeCourbes();
    if (pl && pl !== r) {
      h += '<h3>Comparaison avec la mise plate</h3><div class="su-tw"><table class="su-t"><thead><tr><th></th><th>' + esc(nom) + '</th><th>Mise plate</th></tr></thead><tbody>' +
        [['Espérance par manche', pp(r.evParMain, 2, true), pp(pl.evParMain, 2, true)],
         ['Ruine', pc(frac(r.ruine), 1), pc(frac(pl.ruine), 1)],
         ['Objectif atteint', p.stopWin ? pc(frac(r.objectif), 1) : '—', p.stopWin ? pc(frac(pl.objectif), 1) : '—'],
         ['Sessions en gain', pc(partGain(r), 1), pc(partGain(pl), 1)],
         ['Gain moyen', eur(r.gainMoyen, 2, true), eur(pl.gainMoyen, 2, true)],
         ['Gain médian', eur(r.gainMedian, 2, true), eur(pl.gainMedian, 2, true)],
         ['Mise maximale', eur(r.miseMax), eur(pl.miseMax)],
         ['Total misé', eur(r.totalMise, 0), eur(pl.totalMise, 0)],
         ['Perte nette totale', eur(r.totalNet, 0, true), eur(pl.totalNet, 0, true)]
        ].map(function (x) { return '<tr><th>' + x[0] + '</th><td>' + x[1] + '</td><td>' + x[2] + '</td></tr>'; }).join('') + '</tbody></table></div>' +
        '<p class="su-note">Le système fait miser davantage (total misé plus élevé) : à espérance par manche égale, la perte totale grossit avec le volume misé.</p>';
    }
    var miseMoy = r.totalMise ? r.totalMise / (r.manches || (r.dureeMoy * r.sessions) || 1) : NaN;
    var pe = num(r.perteEsperee1000) ? r.perteEsperee1000 : (num(ev) ? -ev / 100 * 1000 * p.mise : NaN);
    h += '<h3>Et en vrai ?</h3><p>Pour 1 000 manches à ' + eur(p.mise) + ', la perte espérée est d\'environ <b>' + eur(Math.abs(pe), 0) + '</b>' +
      (num(pe) && pe < 0 ? ' (gain, la simulation est trop courte pour conclure)' : '') + '. Avec ' + esc(nom.toLowerCase()) + ', la mise moyenne est de ' +
      eur(miseMoy, 2) + ' : la perte suit le montant réellement misé, soit environ ' +
      eur(num(r.netMoyenParManche) ? -r.netMoyenParManche * 1000 : (num(ev) ? -ev / 100 * 1000 * miseMoy : NaN), 0) + ' pour 1 000 manches jouées avec ce système.</p>' +
      '<p class="su-note">Un joueur qui gagne souvent un peu et perd rarement beaucoup a la même espérance qu\'un joueur qui mise plat ; seule la stratégie de base réduit la perte, aucun système de mise ne l\'annule.</p>';
    h += '<h3>Pas à pas : la session exemple</h3><div id="smStep"></div>';
    box.innerHTML = h; box.classList.remove('hidden');
    graphe(q('#smHisto'), function (b) { histoResultats(b, r); });
    graphe(q('#smCourbes'), function (b) { courbesSVG(b, r.courbes || [], r.courbeMoyenne, p.banque, { aria: '25 courbes de banque' }); });
    pasAPas(q('#smStep'), r, 'sys');
  }

  /* ---------------- pas à pas commun ---------------- */
  function fibo(n) { var f = [1, 1]; while (f.length < n) f.push(f[f.length - 1] + f[f.length - 2]); return f.slice(0, n); }
  function libResultat(x, net) {
    var s = String(x == null ? '' : x), c = net > 0 ? 'w' : net < 0 ? 'l' : 'p';
    var map = { win: 'Gagné', gain: 'Gagné', lose: 'Perdu', perte: 'Perdu', push: 'Égalité', egalite: 'Égalité', bj: 'Blackjack', blackjack: 'Blackjack', bust: 'Brûlé' };
    return '<span class="su-res-' + c + '">' + esc(map[s.toLowerCase()] || s || (net > 0 ? 'Gagné' : net < 0 ? 'Perdu' : 'Égalité')) + '</span>';
  }
  function etatHTML(etat, m, p) {
    if (p.systeme === 'fibonacci' && p.mode !== 'comptage') {
      var F = fibo(14), u = p.mise, cran = -1;
      var mc = typeof etat === 'string' && etat.match(/cran (\d+)/);
      if (mc) cran = +mc[1] - 1;
      else if (etat && num(etat.cran)) cran = etat.cran; else if (etat && num(etat.index)) cran = etat.index; else if (etat && num(etat.i)) cran = etat.i;
      if (cran < 0) { var k = Math.round(m.mise / u); for (var i = 0; i < F.length; i++) if (F[i] === k) { cran = i; if (i > 0) break; } }
      return '<div class="su-note">Suite Fibonacci (mise en euros), cran courant en or :</div><div class="su-fibo">' +
        F.map(function (f, i) { return '<span' + (i === cran ? ' class="cur"' : '') + '>' + nf(f * u) + '</span>'; }).join('') + '</div>' +
        (m.etatApres ? '<div class="su-note">Après la manche : ' + esc(m.etatApres) + '</div>' : '');
    }
    if (etat == null || etat === '') return '';
    var t = Array.isArray(etat) ? etat.join(' · ') : typeof etat === 'object' ? Object.keys(etat).map(function (k) { var x = etat[k]; return k + ' : ' + (Array.isArray(x) ? x.join(' · ') : x); }).join(' ; ') : String(etat);
    return '<div class="su-note">Avant la manche : ' + esc(t) + (m.etatApres && m.etatApres !== t ? '<br>Après : ' + esc(m.etatApres) : '') + '</div>';
  }
  function decisionHTML(m, p) {
    var d = m.decision, base = null, joue = null;
    if (d && typeof d === 'object') { base = d.base; joue = d.compte || d.joue || d.base; } else if (typeof d === 'string') { joue = d.trim() ? d.trim().split(/\s+/) : []; } else if (d) { joue = d; }
    function lib(a) { if (Array.isArray(a)) return a.map(lib).join(', '); return ACTIONS[a] || a || '—'; }
    var coups = joue && joue.length ? 'Coups joués : <b>' + esc(lib(joue)) + '</b>' : 'Aucun coup à jouer (blackjack ou blackjack de Luigi)';
    if (m.deviation) { var dv = typeof m.deviation === 'string' ? m.deviation : (m.deviation.libelle || m.deviation.id); return coups + '. <span style="color:var(--gold)">Déviation appliquée : ' + esc(dv) + '</span>'; }
    return coups + (p.mode === 'comptage' ? ', stratégie de base (aucune déviation déclenchée).' : '.');
  }
  function pasAPas(box, r, genre) {
    var M = (r.exemple && r.exemple.manches) || [], p = r.params;
    if (!M.length) { box.innerHTML = '<p class="su-mut">Pas de session exemple dans ce résultat.</p>'; return; }
    var i = 0, pref = genre === 'cpt' ? 'ct' : 'sp';
    box.innerHTML = '<div class="su-step">' +
      '<div class="su-step-h"><button type="button" class="su-mini" id="' + pref + 'Prev" aria-label="Manche précédente">‹ Précédente</button>' +
      '<strong id="' + pref + 'Lbl"></strong>' +
      '<button type="button" class="su-mini" id="' + pref + 'Next" aria-label="Manche suivante">Suivante ›</button></div>' +
      '<input type="range" id="' + pref + 'Pos" min="0" max="' + (M.length - 1) + '" value="0" aria-label="Position dans la session">' +
      '<div id="' + pref + 'Body"></div></div>' +
      '<div class="su-chart" id="' + pref + 'Mini"></div>';
    var courbe = [p.banque].concat(M.map(function (m) { return m.banque; }));
    function aff() {
      var m = M[i];
      q('#' + pref + 'Lbl').textContent = 'Manche ' + (m.n || i + 1) + ' sur ' + M.length;
      q('#' + pref + 'Prev').disabled = i === 0; q('#' + pref + 'Next').disabled = i === M.length - 1;
      q('#' + pref + 'Pos').value = i;
      var g = [['Mise jouée', eur(m.mise)], ['Résultat', libResultat(m.resultat, m.net)], ['Net', '<b class="' + cls(m.net) + '">' + eur(m.net, null, true) + '</b>'], ['Banque', '<b>' + eur(m.banque) + '</b>']];
      if (genre === 'cpt') {
        var pr = num(m.paquetsRestants) ? m.paquetsRestants : NaN, total = (p.regles && p.regles.paquets || 4) * 52;
        var mv = typeof m.etat === 'string' && m.etat.match(/VC (-?\d+)/);
        var vcA = mv ? +mv[1] : num(m.vc) ? (m.vc < 0 ? Math.ceil(m.vc) : Math.floor(m.vc)) : NaN, conseil = NaN;
        var bAv = num(m.banqueAvant) ? m.banqueAvant : (i > 0 ? M[i - 1].banque : p.banque);
        var uA = num(m.unite) ? m.unite : uniteDe(bAv);
        if (window.COMPTAGE && COMPTAGE.miseStrategie && num(vcA)) { try { conseil = COMPTAGE.miseStrategie(vcA, bAv); } catch (e) {} }
        g = [['Running count', '<b>' + (num(m.rc) ? signe(m.rc) : '—') + '</b>'], ['Vrai compte', '<b>' + (num(m.vc) ? moins(nf(m.vc, 1)) : '—') + '</b>'],
          ['Paquets restants', num(pr) ? nf(pr, 2) : '—'], ['Cartes sorties du sabot', num(pr) ? nf(Math.max(0, total - Math.round(pr * 52))) : '—'],
          ['Unité', eur(uA, 0)], ['Mise conseillée', num(conseil) ? eur(conseil) : '—']].concat(g);
        if (m.assurance) g.push(['Assurance', eur(m.assurance.mise) + ', <b class="' + cls(m.assurance.net) + '">' + eur(m.assurance.net, null, true) + '</b>']);
      }
      q('#' + pref + 'Body').innerHTML =
        '<div class="su-cards"><div><small>Vous</small>' + mainsHTML(m.cartesJoueur) + '</div><div><small>Luigi</small>' + mainsHTML(m.cartesLuigi) + '</div></div>' +
        (genre === 'cpt' || m.decision ? '<div class="su-note" style="font-size:14px">' + decisionHTML(m, p) + '</div>' : '') +
        '<div class="su-step-g">' + g.map(function (x) { return '<div><span>' + x[0] + '</span>' + x[1] + '</div>'; }).join('') + '</div>' +
        (genre === 'sys' ? etatHTML(m.etat, m, p) : '');
      courbesSVG(q('#' + pref + 'Mini'), [courbe], null, p.banque, { marque: i + 1, aria: 'Banque de la session exemple' });
    }
    q('#' + pref + 'Prev').onclick = function () { if (i > 0) { i--; aff(); } };
    q('#' + pref + 'Next').onclick = function () { if (i < M.length - 1) { i++; aff(); } };
    q('#' + pref + 'Pos').oninput = function () { i = +this.value; aff(); };
    graphes.push({ box: q('#' + pref + 'Mini'), fn: function () { aff(); } });
    aff();
  }

  /* ================= rendu : comptage ================= */
  function rendCompte(res, duree) {
    var r = res.cpt, c = r.comptage || {}, pl = res.plate, fb = res.fibo, t50 = res.cpt50, p = r.params, box = q('#scRes');
    graphes = graphes.filter(function (g) { return !box.contains(g.box); });
    var base = pl ? pl.evParMain : NaN, av = num(c.avantage) ? c.avantage : r.evParMain, mg = c.marge95;
    var sig = num(av) && num(mg) && av - mg > 0;
    var verdict = 'Avec la stratégie du jeu à ' + nf(p.regles.penetration * 100) + ' % de pénétration, l\'avantage mesuré est de <b>' + pp(av, 2, true) + ' ± ' + pp(mg, 2) + '</b> (marge à 95 %), contre ' + pp(base, 2, true) + ' en mise plate avec la stratégie de base seule. ' +
      (sig ? 'L\'avantage est réel mais faible' + (num(c.N0) && c.N0 > 0 ? ' : il faut environ ' + nf(c.N0) + ' manches pour qu\'il dépasse la variance.' : '.') : 'Sur cet échantillon, l\'avantage ne se distingue pas de zéro : la variance domine.') +
      (t50 ? ' Si Luigi remélange à la moitié du sabot, il tombe à ' + pp(t50.comptage ? t50.comptage.avantage : t50.evParMain, 2, true) + '.' : '');
    var hv = c.histoVC || {}, totVC = 0; Object.keys(hv).forEach(function (k) { totVC += hv[k]; });
    var h = bandeauBouchon(r) + '<h2>Comptage Hi-Lo, stratégie du jeu</h2>' +
      '<p class="su-note">' + esc(c.strategie || libStrategie()) + '. Unité de départ : ' + eur(p.mise, 0) + ' pour ' + eur(p.banque, 0) + '.</p>' +
      '<p class="su-verdict" id="scVerdict">' + verdict + '</p>' +
      kv([
        ['Avantage du joueur', pp(av, 2, true) + ' ± ' + pp(mg, 2), cls(av)],
        ['Stratégie de base seule', pp(base, 2, true), cls(base)],
        ['Gain moyen par 100 manches', eur(c.gainPour100, 2, true), cls(c.gainPour100)],
        ['Écart-type par 100 manches', eur(c.ecartTypePour100, 0)],
        ['Probabilité de ruine', pc(frac(r.ruine), 1)],
        ['N0 (manches pour que le gain égale un écart-type)', num(c.N0) && c.N0 > 0 ? nf(c.N0) : 'sans objet (avantage ≤ 0)'],
        ['Pire creux (du plus haut au plus bas)', num(c.pireCreux) ? eur(-Math.abs(c.pireCreux), 0) : '—', 'neg'],
        ['Manches jouées à avantage positif', pc(frac(c.partAvantage), 1)],
        ['Mise moyenne par manche', eur(r.manches ? r.totalMise / r.manches : NaN, 2)],
        ['Mise maximale', eur(r.miseMax)],
        ['Assurances prises', num(c.assurancesPrises) ? nf(c.assurancesPrises) + ' (net ' + eur(c.netAssurance, 0, true) + ')' : '—'],
        ['Calcul', nf(duree, 1) + ' s']
      ]) +
      '<h3>25 courbes de banque et la moyenne</h3><div class="su-chart" id="scCourbes"></div>' + legendeCourbes() +
      '<h3>Répartition du vrai compte</h3><div class="su-chart" id="scHistoVC"></div>';
    function col(x) { return x ? [pp(x.comptage && num(x.comptage.avantage) ? x.comptage.avantage : x.evParMain, 2, true), eur(x.gainMoyen, 2, true), pc(frac(x.ruine), 1), eur(x.miseMax), eur(x.totalNet, 0, true)] : ['—', '—', '—', '—', '—']; }
    var a = col(pl), b = col(fb), d = col(r);
    h += '<h3>Côte à côte : mêmes cartes, trois façons de miser</h3><div class="su-tw"><table class="su-t"><thead><tr><th></th><th>Mise plate</th><th>Fibonacci</th><th>Comptage</th></tr></thead><tbody>' +
      ['Espérance par manche', 'Gain moyen par session', 'Ruine', 'Mise maximale', 'Net total'].map(function (lbl, i) { return '<tr><th>' + lbl + '</th><td>' + a[i] + '</td><td>' + b[i] + '</td><td>' + d[i] + '</td></tr>'; }).join('') +
      '</tbody></table></div>';
    var av50 = t50 ? (t50.comptage && num(t50.comptage.avantage) ? t50.comptage.avantage : t50.evParMain) : NaN, mg50 = t50 && t50.comptage ? t50.comptage.marge95 : NaN;
    h += '<div class="su-limites"><h3 style="margin-top:4px">Limites</h3><ul>' +
      '<li>Variance : l\'écart-type par 100 manches (' + eur(c.ecartTypePour100, 0) + ') est ' + (num(c.gainPour100) && c.gainPour100 > 0 ? 'environ ' + nf(c.ecartTypePour100 / c.gainPour100, 0) + ' fois' : 'bien') + ' plus grand que le gain moyen (' + eur(c.gainPour100, 2, true) + '). Une session de quelques centaines de manches est un tirage au sort.</li>' +
      '<li>L\'avantage porte sur le montant misé, pas sur la banque : ' + pp(av, 2, true) + ' de ' + eur(r.manches ? r.totalMise / r.manches : NaN, 2) + ' misés en moyenne, soit ' + eur(num(r.netMoyenParManche) ? r.netMoyenParManche : NaN, 2, true) + ' par manche à ' + nf(p.regles.penetration * 100) + ' % de pénétration.</li>' +
      '<li>Luigi remélange par défaut à 50 % du sabot. Relancé à 50 % avec la même stratégie : <b class="' + cls(av50) + '">' + pp(av50, 2, true) + (num(mg50) ? ' ± ' + pp(mg50, 2) : '') + '</b>' + (num(av50) && av50 < 0 ? ', soit un désavantage : le comptage ne paie plus.' : '.') + '</li>' +
      (num(c.N0) && c.N0 > 0 ? '<li>N0 = ' + nf(c.N0) + ' manches : en dessous, la chance pèse plus que la compétence, soit environ ' + nf(c.N0 / 80, 0) + ' heures de jeu à 80 manches par heure.</li>' : '<li>Avantage nul ou négatif : N0 n\'existe pas, aucune durée de jeu ne rend le comptage rentable avec ces réglages.</li>') +
      '</ul></div>';
    h += '<h3>Suivre une partie</h3><p class="su-note">Rejouez la première session manche par manche : compte courant, vrai compte, unité, mise de la stratégie, assurance et décision.</p><div id="scStep"></div>';
    box.innerHTML = h; box.classList.remove('hidden');
    graphe(q('#scCourbes'), function (bx) { courbesSVG(bx, r.courbes || [], r.courbeMoyenne, p.banque, { aria: '25 courbes de banque, comptage' }); });
    var cles = Object.keys(hv).map(Number).filter(function (x) { return isFinite(x); }).sort(function (x, y) { return x - y; });
    if (cles.length) {
      var lo = Math.max(cles[0], -8), hi = Math.min(cles[cles.length - 1], 8), items = [];
      for (var k = lo; k <= hi; k++) {
        var cnt = 0; cles.forEach(function (x) { if ((k === lo && x <= lo) || (k === hi && x >= hi) || x === k) cnt += hv[x]; });
        items.push({ x: (k === lo && cles[0] < lo ? '≤' : k === hi && cles[cles.length - 1] > hi ? '≥' : '') + signe(k), y: cnt / (totVC || 1), col: k > 0 ? 'rgba(61,220,132,.7)' : k < 0 ? 'rgba(255,154,157,.6)' : 'rgba(169,176,187,.6)', forceLbl: true });
      }
      graphe(q('#scHistoVC'), function (bx) { barresSVG(bx, items, { yFmt: function (t) { return nf(t * 100, 0) + ' %'; }, xLabel: 'vrai compte', aria: 'Répartition du vrai compte' }); });
    } else q('#scHistoVC').innerHTML = '<p class="su-mut">Pas de données.</p>';
    pasAPas(q('#scStep'), r, 'cpt');
  }

  /* ================= actions ================= */
  q('#smGo').onclick = function () {
    var p = paramsMise(), jobs = [{ key: 'sys', label: NOMS_MISE[p.systeme], params: p }];
    if (p.systeme !== 'plate') jobs.push({ key: 'plate', label: 'Mise plate', params: paramsMise('plate') });
    lanceLot('sm', jobs, rendMise);
  };
  q('#scGo').onclick = function () {
    assureComptage().then(function () {
      var p = paramsCompte();
      var plate = paramsCompte({ mode: 'systeme', systeme: 'plate' }); delete plate.comptage;
      var fb = paramsCompte({ mode: 'systeme', systeme: 'fibonacci' }); delete fb.comptage;
      var p50 = paramsCompte({ regles: { paquets: p.regles.paquets, penetration: 0.5 } });
      lanceLot('sc', [
        { key: 'cpt', label: 'Comptage', params: p },
        { key: 'plate', label: 'Mise plate', params: plate },
        { key: 'fibo', label: 'Fibonacci', params: fb },
        { key: 'cpt50', label: 'Comptage à 50 %', params: p50 }
      ], rendCompte);
    });
  };
  q('#seGo').onclick = exoStart;
  q('#seStop').onclick = function () { exoStop(false); };

  root.addEventListener('input', function (e) {
    var id = e.target.id || '';
    if (/^sm/.test(id)) majChampsMise();
    else if (/^sc/.test(id)) majChampsCompte();
    else if (/^se/.test(id)) majChampsExo();
  });
  root.addEventListener('change', function (e) {
    var id = e.target.id || '';
    if (/^sm/.test(id)) majChampsMise(); else if (/^sc/.test(id)) majChampsCompte(); else if (/^se/.test(id)) majChampsExo();
  });

  /* ---------------- onglets ---------------- */
  var PANES = { mise: '#suPaneMise', compte: '#suPaneCompte', exo: '#suPaneExo' };
  function onglet(t) {
    qa('.su-tabs .tab').forEach(function (b) { var on = b.dataset.tab === t; b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
    Object.keys(PANES).forEach(function (k) { q(PANES[k]).classList.toggle('hidden', k !== t); });
    if (t !== 'exo' && exo.on) exoStop(false);
    q('#simuScroll').scrollTop = 0;
    if (t === 'compte' || t === 'exo') assureComptage().then(function () { dessineDevs(); majChampsCompte(); majChampsExo(); });
    // les graphiques de l'onglet devenu visible prennent leur largeur réelle
    setTimeout(function () { graphes.forEach(function (g) { if (root.contains(g.box) && g.box.offsetParent) g.fn(g.box); }); }, 0);
  }
  qa('.su-tabs .tab').forEach(function (b) { b.addEventListener('click', function () { onglet(b.dataset.tab); }); });

  /* ---------------- ouverture / fermeture ---------------- */
  var focusAvant = null;
  function ouvrir(t) {
    if (!root.parentNode) document.body.appendChild(root);
    // fermer un menu déroulant éventuellement ouvert (menus.js écoute pointerdown hors .mgrp)
    try { root.dispatchEvent(new Event('pointerdown', { bubbles: true })); } catch (e) {}
    focusAvant = document.activeElement;
    root.classList.remove('hidden');
    if (t) onglet(t);
    try { root.focus({ preventScroll: true }); } catch (e) {}
  }
  function fermer() {
    if (root.classList.contains('hidden')) return;
    exoStop(true);
    root.classList.add('hidden');
    if (focusAvant && focusAvant.focus && document.contains(focusAvant)) { try { focusAvant.blur(); } catch (e) {} }
  }
  q('#simuClose').onclick = fermer;
  // clavier : Échap ferme ; aucune touche n'atteint le jeu tant que l'écran est ouvert
  window.addEventListener('keydown', function (e) {
    if (root.classList.contains('hidden')) return;
    if (e.key === 'Escape' || e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); fermer(); return; }
    if (!(e.target instanceof Node) || !root.contains(e.target)) { e.stopImmediatePropagation(); if (e.code === 'Space') e.preventDefault(); }
  }, true);
  root.addEventListener('keydown', function (e) { e.stopPropagation(); });
  root.addEventListener('keyup', function (e) { e.stopPropagation(); });

  // init des champs
  majChampsMise(); majChampsCompte(); majChampsExo();

  function attacheBouton() {
    var b = document.getElementById('btnSimu');
    if (b && !b.dataset.simu) { b.dataset.simu = '1'; b.addEventListener('click', function () { ouvrir(); }); }
    return !!b;
  }
  if (!attacheBouton()) document.addEventListener('DOMContentLoaded', attacheBouton);
  var qs = (location.search || '').match(/[?&]simu=([^&]*)/);
  if (qs && qs[1] !== '0') {
    var t = { compte: 'compte', comptage: 'compte', exo: 'exo' }[decodeURIComponent(qs[1])];
    ouvrir(t);
  }

  window.SIMU_UI = { ouvrir: ouvrir, fermer: fermer, onglet: onglet, estOuvert: function () { return !root.classList.contains('hidden'); }, _moteur: moteur };
})();
