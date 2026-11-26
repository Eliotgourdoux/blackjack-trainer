/* Mode comptage jouable dans le vrai jeu (le joueur compte lui-même, le panneau l'aide ou le vérifie).
   Dépend de window.COMPTAGE (js/comptage.js). Tout reste local : rien n'est envoyé, même en suivi ON.
   Clés localStorage : bj-comptage (actif), bj-comptage-cfg (réglages), bj-comptage-stats (stats), bj-sabot (paquets, pénétration).
   API : window.COMPTEUR = { init(h), actif(), sabot(), voir(carte), melange(), conseilHTML(...), surDecision(...),
         debutManche(mise), finMancheHTML(net), miseConseillee() } */
(function () {
  var C = window.COMPTAGE;
  var LS = {
    get: function (k, d) { try { var v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  };
  var on = !!LS.get('bj-comptage', false);
  var cfg = Object.assign({ cache: false, replie: innerWidth <= 760 }, LS.get('bj-comptage-cfg', {}));
  cfg.systeme = 'hilo';   // une seule stratégie : Hi-Lo
  var sab = Object.assign({ paquets: 4, penetration: 0.5 }, LS.get('bj-sabot', {}));
  var st = Object.assign({ verif: 0, exact: 0, ecartTot: 0, serie: 0, meilleure: 0, mises: 0, misesOk: 0, decisions: 0, decisionsOk: 0,
    deviations: 0, deviationsOk: 0, reel: 0, attendu: 0, mains: 0, mainsAvantage: 0 }, LS.get('bj-comptage-stats', {}));
  var H = null, cpt = null, manche = null, monCompte = 0, dernierVerif = '';

  function saveCfg() { LS.set('bj-comptage-cfg', cfg); }
  function saveStats() { LS.set('bj-comptage-stats', st); }
  function nouveauCompteur() { cpt = C ? C.compteur({ systeme: cfg.systeme, paquets: sab.paquets }) : null; }
  function restantes() { return H ? H.shoeLeft() : 52 * sab.paquets; }
  function vc() { return cpt ? cpt.vraiCompteArrondi(restantes()) : 0; }
  function vcBrut() { return cpt ? cpt.vraiCompte(restantes()) : 0; }
  /* Stratégie unique du jeu (COMPTAGE.STRATEGIE, décision d'Eliot 04/11) : Hi-Lo, rampe 1/2/4/6/8 unités,
     unité selon le bankroll actuel (≈ 1/750, multiple de 5 €, 5 € minimum), Illustrious 18, assurance à +3. */
  var bankFige = 0;
  function bankroll() { var S = window.__S; if (!S) return bankFige || 0;
    if (['bet', 'end', 'intro', 'over'].indexOf(S.phase) >= 0 || !bankFige) bankFige = S.bank; return bankFige; }
  function uniteCourante() { return C ? C.uniteSelonBanque(bankroll()) : 5; }
  function unitesPour(v) { return C ? C.unitesPour(v) : 1; }
  function miseConseillee() { return C ? (C.miseStrategie(vc(), bankroll()) || 5) : 5; }
  var eur = function (x) { return (Math.round(x * 2) / 2).toString().replace('.', ',') + ' €'; };
  var NOMS = { H: 'tirer', S: 'rester', D: 'doubler', P: 'séparer' };
  var signe = function (x) { return (x > 0 ? '+' : '') + (Math.round(x * 10) / 10).toString().replace('.', ','); };
  // avantage approximatif du joueur selon le vrai compte (Hi-Lo, règles de Luigi) : −0,4 % + 0,5 % par point
  var avantage = function (v) { return -0.004 + 0.005 * v; };

  /* ---------- panneau ---------- */
  var css = `
#cmpPanel{position:fixed;right:14px;top:96px;z-index:7;width:236px;background:rgba(12,16,24,.92);border:1px solid var(--line);border-radius:16px;padding:10px 12px;font-size:13px;box-shadow:0 18px 50px rgba(0,0,0,.5);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px)}
#cmpPanel.hidden{display:none}
#cmpPanel .cmp-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-weight:800;min-height:32px}
#cmpPanel .cmp-head button{background:none;border:0;color:var(--muted);font:inherit;font-size:13px;cursor:pointer;min-height:32px;padding:0 4px}
#cmpPanel .cmp-big{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:6px 0}
#cmpPanel .cmp-big div{background:rgba(255,255,255,.05);border-radius:10px;padding:6px 8px}
#cmpPanel small{display:block;font-size:10px;letter-spacing:.12em;text-transform:uppercase;color:var(--muted)}
#cmpPanel b{font-size:18px;font-variant-numeric:tabular-nums}
#cmpPanel .cmp-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:6px 0}
#cmpPanel .cmp-row label{color:var(--muted)}
#cmpPanel button.cmp-b{min-width:44px;min-height:40px;border-radius:10px;border:1px solid var(--line);background:rgba(255,255,255,.06);color:var(--ink);font:inherit;font-weight:700;cursor:pointer}
#cmpPanel button.cmp-b.gold{background:var(--gold);color:#1a1205;border-color:transparent}
#cmpPanel input[type=number]{width:62px;min-height:38px;border-radius:10px;border:1px solid var(--line);background:rgba(0,0,0,.3);color:var(--ink);font:inherit;font-weight:800;text-align:center}
#cmpPanel select,#cmpPanel input[type=text]{min-height:34px;border-radius:9px;border:1px solid var(--line);background:rgba(0,0,0,.3);color:var(--ink);font:inherit;padding:0 6px}
#cmpPanel .cmp-note{color:var(--muted);font-size:12px;line-height:1.35}
#cmpPanel .cmp-ok{color:var(--good)} #cmpPanel .cmp-bad{color:var(--bad)}
#cmpPanel details summary{cursor:pointer;color:var(--muted);min-height:30px;line-height:30px}
#cmpPanel .cmp-body{max-height:calc(100dvh - 220px);overflow-y:auto;-webkit-overflow-scrolling:touch;touch-action:pan-y}
#cmpPanel.replie .cmp-body{display:none}
#cmpPanel .cmp-mini{display:none;font-variant-numeric:tabular-nums;color:var(--ink);font-weight:700}
#cmpPanel.replie .cmp-mini{display:inline}
.cmp-dev{color:var(--gold)}
#hintLine .cmp-two{display:block;margin-top:4px}
#hintLine .cmp-two.diff{color:var(--gold)}
@media (max-width:760px){
  #cmpPanel{left:10px;right:10px;width:auto;top:calc(var(--hudB,64px) + 4px);padding:6px 10px;border-radius:14px}
  #cmpPanel .cmp-big{grid-template-columns:repeat(4,1fr)} #cmpPanel b{font-size:15px}
  #cmpPanel .cmp-body{max-height:calc(var(--vvh,100dvh) - var(--hudB,64px) - 230px)}
}`;
  var el = null;
  function build() {
    if (el) return;
    var s = document.createElement('style'); s.textContent = css; document.head.appendChild(s);
    el = document.createElement('div'); el.id = 'cmpPanel'; el.className = 'hidden';
    el.innerHTML = `<div class="cmp-head"><span>Comptage <span id="cmpSys"></span> <span class="cmp-mini" id="cmpMini"></span></span><button id="cmpFold" aria-label="Replier le panneau">▾</button></div>
<div class="cmp-body">
  <div id="cmpShown"><div class="cmp-big"><div><small>Running</small><b id="cmpRC">0</b></div><div><small>Vrai compte</small><b id="cmpTC">0</b></div>
    <div><small>Paquets</small><b id="cmpDecks">4</b></div><div><small>Cartes sorties</small><b id="cmpSeen">0</b></div></div></div>
  <div class="cmp-row"><label>Mise conseillée</label> <b id="cmpBet" style="font-size:15px">5 €</b> <span class="cmp-note" id="cmpUnitNow"></span></div>
  <div class="cmp-note" id="cmpRampNow"></div>
  <div class="cmp-row"><label><input type="checkbox" id="cmpHide"> Cacher le compte</label></div>
  <div id="cmpMine" class="hidden">
    <div class="cmp-row"><label for="cmpMy">Mon compte</label><button class="cmp-b" data-d="-1">−1</button><input type="number" id="cmpMy" inputmode="numeric" value="0"><button class="cmp-b" data-d="1">+1</button><button class="cmp-b" data-d="0" title="Remettre à 0">0</button></div>
    <div class="cmp-row"><button class="cmp-b gold" id="cmpCheck">Vérifier</button><span id="cmpRes" class="cmp-note"></span></div>
  </div>
  <div class="cmp-note" id="cmpPrec"></div>
  <details><summary>Sabot et rampe</summary>
    <div class="cmp-row"><label>Paquets</label><select id="cmpDeckSel"><option>1</option><option>2</option><option>4</option><option>6</option><option>8</option></select>
      <label>Mélange à</label><select id="cmpPenSel"><option value="0.5">50 %</option><option value="0.6">60 %</option><option value="0.7">70 %</option><option value="0.75">75 %</option><option value="0.8">80 %</option><option value="0.85">85 %</option></select></div>
    <div class="cmp-row"><button class="cmp-b" id="cmpShuffle">Mélanger maintenant</button></div>
    <div class="cmp-note">Stratégie : Hi-Lo, rampe 1-2-4-6-8 unités selon le vrai compte, unité calculée sur ton bankroll, Illustrious 18 et assurance à +3.</div>
    <div class="cmp-note">Les réglages du sabot s'appliquent au prochain mélange. Le compteur repart de zéro à chaque mélange.</div>
  </details>
</div>`;
    document.body.appendChild(el);
    var $ = function (id) { return document.getElementById(id); };
    $('cmpFold').onclick = function () { cfg.replie = !cfg.replie; saveCfg(); render(); };
    $('cmpHide').onchange = function () { cfg.cache = this.checked; saveCfg(); render(); };
    el.querySelectorAll('.cmp-b[data-d]').forEach(function (b) { b.onclick = function () { var d = +b.dataset.d; monCompte = d ? monCompte + d : 0; $('cmpMy').value = monCompte; }; });
    $('cmpMy').oninput = function () { monCompte = Math.round(+this.value || 0); };
    $('cmpCheck').onclick = verifier;
    $('cmpDeckSel').onchange = function () { sab.paquets = +this.value; LS.set('bj-sabot', sab); render(); };
    $('cmpPenSel').onchange = function () { sab.penetration = +this.value; LS.set('bj-sabot', sab); render(); };
    $('cmpShuffle').onclick = function () { if (H && H.melanger) H.melanger(); };
    // les touches tapées dans le panneau ne pilotent pas le jeu
    el.addEventListener('keydown', function (e) { e.stopPropagation(); });
  }
  var cartesVues = [];   // cartes vues depuis le mélange (pour changer de système sans perdre le compte)
  function recompter() { nouveauCompteur(); if (cpt) cartesVues.forEach(function (c) { cpt.voir(c); }); }
  function verifier() {
    var vrai = cpt ? cpt.running : 0, e = Math.abs(monCompte - vrai);
    st.verif++; st.ecartTot += e;
    if (e === 0) { st.exact++; st.serie++; st.meilleure = Math.max(st.meilleure, st.serie); dernierVerif = '<span class="cmp-ok">Exact !</span>'; }
    else { st.serie = 0; dernierVerif = '<span class="cmp-bad">Écart de ' + e + '</span> (vrai : ' + signe(vrai) + ')'; }
    saveStats(); render();
  }
  function render() {
    if (!el) return;
    var $ = function (id) { return document.getElementById(id); };
    el.classList.toggle('hidden', !on);
    el.classList.toggle('replie', !!cfg.replie);
    $('cmpFold').textContent = cfg.replie ? '▸' : '▾';
    if (!on) return;
    var nom = C && C.SYSTEMES[cfg.systeme] ? C.SYSTEMES[cfg.systeme].nom : 'Hi-Lo';
    $('cmpSys').textContent = nom;
    var rc = cpt ? cpt.running : 0, left = restantes();
    $('cmpRC').textContent = signe(rc); $('cmpTC').textContent = signe(vcBrut());
    $('cmpDecks').textContent = (Math.round(left / 52 * 10) / 10).toString().replace('.', ',');
    $('cmpSeen').textContent = cpt ? cpt.vues : 0;
    $('cmpBet').textContent = eur(miseConseillee());
    var uN = uniteCourante(), bN = bankroll();
    $('cmpUnitNow').textContent = 'unité ' + eur(uN) + (bN > 0 ? ' (1/' + Math.round(bN / uN) + ' du bankroll' + (bN < 3750 ? ' : 5 € est le minimum de la table' : '') + ')' : '');
    var rp = []; for (var i = 0; i <= 5; i++) { if (i === 1) continue; var nu = unitesPour(i); rp.push((i === 0 ? 'VC ≤ +1' : i === 5 ? 'VC ≥ +5' : 'VC +' + i) + ' : ' + eur(nu * uN)); }
    $('cmpRampNow').textContent = 'Rampe actuelle — ' + rp.join(' · ');
    $('cmpRampNow').classList.toggle('hidden', !!cfg.cache);
    $('cmpShown').classList.toggle('hidden', !!cfg.cache);
    $('cmpBet').parentNode.classList.toggle('hidden', !!cfg.cache);
    $('cmpMine').classList.toggle('hidden', !cfg.cache);
    $('cmpMini').textContent = cfg.cache ? '' : 'RC ' + signe(rc) + ' · VC ' + signe(vc());
    $('cmpHide').checked = !!cfg.cache;
    $('cmpRes').innerHTML = dernierVerif;
    $('cmpPrec').innerHTML = st.verif ? 'Précision de comptage : <b style="font-size:13px">' + Math.round(st.exact / st.verif * 100) + ' %</b> · écart moyen ' + (Math.round(st.ecartTot / st.verif * 10) / 10).toString().replace('.', ',') + ' · série ' + st.serie : '';
    $('cmpDeckSel').value = String(sab.paquets); $('cmpPenSel').value = String(sab.penetration);
    if (H && H.layout) requestAnimationFrame(H.layout);
  }

  /* ---------- écran de stats (menu Stats) ---------- */
  function statsHTML() {
    var p = function (a, b) { return b ? Math.round(a / b * 100) + ' %' : '–'; };
    var e = function (x) { return (Math.round(x * 100) / 100).toLocaleString('fr-FR') + ' €'; };
    return '<h2>Stats de comptage</h2><div class="over-stats" style="text-align:left">' +
      '<div><small>Précision de comptage</small><b>' + p(st.exact, st.verif) + '</b><div class="cmp-note">' + st.verif + ' vérifications, écart moyen ' + (st.verif ? (Math.round(st.ecartTot / st.verif * 10) / 10) : 0) + ', meilleure série ' + st.meilleure + '</div></div>' +
      '<div><small>Mises conformes à la rampe</small><b>' + p(st.misesOk, st.mises) + '</b><div class="cmp-note">' + st.mises + ' manches</div></div>' +
      '<div><small>Décisions en comptant</small><b>' + p(st.decisionsOk, st.decisions) + '</b><div class="cmp-note">Déviations justes : ' + st.deviationsOk + ' / ' + st.deviations + '</div></div>' +
      '<div><small>Gain réel / attendu</small><b>' + e(st.reel) + '</b><div class="cmp-note">attendu ' + e(st.attendu) + '</div></div>' +
      '<div><small>Manches à avantage positif</small><b>' + p(st.mainsAvantage, st.mains) + '</b><div class="cmp-note">' + st.mainsAvantage + ' / ' + st.mains + '</div></div>' +
      '</div><p class="cmp-note">Attendu : estimation de l\'avantage selon le vrai compte au moment de la mise (environ −0,4 % + 0,5 % par point de vrai compte). Rien de tout cela n\'est envoyé.</p>' +
      '<button class="act" id="cmpStatsReset">Remettre à zéro</button>';
  }
  function showStats() {
    var o = document.getElementById('cmpStats');
    if (!o) {
      o = document.createElement('div'); o.id = 'cmpStats';
      o.style.cssText = 'position:fixed;inset:0;z-index:12;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(7,9,13,.82)';
      o.innerHTML = '<div class="intro-card" style="max-width:520px"><div class="intro-top" style="overflow-y:auto;-webkit-overflow-scrolling:touch;touch-action:pan-y;padding-bottom:18px"><div id="cmpStatsBody"></div><button class="act primary" id="cmpStatsClose" style="width:100%;margin-top:10px">Fermer</button></div></div>';
      document.body.appendChild(o);
      o.addEventListener('click', function (e) { if (e.target === o) o.remove(); });
    }
    document.getElementById('cmpStatsBody').innerHTML = statsHTML();
    document.getElementById('cmpStatsClose').onclick = function () { o.remove(); };
    document.getElementById('cmpStatsReset').onclick = function () { Object.keys(st).forEach(function (k) { st[k] = 0; }); saveStats(); showStats(); render(); };
  }

  var COMPTEUR = {
    init: function (hooks) {
      H = hooks; nouveauCompteur(); build(); render();
      var b = document.getElementById('btnCompteur');
      if (b) { b.classList.toggle('on', on); b.onclick = function () { on = !on; LS.set('bj-comptage', on); b.classList.toggle('on', on); render(); if (H.toast) H.toast(on ? 'Mode comptage : compte les cartes, le panneau t\'aide ou te vérifie' : 'Mode comptage coupé'); if (H.ui) H.ui(); }; }
      var s = document.getElementById('btnCmpStats'); if (s) s.onclick = showStats;
    },
    actif: function () { return on && !!C; },
    sabot: function () { return { paquets: sab.paquets, penetration: sab.penetration }; },
    // pénétration du sabot (même réglage que « Mélange à » du panneau) : appliquée au prochain mélange
    reglerPenetration: function (p) { p = +p; if (p > 0 && p < 1) { sab.penetration = p; LS.set('bj-sabot', sab); render(); } },
    // une carte devient visible (carte du joueur, carte visible de Luigi, carte cachée retournée)
    voir: function (carte) { cartesVues.push(carte); if (cpt) cpt.voir(carte); if (on) render(); },
    melange: function () { cartesVues = []; nouveauCompteur(); monCompte = 0; var m = document.getElementById('cmpMy'); if (m) m.value = 0; dernierVerif = ''; render(); },
    miseConseillee: miseConseillee,
    vc: vc,
    // deux versions du bon coup (affichées avec le Conseil)
    conseilHTML: function (cartes, up, cd, cs) {
      if (!COMPTEUR.actif()) return '';
      var d = C.decision(cartes, up, vc(), { canDouble: cd, canSplit: cs });
      var diff = d.compte !== d.base;
      return '<span class="cmp-two' + (diff ? ' diff' : '') + '">Sans compter : <b>' + NOMS[d.base] + '</b> · En comptant : <b>' + NOMS[d.compte] + '</b>' +
        (diff && d.deviation ? ' (' + d.deviation.libelle + ', vrai compte ' + signe(vc()) + ')' : '') + '</span>';
    },
    // décision du joueur : renvoie l'analyse (pour ne pas sanctionner une déviation juste)
    surDecision: function (cartes, up, cd, cs, choix) {
      if (!COMPTEUR.actif()) return null;
      var v = vc(), d = C.decision(cartes, up, v, { canDouble: cd, canSplit: cs });
      st.decisions++; if (choix === d.compte) st.decisionsOk++;
      if (d.compte !== d.base) { st.deviations++; if (choix === d.compte) st.deviationsOk++; }
      if (manche) manche.dec.push({ main: H && H.describe ? H.describe(cartes) : '', up: up, base: d.base, compte: d.compte, choix: choix, dev: d.deviation, vc: v });
      saveStats();
      return { base: d.base, compte: d.compte, deviation: d.deviation, vc: v };
    },
    debutManche: function (mise) {
      if (!COMPTEUR.actif()) { manche = null; return; }
      var v = vc(), reco = miseConseillee();
      manche = { mise: mise, vc: v, reco: reco, dec: [] };
      manche.u = uniteCourante(); st.mises++; if (Math.abs(mise - reco) < manche.u / 2) st.misesOk++;
      st.mains++; if (avantage(v) > 0) st.mainsAvantage++;
      saveStats();
    },
    // résumé de fin de manche (coup sans compter / en comptant, et si la déviation était juste)
    finMancheHTML: function (net, miseTotale) {
      if (!manche) return '';
      st.reel += net; st.attendu += (miseTotale || manche.mise) * avantage(manche.vc); saveStats();
      var parts = [];
      manche.dec.forEach(function (x) {
        if (x.base === x.compte && x.choix === x.base) return;
        var t = (x.main ? x.main + ' contre ' + x.up + ' : ' : '') + 'sans compter ' + NOMS[x.base] + ', en comptant (VC ' + signe(x.vc) + ') ' + NOMS[x.compte] + '. ';
        if (x.choix === x.compte && x.compte !== x.base) t += '<span class="cmp-ok">Tu as eu raison de dévier.</span>';
        else if (x.choix === x.base && x.compte !== x.base) t += 'Tu as joué sans compter : la déviation était meilleure ici.';
        else if (x.choix !== x.compte) t += '<span class="cmp-bad">Ni l\'un ni l\'autre.</span>';
        parts.push(t);
      });
      var mise = Math.abs(manche.mise - manche.reco) < manche.u / 2 ? '' : 'Mise conseillée par la rampe : ' + eur(manche.reco) + ' (unité ' + eur(manche.u) + ', tu as misé ' + eur(manche.mise) + '). ';
      manche = null; render();
      return (mise || parts.length) ? '<div class="cmp-note" style="margin-top:4px">' + mise + parts.join(' ') + '</div>' : '';
    },
    _stats: st, _cfg: cfg, render: render, unite: uniteCourante
  };
  window.COMPTEUR = COMPTEUR;
})();
