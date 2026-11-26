/* Comptage des cartes — Hi-Lo, KO, Omega II, vrai compte, déviations à indice (Hi-Lo),
   rampe de mise et Kelly. Contrat : docs/INTERFACE-COMPTAGE-SIMU.md (section js/comptage.js).
   Script classique, aucune dépendance réseau, aucun suivi (TRACK jamais utilisé).
   Expose window.COMPTAGE (et self/globalThis.COMPTAGE dans un Worker) + module.exports pour Node.
   Dépend de BJ (js/strategy.js) : global si présent, sinon require('./strategy.js') en Node.
   BJ est cherché au moment de l'appel, donc l'ordre de chargement des scripts importe peu.

   Règles de Luigi : 4 paquets (réglable), S17, DAS, pas d'abandon, pas d'assurance. */
(function (root) {
  'use strict';

  var G = (typeof globalThis !== 'undefined') ? globalThis
    : (typeof self !== 'undefined') ? self
    : (typeof window !== 'undefined') ? window : root;

  var BJ_NODE = null;
  function getBJ() {
    if (G && G.BJ) return G.BJ;
    if (root && root.BJ) return root.BJ;
    if (!BJ_NODE && typeof require === 'function') {
      try { BJ_NODE = require('./strategy.js'); } catch (e) { BJ_NODE = null; }
    }
    if (!BJ_NODE) throw new Error('COMPTAGE : BJ (js/strategy.js) introuvable');
    return BJ_NODE;
  }

  /* ---------- Systèmes ---------- */

  function tags(map) {
    // map : { '2': v, …, '10': v, 'A': v } ; J/Q/K reprennent la valeur du 10.
    var t = {};
    for (var k in map) t[k] = map[k];
    t.J = t.Q = t.K = map['10'];
    return t;
  }
  function zero() { return 0; }

  var SYSTEMES = {
    hilo: {
      id: 'hilo', nom: 'Hi-Lo', equilibre: true, irc: zero,
      tags: tags({ '2': 1, '3': 1, '4': 1, '5': 1, '6': 1, '7': 0, '8': 0, '9': 0, '10': -1, 'A': -1 })
    },
    ko: {
      id: 'ko', nom: 'KO', equilibre: false,
      /* IRC (compte initial) = −4 × (paquets − 1). Un paquet complet vaut +4 en KO, donc un
         sabot entier somme à +4 × paquets : partant de l'IRC, le compte courant finit à +4
         (le « pivot ») après la dernière carte, quel que soit le nombre de paquets. */
      irc: function (paquets) { return -4 * ((paquets || 1) - 1); },
      tags: tags({ '2': 1, '3': 1, '4': 1, '5': 1, '6': 1, '7': 1, '8': 0, '9': 0, '10': -1, 'A': -1 })
    },
    omega2: {
      id: 'omega2', nom: 'Omega II', equilibre: true, irc: zero,
      tags: tags({ '2': 1, '3': 1, '4': 2, '5': 2, '6': 2, '7': 1, '8': 0, '9': -1, '10': -2, 'A': 0 })
    }
  };

  function rangDe(x) {
    if (x == null) return null;
    if (typeof x === 'object') return x.r != null ? String(x.r) : null;
    if (typeof x === 'number') {
      if (x === 1 || x === 11) return 'A';
      return String(x);
    }
    return String(x);
  }

  function tag(systemeId, rang) {
    var sys = SYSTEMES[systemeId] || SYSTEMES.hilo;
    var r = rangDe(rang);
    var v = sys.tags[r];
    return typeof v === 'number' ? v : 0;
  }

  /* Troncature vers zéro : +2,9 -> 2 ; −2,6 -> −2 ; −0,4 -> 0.
     C'est la convention imposée par le contrat (et celle de Wong, Professional Blackjack).
     Conséquence : un indice « ≥ 3 » se déclenche à partir d'un vrai compte réel de +3,0, et
     « < −1 » seulement à partir de −2,0 réel (−1,5 tronqué vaut −1, donc pas de déviation). */
  function tronque(x) {
    var t = x < 0 ? Math.ceil(x) : Math.floor(x);
    return t === 0 ? 0 : t; // évite −0
  }

  function paquetsRestants(cartesRestantes) {
    var p = (cartesRestantes || 0) / 52;
    return p < 0.25 ? 0.25 : p;
  }

  function compteur(opts) {
    opts = opts || {};
    var sysId = SYSTEMES[opts.systeme] ? opts.systeme : 'hilo';
    var sys = SYSTEMES[sysId];
    var paquets = opts.paquets || 4;
    var c = {
      systeme: sysId,
      paquets: paquets,
      running: sys.irc(paquets),
      vues: 0,
      /* Ajoute une carte ({r, s}), un rang ('K', '10', 'A'…) ou un tableau de cartes.
         Renvoie la valeur ajoutée au compte courant. */
      voir: function (x) {
        if (Array.isArray(x)) {
          var s = 0;
          for (var i = 0; i < x.length; i++) s += c.voir(x[i]);
          return s;
        }
        var v = tag(c.systeme, x);
        c.running += v;
        c.vues++;
        return v;
      },
      /* Nouveau sabot : running = depart si fourni, sinon l'IRC du système (0 pour Hi-Lo/Omega II). */
      reset: function (depart) {
        c.running = (typeof depart === 'number') ? depart : SYSTEMES[c.systeme].irc(c.paquets);
        c.vues = 0;
        return c;
      },
      paquetsRestants: paquetsRestants,
      /* Vrai compte non arrondi. KO (non équilibré) : le compte courant sert directement. */
      vraiCompte: function (cartesRestantes) {
        if (!SYSTEMES[c.systeme].equilibre) return c.running;
        if (cartesRestantes == null) cartesRestantes = c.paquets * 52 - c.vues;
        return c.running / paquetsRestants(cartesRestantes);
      },
      vraiCompteArrondi: function (cartesRestantes) {
        return tronque(c.vraiCompte(cartesRestantes));
      }
    };
    return c;
  }

  /* ---------- Déviations à indice (Hi-Lo) ----------
     Source : Don Schlesinger, Blackjack Attack (3e éd., 2005), chap. 5 « Illustrious 18 »
     et « Fab 4 », indices pour sabot multi-paquets, croupier qui reste sur 17 souple (S17),
     DAS. Ce sont les valeurs de référence reprises partout (Wizard of Odds, QFIT…) ;
     elles correspondent exactement aux 4 paquets S17 DAS de Luigi.
     Convention : « S ≥ i » = reste si VC ≥ i (sinon stratégie de base) ; « H < i » = tire si
     VC < i (sinon reste, comme la stratégie de base). Les totaux concernés sont durs ; une
     paire que la stratégie de base sépare (8-8 contre 10, 6-6 contre 4…) n'est pas touchée :
     on sépare, puis on joue chaque main. 5-5 ne se sépare jamais, donc c'est un 10 dur.
     Un double ne s'applique que si le double est possible (2 cartes, canDouble), une
     séparation que si canSplit. Assurance et abandons : applicable:false (absents chez Luigi). */

  var NOM_ACTION = { H: 'tire', S: 'reste', D: 'double', P: 'sépare', R: 'abandonne', I: "prends l'assurance" };

  function upNom(up) { return up === 11 ? 'As' : String(up); }
  function signe(n) { return n < 0 ? '−' + Math.abs(n) : String(n); }

  function dev(id, groupe, total, paire, up, action, sens, indice, applicable, note) {
    var main = paire ? (paire === 11 ? 'A-A' : paire + '-' + paire) : String(total);
    var lib;
    if (action === 'I') lib = 'Assurance : ' + NOM_ACTION.I + ' si vrai compte ≥ ' + signe(indice);
    else lib = main + ' contre ' + upNom(up) + ' : ' + NOM_ACTION[action] + ' si vrai compte ' +
      (sens === '>=' ? '≥ ' : '< ') + signe(indice);
    var d = {
      id: id, groupe: groupe, libelle: lib, total: total, souple: false, paire: paire || null,
      up: up, indice: indice, action: action, sens: sens, applicable: applicable
    };
    if (note) d.note = note;
    return d;
  }

  var PAS_ABANDON = "pas d'abandon chez Luigi";
  var DEVIATIONS = [
    dev('assurance', 'ASSU', null, null, 11, 'I', '>=', 3, false, "pas d'assurance chez Luigi"),
    dev('16v10', 'I18', 16, null, 10, 'S', '>=', 0, true),
    dev('15v10', 'I18', 15, null, 10, 'S', '>=', 4, true),
    dev('10-10v5', 'I18', 20, 10, 5, 'P', '>=', 5, true),
    dev('10-10v6', 'I18', 20, 10, 6, 'P', '>=', 4, true),
    dev('10v10', 'I18', 10, null, 10, 'D', '>=', 4, true),
    dev('12v3', 'I18', 12, null, 3, 'S', '>=', 2, true),
    dev('12v2', 'I18', 12, null, 2, 'S', '>=', 3, true),
    dev('11vA', 'I18', 11, null, 11, 'D', '>=', 1, true),
    dev('9v2', 'I18', 9, null, 2, 'D', '>=', 1, true),
    dev('10vA', 'I18', 10, null, 11, 'D', '>=', 4, true),
    dev('9v7', 'I18', 9, null, 7, 'D', '>=', 3, true),
    dev('16v9', 'I18', 16, null, 9, 'S', '>=', 5, true),
    dev('13v2', 'I18', 13, null, 2, 'H', '<', -1, true),
    dev('12v4', 'I18', 12, null, 4, 'H', '<', 0, true),
    dev('12v5', 'I18', 12, null, 5, 'H', '<', -2, true),
    dev('12v6', 'I18', 12, null, 6, 'H', '<', -1, true),
    dev('13v3', 'I18', 13, null, 3, 'H', '<', -2, true),
    dev('14v10', 'FAB4', 14, null, 10, 'R', '>=', 3, false, PAS_ABANDON),
    dev('15v10R', 'FAB4', 15, null, 10, 'R', '>=', 0, false, PAS_ABANDON),
    dev('15v9', 'FAB4', 15, null, 9, 'R', '>=', 2, false, PAS_ABANDON),
    dev('15vA', 'FAB4', 15, null, 11, 'R', '>=', 1, false, PAS_ABANDON)
  ];

  function upValeur(up) {
    if (up && typeof up === 'object') return getBJ().val(up);
    if (up === 1) return 11;
    if (typeof up === 'string') return getBJ().val({ r: up });
    return up;
  }

  function condition(d, vc) {
    return d.sens === '>=' ? vc >= d.indice : vc < d.indice;
  }

  /* La déviation d concerne-t-elle cette main, dans ces conditions ? */
  function concerne(d, cartes, up, base, dbl, canSplit, BJ) {
    if (!d.applicable || d.up !== up) return false;
    if (d.action === 'I' || d.action === 'R') return false;
    if (d.paire) {
      return !!canSplit && BJ.isPair(cartes) && BJ.val(cartes[0]) === d.paire;
    }
    var hv = BJ.handValue(cartes);
    if (hv.soft || hv.t !== d.total) return false;
    if (base === 'P') return false; // paire que la base sépare : la séparation prime
    if (d.action === 'D' && !dbl) return false;
    return true;
  }

  /* decision(cartes, up, vc, { canDouble, canSplit, actives })
     -> { base, compte, deviation, pertinente }
     vc : vrai compte arrondi (tronqué par sécurité s'il ne l'est pas).
     deviation : { id, libelle, indice } si une déviation change le coup, sinon null.
     pertinente (ajout) : la déviation qui concerne la main, déclenchée ou non (ou null),
     utile pour afficher « 16 contre 10 : reste si vrai compte ≥ 0 » même sous l'indice. */
  function decision(cartes, up, vc, opts) {
    opts = opts || {};
    var BJ = getBJ();
    var u = upValeur(up);
    var canDouble = opts.canDouble !== undefined ? !!opts.canDouble : true;
    var canSplit = opts.canSplit !== undefined ? !!opts.canSplit : true;
    var actives = opts.actives || null;
    var v = tronque(Number(vc) || 0);
    var base = BJ.optimal(cartes, u, canDouble, canSplit);
    var dbl = canDouble && cartes.length === 2;
    var res = { base: base, compte: base, deviation: null, pertinente: null };
    for (var i = 0; i < DEVIATIONS.length; i++) {
      var d = DEVIATIONS[i];
      if (actives && actives.indexOf(d.id) === -1) continue;
      if (!concerne(d, cartes, u, base, dbl, canSplit, BJ)) continue;
      if (!res.pertinente) res.pertinente = { id: d.id, libelle: d.libelle, indice: d.indice, action: d.action, sens: d.sens };
      if (condition(d, v) && d.action !== base) {
        res.compte = d.action;
        res.deviation = { id: d.id, libelle: d.libelle, indice: d.indice };
        break;
      }
    }
    return res;
  }

  function assurance(vc) {
    return { prendre: vc >= 3, libelle: DEVIATIONS[0].libelle + " (information : pas d'assurance chez Luigi)" };
  }

  /* ---------- Mises ---------- */

  var RAMPE_DEFAUT = [
    { vc: 1, unites: 1 }, { vc: 2, unites: 2 }, { vc: 3, unites: 4 },
    { vc: 4, unites: 6 }, { vc: 5, unites: 8 }
  ];

  /* LA stratégie de comptage du jeu (choix d'Eliot, 04/11) : une seule, partout (panneau, bot compteur,
     simulation, tutoriel). Hi-Lo, vrai compte tronqué, rampe 1/2/4/6/8 unités (VC ≤ 1, +2, +3, +4, ≥ +5),
     unité calculée sur le bankroll du joueur, Illustrious 18 + assurance à +3. */
  var MISE_MIN = 5;
  /* unité ≈ 1/750 du bankroll (entre 1/500 et 1/1000), multiple de 5 € (boutons de mise), jamais sous 5 € */
  function uniteSelonBanque(banque) { return Math.max(MISE_MIN, Math.round((Number(banque) || 0) / 750 / 5) * 5); }
  /* mise de la stratégie pour ce vrai compte et ce bankroll (0 si moins que la mise minimale) */
  function miseStrategie(vc, banque) {
    var b = Number(banque) || 0; if (b < MISE_MIN) return 0;
    var m = unitesPour(tronque(Number(vc) || 0)) * uniteSelonBanque(b);
    return Math.max(MISE_MIN, Math.min(m, Math.floor(b / 5) * 5));
  }
  var STRATEGIE = { systeme: 'hilo', rampe: RAMPE_DEFAUT, groupe: 'I18', assuranceA: 3, miseMin: MISE_MIN,
    libelle: 'Hi-Lo, vrai compte, rampe 1-2-4-6-8 unités, unité selon le bankroll, Illustrious 18, assurance à +3' };

  /* Nombre d'unités : palier le plus haut dont vc ≥ palier.vc ; sous le premier palier, 1 unité. */
  function unitesPour(vc, rampe) {
    var r = (rampe && rampe.length ? rampe : RAMPE_DEFAUT).slice().sort(function (a, b) { return a.vc - b.vc; });
    var u = 1;
    for (var i = 0; i < r.length; i++) if (vc >= r[i].vc) u = r[i].unites;
    return u;
  }

  function miseConseillee(vc, opts) {
    opts = opts || {};
    var unite = opts.unite != null ? opts.unite : 5;
    var mise = unitesPour(vc, opts.rampe) * unite;
    if (opts.plafond != null && mise > opts.plafond) mise = opts.plafond;
    return mise;
  }

  /* Kelly : mise = banque × avantage / variance × fraction.
     avantage en FRACTION (0.01 = 1 %), variance d'une main ≈ 1,33 ; avantage ≤ 0 -> 0 €. */
  function kelly(avantage, banque, variance, fraction) {
    if (variance == null) variance = 1.33;
    if (fraction == null) fraction = 0.5;
    if (!(avantage > 0) || !(banque > 0)) return 0;
    return banque * avantage / variance * fraction;
  }

  /* Ajout : avantage estimé du joueur (fraction) selon le vrai compte Hi-Lo.
     Règle usuelle : chaque point de vrai compte vaut environ +0,5 % ; avec la base de
     Luigi (≈ −0,5 % au compte neutre), l'avantage devient positif vers VC +1/+2. */
  function avantageEstime(vc, base, parPoint) {
    if (base == null) base = -0.005;
    if (parPoint == null) parPoint = 0.005;
    return base + parPoint * vc;
  }

  var COMPTAGE = {
    SYSTEMES: SYSTEMES,
    tag: tag,
    compteur: compteur,
    paquetsRestants: paquetsRestants,
    tronque: tronque,
    DEVIATIONS: DEVIATIONS,
    decision: decision,
    assurance: assurance,
    RAMPE_DEFAUT: RAMPE_DEFAUT,
    STRATEGIE: STRATEGIE,
    uniteSelonBanque: uniteSelonBanque,
    miseStrategie: miseStrategie,
    unitesPour: unitesPour,
    miseConseillee: miseConseillee,
    kelly: kelly,
    avantageEstime: avantageEstime
  };

  if (typeof window !== 'undefined') window.COMPTAGE = COMPTAGE;
  if (G) G.COMPTAGE = COMPTAGE;
  if (typeof module !== 'undefined' && module.exports) module.exports = COMPTAGE;
})(typeof window !== 'undefined' ? window : (typeof self !== 'undefined' ? self : this));
