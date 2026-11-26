/* Table à 3 joueurs : les deux bots assis à côté d'Eliot (logique pure + écrans « Joueurs à la table » et « Bilan de la table »).
   - Compteur : Hi-Lo sur le vrai sabot (toutes les cartes visibles de la table), vrai compte tronqué (COMPTAGE.tronque),
     mise = COMPTAGE.miseStrategie(vc, banque du bot), décisions = COMPTAGE.decision (déviations), assurance à VC ≥ 3.
   - Progressif : Fibonacci progressif base 5 € (comme SIMU : un cran de plus après une perte, deux de moins après un gain,
     rien sur égalité), stratégie de base (BJ.optimal), jamais d'assurance.
   Le jeu (index.html) gère la 3D, les jetons et le déroulé ; ce fichier ne dessine que les deux écrans DOM.
   AUCUN suivi : ce fichier n'appelle jamais TRACK (le suivi ne concerne qu'Eliot).
   Clés localStorage : bj-table (qui joue, banque de départ des bots), bj-table-stats (banques, cran Fibonacci, bilans, courbe de session).
   Ne touche jamais à bj-trainer-v2 (banque d'Eliot). Expose window.BOTS. */
(function () {
  'use strict';
  var LS = {
    get: function (k, d) { try { var v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  };
  var K_TABLE = 'bj-table', K_STATS = 'bj-table-stats', MISE_MIN = 5, UNITE = 5, DEPART = 100;
  // suite de Fibonacci identique à SIMU.FIB (js/simu-moteur.js) : 1, 1, 2, 3, 5, 8…
  var FIB = (function () { var f = []; f[0] = 1; f[1] = 1; for (var i = 2; i < 60; i++) f[i] = f[i - 1] + f[i - 2]; return f; })();
  var RECUL = 2;
  var DEF = {
    cpt: { id: 'cpt', nom: 'Compteur', desc: 'Compte les cartes en Hi-Lo, mise selon le vrai compte (1, 2, 4, 6 ou 8 unités, unité calculée sur sa banque), applique les Illustrious 18 et prend l\'assurance à partir d\'un vrai compte de +3.' },
    pro: { id: 'pro', nom: 'Progressif', desc: 'Fibonacci progressif, base 5 € : un cran de plus après une perte, deux de moins après un gain. Stratégie de base, jamais d\'assurance.' }
  };
  var ORDRE = ['cpt', 'eliot', 'pro'];   // ordre de la table, de la droite de Luigi (gauche de l'écran) vers sa gauche
  var NOMS = { eliot: 'Toi', cpt: 'Compteur', pro: 'Progressif' };

  /* ---------- réglages : qui joue ---------- */
  var cfg = Object.assign({ eliot: true, cpt: false, pro: false, depart: DEPART }, LS.get(K_TABLE, {}));   // 07/11 : Eliot seul par défaut
  if (!cfg.eliot && !cfg.cpt && !cfg.pro) cfg.eliot = true;   // au moins un joueur actif
  if (!(cfg.depart >= MISE_MIN)) cfg.depart = DEPART;
  // 05/11 : départ par défaut 500 € -> 100 € (comme Eliot). Seul le réglage enregistré à l'ancien défaut change ; les banques des bots déjà en cours ne bougent pas.
  if (!cfg.v100) { if (cfg.depart === 500) cfg.depart = DEPART; cfg.v100 = 1; try { if (localStorage.getItem(K_TABLE) !== null) saveCfg(); } catch (e) {} }
  // 07/11 : Eliot seul par défaut. L'ancien défaut enregistré (les 3 joueurs) passe en solo une seule fois ; un choix d'un seul bot est gardé, banques des bots intactes.
  if (!cfg.solo) { if (cfg.eliot && cfg.cpt && cfg.pro) { cfg.cpt = false; cfg.pro = false; } cfg.solo = 1; try { if (localStorage.getItem(K_TABLE) !== null) saveCfg(); } catch (e) {} }
  function saveCfg() { LS.set(K_TABLE, cfg); }

  /* ---------- état persistant des bots et bilans ---------- */
  function vide() { return { net: 0, mains: 0, haut: null, bas: null }; }
  var st = LS.get(K_STATS, null);
  if (!st || typeof st !== 'object') st = {};
  st.bots = st.bots || {};
  ['cpt', 'pro'].forEach(function (id) {
    var b = st.bots[id] || (st.bots[id] = {});
    if (!(typeof b.bank === 'number' && isFinite(b.bank) && b.bank >= 0)) b.bank = cfg.depart;
    if (!(b.k >= 0)) b.k = 0;
  });
  st.joueurs = st.joueurs || {};
  ['eliot', 'cpt', 'pro'].forEach(function (id) { st.joueurs[id] = Object.assign(vide(), st.joueurs[id] || {}); });
  st.session = st.session || { pts: [], dep: {} };
  function saveStats() { LS.set(K_STATS, st); }

  /* ---------- compteur Hi-Lo du bot (sabot réel, partagé) ---------- */
  var C = function () { return window.COMPTAGE; };
  var cpt = null, vues = [], ecoute = null;
  function melange(paquets) { cpt = C() ? C().compteur({ systeme: 'hilo', paquets: paquets || 4 }) : null; vues = []; }
  function voir(carte) { vues.push(carte); if (cpt) cpt.voir(carte); if (ecoute) try { ecoute(carte); } catch (e) {} }   // ecoute : panneau « Suivre le compteur »
  function running() { return cpt ? cpt.running : 0; }
  // vrai compte tronqué vers zéro, sur les cartes qui restent dans le sabot (même convention que COMPTEUR)
  function vc(restantes, rc) { if (!C()) return 0; var r = rc === undefined ? running() : rc; return C().tronque(r / C().paquetsRestants(restantes)); }

  /* ---------- décisions (pures : utilisées par la vraie partie ET par le rejeu contrefactuel d'Eliot) ---------- */
  // compteur : LA stratégie du jeu (COMPTAGE.miseStrategie : rampe 1/2/4/6/8 unités sur l'unité de SON bankroll)
  function nominal(id, v) { return id === 'cpt' ? C().miseStrategie(v, st.bots.cpt.bank) : FIB[st.bots.pro.k] * UNITE; }
  // mise de la manche (0 = le bot ne peut pas jouer : moins de 5 € en banque)
  function mise(id, restantes) {
    var bank = st.bots[id].bank; if (bank < MISE_MIN) return 0;
    var m = nominal(id, vc(restantes));
    if (m > bank) m = bank;
    if (m < MISE_MIN) m = MISE_MIN;
    return m;
  }
  // coup du bot ; ctx = { vc } (vrai compte au moment de la décision, pour le compteur)
  function decide(id, cartes, up, cd, cs, v) {
    if (id === 'cpt') return C().decision(cartes, up, v, { canDouble: cd, canSplit: cs }).compte;
    return window.BJ.optimal(cartes, up, cd, cs);
  }
  function assurance(id, v) { return id === 'cpt' && v >= 3; }
  // tags Hi-Lo (pour le compte simulé du rejeu)
  function tag(c) { return C() ? C().tag('hilo', c) : 0; }

  /* ---------- fin de manche : banque, Fibonacci, bilans ---------- */
  function setBank(id, b) { st.bots[id].bank = Math.min(1e9, Math.round(b * 100) / 100); }   // plafond : 1 milliard
  function finManche(id, net) {
    if (id === 'pro' && net !== 0) {   // progression Fibonacci (comme SIMU) : perte -> cran suivant, gain -> recule de 2
      var b = st.bots.pro;
      if (net < 0) { if (b.k < FIB.length - 1) b.k++; } else b.k = Math.max(0, b.k - RECUL);
    }
  }
  function noteJoueur(id, net, bank) {
    var j = st.joueurs[id]; j.net = Math.round((j.net + net) * 100) / 100; j.mains++;
    j.haut = j.haut === null ? bank : Math.max(j.haut, bank); j.bas = j.bas === null ? bank : Math.min(j.bas, bank);
  }
  // un point de courbe par manche : banque de chaque joueur assis (null s'il n'est pas à la table)
  function point(banks, sansSauver) {
    var s = st.session; s.pts.push([banks.eliot === undefined ? null : banks.eliot, banks.cpt === undefined ? null : banks.cpt, banks.pro === undefined ? null : banks.pro]);
    if (s.pts.length > 600) s.pts.splice(1, s.pts.length - 600);
    if (!sansSauver) saveStats();   // mode spectateur accéléré : sauvegarde groupée (BOTS.sauver) une fois par tranche
  }
  // nouvelle session (entrée à la table) : départ de la courbe
  function nouvelleSession(eliotBank) {
    st.session = { pts: [], dep: { eliot: eliotBank, cpt: st.bots.cpt.bank, pro: st.bots.pro.bank }, debut: Date.now() };
    saveStats();
  }
  function remettreBanques() {
    ['cpt', 'pro'].forEach(function (id) { st.bots[id].bank = cfg.depart; st.bots[id].k = 0; st.session.dep[id] = cfg.depart; });
    saveStats();
  }

  /* ---------- écrans ---------- */
  var H = null;   // crochets fournis par le jeu
  var eur = function (x) { return (Math.round(x * 100) / 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 }) + ' €'; };
  var sgn = function (x) { return (x > 0 ? '+' : x < 0 ? '−' : '') + eur(Math.abs(x)); };
  var css = `
#seatsPanel,#tableStats{position:fixed;inset:0;z-index:13;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(7,9,13,.82)}
#seatsPanel.hidden,#tableStats.hidden{display:none}
#seatsPanel .intro-card,#tableStats .intro-card{max-width:560px}
.seat-body{padding:18px 22px 8px;overflow-y:auto;-webkit-overflow-scrolling:touch;touch-action:pan-y}
.seat-body h2{font-family:"Playfair Display",Georgia,serif;color:var(--gold);margin:0 0 6px}
.seat-body p{color:var(--muted);margin:0 0 12px;font-size:14px;line-height:1.45}
.seat-opt{display:flex;gap:12px;align-items:flex-start;padding:12px;border:1px solid var(--line);border-radius:14px;margin:0 0 8px;cursor:pointer;background:rgba(255,255,255,.03)}
.seat-opt input{width:22px;height:22px;margin:2px 0 0;accent-color:#e9c46a;flex:none}
.seat-opt b{display:block;font-size:16px}
.seat-opt span{display:block;color:var(--muted);font-size:13px;line-height:1.4;margin-top:2px}
.seat-opt em{font-style:normal;color:var(--gold);font-weight:700}
.seat-err{color:var(--bad);font-weight:700;font-size:14px;min-height:20px;margin:4px 0}
.seat-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:10px 0 4px}
.seat-row label{font-weight:700;font-size:14px}
.ts-grid{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums;font-size:14px;margin:6px 0 12px}
.ts-grid th,.ts-grid td{padding:7px 6px;text-align:right;border-bottom:1px solid var(--line)}
.ts-grid th:first-child,.ts-grid td:first-child{text-align:left}
.ts-grid thead th{font-size:10px;letter-spacing:.1em;text-transform:uppercase;color:var(--muted);font-weight:700}
.ts-grid .pos{color:var(--good)}.ts-grid .neg{color:#ff9a9d}
.ts-key{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:7px;vertical-align:0}
.ts-chart{width:100%;height:auto;display:block;background:rgba(255,255,255,.03);border:1px solid var(--line);border-radius:12px}
.ts-note{color:var(--muted);font-size:12px;line-height:1.4;margin:8px 0 0}
@media (max-width:760px){ .seat-body{padding:16px 16px 6px} .ts-grid{font-size:12px} .ts-grid th,.ts-grid td{padding:6px 3px} }`;
  var COUL = { eliot: '#e9c46a', cpt: '#4ea8ff', pro: '#ff7eb6' };
  function ensureCss() { if (document.getElementById('bots-css')) return; var s = document.createElement('style'); s.id = 'bots-css'; s.textContent = css; document.head.appendChild(s); }
  function overlay(id) {
    ensureCss();
    var o = document.getElementById(id);
    if (!o) {
      o = document.createElement('div'); o.id = id; o.className = 'hidden';
      o.innerHTML = '<div class="intro-card"><div class="seat-body"></div><div class="intro-foot"></div></div>';
      document.body.appendChild(o);
      o.addEventListener('click', function (e) { if (e.target === o) fermer(o); });
      // les touches tapées ici ne pilotent pas le jeu (Échap ferme)
      o.addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Escape') fermer(o); });
    }
    return o;
  }
  function fermer(o) { o.classList.add('hidden'); }
  function ouvert() { return ['seatsPanel', 'tableStats'].some(function (id) { var o = document.getElementById(id); return o && !o.classList.contains('hidden'); }); }

  function ouvrirSieges() {
    var o = overlay('seatsPanel'), body = o.querySelector('.seat-body'), foot = o.querySelector('.intro-foot');
    var bk = function (id) { return st.bots[id].bank < MISE_MIN ? '<em>à sec</em>' : 'banque <em>' + eur(st.bots[id].bank) + '</em>'; };
    body.innerHTML = '<h2>Joueurs à la table</h2><p>Coche qui joue face à Luigi. Le sabot est partagé : tout le monde voit les mêmes cartes. Il faut au moins un joueur.</p>' +
      '<label class="seat-opt"><input type="checkbox" id="seatEliot"><div><b>Toi</b><span>Au centre, avec ta banque et tes jetons. Si tu ne joues pas, tu regardes les bots jouer.</span></div></label>' +
      '<label class="seat-opt"><input type="checkbox" id="seatCpt"><div><b>Bot compteur</b><span>' + DEF.cpt.desc + ' Assis à ta gauche, ' + bk('cpt') + '.</span></div></label>' +
      '<label class="seat-opt"><input type="checkbox" id="seatPro"><div><b>Bot progressif</b><span>' + DEF.pro.desc + ' Assis à ta droite, ' + bk('pro') + '.</span></div></label>' +
      '<div class="seat-row"><label for="seatDep">Banque de départ des bots</label><span class="money"><input id="seatDep" type="number" min="5" max="1000000000" step="5" inputmode="numeric">€</span>' +
      '<button class="act ghost" id="seatReset" style="min-width:0;flex:0 0 auto">Remettre leurs banques à ce montant</button></div>' +
      '<div class="seat-err" id="seatErr"></div>';
    foot.innerHTML = '<button class="act ghost" id="seatCancel">Annuler</button><button class="act primary" id="seatOk" style="margin-left:auto">Valider</button>';
    var $ = function (id) { return document.getElementById(id); };
    $('seatEliot').checked = cfg.eliot; $('seatCpt').checked = cfg.cpt; $('seatPro').checked = cfg.pro; $('seatDep').value = cfg.depart;
    var verifier = function () {
      var n = $('seatEliot').checked + $('seatCpt').checked + $('seatPro').checked;
      $('seatErr').textContent = n ? '' : 'Coche au moins un joueur.'; $('seatOk').disabled = !n; return n > 0;
    };
    ['seatEliot', 'seatCpt', 'seatPro'].forEach(function (id) { $(id).onchange = verifier; });
    var dep = function () { var v = Math.floor(+$('seatDep').value || 0); return v >= MISE_MIN ? Math.min(1e9, v) : null; };   // plafond : 1 milliard
    $('seatReset').onclick = function () {
      var v = dep(); if (!v) { $('seatErr').textContent = 'Banque de départ minimum : 5 €.'; return; }
      if (H && H.busy && H.busy()) { $('seatErr').textContent = 'Attends la fin de la manche.'; return; }
      cfg.depart = v; saveCfg(); remettreBanques(); if (H && H.change) H.change(); ouvrirSieges();
    };
    $('seatCancel').onclick = function () { fermer(o); };
    $('seatOk').onclick = function () {
      if (!verifier()) return;
      var v = dep(); if (!v) { $('seatErr').textContent = 'Banque de départ minimum : 5 €.'; return; }
      var next = { eliot: $('seatEliot').checked, cpt: $('seatCpt').checked, pro: $('seatPro').checked, depart: v };
      if (H && H.busy && H.busy() && (next.eliot !== cfg.eliot || next.cpt !== cfg.cpt || next.pro !== cfg.pro)) { $('seatErr').textContent = 'Termine la manche avant de changer de joueurs.'; return; }
      var avant = { eliot: cfg.eliot, cpt: cfg.cpt, pro: cfg.pro };
      Object.assign(cfg, next); saveCfg();
      fermer(o); if (H && H.change) H.change(avant);
    };
    verifier();
    o.classList.remove('hidden');
    setTimeout(function () { try { $('seatOk').focus(); } catch (e) {} }, 50);
  }

  // courbe SVG de la banque des trois joueurs sur la session
  function courbe() {
    var pts = st.session.pts, W = 520, Hh = 180, L = 46, R = 10, T = 12, B = 24;
    var ids = ['eliot', 'cpt', 'pro'], dep = st.session.dep || {};
    var series = ids.map(function (id, k) {
      var s = []; if (typeof dep[id] === 'number') s.push([0, dep[id]]);
      pts.forEach(function (p, i) { if (p[k] !== null && p[k] !== undefined) s.push([i + 1, p[k]]); });
      return { id: id, s: s };
    }).filter(function (x) { return x.s.length > 1; });
    if (!series.length) return '<p class="ts-note">La courbe apparaît après la première manche à plusieurs.</p>';
    var min = Infinity, max = -Infinity, n = Math.max(1, pts.length);
    series.forEach(function (x) { x.s.forEach(function (q) { min = Math.min(min, q[1]); max = Math.max(max, q[1]); }); });
    if (max - min < 10) { max += 5; min -= 5; }
    var X = function (i) { return L + (W - L - R) * i / n; }, Y = function (v) { return T + (Hh - T - B) * (1 - (v - min) / (max - min)); };
    var g = '';
    for (var k = 0; k <= 3; k++) { var v = min + (max - min) * k / 3, y = Y(v); g += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y + '" y2="' + y + '" stroke="rgba(255,255,255,.08)"/><text x="' + (L - 6) + '" y="' + (y + 4) + '" fill="#a9b0bb" font-size="10" text-anchor="end">' + Math.round(v) + '</text>'; }
    g += '<text x="' + (W - R) + '" y="' + (Hh - 6) + '" fill="#a9b0bb" font-size="10" text-anchor="end">' + pts.length + ' manche' + (pts.length > 1 ? 's' : '') + '</text>';
    series.forEach(function (x) { g += '<polyline fill="none" stroke="' + COUL[x.id] + '" stroke-width="2" stroke-linejoin="round" points="' + x.s.map(function (q) { return X(q[0]).toFixed(1) + ',' + Y(q[1]).toFixed(1); }).join(' ') + '"/>'; });
    return '<svg class="ts-chart" id="tsChart" viewBox="0 0 ' + W + ' ' + Hh + '" role="img" aria-label="Banque de chaque joueur au fil des manches de la session">' + g + '</svg>';
  }
  function bilanHTML() {
    var dep = st.session.dep || {}, cell = function (x) { return '<td class="' + (x > 0 ? 'pos' : x < 0 ? 'neg' : '') + '">' + sgn(x) + '</td>'; };
    var rows = ['eliot', 'cpt', 'pro'].map(function (id) {
      var j = st.joueurs[id], bank = id === 'eliot' ? (H && H.eliotBank ? H.eliotBank() : null) : st.bots[id].bank;
      var sess = (typeof dep[id] === 'number' && bank !== null) ? bank - dep[id] : 0;
      return '<tr data-j="' + id + '"><td><span class="ts-key" style="background:' + COUL[id] + '"></span>' + NOMS[id] + '</td><td>' + (bank === null ? '–' : eur(bank)) + '</td>' + cell(sess) + cell(j.net) +
        '<td>' + j.mains + '</td><td>' + (j.haut === null ? '–' : eur(j.haut)) + '</td><td>' + (j.bas === null ? '–' : eur(j.bas)) + '</td></tr>';
    }).join('');
    return '<h2>Bilan de la table</h2><p>Les trois joueurs sur les mêmes cartes. Seules les manches jouées à plusieurs comptent ici.</p>' +
      '<table class="ts-grid"><thead><tr><th>Joueur</th><th>Banque</th><th>Session</th><th>Cumulé</th><th>Mains</th><th>Plus haut</th><th>Plus bas</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      courbe() + '<p class="ts-note">Session : depuis ton arrivée à la table. Cumulé : toutes les manches à plusieurs depuis le début. Le Fibonacci du progressif est au cran ' + (st.bots.pro.k + 1) + ' (' + FIB[st.bots.pro.k] * UNITE + ' €).</p>';
  }
  function ouvrirBilan() {
    var o = overlay('tableStats');
    o.querySelector('.seat-body').innerHTML = bilanHTML();
    o.querySelector('.intro-foot').innerHTML = '<button class="act primary" id="tsClose" style="margin-left:auto">Fermer</button>';
    document.getElementById('tsClose').onclick = function () { fermer(o); };
    o.classList.remove('hidden');
  }

  window.BOTS = {
    ORDRE: ORDRE, NOMS: NOMS, FIB: FIB, MISE_MIN: MISE_MIN, UNITE: UNITE,
    init: function (h) { H = h; },
    cfg: function () { return { eliot: cfg.eliot, cpt: cfg.cpt, pro: cfg.pro, depart: cfg.depart }; },
    // sièges occupés dans l'ordre de la table ('cpt', 'eliot', 'pro')
    sieges: function () { return ORDRE.filter(function (id) { return cfg[id]; }); },
    bots: function () { return ['cpt', 'pro'].filter(function (id) { return cfg[id]; }); },
    multi: function () { return !!(cfg.cpt || cfg.pro); },
    eliot: function () { return !!cfg.eliot; },
    // qui est assis (« Suivre le compteur » : le compteur seul ; au retour, la table d'avant)
    setSieges: function (next) {
      var avant = { eliot: cfg.eliot, cpt: cfg.cpt, pro: cfg.pro };
      ['eliot', 'cpt', 'pro'].forEach(function (k) { if (next && typeof next[k] === 'boolean') cfg[k] = next[k]; });
      if (!cfg.eliot && !cfg.cpt && !cfg.pro) cfg.eliot = true;
      saveCfg(); if (H && H.change) H.change(avant); return true;
    },
    ecouter: function (fn) { ecoute = typeof fn === 'function' ? fn : null; },
    // mode spectateur : Eliot laisse sa place (au moins un bot est alors assis) ou la reprend
    setEliot: function (v) {
      var avant = { eliot: cfg.eliot, cpt: cfg.cpt, pro: cfg.pro };
      cfg.eliot = !!v; if (!cfg.eliot && !cfg.cpt && !cfg.pro) { cfg.cpt = true; cfg.pro = true; }
      saveCfg(); if (H && H.change) H.change(avant); return true;
    },
    bank: function (id) { return st.bots[id].bank; }, setBank: setBank, cran: function () { return st.bots.pro.k; },
    melange: melange, voir: voir, running: running, vc: vc, tag: tag, vues: function () { return vues.slice(); },
    mise: mise, decide: decide, assurance: assurance, finManche: finManche, noteJoueur: noteJoueur, point: point,
    nouvelleSession: nouvelleSession, sauver: saveStats,
    ouvrirSieges: ouvrirSieges, ouvrirBilan: ouvrirBilan, ouvert: ouvert,
    _st: function () { return st; }
  };
  melange(4);
})();
