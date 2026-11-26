/* Moteur visuel des jetons (banque du joueur, mises, gains, pertes, échanges).
   - Chaque jeton est une entité stable (id -> graine) dessinée dans un InstancedMesh par coupure.
   - Un jeton envoyé quelque part suit UNE trajectoire continue jusqu'à sa place finale (pile de sa
     propre valeur, au sommet exact) ; aucune étape intermédiaire, aucune téléportation.
   - Au repos : ressort amorti vers une position tirée de la graine du jeton (désordre stable).
   - Les ancres (colonnes de la banque, emplacements de mise) glissent en douceur quand la
     disposition change, donc les cibles des jetons en vol bougent elles aussi en continu.
   - Boucle sans allocation : vecteurs de travail préalloués, listes réutilisées.
   La logique d'inventaire (quels jetons, quels échanges) est dans js/jetons.js. */
export function createChips(THREE, cfg) {
  const { scene, geo, mat, vals, bankPos, bankRotY, trayTop, spotX, spotZ } = cfg;
  const V = THREE.Vector3, Q = THREE.Quaternion;
  const CAP = 320, H = .053, R = .19, Y0 = .027;
  const COLS = ['bet', 'dbl', 'pay', 'ins'];
  const hash = (a, b) => { const x = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return x - Math.floor(x); };

  /* ---- niveau d'animation : 2 complet, 1 réduit, 0 coupé ---- */
  let level = 2;

  /* ---- maillages instanciés ---- */
  const M = {};
  for (const v of vals) {
    const im = new THREE.InstancedMesh(geo, mat(v), CAP);
    im.count = 0; im.castShadow = im.receiveShadow = true; im.frustumCulled = false;
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(im); M[v] = { im, slots: [], dirty: false };
  }

  /* ---- repère de la banque ---- */
  const bankQ = new Q().setFromAxisAngle(new V(0, 1, 0), bankRotY);
  const bankM = new THREE.Matrix4().compose(bankPos, bankQ, new V(1, 1, 1));

  /* ---- vecteurs de travail (aucune allocation dans la boucle) ---- */
  const tv = new V(), tv2 = new V(), tq = new Q(), tq2 = new Q(), tq3 = new Q(), tm = new THREE.Matrix4();
  const ONE = new V(1, 1, 1), ZERO_S = new V(0, 0, 0), UP = new V(0, 1, 0), AX = new V();

  /* ---- entités ---- */
  let nextId = 1;
  const OWN_NONE = 0, OWN_BANK = 1, OWN_SPOT = 2, OWN_TRAY = 3, OWN_PT = 4;   // OWN_PT : vol vers un point (siège d'un bot) puis disparition
  const ST_PENDING = 0, ST_WAIT = 1, ST_FLY = 2, ST_SPRING = 3, ST_SLEEP = 4, ST_PHYS = 5, ST_PHYS_REST = 6, ST_DIE = 7;
  const all = [];          // toutes les entités vivantes
  const awake = [];        // entités à mettre à jour
  const bank = {}, waiting = {}; for (const v of vals) { bank[v] = []; waiting[v] = 0; }
  const spots = new Map(); // clé -> {bet:[], dbl:[], pay:[]}

  function mk(v) {
    const id = nextId++;
    const e = {
      id, v, ii: -1, owner: OWN_NONE, key: null, col: null, st: ST_SLEEP, aw: false, t0: 0, T: 1, lift: 0, spinY: 0,
      p: new V(), vel: new V(), q: new Q(), rest: new V(), restQ: new Q(), f0: new V(), fv: new V(), q0: new Q(),
      grp: null, stray: false, sk: -1, sa: 0, r: [], dead: false, lx: 0, lz: 0, w: new V(), calm: 0, org: null, dst: null
    };
    for (let k = 0; k < 10; k++) e.r.push(hash(id, k + 1));
    e.stray = false;   // seuls les jetons de départ peuvent être en vrac (voir setBank) : un jeton gagné rejoint sa pile
    const m = M[v];
    if (m.im.count < CAP) { e.ii = m.im.count; m.slots[e.ii] = e; m.im.count++; } else waiting[v]++;
    all.push(e);
    return e;
  }
  function kill(e) {
    if (e.dead) return; e.dead = true;
    const m = M[e.v];
    if (e.ii >= 0) {
      const last = m.im.count - 1, o = m.slots[last];
      if (o !== e) { m.slots[e.ii] = o; o.ii = e.ii; m.im.getMatrixAt(last, tm); m.im.setMatrixAt(e.ii, tm); }
      m.slots[last] = null; m.im.count = last; m.dirty = true;
      // plafond d'instances : un jeton qui attendait une instance la reçoit (il devient visible à sa place)
      if (waiting[e.v]) for (const o of all) if (o.v === e.v && o.ii < 0 && !o.dead && o !== e) { o.ii = m.im.count; m.slots[o.ii] = o; m.im.count++; waiting[e.v]--; writeMatrix(o, o.st === ST_PENDING); dirty = true; break; }
    }
    else if (waiting[e.v]) waiting[e.v]--;
    const i = all.indexOf(e); if (i >= 0) { all[i] = all[all.length - 1]; all.pop(); }
    detach(e);
    if (e.grp) { const g = e.grp; e.grp = null; if (--g.left === 0) g.res(); }
  }
  function detach(e) {
    if (e.owner === OWN_BANK) { const l = bank[e.v], i = l.indexOf(e); if (i >= 0) l.splice(i, 1); }
    else if (e.owner === OWN_SPOT) { const s = spots.get(e.key); if (s) { const l = s[e.col], i = l.indexOf(e); if (i >= 0) l.splice(i, 1); } }
    e.owner = OWN_NONE; e.key = null; e.col = null; dirty = true;
  }
  function wake(e) { if (!e.aw) { e.aw = true; awake.push(e); } }
  function writeMatrix(e, hidden) {
    if (e.ii < 0) return;
    tm.compose(e.p, e.q, hidden ? ZERO_S : ONE);
    const m = M[e.v]; m.im.setMatrixAt(e.ii, tm); m.dirty = true;
  }

  /* ---- ancres lissées (colonnes de banque, emplacements de mise) ---- */
  const anchors = new Map();   // nom -> {cur:V, tgt:V, used:bool}
  const anchorList = [];
  function anchor(name, x, z) {
    let a = anchors.get(name);
    if (!a) { a = { cur: new V(x, 0, z), tgt: new V(x, 0, z), used: true }; anchors.set(name, a); anchorList.push(a); }
    a.tgt.set(x, 0, z); a.used = true; return a;
  }
  let anchorsMoving = false;
  function stepAnchors(dt) {
    let moving = false; const k = 1 - Math.exp(-(level === 2 ? 9 : 16) * dt);
    for (let i = 0; i < anchorList.length; i++) {
      const a = anchorList[i], dx = a.tgt.x - a.cur.x, dz = a.tgt.z - a.cur.z;
      if (Math.abs(dx) + Math.abs(dz) > 1e-5) { a.cur.x += dx * k; a.cur.z += dz * k; moving = true; }
      else { a.cur.x = a.tgt.x; a.cur.z = a.tgt.z; }
    }
    anchorsMoving = moving;
  }

  /* ---- disposition ----
     Règle d'affichage (05/11) : ce qu'on voit est juste. Chaque jeton est dessiné à sa propre place, la hauteur
     d'une pile est proportionnelle à son nombre de jetons.
     - Banque : réseau FIXE d'emplacements fourni par le jeu (cfg.bankPool() -> {pos: [[x, z, hauteur max], …],
       home: {coupure: indice}}). Une pile monte jusqu'à PH jetons (cfg.bankH, 20 comme au casino) ; au-delà, une 2e,
       3e pile de la même coupure s'ouvre sur l'emplacement libre le plus proche de sa maison (à distance égale, le
       plus en avant) et le garde tant qu'elle existe. Place comptée : la coupure à qui il manque le moins de place
       est servie d'abord (le plus de coupures dessinées en entier), la plus nombreuse prend le reste. Plus
       d'emplacement libre : les piles montent jusqu'à HMAX (cfg.bankHMax), dans la limite de chaque emplacement.
     - Mise : une pile par coupure et par tranche, sur les emplacements fixes cfg.spotSlot(key, p) = [x, z, hauteur
       max ?], p < cfg.spotSlots(key), dans l'ordre d'arrivée ; hauteur par défaut cfg.spotCap(key).
     - Seulement si la place est épuisée (ou plafond de CAP instances par coupure) : les jetons en trop se
       confondent avec le sommet de la dernière pile et une étiquette donne le NOMBRE TOTAL de jetons de cette
       coupure dans cette zone (CHIPS.overflow : {x, y, z, n, v, zone}). */
  let dirty = true;
  const colH = {};
  const VI = new Map(); vals.forEach((v, i) => VI.set(v, i));
  const PH = cfg.bankH || 20, HMAX = Math.max(PH, cfg.bankHMax || 30);
  const SPOT_CAP = cfg.spotCap ? null : 8;
  const spotCapOf = (key) => cfg.spotCap ? cfg.spotCap(key) : SPOT_CAP;
  const spotSlotsOf = (key) => cfg.spotSlots ? cfg.spotSlots(key) : 7;
  const over = []; let overN = 0;                // zones dont des jetons ne peuvent pas être dessinés (étiquettes)
  function pushOver(x, y, z, n, v, zone) { let o = over[overN]; if (!o) over[overN] = o = { x: 0, y: 0, z: 0, n: 0, v: 0, zone: '' }; o.x = x; o.y = y; o.z = z; o.n = n; o.v = v; o.zone = zone; overN++; }
  const spotOrder = new Map(), cnt = {}, pileCnt = {}, tot = {}, kk = {};
  function setRestQ(e, tilt, ang, yaw, base) {
    AX.set(Math.cos(ang), 0, Math.sin(ang));
    tq.setFromAxisAngle(AX, tilt); tq2.setFromAxisAngle(UP, yaw);
    e.restQ.copy(base).multiply(tq).multiply(tq2);
  }
  const IDQ = new Q();
  // réseau d'emplacements FIXES de la banque : [[x, z, hauteur max], …] et emplacement maison de chaque coupure
  let pool = [], poolKey = null;
  const HOME = {}, PAIR = cfg.pairs || {};
  let poolOwner = [];                       // emplacement -> code de pile (vi*64+k) ou -1
  const alloc = vals.map(() => []);         // coupure -> emplacements de ses piles (k = 0 : maison)
  const bankPlan = vals.map(() => ({ np: 0, P: 0, h: PH, anchors: [] }));
  const SLOTS = {};                         // coupure -> [x, z] de sa maison (pour les jetons en vrac)
  function readPool() {
    const bp = cfg.bankPool();
    if (bp.pos === poolKey) return;
    poolKey = bp.pos; pool = bp.pos;
    for (const v of vals) { HOME[v] = bp.home[v]; SLOTS[v] = pool[HOME[v]]; }
    poolOwner = pool.map(() => -1);
    for (const a of alloc) a.length = 0;    // nouveau réseau (rotation de l'écran) : on repart des maisons
  }
  const d2 = (i, j) => { const a = pool[i], b = pool[j]; return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2; };
  const capAt = (j) => Math.min(PH, pool[j][2] ?? HMAX);
  const capOf = (a) => { let c = 0; for (const j of a) c += capAt(j); return c; };
  // sous-piles tant que la place manque : emplacement libre le plus proche de la maison (jamais la maison d'une
  // coupure présente, jamais un emplacement sans place), à distance égale le plus en avant
  function addSub(i) {                     // une sous-pile de plus pour la coupure i ; false s'il n'y a plus de place
    const a = alloc[i], h = HOME[vals[i]];
    let best = -1, bd = 1e9;
    for (let j = 0; j < pool.length; j++) {
      if (poolOwner[j] >= 0 || capAt(j) < 1) continue;
      let isHome = false; for (let q = 0; q < vals.length; q++) if (bankPlan[q].np && HOME[vals[q]] === j) { isHome = true; break; }
      if (isHome) continue;
      const dd = d2(h, j) - .01 * pool[j][1]; if (dd < bd - 1e-9) { bd = dd; best = j; }
    }
    if (best < 0) return false;
    a.push(best); poolOwner[best] = i * 64 + a.length - 1; return true;
  }
  function allocSubs(i) { while (bankPlan[i].np && capOf(alloc[i]) < bankPlan[i].np && addSub(i)); }
  // place partagée : à chaque tour, la coupure à qui il manque le MOINS de place reçoit l'emplacement suivant ; ainsi le plus
  // de coupures possible sont dessinées en entier (le moins d'étiquettes), la plus nombreuse prend ce qui reste
  function allocAll() {
    for (let it = 0; it < pool.length; it++) {
      let bi = -1, bm = 1e9;
      for (let i = 0; i < vals.length; i++) { const m = bankPlan[i].np - capOf(alloc[i]); if (alloc[i].length && m > 0 && m < bm) { bm = m; bi = i; } }
      if (bi < 0 || !addSub(bi)) break;
    }
    for (let i = 0; i < vals.length; i++) for (let k = 0; k < alloc[i].length; k++) poolOwner[alloc[i][k]] = i * 64 + k;
  }
  function pileAnchors(i) {
    const v = vals[i], a = alloc[i], pl = bankPlan[i]; pl.P = a.length; pl.anchors.length = 0;
    if (!a.length) return;
    pl.h = capOf(a) >= pl.np ? PH : HMAX;                                 // place épuisée : piles plus hautes (jusqu'à HMAX)
    for (let k = 0; k < a.length; k++) { const sl = pool[a[k]]; pl.anchors.push(anchor('bank' + v + ':' + k, sl[0], sl[1])); }
  }
  // place épuisée : une coupure qui ne tient pas (même à HMAX) prend la DERNIÈRE pile d'une coupure qui ne tient pas non
  // plus, si cela suffit à la dessiner en entier : une étiquette de moins (l'autre en a déjà une). La plus proche de sa maison.
  const capH = (a) => { let c = 0; for (let k = 0; k < a.length; k++) c += Math.min(HMAX, pool[a[k]][2] ?? HMAX); return c; };
  function rebalance() {
    for (let it = 0; it < vals.length; it++) {
      let bi = -1, bj = -1, bd = 1e9;
      for (let i = 0; i < vals.length; i++) {
        const need = bankPlan[i].np - capH(alloc[i]); if (!alloc[i].length || need <= 0) continue;
        for (let j = 0; j < vals.length; j++) {
          const aj = alloc[j]; if (j === i || aj.length < 2 || bankPlan[j].np <= capH(aj)) continue;
          const q = aj[aj.length - 1]; if (Math.min(HMAX, pool[q][2] ?? HMAX) < need) continue;
          const d = d2(HOME[vals[i]], q); if (d < bd) { bd = d; bi = i; bj = j; }
        }
      }
      if (bi < 0) return;
      alloc[bi].push(alloc[bj].pop());
      for (let k = 0; k < alloc[bi].length; k++) poolOwner[alloc[bi][k]] = bi * 64 + k;
      pileAnchors(bi); pileAnchors(bj);
    }
  }
  function planBank() {
    readPool();
    // jetons empilés par coupure (les jetons en vrac ne comptent que si la coupure en a au moins 3)
    for (let i = 0; i < vals.length; i++) {
      const v = vals[i], list = bank[v]; let n = 0;
      for (const e of list) if (!e.stray || list.length < 3 || e.sk === -2) n++;   // (un jeton en vrac revenu dans sa pile y compte)
      bankPlan[i].np = n;
    }
    // libère les piles devenues inutiles (la dernière tant que les autres suffisent)
    for (let i = 0; i < vals.length; i++) {
      const a = alloc[i], np = bankPlan[i].np;
      if (!np) { while (a.length) poolOwner[a.pop()] = -1; continue; }
      while (a.length > 1) { const j = a.pop(); if (capOf(a) >= np) poolOwner[j] = -1; else { a.push(j); break; } }
    }
    // la maison de chaque coupure présente lui revient (une sous-pile d'une autre coupure qui l'occupait est déplacée)
    for (let i = 0; i < vals.length; i++) {
      if (!bankPlan[i].np) continue;
      const h = HOME[vals[i]];
      if (alloc[i][0] === h) continue;
      const o = poolOwner[h];
      if (o >= 0) { const oi = o >> 6, a = alloc[oi], j = a.indexOf(h); if (j >= 0) a.splice(j, 1); }
      const j0 = alloc[i].indexOf(h); if (j0 > 0) alloc[i].splice(j0, 1);
      if (alloc[i].length && alloc[i][0] !== h) { alloc[i].unshift(h); } else if (!alloc[i].length) alloc[i].push(h);
      poolOwner[h] = i * 64;
    }
    allocAll();
    // ancres des piles et hauteur de remplissage
    for (let i = 0; i < vals.length; i++) pileAnchors(i);
    // jetons en vrac : place décidée ici, sur les cibles des ancres. Jamais sur une autre pile ni hors de la zone
    // visible ; sans place libre, le jeton rejoint simplement sa pile (il reste dessiné et compté).
    if (cfg.strayBox) sBox = cfg.strayBox();
    for (let i = 0; i < vals.length; i++) {
      const v = vals[i], list = bank[v], pl = bankPlan[i];
      if (list.length < 3 || !pl.P) continue;
      const a0 = pl.anchors[0];
      for (const e of list) {
        if (!e.stray) continue;
        if (e.sk === -2) continue;                                          // a déjà rejoint sa pile : il y reste
        const r = e.r, kind = r[2] < .4 ? 0 : r[2] < .65 ? 1 : 2;
        const nv = PAIR[v], nvi = VI.get(nv), pairOk = kind === 2 && nvi !== undefined && bankPlan[nvi].P > 0 && alloc[nvi][0] === HOME[nv];
        // place stable : gardée tant qu'elle reste libre (une pile qui apparaît ou disparaît ailleurs ne la change pas)
        if (e.sk === 2 && pairOk) continue;
        const k = kind === 2 ? 0 : kind, rad = k === 0 ? .28 + r[3] * .18 : .215 + R * Math.cos(1.0 + r[4] * .25);
        if (e.sk === k && strayFree(a0.tgt.x + Math.cos(e.sa) * rad, a0.tgt.z + Math.sin(e.sa) * rad, a0) >= .38) continue;
        e.sk = -1;
        if (pairOk) { e.sk = 2; continue; }                                 // à cheval entre la pile et sa voisine fixe
        for (let t = 0; t < 8; t++) {                                       // angle tiré de la graine, puis on tourne autour de la pile
          const aa = r[1] * 6.283 + t * .785;
          if (strayFree(a0.tgt.x + Math.cos(aa) * rad, a0.tgt.z + Math.sin(aa) * rad, a0) >= .4) { e.sk = k; e.sa = aa; break; }
        }
        if (e.sk < 0) { e.sk = -2; pl.np++; }                               // aucune place libre : il rejoint sa pile, pour de bon
      }
      if (capOf(alloc[i]) < pl.np) { allocSubs(i); for (let k = 0; k < alloc[i].length; k++) poolOwner[alloc[i][k]] = i * 64 + k; }   // les jetons revenus dans la pile peuvent demander une sous-pile
      pileAnchors(i);
    }
    rebalance();
    for (let i = 0; i < vals.length; i++) { const pl = bankPlan[i]; if (pl.P) colH[vals[i]] = Math.min(pl.np, pl.h, pool[alloc[i][0]][2] ?? HMAX); }
  }
  // mise : piles (coupure, tranche) dans l'ordre d'arrivée, sur les emplacements fixes du jeu [x, z, hauteur max]
  const spotPlan = new Map();   // clé -> {anchors:[vi][ancres], caps:[vi][hauteurs]}
  const spotCapAt = (key, p) => { const sl = cfg.spotSlot(key, p); return Math.max(1, sl[2] || spotCapOf(key)); };
  function spotCapacity(key, ord, vi, nSl) { let c = 0; for (let p = 0; p < ord.length; p++) if (ord[p] >> 6 === vi) c += spotCapAt(key, Math.min(p, nSl - 1)); return c; }
  function planSpot(key, s) {
    let pl = spotPlan.get(key); if (!pl) { pl = { anchors: vals.map(() => []), caps: vals.map(() => []) }; spotPlan.set(key, pl); }
    let ord = spotOrder.get(key); if (!ord) { ord = []; spotOrder.set(key, ord); }
    const nSl = Math.max(1, spotSlotsOf(key));
    for (let i = 0; i < vals.length; i++) cnt[i] = 0;
    for (const col of COLS) for (const e of s[col]) cnt[VI.get(e.v)]++;
    // coupures disparues : leurs piles s'en vont ; nouvelles coupures : une pile principale (ordre d'arrivée des jetons)
    for (let i = ord.length - 1; i >= 0; i--) if (!cnt[ord[i] >> 6]) ord.splice(i, 1);
    for (const col of COLS) for (const e of s[col]) { const vi = VI.get(e.v); if (!ord.includes(vi * 64)) ord.push(vi * 64); }
    // tranches : on retire la dernière d'une coupure tant que le reste suffit, on en ajoute tant qu'il manque de la place
    for (let it = 0; it < 64; it++) {
      let changed = false;
      for (let i = ord.length - 1; i >= 0; i--) {
        const vi = ord[i] >> 6; if (!(ord[i] & 63)) continue;
        let last = -1; for (let q = ord.length - 1; q >= 0; q--) if (ord[q] >> 6 === vi) { last = q; break; }
        if (last !== i) continue;
        const c = ord.splice(i, 1)[0];
        if (spotCapacity(key, ord, vi, nSl) >= cnt[vi]) { changed = true; break; }
        ord.splice(i, 0, c);
      }
      if (!changed && ord.length < nSl) for (let i = 0; i < vals.length; i++) {
        if (!cnt[i] || spotCapacity(key, ord, i, nSl) >= cnt[i]) continue;
        let k = 0; for (const c of ord) if (c >> 6 === i) k++;
        ord.push(i * 64 + k); changed = true; break;
      }
      if (!changed) break;
    }
    // numérotation des tranches dans l'ordre, sans trou
    for (let i = 0; i < vals.length; i++) { pl.anchors[i].length = 0; pl.caps[i].length = 0; }
    for (let p = 0; p < ord.length; p++) {
      const vi = ord[p] >> 6, k = pl.anchors[vi].length, q = Math.min(p, nSl - 1), sl = cfg.spotSlot(key, q);
      ord[p] = vi * 64 + k;
      pl.anchors[vi].push(anchor('spot:' + key.id + ':' + p, sl[0], sl[1])); pl.caps[vi].push(spotCapAt(key, q));
    }
  }
  function layoutTargets() {
    for (const a of anchorList) a.used = false;
    planBank();
    for (const [key, s] of spots) planSpot(key, s);
    for (const k of spotPlan.keys()) if (!spots.has(k)) spotPlan.delete(k);
    for (const [n, a] of anchors) if (!a.used) { anchors.delete(n); anchorList.splice(anchorList.indexOf(a), 1); }
  }
  // un jeton en vrac ne se pose jamais sur une autre pile, ni vers les cartes, la mise ou le bord avant
  let sBox = [-9, -.62, .8, 1.78];
  function strayFree(x, z, own) {
    const b = sBox; if (x < b[0] || x > b[1] || z < b[2] || z > b[3]) return 0;
    let nj = -1, nd = 1e9; for (let j = 0; j < pool.length; j++) { const dd = (pool[j][0] - x) ** 2 + (pool[j][1] - z) ** 2; if (dd < nd) { nd = dd; nj = j; } }
    if (nj >= 0 && pool[nj][2] === 0) return 0;                            // zone masquée à l'écran (cartes, bots) : pas de jeton en vrac
    let m = 9;
    for (let i = 0; i < vals.length; i++) { const pl = bankPlan[i]; for (let k = 0; k < pl.anchors.length; k++) { const a = pl.anchors[k]; if (a === own) continue; m = Math.min(m, Math.hypot(a.tgt.x - x, a.tgt.z - z)); } }
    return m;
  }
  function layoutPositions() {
    overN = 0;
    // banque
    for (let i = 0; i < vals.length; i++) {
      const v = vals[i], list = bank[v], pl = bankPlan[i];
      if (!list.length || !pl.P) continue;
      const useStray = list.length >= 3;
      let k = 0, L = 0, top = null, hidden = 0;
      const P = pl.P, A = alloc[i];
      let capK = Math.min(pl.h, pool[A[0]][2] ?? HMAX);
      for (const e of list) {
        const r = e.r;
        if (e.stray && useStray && e.sk >= 0) continue;                     // jeton en vrac (placé plus bas)
        if (e.ii < 0) { hidden++; if (top) { e.rest.copy(top.rest); e.restQ.copy(top.restQ); } continue; }   // plafond d'instances : non dessiné
        if (L >= capK && k < P - 1) { k++; L = 0; capK = Math.min(pl.h, pool[A[k]][2] ?? HMAX); }
        const a = pl.anchors[k], px = a.cur.x, pz = a.cur.z;
        if (L >= capK) {                                                    // place épuisée : confondu avec le jeton du dessus
          if (top) { e.rest.copy(top.rest); e.restQ.copy(top.restQ); } else { e.rest.set(px, Y0, pz).applyMatrix4(bankM); e.restQ.copy(bankQ); }
          e.lx = px; e.lz = pz; hidden++; continue; }
        top = e;
        const seed = v * 7 + k * 13;
        const lx = (hash(seed, 5) - .5) * .018, lz = (hash(seed, 6) - .5) * .018;
        let ox = (r[1] - .5) * .05, oz = (r[2] - .5) * .05, tilt = r[3] * .06, ang = r[4] * 6.283;
        if (r[5] < .2 && L > 0) { ox += (r[6] - .5) * .15; oz += (r[7] - .5) * .15; tilt += .1; }   // posé de travers
        tv.set(px + lx * L + ox, Y0 + L * H + Math.sin(tilt) * R * .5, pz + lz * L + oz);
        if (lx || lz) { tilt += Math.min(.12, Math.hypot(lx, lz) / H * .8); ang = Math.atan2(-lx, lz); }
        e.lx = px; e.lz = pz; L++;
        tv.applyMatrix4(bankM); e.rest.copy(tv);
        setRestQ(e, tilt, ang, r[8] * 6.283, bankQ);
      }
      if (hidden) { if (top) pushOver(top.rest.x, top.rest.y + .16, top.rest.z, list.length, v, 'bank'); else { const a = pl.anchors[0]; tv.set(a.cur.x, Y0 + .16, a.cur.z).applyMatrix4(bankM); pushOver(tv.x, tv.y, tv.z, list.length, v, 'bank'); } }
      // jetons en vrac autour de la pile principale : de travers, appuyés, entre deux piles (toujours à une place libre)
      if (useStray) {
        const a0 = pl.anchors[0], p0x = a0.cur.x, p0z = a0.cur.z;
        for (const e of list) {
          if (!e.stray || e.sk < 0) continue;
          const r = e.r;
          let x, y, z, tilt, tAng;
          if (e.sk === 2) {                                                 // à cheval entre la pile et sa voisine fixe
            const ns = bankPlan[VI.get(PAIR[v])].anchors[0].cur;
            x = (p0x + ns.x) / 2 + (r[3] - .5) * .05; z = (p0z + ns.z) / 2 + (r[4] - .5) * .1; y = Y0 + H * (1.2 + r[5]); tilt = .14 + r[6] * .1; tAng = r[7] * 6.283;
          } else if (e.sk === 0) {                                          // à plat, de travers, près de la pile
            const rad = .28 + r[3] * .18;
            x = p0x + Math.cos(e.sa) * rad; z = p0z + Math.sin(e.sa) * rad; tilt = .05 + r[4] * .13; y = Y0 + Math.sin(tilt) * R; tAng = r[5] * 6.283;
          } else {                                                          // appuyé contre la pile
            const th = 1.0 + r[4] * .25;
            x = p0x + Math.cos(e.sa) * (.215 + R * Math.cos(th)); z = p0z + Math.sin(e.sa) * (.215 + R * Math.cos(th));
            tilt = th; y = R * Math.sin(th) + .013 * Math.cos(th); tAng = e.sa + Math.PI / 2;
          }
          e.lx = 1e3; e.lz = 1e3;
          tv.set(x, y, z).applyMatrix4(bankM); e.rest.copy(tv);
          setRestQ(e, tilt, tAng, r[8] * 6.283, bankQ);
        }
      }
    }
    // emplacements de mise : piles nettes et lisibles, chaque emplacement a sa hauteur max
    for (const [key, s] of spots) {
      const pl = spotPlan.get(key); if (!pl) continue;
      for (let i = 0; i < vals.length; i++) { cnt[i] = 0; pileCnt[i] = 0; tot[i] = 0; kk[i] = 0; }
      for (const col of COLS) for (const e of s[col]) {
        const vi = VI.get(e.v), as = pl.anchors[vi], cs = pl.caps[vi]; if (!as.length) continue;
        tot[vi]++;
        if (e.ii < 0) { pileCnt[vi]++; e.rest.set(as[0].cur.x, Y0, as[0].cur.z); continue; }        // plafond d'instances : non dessiné
        let k = kk[vi], L = cnt[vi];
        if (L >= cs[k] && k < as.length - 1) { k = ++kk[vi]; L = cnt[vi] = 0; }
        cnt[vi]++;
        if (L >= cs[k]) { L = cs[k] - 1; pileCnt[vi]++; }                    // place épuisée : confondu avec le sommet
        const a = as[k], r = e.r, topL = L === cs[k] - 1, j = L && !topL;
        e.rest.set(a.cur.x + (j ? (r[1] - .5) * .012 : 0), Y0 + L * H, a.cur.z + (j ? (r[2] - .5) * .012 : 0));
        tq2.setFromAxisAngle(UP, (topL ? hash(e.v * 3 + k, 4) : r[8]) * 6.283); e.restQ.copy(tq2);
      }
      for (let i = 0; i < vals.length; i++) if (pileCnt[i]) {
        const as = pl.anchors[i], a = as[kk[i]], hh = Math.max(1, Math.min(cnt[i], pl.caps[i][kk[i]]));
        pushOver(a.cur.x, Y0 + (hh - 1) * H + .16, a.cur.z, tot[i], vals[i], key.id);
      }
    }
    // plateau de Luigi
    for (const e of all) if (e.owner === OWN_TRAY) { trayTop(e.v, e.rest); e.restQ.copy(IDQ); }
    for (const e of all) if (e.owner === OWN_PT && e.dst) { e.rest.copy(e.dst); e.restQ.copy(IDQ); }   // siège d'un bot
  }
  function wakeMoved() {
    for (const e of all) if (e.st === ST_SLEEP && (e.p.distanceToSquared(e.rest) > 1e-9 || e.q.angleTo(e.restQ) > 1e-4)) { e.st = ST_SPRING; wake(e); }
  }

  /* ---- envois ---- */
  let clockNow = performance.now();
  const dur = (d) => (level === 1 ? .62 : 1) * Math.min(.78, .4 + d * .1) * 1000 * (cfg.speed ? cfg.speed() : 1);
  function group(n) { let res; const pr = new Promise(r => res = r); const g = { left: n, res }; if (!n) res(); return { g, pr }; }
  function reown(e, owner, key, col) {
    detach(e); e.owner = owner; e.key = key; e.col = col;
    if (owner === OWN_BANK) bank[e.v].push(e);
    else if (owner === OWN_SPOT) { let s = spots.get(key); if (!s) { s = { bet: [], dbl: [], pay: [], ins: [] }; spots.set(key, s); } s[col].push(e); }
    dirty = true;
  }
  // lance (ou relance) le vol d'une entité depuis sa position actuelle
  function depart(e, delay, g) {
    if (e.grp && e.grp !== g) { const og = e.grp; if (--og.left === 0) og.res(); }
    e.grp = g;
    if (e.st === ST_PENDING) { e.t0 = Math.max(e.t0, clockNow + delay); wake(e); return; }
    if (e.st === ST_PHYS || e.st === ST_PHYS_REST) e.vel.set(0, 0, 0);
    e.st = ST_WAIT; e.t0 = clockNow + delay; e.f0.copy(e.p); wake(e);
  }
  function send(ents, owner, key, col, opt = {}) {
    if (cfg.wake) cfg.wake();
    const stagger = level === 2 ? (opt.stagger ?? 30) : level === 1 ? 12 : 0, delay = opt.delay || 0;
    const { g, pr } = group(ents.length);
    ents.forEach((e, i) => {
      if ((owner === OWN_TRAY || owner === OWN_PT) && e.st === ST_PENDING) { e.grp = g; kill(e); return; }   // jamais apparu : rendu directement
      reown(e, owner, key, col); depart(e, delay + i * stagger, g);
    });
    return pr;
  }
  function spawn(list, owner, key, col, opt = {}) {
    if (cfg.wake) cfg.wake();
    const stagger = level === 2 ? (opt.stagger ?? 30) : level === 1 ? 12 : 0, delay = opt.delay || 0;
    const { g, pr } = group(list.length); const ents = [];
    list.forEach((v, i) => {
      const e = mk(v); if (opt.from) { e.org = opt.from.clone(); e.p.copy(e.org); } else trayTop(v, e.p); e.q.identity(); writeMatrix(e, true);   // opt.from : apparition au siège d'un bot
      reown(e, owner, key, col); e.st = ST_PENDING; e.t0 = clockNow + delay + i * stagger; e.grp = g; wake(e); ents.push(e);
    });
    return { ents, done: pr };
  }

  const landAt = new Map();
  function launch(e, now) {
    e.f0.copy(e.p); e.q0.copy(e.q);
    const d = Math.hypot(e.rest.x - e.p.x, e.rest.z - e.p.z);
    e.T = dur(d); e.t0 = now;
    if (e.owner !== OWN_TRAY && e.owner !== OWN_PT) {
      // ordre d'empilement : un jeton ne se glisse jamais SOUS un jeton déjà posé (ou qui se posera avant lui) ;
      // dans ce cas il prend la place du dessus et la pile se tasse d'un cran.
      const list = e.owner === OWN_BANK ? bank[e.v] : spots.get(e.key)[e.col], idx = list.indexOf(e), myLand = now + e.T;
      let conflict = false;
      for (let j = idx + 1; j < list.length; j++) { const o = list[j]; if (o.v !== e.v) continue;
        if (o.st === ST_SPRING || o.st === ST_SLEEP || o.st === ST_PHYS || o.st === ST_PHYS_REST || (o.st === ST_FLY && o.t0 + o.T < myLand + 28)) { conflict = true; break; } }
      if (conflict) { list.splice(idx, 1); list.push(e); dirty = true; }
      // et il ne se pose pas avant un jeton qui va dessous et vole encore
      const k = e.owner === OWN_BANK ? e.v : e.key.id + e.v, prev = landAt.get(k) || 0;
      if (now + e.T < prev + 28) e.T = prev + 28 - now;
      landAt.set(k, now + e.T);
    }
    e.lift = .14 + d * .09 + Math.max(0, e.rest.y - e.p.y) * .5;
    e.spinY = (e.r[9] - .5) * (level === 2 ? 5 : 2);
    e.fv.copy(e.vel); e.st = ST_FLY;
  }
  function land(e) {
    e.p.copy(e.rest); e.q.copy(e.restQ);
    if (e.owner === OWN_TRAY || e.owner === OWN_PT) { e.st = ST_DIE; writeMatrix(e, false); if (cfg.onLand) cfg.onLand(e, 'tray'); return; }   // posé au plateau, fondu dans la pile à l'image suivante
    e.vel.set(0, level === 2 ? -4 * e.lift / (e.T / 1000) * .11 : 0, 0);
    e.st = ST_SPRING;
    if (level === 2) impulse(e);
    if (e.grp) { const g = e.grp; e.grp = null; if (--g.left === 0) g.res(); }
    if (cfg.onLand) cfg.onLand(e, e.owner === OWN_BANK ? 'bank' : 'spot');
  }
  // la pile encaisse (tassement) et les voisines s'écartent un peu
  function impulse(e) {
    if (e.owner === OWN_BANK) {
      for (const o of bank[e.v]) if (o !== e && (o.st === ST_SLEEP || o.st === ST_SPRING) && Math.abs(o.lx - e.lx) + Math.abs(o.lz - e.lz) < .01) {
        o.vel.y -= .09 * Math.max(.2, o.rest.y / Math.max(e.rest.y, .05)); o.vel.x += (o.r[3] - .5) * .05; o.vel.z += (o.r[4] - .5) * .05;
        o.st = ST_SPRING; wake(o);
      }
      // voisines : les autres piles à moins de 62 cm s'écartent un peu (glissement, réalignement)
      for (const o of all) {
        if (o.owner !== OWN_BANK || (o.st !== ST_SLEEP && o.st !== ST_SPRING) || o.lx > 100) continue;
        const dx = o.lx - e.lx, dz = o.lz - e.lz; if (Math.abs(dx) + Math.abs(dz) < .01) continue;
        const d = Math.hypot(dx, dz); if (d > .62) continue;
        const f = .045 / d; o.vel.x += dx * f * (.5 + o.r[5]); o.vel.z += dz * f * (.5 + o.r[5]); o.st = ST_SPRING; wake(o);
      }
    } else if (e.owner === OWN_SPOT) {
      const l = spots.get(e.key)[e.col];
      for (const o of l) if (o !== e && (o.st === ST_SLEEP || o.st === ST_SPRING)) { o.vel.y -= .05; o.st = ST_SPRING; wake(o); }
    }
  }

  /* ---- boucle ---- */
  let lastT = performance.now(), slowAcc = 0, slowN = 0, slowFired = false, slowStrikes = 0;
  const tr = { on: false, rec: [] };
  function update(now) {
    clockNow = now;
    const dt = Math.min(.05, Math.max(0, (now - lastT) / 1000)); lastT = now;
    if (dirty) layoutTargets();
    stepAnchors(dt);
    if (dirty || anchorsMoving) { layoutPositions(); wakeMoved(); dirty = false; }
    let flying = 0;
    for (let i = awake.length - 1; i >= 0; i--) {
      const e = awake[i];
      if (e.dead) { awake[i] = awake[awake.length - 1]; awake.pop(); continue; }
      if (e.st === ST_DIE) { kill(e); awake[i] = awake[awake.length - 1]; awake.pop(); continue; }
      if (e.st === ST_PENDING) {
        if (now < e.t0) { flying++; continue; }
        if (e.org) e.p.copy(e.org); else trayTop(e.v, e.p); e.q.identity(); e.vel.set(0, 0, 0);
        if (level === 0) { land(e); if (!e.dead) writeMatrix(e, false); continue; }
        launch(e, now);
      }
      if (e.st === ST_WAIT) {
        if (now < e.t0 && level) { stepSpring(e, dt, e.f0); writeMatrix(e, false); flying++; continue; }
        if (level === 0) { land(e); if (!e.dead) writeMatrix(e, false); continue; }
        launch(e, now);
      }
      if (e.st === ST_FLY) {
        flying++;
        const u = Math.min(1, (now - e.t0) / e.T), s = u * u * (3 - 2 * u), Tsec = e.T / 1000;
        const h = u * (1 - u) * (1 - u) * Tsec;                      // continuité de vitesse au départ
        tv.copy(e.p);
        e.p.set(e.f0.x + (e.rest.x - e.f0.x) * s + e.fv.x * h,
                e.f0.y + (e.rest.y - e.f0.y) * u + e.fv.y * h + e.lift * 4 * u * (1 - u),
                e.f0.z + (e.rest.z - e.f0.z) * s + e.fv.z * h);
        // rotation en vol : bascule vers la destination, toupie qui se termine alignée
        e.q.slerpQuaternions(e.q0, e.restQ, s);
        tq3.setFromAxisAngle(UP, e.spinY * Math.sin(Math.PI * s)); e.q.premultiply(tq3);
        AX.set(e.rest.z - e.f0.z, 0, e.f0.x - e.rest.x); const l = AX.length();
        if (l > 1e-4) { AX.multiplyScalar(1 / l); tq3.setFromAxisAngle(AX, Math.sin(Math.PI * u) * (level === 2 ? .55 : .25)); e.q.premultiply(tq3); }
        if (dt > 0) e.vel.subVectors(e.p, tv).multiplyScalar(1 / dt);
        if (u >= 1) land(e);
        if (!e.dead) writeMatrix(e, false);
        continue;
      }
      if (e.st === ST_PHYS) {
        flying++; stepPhys(e, dt);
        if (e.st === ST_PHYS_REST) { e.aw = false; awake[i] = awake[awake.length - 1]; awake.pop(); }
        writeMatrix(e, false); continue;
      }
      if (e.st === ST_SPRING) {
        stepSpring(e, dt, e.rest);
        if (e.p.distanceToSquared(e.rest) < 4e-8 && e.vel.lengthSq() < 4e-6 && e.q.angleTo(e.restQ) < 2e-3) {
          e.p.copy(e.rest); e.q.copy(e.restQ); e.vel.set(0, 0, 0); e.st = ST_SLEEP;
          writeMatrix(e, false); e.aw = false; awake[i] = awake[awake.length - 1]; awake.pop(); continue;
        }
        writeMatrix(e, false); continue;
      }
      e.aw = false; awake[i] = awake[awake.length - 1]; awake.pop();
    }
    if (tidyAt && now >= tidyAt) { tidyAt = 0; tidy(); }   // retour au rangé, quelques secondes après le dernier geste
    for (const v of vals) { const m = M[v]; if (m.dirty) { m.im.instanceMatrix.needsUpdate = true; m.dirty = false; } }
    // mode dégradé : moyenne des images pendant les vols
    if (flying && dt > 0) {
      slowAcc += dt; slowN++;
      if (slowN >= 45) { const fps = slowN / slowAcc; slowAcc = 0; slowN = 0; if (fps < 45) slowStrikes++; else slowStrikes = 0; if (slowStrikes >= 2 && !slowFired && level === 2) { slowFired = true; if (cfg.onSlow) cfg.onSlow(fps); } }
    }
    if (tr.on) for (const e of all) if (e.st !== ST_SLEEP || e.aw) tr.rec.push([Math.round(now * 10) / 10, e.id, e.v, +e.p.x.toFixed(4), +e.p.y.toFixed(4), +e.p.z.toFixed(4), e.st, e.owner, e.owner === OWN_SPOT ? e.col : '']);
    return flying > 0 || awake.length > 0 || anchorsMoving;
  }
  /* ---- jetons qu'on peut taper : physique légère maison, purement visuelle (l'inventaire ne bouge pas) ---- */
  const G = 7.5, TIDY_MS = 4500, NY = new V();
  let tidyAt = 0, tidyTimer = 0, tapOn = true;
  function physMoving() { for (let i = 0; i < awake.length; i++) if (awake[i].st === ST_PHYS) return true; return false; }
  function scheduleTidy() {
    tidyAt = performance.now() + TIDY_MS; clearTimeout(tidyTimer);
    tidyTimer = setTimeout(() => { if (cfg.wake) cfg.wake(); }, TIDY_MS + 30);
  }
  function tidy() {   // retour en douceur à la position de repos rangée
    for (const e of all) if (e.st === ST_PHYS || e.st === ST_PHYS_REST) { e.st = ST_SPRING; e.vel.multiplyScalar(.2); wake(e); }
  }
  function toPhys(e) { if (e.st !== ST_PHYS) { e.st = ST_PHYS; e.calm = 0; } wake(e); scheduleTidy(); }
  function stepPhys(e, dt) {
    let left = dt, support = false, hit = 0;
    while (left > 1e-6) {
      const h = Math.min(left, 1 / 120); left -= h;
      e.vel.y -= G * h;
      e.p.x += e.vel.x * h; e.p.y += e.vel.y * h; e.p.z += e.vel.z * h;
      // rotation : intégration de la vitesse angulaire
      tq.set(e.w.x * h * .5, e.w.y * h * .5, e.w.z * h * .5, 0).multiply(e.q);
      e.q.x += tq.x; e.q.y += tq.y; e.q.z += tq.z; e.q.w += tq.w; e.q.normalize();
      // tapis : point le plus bas du disque incliné
      NY.set(0, 1, 0).applyQuaternion(e.q);
      const ny = Math.abs(NY.y), low = R * Math.sqrt(Math.max(0, 1 - ny * ny)) + H * .5 * ny;
      if (e.p.y - low < 0) {
        e.p.y = low; if (e.vel.y < 0) { hit = Math.max(hit, -e.vel.y); e.vel.y *= -.28; }
        e.vel.x *= Math.exp(-3.2 * h); e.vel.z *= Math.exp(-3.2 * h);
        // le disque retombe à plat (face la plus proche), la toupie s'amortit
        AX.set(-NY.z, 0, NY.x); if (NY.y < 0) AX.negate();   // axe = normale × verticale : la face se remet à plat
        e.w.addScaledVector(AX, 26 * h); e.w.multiplyScalar(Math.exp(-4 * h));
        support = true;
      }
      // autres jetons immobiles (piles, mises, jetons déjà tombés) : cylindres simples
      for (let k = 0; k < all.length; k++) {
        const o = all[k]; if (o === e || o.ii < 0 || o.st === ST_PENDING || o.st === ST_FLY) continue;
        const dx = e.p.x - o.p.x, dz = e.p.z - o.p.z, dy = e.p.y - o.p.y;
        if (Math.abs(dy) >= H || Math.abs(dx) >= 2 * R || Math.abs(dz) >= 2 * R) continue;
        const dh = Math.hypot(dx, dz); if (dh >= 2 * R * .96) continue;
        const penV = H - Math.abs(dy), penH = 2 * R * .96 - dh;
        if (penV < penH * .6 && dy > 0) {                       // posé dessus
          e.p.y += penV; if (e.vel.y < 0) { hit = Math.max(hit, -e.vel.y); e.vel.y *= -.25; }
          e.vel.x *= Math.exp(-2.5 * h); e.vel.z *= Math.exp(-2.5 * h); support = true;
        } else {                                                 // poussé sur le côté
          const nx = dh > 1e-5 ? dx / dh : 1, nz = dh > 1e-5 ? dz / dh : 0;
          e.p.x += nx * penH; e.p.z += nz * penH;
          const vn = e.vel.x * nx + e.vel.z * nz; if (vn < 0) { e.vel.x -= 1.4 * vn * nx; e.vel.z -= 1.4 * vn * nz; hit = Math.max(hit, -vn * .6); }
          if (o.st === ST_PHYS) { o.vel.x -= nx * .15 * Math.max(0, -vn); o.vel.z -= nz * .15 * Math.max(0, -vn); }
        }
      }
      // bords de la table
      if (e.p.x < -2.7) { e.p.x = -2.7; e.vel.x = Math.abs(e.vel.x) * .4; } if (e.p.x > 2.7) { e.p.x = 2.7; e.vel.x = -Math.abs(e.vel.x) * .4; }
      if (e.p.z > 2.3) { e.p.z = 2.3; e.vel.z = -Math.abs(e.vel.z) * .4; } if (e.p.z < -1.5) { e.p.z = -1.5; e.vel.z = Math.abs(e.vel.z) * .4; }
    }
    if (hit > .5 && cfg.onLand) cfg.onLand(e, 'phys');
    if (support && e.vel.lengthSq() < .0016 && e.w.lengthSq() < .09) { e.calm += dt; if (e.calm > .35) { e.vel.set(0, 0, 0); e.w.set(0, 0, 0); e.st = ST_PHYS_REST; } }
    else e.calm = 0;
  }
  const rc = new THREE.Raycaster(), meshList = vals.map(v => M[v].im);
  function hitChip(ray) {
    rc.ray.copy(ray);
    for (const m of meshList) m.computeBoundingSphere();
    const hits = rc.intersectObjects(meshList, false);
    for (const h of hits) {
      const v = vals[meshList.indexOf(h.object)], e = M[v].slots[h.instanceId];
      if (e && e.owner === OWN_BANK && (e.st === ST_SLEEP || e.st === ST_SPRING || e.st === ST_PHYS || e.st === ST_PHYS_REST)) return e;
    }
    return null;
  }
  // tape : le jeton touché et ceux posés au-dessus basculent et tombent
  function poke(ray) {
    if (!tapOn || level === 0) return false;
    const e = hitChip(ray); if (!e) return false;
    tv2.set(ray.direction.x, 0, ray.direction.z); if (tv2.lengthSq() < 1e-6) tv2.set(0, 0, -1); tv2.normalize();
    const group = [];
    if (e.st === ST_PHYS || e.st === ST_PHYS_REST || e.stray) group.push(e);
    else for (const o of bank[e.v]) if (!o.stray && (o.st === ST_SLEEP || o.st === ST_SPRING) && Math.abs(o.lx - e.lx) + Math.abs(o.lz - e.lz) < .01 && o.p.y >= e.p.y - 1e-3) group.push(o);
    for (const o of group) {
      const up = Math.max(0, o.p.y - e.p.y) / H, r = o.r;
      o.vel.set(tv2.x * (.7 + up * .22) + (r[3] - .5) * .9, .5 + r[4] * .7 + up * .05, tv2.z * (.7 + up * .22) + (r[5] - .5) * .9);
      o.w.set((r[6] - .5) * 14, (r[7] - .5) * 10, (r[8] - .5) * 14);
      toPhys(o);
    }
    if (cfg.onLand) cfg.onLand(e, 'phys');
    return true;
  }
  // glisser : pousse les jetons rencontrés dans le sens du geste
  function push(ray, vx, vz) {
    if (!tapOn || level === 0) return false;
    const e = hitChip(ray); if (!e) return false;
    const sp = Math.min(4, Math.hypot(vx, vz)); if (sp < .05) return false;
    const k = sp / Math.max(1e-4, Math.hypot(vx, vz));
    const group = (e.st === ST_PHYS || e.st === ST_PHYS_REST || e.stray) ? [e]
      : bank[e.v].filter(o => !o.stray && (o.st === ST_SLEEP || o.st === ST_SPRING) && Math.abs(o.lx - e.lx) + Math.abs(o.lz - e.lz) < .01 && o.p.y >= e.p.y - 1e-3);
    for (const o of group) { o.vel.set(vx * k * (.8 + o.r[3] * .4), .15 + o.r[4] * .3, vz * k * (.8 + o.r[5] * .4)); o.w.set((o.r[6] - .5) * 8, (o.r[7] - .5) * 6, (o.r[8] - .5) * 8); toPhys(o); }
    return true;
  }

  const K = 190, C = 2 * Math.sqrt(K) * .52;
  function stepSpring(e, dt, target) {
    let left = dt;
    while (left > 1e-6) {
      const h = Math.min(left, 1 / 120); left -= h;
      e.vel.x += (K * (target.x - e.p.x) - C * e.vel.x) * h;
      e.vel.y += (K * (target.y - e.p.y) - C * e.vel.y) * h;
      e.vel.z += (K * (target.z - e.p.z) - C * e.vel.z) * h;
      e.p.x += e.vel.x * h; e.p.y += e.vel.y * h; e.p.z += e.vel.z * h;
      if (e.p.y < target.y - .004 && e.vel.y < 0) { e.p.y = target.y - .004; e.vel.y *= -.32; }   // rebond
    }
    e.q.slerp(e.restQ, 1 - Math.exp(-13 * dt));
  }

  /* ---- API ---- */
  function clearAll() { for (const e of all.slice()) kill(e); for (const v of vals) bank[v].length = 0; spots.clear(); spotOrder.clear(); spotPlan.clear(); for (const a of alloc) a.length = 0; poolOwner.fill(-1); awake.length = 0; anchors.clear(); anchorList.length = 0; dirty = true; }
  return {
    get level() { return level; }, set level(l) { level = l; },
    // place instantanément un inventaire en banque (chargement, nouvelle session)
    setBank(inv) {
      for (const e of all.slice()) if (e.owner === OWN_BANK) kill(e);
      for (const v of vals) { let ns = 0; for (let i = 0; i < (inv[v] || 0); i++) { const e = mk(v); e.stray = ns < 3 && e.r[0] < .17; if (e.stray) ns++; reown(e, OWN_BANK, null, null); e.st = ST_SLEEP; } }   // 3 jetons en vrac au plus par coupure
      layoutTargets(); for (const a of anchorList) a.cur.copy(a.tgt); layoutPositions(); dirty = false;
      for (const e of all) if (e.owner === OWN_BANK) { e.p.copy(e.rest); e.q.copy(e.restQ); e.vel.set(0, 0, 0); writeMatrix(e, false); }
      for (const v of vals) M[v].im.instanceMatrix.needsUpdate = true;
    },
    clearAll,
    // retire de la banque le jeton du dessus de la pile de valeur v (jamais un jeton en vrac s'il en reste empilé)
    bankTake(v, excl) {
      const l = bank[v]; if (!l.length) return null;
      for (let i = l.length - 1; i >= 0; i--) if ((!l[i].stray || l.length < 3) && !(excl && excl.includes(l[i]))) return l[i];
      for (let i = l.length - 1; i >= 0; i--) if (!(excl && excl.includes(l[i]))) return l[i];
      return null;
    },
    toBank(ents, opt) { return send(ents, OWN_BANK, null, null, opt); },
    toSpot(ents, key, col, opt) { return send(ents, OWN_SPOT, key, col, opt); },
    toTray(ents, opt) { return send(ents, OWN_TRAY, null, null, opt); },
    // table à 3 : les jetons d'un bot retournent à son siège (point x, y, z) et y disparaissent (sa banque n'a pas de piles physiques)
    toPoint(ents, pt, opt) { for (const e of ents) e.dst = (e.dst || new V()).copy(pt); return send(ents, OWN_PT, null, null, opt); },
    fromTray(list, dest, key, col, opt) { return spawn(list, dest === 'bank' ? OWN_BANK : OWN_SPOT, key, col, opt); },
    spot(key, col) { const s = spots.get(key); if (!s) return []; return col ? s[col].slice() : s.bet.concat(s.dbl, s.pay); },
    spotVals(key, col) { return this.spot(key, col).map(e => e.v); },
    rekey(from, to) { const s = spots.get(from); if (!s) return; spots.delete(from); spots.set(to, s); for (const c in s) for (const e of s[c]) e.key = to;
      const pre = 'spot:' + from.id + ':';
      for (const [n, a] of [...anchors]) if (n.startsWith(pre)) { anchors.delete(n); anchors.set('spot:' + to.id + ':' + n.slice(pre.length), a); }
      const o = spotOrder.get(from); if (o) { spotOrder.delete(from); spotOrder.set(to, o); }
      const pl = spotPlan.get(from); if (pl) { spotPlan.delete(from); spotPlan.set(to, pl); } dirty = true; },
    get overflow() { return over; }, get overflowN() { return overN; },
    // instrumentation (tests) : emplacements des piles (banque et mises)
    piles() { const o = [];
      for (let i = 0; i < vals.length; i++) bankPlan[i].anchors.forEach((a, k) => o.push({ zone: 'bank', v: vals[i], k, x: a.tgt.x, z: a.tgt.z, pos: alloc[i][k] }));
      for (const [key, pl] of spotPlan) pl.anchors.forEach((as, i) => as.forEach((a, k) => o.push({ zone: key.id, v: vals[i], k, x: a.tgt.x, z: a.tgt.z, cap: pl.caps[i][k] })));
      return o; },
    relayout() { dirty = true; },
    poke, push, tidy() { tidyAt = 0; tidy(); }, get tap() { return tapOn; }, set tap(b) { tapOn = b; if (!b) tidy(); },
    bankCounts() { const o = {}; for (const v of vals) o[v] = bank[v].length; return o; },
    busy() { return awake.length > 0; },
    update,
    prewarm(renderer, camera) {
      for (const v of vals) { const m = M[v]; const c = m.im.count; m.im.count = Math.max(1, c); }
      renderer.compile(scene, camera);
      for (const v of vals) { const m = mat(v); for (const x of (Array.isArray(m) ? m : [m])) if (x.map) renderer.initTexture(x.map); }
      for (const v of vals) M[v].im.count = M[v].slots.filter(Boolean).length;
    },
    // instrumentation (tests) : trace image par image des jetons qui bougent
    trace(on) { if (on) { tr.rec = []; tr.on = true; } else tr.on = false; return tr.rec; },
    snapshot() { return all.map(e => ({ id: e.id, v: e.v, st: e.st, owner: e.owner, col: e.col, stray: e.stray, drawn: e.ii >= 0, key: e.key ? e.key.id : null, x: e.p.x, y: e.p.y, z: e.p.z, rx: e.rest.x, ry: e.rest.y, rz: e.rest.z })); },
    meshes: M
  };
}
