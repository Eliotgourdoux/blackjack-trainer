/* Moteur de simulation Monte Carlo du blackjack de Luigi — window.SIMU (+ module.exports).
   Script classique. Dépend de BJ (js/strategy.js) et, en mode comptage, de COMPTAGE (js/comptage.js).
   Aucun appel réseau, aucun usage de TRACK.

   Règles reproduites (identiques au jeu, index.html) :
   - sabot de N paquets, remélangé au début d'une manche quand la part jouée dépasse la pénétration
     (et, comme dans le jeu, remélangé en urgence si le sabot se vide en pleine manche) ;
   - Luigi reste sur tous les 17 (S17), vérifie le blackjack avec un As ou un 10 visible ;
   - blackjack payé 3:2 (une seule main, deux cartes) ; double sur deux cartes quelconques ; DAS ;
     séparation jusqu'à 4 mains ; as séparés : une carte chacun, pas de re-séparation, as + 10 = 21 ;
     une main séparée qui atteint 21 s'arrête ; pas d'abandon. Assurance : proposée sur un As de Luigi,
     prise seulement par le compteur (vrai compte ≥ +3, moitié de la mise, payée 2:1), refusée sinon.
   - Double et séparation ne sont possibles que si la banque restante couvre la mise de la main (comme le jeu).

   Mode comptage : LA stratégie du jeu (COMPTAGE.STRATEGIE, décision d'Eliot 04/11), sans variante :
     Hi-Lo, vrai compte tronqué, mise = COMPTAGE.miseStrategie(vc, banque courante) (rampe 1-2-4-6-8 unités,
     unité ≈ banque / 750 recalculée à chaque manche), Illustrious 18, assurance à +3.
   Mise réelle d'une manche (règle documentée) :
     mise = min(mise voulue par le système, plafond de table, banque), au minimum 5 € (MISE_MIN).
     Si la banque est inférieure à 5 €, la session s'arrête : c'est la ruine.
   Les systèmes de mise progressent sur la mise « voulue » (nominale), pas sur la mise réelle bornée.
   Une manche est gagnée si son net total (doubles et séparations compris) est > 0, perdue s'il est < 0,
   neutre sinon (aucune progression sur une égalité).

   Boucle chaude : cartes en entiers (1 = As, 2…9, 10 = 10/V/D/R), tableaux typés, stratégie pré-calculée
   en tables à partir de BJ.optimal, aucune allocation par main (sauf la session exemple et les rares
   appels à COMPTAGE.decision pour les déviations). */
(function (root) {
  'use strict';

  var MISE_MIN = 5;
  var EXEMPLE_MAX = 1000; // manches enregistrées au plus dans la session exemple
  var SYSTEMES_MISE = ['plate', 'fibonacci', 'martingale', 'martingale_inv', 'dalembert', 'labouchere', 'paroli', '1326'];
  var NOMS_SYSTEMES = {
    plate: 'Mise plate', fibonacci: 'Fibonacci', martingale: 'Martingale', martingale_inv: 'Martingale inversée',
    dalembert: "D'Alembert", labouchere: 'Labouchère', paroli: 'Paroli', '1326': '1-3-2-6'
  };

  function getBJ() {
    if (typeof root !== 'undefined' && root && root.BJ) return root.BJ;
    if (typeof require === 'function') { try { return require('./strategy.js'); } catch (e) {} }
    throw new Error('SIMU : BJ (js/strategy.js) introuvable');
  }
  function getCOMPTAGE() {
    if (typeof root !== 'undefined' && root && root.COMPTAGE) return root.COMPTAGE;
    if (typeof require === 'function') { try { return require('./comptage.js'); } catch (e) {} }
    return null;
  }

  /* ---------- hasard reproductible ---------- */
  function rng(seed) {
    var a = (seed >>> 0) || 0x9e3779b9;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ---------- tables de stratégie de base (à partir de BJ.optimal) ---------- */
  var A_H = 0, A_S = 1, A_D = 2, A_P = 3;
  var LETTRE = ['H', 'S', 'D', 'P'];
  var CODE = { H: A_H, S: A_S, D: A_D, P: A_P };
  var RANG = [null, 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10'];
  var CARTES = [null];
  for (var cv = 1; cv <= 10; cv++) CARTES.push({ r: RANG[cv], s: '♠' });
  var TABLES = null;
  var DEUX = [null, null];
  // mains dures de 3 cartes représentatives par total (6..21), jamais de paire
  var REP3 = [];
  for (var rt = 0; rt <= 21; rt++) {
    if (rt < 6) REP3.push([CARTES[2], CARTES[rt > 2 ? rt - 2 : 2]]);
    else if (rt <= 14) REP3.push([CARTES[2], CARTES[2], CARTES[rt - 4]]);
    else REP3.push([CARTES[10], CARTES[2], CARTES[rt - 12]]);
  }
  // index : ((soft * 22 + total) * 12 + up) * 2 + dbl ; up = 2..11
  function idx(soft, total, up, dbl) { return ((soft * 22 + total) * 12 + up) * 2 + dbl; }
  function construireTables(BJ) {
    var base = new Uint8Array(2 * 22 * 12 * 2);
    var split = new Uint8Array(12 * 12);
    function C(v) { return CARTES[v]; }
    for (var up = 2; up <= 11; up++) {
      for (var t = 4; t <= 21; t++) {
        var hard;
        if (t <= 11) hard = [C(2), C(t - 2)];
        else if (t <= 20) hard = [C(10), C(t - 10)];
        else hard = [C(10), C(6), C(5)];
        for (var d = 0; d < 2; d++) base[idx(0, t, up, d)] = CODE[BJ.optimal(hard, up, !!d && hard.length === 2, false)];
      }
      for (var s = 12; s <= 21; s++) {
        var soft = [C(1), C(s - 11)];
        for (var d2 = 0; d2 < 2; d2++) base[idx(1, s, up, d2)] = CODE[BJ.optimal(soft, up, !!d2, false)];
      }
      for (var p = 1; p <= 10; p++) split[p * 12 + up] = BJ.optimal([C(p), C(p)], up, true, true) === 'P' ? 1 : 0;
    }
    return { base: base, split: split };
  }

  /* ---------- paramètres ---------- */
  function num(x, d) { return (typeof x === 'number' && isFinite(x)) ? x : d; }
  function normaliser(p) {
    p = p || {};
    var r = p.regles || {}, j = p.joueur || {}, pr = p.progression || {};
    return {
      mode: p.mode === 'comptage' ? 'comptage' : 'systeme',
      seed: (num(p.seed, 12345) >>> 0),
      sessions: Math.max(1, Math.floor(num(p.sessions, 1000))),
      mainsMax: Math.max(1, Math.floor(num(p.mainsMax, 150))),
      banque: Math.max(0, num(p.banque, 500)),
      mise: Math.max(MISE_MIN, num(p.mise, MISE_MIN)),
      systeme: SYSTEMES_MISE.indexOf(p.systeme) >= 0 ? p.systeme : 'plate',
      progression: { apres: pr.apres === 'gain' ? 'gain' : 'perte', reculFibo: Math.max(0, Math.floor(num(pr.reculFibo, 2))) },
      plafond: num(p.plafond, 0) > 0 ? p.plafond : Infinity,
      stopWin: num(p.stopWin, 0) > 0 ? p.stopWin : 0,
      stopLoss: num(p.stopLoss, 0) > 0 ? p.stopLoss : 0,
      joueur: { type: j.type === 'instinct' ? 'instinct' : 'base', erreur: Math.min(1, Math.max(0, num(j.erreur, 0.1))) },
      regles: { paquets: Math.max(1, Math.min(8, Math.floor(num(r.paquets, 4)))), penetration: Math.min(0.95, Math.max(0.1, num(r.penetration, 0.5))) },
      // une seule stratégie de comptage : aucun réglage (les anciens champs systeme, rampe, kelly… sont ignorés)
      comptage: {},
      echantillon: Math.max(0, Math.min(25, Math.floor(num(p.echantillon, 25))))
    };
  }

  var FIB = (function () { var f = new Float64Array(60); f[0] = 1; f[1] = 1; for (var i = 2; i < 60; i++) f[i] = f[i - 1] + f[i - 2]; return f; })();
  var SEQ1326 = [1, 3, 2, 6];

  /* ---------- simulation ---------- */
  function run(params, onProgress) {
    var BJ = getBJ();
    if (!TABLES) TABLES = construireTables(BJ);
    var P = normaliser(params);
    var BASE = TABLES.base, SPLIT = TABLES.split;
    var R = rng(P.seed);
    var comptage = P.mode === 'comptage';
    var CT = comptage ? getCOMPTAGE() : null;
    if (comptage && !(CT && CT.miseStrategie && CT.STRATEGIE)) throw new Error('SIMU : COMPTAGE (js/comptage.js, STRATEGIE et miseStrategie) introuvable pour le mode comptage');
    if (comptage) P.mise = CT.uniteSelonBanque(P.banque); // unité de départ (perte espérée, comparaisons)

    var nCartes = P.regles.paquets * 52;
    var cut = Math.max(20, Math.round(nCartes * (1 - P.regles.penetration))); // remélange quand il reste moins de cut cartes
    var shoe = new Int8Array(nCartes);
    var pos = 0;

    // comptage : la stratégie unique (Hi-Lo, Illustrious 18, assurance à +3)
    var tags = new Int8Array(11), STRAT = null, devHit = null, devActives = null, assuA = 3;
    if (comptage) {
      STRAT = CT.STRATEGIE;
      for (var v = 1; v <= 10; v++) tags[v] = CT.tag(STRAT.systeme || 'hilo', RANG[v]);
      assuA = num(STRAT.assuranceA, 3);
      devActives = [];
      // pré-filtre : couples (total, up) concernés par une déviation du groupe de la stratégie (I18)
      devHit = new Uint8Array(22 * 12);
      var devs = CT.DEVIATIONS || [];
      for (var di = 0; di < devs.length; di++) {
        var dv = devs[di];
        if (!dv || dv.applicable === false || dv.groupe !== (STRAT.groupe || 'I18')) continue;
        if (dv.action !== 'H' && dv.action !== 'S' && dv.action !== 'D' && dv.action !== 'P') continue;
        if (dv.souple) continue; // aucune déviation souple dans comptage.js ; le moteur ne les consulte pas
        devActives.push(dv.id);
        var u = dv.up; if (u === 'A' || u === 1) u = 11; u = +u;
        var tt = +dv.total;
        if (dv.paire && !(tt > 0)) { var pv = +dv.paire; if (pv > 0) tt = pv === 11 || pv === 1 ? 12 : pv * 2; }
        for (var a = 4; a <= 21; a++) for (var b = 2; b <= 11; b++)
          if ((!(tt > 0) || tt === a) && (!(u >= 2) || u === b)) devHit[a * 12 + b] = 1;
      }
    }
    var running = 0;

    function melanger() {
      var k = 0;
      for (var d = 0; d < P.regles.paquets; d++) for (var s = 0; s < 4; s++) for (var r = 1; r <= 13; r++) shoe[k++] = r >= 10 ? 10 : r;
      for (var i = nCartes - 1; i > 0; i--) { var j = (R() * (i + 1)) | 0; var t = shoe[i]; shoe[i] = shoe[j]; shoe[j] = t; }
      pos = 0; running = 0;
    }
    melanger();
    function tirer() { if (pos >= nCartes) melanger(); return shoe[pos++]; }
    function restantes() { return nCartes - pos; }
    function paquetsRest() { var x = restantes() / 52; return x < 0.25 ? 0.25 : x; }
    function vraiCompte() { return running / paquetsRest(); }
    function tronque(x) { var t = x < 0 ? Math.ceil(x) : Math.floor(x); return t === 0 ? 0 : t; }

    // mains du joueur (4 max)
    var hT = new Int32Array(4), hA = new Uint8Array(4), hN = new Uint8Array(4), hC1 = new Uint8Array(4);
    var hBet = new Float64Array(4), hSA = new Uint8Array(4), hBust = new Uint8Array(4), hDone = new Uint8Array(4);
    var nH = 0;

    // agrégats
    var S = P.sessions, M = P.mainsMax;
    var netSess = new Float64Array(S), dureeSess = new Int32Array(S);
    var sommeBanque = new Float64Array(M + 1);
    var courbes = [];
    var nRuine = 0, nObjectif = 0, nStopLoss = 0, nGagnant = 0;
    var totalMise = 0, totalNet = 0, totalManches = 0, sommeNet2 = 0;
    var pireSerie = 0, miseMax = 0, pireCreux = 0;
    var histoVC = {}, nVCpos = 0;
    var nDecisions = 0, nErreurs = 0, nDeviations = 0, nAssurances = 0, netAssurance = 0;
    var exemple = { manches: [] };
    var labo = new Float64Array(4096);
    var progressPas = Math.max(1, Math.ceil(S / 10));

    // enregistrement de la session exemple
    var rec = false, recJ = null, recL = null, recDec = null, recDev = null;

    function etatTexte(sys, st) {
      switch (sys) {
        case 'fibonacci': return 'Fibonacci cran ' + (st.k + 1) + ' : ' + FIB[st.k] + ' unité(s) (' + Array.prototype.slice.call(FIB, 0, st.k + 1).join('-') + ')';
        case 'martingale': case 'martingale_inv': case 'dalembert': return st.u + ' unité(s)';
        case 'labouchere': {
          var l = []; for (var i = st.h; i < st.t; i++) l.push(labo[i]);
          return 'Ligne : ' + (l.length ? l.join('-') : '(terminée, nouvelle ligne)');
        }
        case 'paroli': return 'Gains de suite : ' + st.k + ' / 3';
        case '1326': return 'Étape ' + (st.k + 1) + ' (' + SEQ1326[st.k] + ' unité(s))';
        default: return 'Mise plate';
      }
    }

    function decisionJoueur(i, up) {
      // retourne un code d'action
      var t = hT[i], soft = 0;
      if (hA[i] && t + 10 <= 21) { t += 10; soft = 1; }
      var two = hN[i] === 2;
      var cd = two && !hSA[i] && dispo >= hBet[i] ? 1 : 0;
      var cs = two && hC1[i] === hC2[i] && nH < 4 && !hSA[i] && dispo >= hBet[i] ? 1 : 0;
      var a;
      if (cs && SPLIT[hC1[i] * 12 + up]) a = A_P;
      else a = BASE[idx(soft, t, up, cd)];
      var devLib = null;
      if (comptage && !soft && devHit[t * 12 + up]) {
        // cartes exactes pour 2 cartes ; au-delà, main dure représentative de même total (les déviations ne portent que sur le total dur)
        var cartes = two ? (DEUX[0] = CARTES[hC1[i]], DEUX[1] = CARTES[hC2[i]], DEUX) : REP3[t];
        var dec = CT.decision(cartes, up, tronque(vraiCompte()), { canDouble: !!cd, canSplit: !!cs, actives: devActives });
        if (dec && dec.compte && CODE[dec.compte] !== undefined) {
          var c2 = CODE[dec.compte];
          if ((c2 === A_D && !cd) || (c2 === A_P && !cs)) c2 = a; // sécurité : jamais d'action illégale
          if (dec.deviation && c2 !== a) { devLib = dec.deviation.libelle || dec.deviation.id; nDeviations++; }
          a = c2;
        }
      }
      nDecisions++;
      if (instinct && R() < erreur) {
        // coup légal non optimal, tiré au hasard
        var leg = 0, l0 = -1, l1 = -1, l2 = -1;
        for (var k = 0; k < 4; k++) {
          if (k === a) continue;
          if (k === A_D && !cd) continue;
          if (k === A_P && !cs) continue;
          if (leg === 0) l0 = k; else if (leg === 1) l1 = k; else l2 = k;
          leg++;
        }
        if (leg > 0) {
          var pick = (R() * leg) | 0;
          a = pick === 0 ? l0 : pick === 1 ? l1 : l2;
          nErreurs++;
        }
      }
      if (rec) { recDec.push(LETTRE[a]); if (devLib) recDev.push(devLib); }
      return a;
    }
    var hC2 = new Uint8Array(4);
    var dispo = 0;
    var instinct = P.joueur.type === 'instinct', erreur = P.joueur.erreur;

    function ajouter(i, c) {
      hT[i] += c; if (c === 1) hA[i] = 1; hN[i]++;
      if (hN[i] === 1) hC1[i] = c; else if (hN[i] === 2) hC2[i] = c;
      if (comptage) running += tags[c];
      if (rec) recJ[i].push(RANG[c]);
    }
    function totalMain(i) { var t = hT[i]; return (hA[i] && t + 10 <= 21) ? t + 10 : t; }


    for (var s = 0; s < S; s++) {
      var banque = P.banque, b0 = banque, n = 0;
      var serie = 0, pic = banque;
      rec = s === 0;
      // état du système
      var st = { k: 0, u: 1, h: 0, t: 0 };
      if (P.systeme === 'labouchere') { labo[0] = 1; labo[1] = 2; labo[2] = 3; labo[3] = 4; st.h = 0; st.t = 4; }
      var courbe = s < P.echantillon ? [banque] : null;
      sommeBanque[0] += banque;
      var fin = 0; // 0 mains max, 1 ruine, 2 objectif, 3 stop loss
      while (n < M) {
        if (banque < MISE_MIN) { fin = 1; break; }
        if (P.stopWin && banque >= b0 + P.stopWin) { fin = 2; break; }
        if (P.stopLoss && banque <= b0 - P.stopLoss) { fin = 3; break; }
        if (restantes() < cut) melanger();
        rec = s === 0 && n < EXEMPLE_MAX;
        // mise voulue
        var nominal, vcMise = 0;
        if (comptage) {
          vcMise = tronque(vraiCompte());
          nominal = CT.miseStrategie(vcMise, banque); // unité recalculée sur la banque courante
          var kv = vcMise > 10 ? 10 : vcMise < -10 ? -10 : vcMise;
          histoVC[kv] = (histoVC[kv] || 0) + 1;
          if (vraiCompte() > 0) nVCpos++;
        } else {
          switch (P.systeme) {
            case 'fibonacci': nominal = FIB[st.k] * P.mise; break;
            case 'martingale': case 'martingale_inv': case 'dalembert': nominal = st.u * P.mise; break;
            case 'labouchere': nominal = (st.t - st.h === 1 ? labo[st.h] : labo[st.h] + labo[st.t - 1]) * P.mise; break;
            case 'paroli': nominal = Math.pow(2, st.k) * P.mise; break;
            case '1326': nominal = SEQ1326[st.k] * P.mise; break;
            default: nominal = P.mise;
          }
        }
        var bet = nominal;
        if (bet > P.plafond) bet = P.plafond;
        if (bet > banque) bet = banque;
        if (bet < MISE_MIN) bet = MISE_MIN;
        if (bet > miseMax) miseMax = bet;
        var etatAvant = rec ? (comptage ? 'VC ' + vcMise : etatTexte(P.systeme, st)) : null;
        var uniteAvant = comptage ? CT.uniteSelonBanque(banque) : P.mise, assu = null;
        var rcAvant = running, vcAvant = comptage ? Math.round(vraiCompte() * 100) / 100 : 0, prAvant = Math.round(paquetsRest() * 100) / 100;

        /* ---- manche ---- */
        dispo = banque - bet;
        nH = 1; hT[0] = 0; hA[0] = 0; hN[0] = 0; hBet[0] = bet; hSA[0] = 0; hBust[0] = 0; hDone[0] = 0;
        if (rec) { recJ = [[]]; recL = []; recDec = []; recDev = []; }
        ajouter(0, tirer());
        var dUp = tirer(); if (comptage) running += tags[dUp]; if (rec) recL.push(RANG[dUp]);
        ajouter(0, tirer());
        var dHole = tirer(); if (rec) recL.push(RANG[dHole]);
        var up = dUp === 1 ? 11 : dUp;
        var dBJ = (dUp === 1 && dHole === 10) || (dUp === 10 && dHole === 1);
        var pBJ = hT[0] === 11 && hA[0] === 1;
        var net = 0, mise = bet, resTxt = null;
        // assurance (As de Luigi) : le compteur la prend à vrai compte ≥ +3 (cartes vues : les siennes et l'As)
        if (comptage && dUp === 1) {
          var vcAssu = tronque(vraiCompte()), ins = bet / 2;
          if (vcAssu >= assuA && dispo + 1e-9 >= ins) {
            dispo -= ins; mise += ins; nAssurances++;
            var nIns = dBJ ? 2 * ins : -ins;
            net += nIns; netAssurance += nIns;
            if (rec) { assu = { vc: vcAssu, mise: ins, net: nIns }; recDev.push('Assurance prise (vrai compte ' + (vcAssu > 0 ? '+' : '') + vcAssu + ' ≥ +' + assuA + ')'); }
          }
        }
        if (up >= 10 && dBJ) {
          net += pBJ ? 0 : -bet; resTxt = pBJ ? 'égalité (deux blackjacks)' : 'blackjack de Luigi';
        } else if (pBJ) {
          net += 1.5 * bet; resTxt = 'blackjack';
        } else {
          // jeu du joueur
          for (var i = 0; i < nH; i++) {
            if (hN[i] === 1) { ajouter(i, tirer()); if (hSA[i]) { hDone[i] = 1; continue; } if (totalMain(i) === 21) { hDone[i] = 1; continue; } }
            while (!hDone[i]) {
              var act = decisionJoueur(i, up);
              if (act === A_S) { hDone[i] = 1; }
              else if (act === A_H) {
                ajouter(i, tirer());
                var tt2 = totalMain(i);
                if (tt2 > 21) { hBust[i] = 1; hDone[i] = 1; } else if (tt2 === 21) hDone[i] = 1;
              } else if (act === A_D) {
                dispo -= hBet[i]; mise += hBet[i]; hBet[i] *= 2;
                ajouter(i, tirer());
                if (totalMain(i) > 21) hBust[i] = 1;
                hDone[i] = 1;
              } else { // séparation
                dispo -= hBet[i]; mise += hBet[i];
                var c1 = hC1[i], j = nH;
                // décale les mains suivantes pour insérer la nouvelle juste après i
                for (var q = nH; q > i + 1; q--) { hT[q] = hT[q - 1]; hA[q] = hA[q - 1]; hN[q] = hN[q - 1]; hC1[q] = hC1[q - 1]; hC2[q] = hC2[q - 1]; hBet[q] = hBet[q - 1]; hSA[q] = hSA[q - 1]; hBust[q] = hBust[q - 1]; hDone[q] = hDone[q - 1]; if (rec) recJ[q] = recJ[q - 1]; }
                j = i + 1; nH++;
                hT[i] = c1; hA[i] = c1 === 1 ? 1 : 0; hN[i] = 1;
                hT[j] = c1; hA[j] = hA[i]; hN[j] = 1; hC1[j] = c1; hBet[j] = hBet[i]; hBust[j] = 0; hDone[j] = 0; hSA[j] = 0;
                if (rec) { var cr = recJ[i][1]; recJ[i] = [recJ[i][0]]; recJ[j] = [cr]; }
                ajouter(i, tirer());
                if (c1 === 1) { hSA[i] = 1; hSA[j] = 1; ajouter(j, tirer()); hDone[i] = 1; hDone[j] = 1; }
                else if (totalMain(i) === 21) hDone[i] = 1;
              }
            }
          }
          // Luigi
          if (comptage) running += tags[dHole];
          var vivantes = 0;
          for (var i2 = 0; i2 < nH; i2++) if (!hBust[i2]) vivantes++;
          var dT = dUp + dHole, dA = (dUp === 1 || dHole === 1) ? 1 : 0;
          var dTot = dA && dT + 10 <= 21 ? dT + 10 : dT;
          if (vivantes) {
            while (dTot < 17) {
              var dc = tirer(); if (comptage) running += tags[dc]; if (rec) recL.push(RANG[dc]);
              dT += dc; if (dc === 1) dA = 1;
              dTot = dA && dT + 10 <= 21 ? dT + 10 : dT;
            }
          }
          var g = 0, pe = 0;
          for (var i3 = 0; i3 < nH; i3++) {
            var hb = hBet[i3];
            if (hBust[i3]) { net -= hb; pe++; continue; }
            var pt = totalMain(i3);
            if (dTot > 21 || pt > dTot) { net += hb; g++; }
            else if (pt < dTot) { net -= hb; pe++; }
          }
          if (rec) resTxt = nH === 1 ? (hBust[0] ? 'sauté' : g ? (dTot > 21 ? 'gagné (Luigi saute)' : 'gagné') : pe ? 'perdu' : 'égalité') : (g + ' gagnée(s), ' + pe + ' perdue(s) sur ' + nH + ' mains');
        }
        if (comptage && (up >= 10 && dBJ || pBJ)) running += tags[dHole];

        banque += net; n++;
        totalMise += mise; totalNet += net; sommeNet2 += net * net; totalManches++;
        if (net < 0) { serie++; if (serie > pireSerie) pireSerie = serie; } else if (net > 0) serie = 0;
        if (banque > pic) pic = banque; else if (pic - banque > pireCreux) pireCreux = pic - banque;
        sommeBanque[n] += banque;
        if (courbe) courbe.push(banque);

        // progression du système
        if (!comptage && net !== 0) {
          var gain = net > 0;
          switch (P.systeme) {
            case 'fibonacci': {
              var avance = P.progression.apres === 'perte' ? !gain : gain;
              if (avance) { if (st.k < FIB.length - 1) st.k++; } else st.k = Math.max(0, st.k - P.progression.reculFibo);
              break;
            }
            case 'martingale': st.u = gain ? 1 : st.u * 2; if (st.u > 1e9) st.u = 1e9; break;
            case 'martingale_inv': st.u = gain ? st.u * 2 : 1; if (st.u > 1e9) st.u = 1e9; break;
            case 'dalembert': st.u = gain ? Math.max(1, st.u - 1) : st.u + 1; break;
            case 'labouchere': {
              var unitesMisees = st.t - st.h === 1 ? labo[st.h] : labo[st.h] + labo[st.t - 1];
              if (gain) { if (st.t - st.h <= 2) st.t = st.h; else { st.h++; st.t--; } }
              else {
                if (st.t >= labo.length) { var m = st.t - st.h; labo.copyWithin(0, st.h, st.t); st.h = 0; st.t = m; if (st.t >= labo.length) { st.t = 0; } }
                labo[st.t++] = unitesMisees;
              }
              if (st.t === st.h) { labo[0] = 1; labo[1] = 2; labo[2] = 3; labo[3] = 4; st.h = 0; st.t = 4; }
              break;
            }
            case 'paroli': st.k = gain ? (st.k >= 2 ? 0 : st.k + 1) : 0; break;
            case '1326': st.k = gain ? (st.k >= 3 ? 0 : st.k + 1) : 0; break;
          }
        }
        if (rec) {
          exemple.manches.push({
            n: n, mise: bet, cartesJoueur: recJ, cartesLuigi: recL, resultat: resTxt, net: net, banque: banque,
            etat: etatAvant, etatApres: comptage ? null : etatTexte(P.systeme, st),
            rc: comptage ? rcAvant : null, vc: comptage ? vcAvant : null, paquetsRestants: prAvant,
            unite: comptage ? uniteAvant : null, banqueAvant: banque - net, assurance: assu,
            decision: recDec.join(' '), deviation: recDev.length ? recDev.join(' ; ') : null
          });
        }
      }
      if (fin === 0 && n >= M) {
        if (banque < MISE_MIN) fin = 1;
        else if (P.stopWin && banque >= b0 + P.stopWin) fin = 2;
        else if (P.stopLoss && banque <= b0 - P.stopLoss) fin = 3;
      }
      for (var z = n + 1; z <= M; z++) sommeBanque[z] += banque;
      if (fin === 1) nRuine++; else if (fin === 2) nObjectif++; else if (fin === 3) nStopLoss++;
      netSess[s] = banque - b0; dureeSess[s] = n;
      if (banque > b0) nGagnant++;
      if (courbe) courbes.push(courbe);
      if (onProgress && ((s + 1) % progressPas === 0 || s + 1 === S)) onProgress(s + 1, S);
    }

    /* ---------- agrégation ---------- */
    var somme = 0, sommeDuree = 0;
    for (var a1 = 0; a1 < S; a1++) { somme += netSess[a1]; sommeDuree += dureeSess[a1]; }
    var moy = somme / S, v2 = 0;
    for (var a2 = 0; a2 < S; a2++) { var dd = netSess[a2] - moy; v2 += dd * dd; }
    var tri = Float64Array.from(netSess).sort();
    var med = S % 2 ? tri[(S - 1) >> 1] : (tri[S / 2 - 1] + tri[S / 2]) / 2;
    // histogramme des gains de session
    var lo = tri[0], hi = tri[S - 1], nb = 30;
    if (hi === lo) { lo -= 1; hi += 1; }
    var bornes = [], comptes = new Array(nb).fill(0), pas = (hi - lo) / nb;
    for (var bb = 0; bb <= nb; bb++) bornes.push(lo + bb * pas);
    for (var a3 = 0; a3 < S; a3++) { var ix = Math.floor((netSess[a3] - lo) / pas); if (ix >= nb) ix = nb - 1; comptes[ix]++; }
    var courbeMoyenne = [];
    for (var cm = 0; cm <= M; cm++) courbeMoyenne.push(sommeBanque[cm] / S);
    var ev = totalMise > 0 ? totalNet / totalMise : 0;

    var res = {
      params: P,
      sessions: S,
      ruine: nRuine / S,
      objectif: nObjectif / S,
      stopLossAtteint: nStopLoss / S,
      partGagnante: nGagnant / S,
      gainMoyen: moy,
      gainMedian: med,
      ecartType: Math.sqrt(v2 / S),
      totalMise: totalMise,
      totalNet: totalNet,
      manches: totalManches,
      evParMain: ev * 100,
      pireSerie: pireSerie,
      miseMax: miseMax,
      dureeMoy: sommeDuree / S,
      histo: { bornes: bornes, comptes: comptes },
      courbes: courbes,
      courbeMoyenne: courbeMoyenne,
      perteEsperee1000: -ev * P.mise * 1000,
      netMoyenParManche: totalManches ? totalNet / totalManches : 0,
      tauxErreur: nDecisions ? nErreurs / nDecisions : 0,
      exemple: exemple
    };
    if (comptage) {
      var mu = totalManches ? totalNet / totalManches : 0;
      var varM = totalManches ? sommeNet2 / totalManches - mu * mu : 0;
      var sigma = Math.sqrt(Math.max(0, varM));
      var miseMoy = totalManches ? totalMise / totalManches : 1;
      // erreur type de l'avantage (net / misé), approximée par σ_manche / (mise moyenne × √N)
      var marge = totalManches ? 1.96 * sigma / (miseMoy * Math.sqrt(totalManches)) : 0;
      res.comptage = {
        avantage: ev * 100,
        marge95: marge * 100,
        gainPour100: mu * 100,
        ecartTypePour100: sigma * 10,
        N0: mu > 0 ? (sigma / mu) * (sigma / mu) : null, // null quand l'avantage est nul ou négatif
        pireCreux: pireCreux,
        histoVC: histoVC,
        partAvantage: totalManches ? nVCpos / totalManches : 0,
        deviationsAppliquees: nDeviations,
        assurancesPrises: nAssurances,
        netAssurance: netAssurance,
        strategie: CT.STRATEGIE.libelle
      };
    }
    return res;
  }

  var SIMU = { rng: rng, run: run, SYSTEMES_MISE: SYSTEMES_MISE, NOMS_SYSTEMES: NOMS_SYSTEMES, MISE_MIN: MISE_MIN, FIB: FIB, normaliser: normaliser };
  if (typeof root !== 'undefined' && root) root.SIMU = SIMU;
  if (typeof module !== 'undefined' && module.exports) module.exports = SIMU;
})(typeof window !== 'undefined' ? window : (typeof self !== 'undefined' ? self : this));
