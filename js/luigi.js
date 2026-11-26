// Croupier « Luigi » (fan-made, style jouet stylisé).
// Contrat : buildLuigi({THREE, std, mkCanvas, tex}) -> {root, chest, head, eyes, mouth, arms, mouthY}
// Repère local : y vers le haut, regard vers +z. root n'est ni positionné ni ajouté à la scène.
export function buildLuigi({ THREE, std, mkCanvas, tex }) {
  const V2 = (x, y) => new THREE.Vector2(x, y);
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const Z = V3(0, 0, 1), Y = V3(0, 1, 0);

  const root = new THREE.Group();
  root.name = 'luigi';

  const add = (p, geo, mat, pos, sc, rot) => {
    const m = new THREE.Mesh(geo, mat);
    if (pos) m.position.set(...pos);
    if (sc) m.scale.set(...sc);
    if (rot) m.rotation.set(...rot);
    m.castShadow = true;
    p.add(m);
    return m;
  };

  /* ---------- textures ---------- */
  function noiseCanvas(base, amp, size = 128, weave = 0) {
    const [c, x] = mkCanvas(size, size);
    x.fillStyle = base; x.fillRect(0, 0, size, size);
    const img = x.getImageData(0, 0, size, size), d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const px = (i / 4) % size, py = Math.floor(i / 4 / size);
      let n = (Math.random() - .5) * amp;
      if (weave) n += ((px + py) % 2 ? weave : -weave) + ((px % 4 === 0) ? -weave : 0);
      d[i] += n; d[i + 1] += n; d[i + 2] += n;
    }
    x.putImageData(img, 0, 0);
    return [c, x];
  }
  function fabricTex(base, rep) {
    const t = tex(noiseCanvas(base, 10, 128, 2)[0]);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep);
    return t;
  }
  function bibTex() {
    const S = 256, [c, x] = noiseCanvas('#2c4cc4', 14, S, 4);
    const stitch = (pts, col = 'rgba(150,180,255,.75)') => {
      x.save(); x.strokeStyle = col; x.lineWidth = 3; x.setLineDash([9, 7]);
      x.beginPath(); pts.forEach(([a, b], i) => i ? x.lineTo(a, b) : x.moveTo(a, b)); x.stroke(); x.restore();
    };
    // ourlet haut + côtés de la bavette
    stitch([[14, S], [14, 14], [S - 14, 14], [S - 14, S]]);
    // poche
    x.fillStyle = 'rgba(10,20,70,.28)'; x.fillRect(66, 70, 124, 6);
    x.fillStyle = 'rgba(255,255,255,.05)'; x.fillRect(66, 76, 124, 92);
    x.strokeStyle = 'rgba(10,20,70,.5)'; x.lineWidth = 2; x.strokeRect(66, 70, 124, 98);
    stitch([[74, 80], [74, 160], [182, 160], [182, 80]]);
    stitch([[66, 86], [190, 86]], 'rgba(150,180,255,.55)');
    return tex(c);
  }
  function emblemTex() {
    const [c, x] = mkCanvas(256, 256);
    x.fillStyle = '#ffffff'; x.beginPath(); x.arc(128, 128, 126, 0, Math.PI * 2); x.fill();
    x.strokeStyle = '#d8dcd6'; x.lineWidth = 8; x.beginPath(); x.arc(128, 128, 120, 0, Math.PI * 2); x.stroke();
    // L dessiné (pas de dépendance à une police)
    x.fillStyle = '#18a23c';
    x.beginPath();
    x.moveTo(84, 50); x.lineTo(124, 50); x.lineTo(124, 168); x.lineTo(184, 168); x.lineTo(184, 206); x.lineTo(84, 206);
    x.closePath(); x.fill();
    return tex(c);
  }
  function blushTex() {
    const [c, x] = mkCanvas(64, 64);
    const g = x.createRadialGradient(32, 32, 2, 32, 32, 31);
    g.addColorStop(0, 'rgba(255,120,120,.55)'); g.addColorStop(1, 'rgba(255,120,120,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    return tex(c);
  }

  /* ---------- matériaux ---------- */
  const shirt = std({ color: 0x23a843, map: fabricTex('#ffffff', 3), roughness: .82 });
  const capM = std({ color: 0x1fa640, roughness: .62, envMapIntensity: .45 });
  const capDark = std({ color: 0x168533, roughness: .7 });
  const denimMap = fabricTex('#ffffff', 6);
  const denim = std({ color: 0x2b4bc6, map: denimMap, roughness: .88 });
  const denim2 = std({ color: 0x2b4bc6, map: denimMap, roughness: .88, side: THREE.DoubleSide });
  const bibM = std({ map: bibTex(), roughness: .88, side: THREE.DoubleSide });
  const gold = std({ color: 0xf6c21c, metalness: .85, roughness: .26, envMapIntensity: 1.2 });
  const skin = std({ color: 0xf7c7a0, roughness: .5 });
  const noseM = std({ color: 0xf5b48c, roughness: .42, envMapIntensity: .4 });
  const skinDark = std({ color: 0xd9967a, roughness: .6 });
  const hair = std({ color: 0x4a2a16, roughness: .9 });
  const stache = std({ color: 0x24160c, roughness: .78 });
  const eyeW = std({ color: 0xfdfdfb, roughness: .18, envMapIntensity: .5 });
  const iris = std({ color: 0x2f86e8, roughness: .22, envMapIntensity: .6 });
  const pupil = std({ color: 0x0a0d18, roughness: .2 });
  const shine = std({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: .9, roughness: .3 });
  const mouthM = std({ color: 0x5a1116, roughness: .45 });
  const tongueM = std({ color: 0xe0626a, roughness: .45 });
  const glove = std({ color: 0xfafaf6, roughness: .62 });
  const emblemM = std({ map: emblemTex(), roughness: .55 });
  const blushM = std({ map: blushTex(), transparent: true, depthWrite: false, roughness: .6 });

  /* ---------- helpers géométrie ---------- */
  const rc = new THREE.Raycaster();
  const ghostMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  // Point + normale de la surface de `mesh` (repère du parent) le long d'un rayon.
  function surf(mesh, origin, dir) {
    const g = new THREE.Mesh(mesh.geometry, ghostMat);
    g.position.copy(mesh.position); g.quaternion.copy(mesh.quaternion); g.scale.copy(mesh.scale);
    g.updateMatrixWorld(true);
    rc.set(origin, dir.clone().normalize());
    const h = rc.intersectObject(g, false)[0];
    if (!h) return null;
    const n = (h.normal || h.face.normal).clone().applyMatrix3(new THREE.Matrix3().getNormalMatrix(g.matrixWorld)).normalize();
    if (n.dot(rc.ray.direction) < 0) n.negate(); // rayons lancés de l'intérieur : normale vers l'extérieur
    return { p: h.point.clone(), n };
  }
  const orient = (m, n) => { m.quaternion.setFromUnitVectors(Z, n); return m; };
  // Enroule une géométrie (x horizontal, z profondeur) sur un cylindre vertical de rayon R.
  function bendCyl(geo, R, cx = 0) {
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) + cx, z = p.getZ(i), a = x / R, r = R + z;
      p.setX(i, r * Math.sin(a)); p.setZ(i, r * Math.cos(a));
    }
    return geo.index ? (geo.computeVertexNormals(), geo) : smoothNormals(geo);
  }
  // Bombe une géométrie plate (plan xy) comme une calotte de sphère de rayon R.
  function dome(geo, R) {
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i); p.setZ(i, p.getZ(i) - (x * x + y * y) / (2 * R)); }
    geo.computeVertexNormals();
    return geo;
  }
  // Normales lissées par position (les ExtrudeGeometry sont non indexées -> facettes).
  function smoothNormals(geo) {
    const p = geo.attributes.position, n = p.count, acc = new Map(), keys = new Array(n);
    const a = V3(), b = V3(), c = V3(), fn = V3();
    const key = i => `${Math.round(p.getX(i) * 2e4)},${Math.round(p.getY(i) * 2e4)},${Math.round(p.getZ(i) * 2e4)}`;
    for (let i = 0; i < n; i++) { keys[i] = key(i); if (!acc.has(keys[i])) acc.set(keys[i], V3()); }
    for (let i = 0; i < n; i += 3) {
      a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
      fn.subVectors(c, b).cross(a.clone().sub(b));
      for (let k = 0; k < 3; k++) acc.get(keys[i + k]).add(fn);
    }
    const nr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const v = acc.get(keys[i]).clone().normalize(); nr.set([v.x, v.y, v.z], i * 3); }
    geo.setAttribute('normal', new THREE.BufferAttribute(nr, 3));
    return geo;
  }
  const smooth = (pts, n) => new THREE.SplineCurve(pts).getPoints(n);
  // Bande plate (bretelle) suivant une suite de points et de normales.
  function bandGeo(pts, nrm, w, t) {
    const pos = [], idx = [], n = pts.length;
    for (let i = 0; i < n; i++) {
      const T = pts[Math.min(i + 1, n - 1)].clone().sub(pts[Math.max(i - 1, 0)]).normalize();
      const S = T.clone().cross(nrm[i]).normalize().multiplyScalar(w / 2);
      const o = pts[i], N = nrm[i].clone().multiplyScalar(t);
      for (const v of [o.clone().add(S).add(N), o.clone().sub(S).add(N), o.clone().sub(S), o.clone().add(S)]) pos.push(v.x, v.y, v.z);
    }
    for (let i = 0; i < n - 1; i++) for (let k = 0; k < 4; k++) {
      const a = i * 4 + k, b = i * 4 + (k + 1) % 4, c = a + 4, d = b + 4;
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx); g.computeVertexNormals();
    return g;
  }

  /* =========================================================
     CORPS
     ========================================================= */
  // bassin (caché derrière la table, simple)
  add(root, new THREE.CylinderGeometry(.385, .36, .9, 28, 1, true), denim, [0, -.62, 0], [1, 1, .74]);

  const chest = new THREE.Group(); chest.position.y = .45; root.add(chest);
  const DZ = .74; // profondeur du torse (aplati d'avant en arrière)
  const torsoProf = smooth([
    V2(.375, -.66), V2(.385, -.38), V2(.38, -.12), V2(.395, .14), V2(.425, .38),
    V2(.43, .53), V2(.405, .65), V2(.34, .745), V2(.225, .81), V2(.12, .85)
  ], 44);
  const rAt = y => { // rayon du torse à la hauteur y (linéaire sur le profil)
    for (let i = 1; i < torsoProf.length; i++) if (torsoProf[i].y >= y) {
      const a = torsoProf[i - 1], b = torsoProf[i], t = (y - a.y) / (b.y - a.y || 1);
      return a.x + (b.x - a.x) * t;
    }
    return torsoProf[torsoProf.length - 1].x;
  };
  const torso = add(chest, new THREE.LatheGeometry(torsoProf, 48), shirt, null, [1, 1, DZ]);

  // salopette : bas (taille) + bavette avec poche
  const lowProf = torsoProf.filter(p => p.y <= .06).map(p => V2(p.x + .016, p.y));
  lowProf.push(V2(rAt(.075) + .01, .075));
  add(chest, new THREE.LatheGeometry(lowProf, 48), denim2, null, [1, 1, DZ]);
  {
    const y0 = -.02, y1 = .36, prof = [];
    for (let i = 0; i <= 14; i++) { const y = y0 + (y1 - y0) * i / 14; prof.push(V2(rAt(y) + .026, y)); }
    const g = new THREE.LatheGeometry(prof, 24, -0.9, 1.8);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { // bavette qui se resserre vers le haut
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), r = Math.hypot(x, z);
      const t = (y - y0) / (y1 - y0), a = Math.atan2(x, z) * (1 - .3 * t * t);
      p.setX(i, r * Math.sin(a)); p.setZ(i, r * Math.cos(a));
    }
    g.computeVertexNormals();
    add(chest, g, bibM, null, [1, 1, DZ]);
  }
  // bretelles qui passent vraiment par-dessus les épaules
  const btnGeo = new THREE.LatheGeometry(smooth([
    V2(.001, .024), V2(.03, .022), V2(.05, .014), V2(.058, .003), V2(.055, -.006), V2(.04, -.01), V2(.001, -.01)
  ], 14).reverse(), 28);
  const btnRim = new THREE.TorusGeometry(.041, .006, 6, 28);
  for (const s of [-1, 1]) {
    const pts = [], nrm = [];
    for (let i = 0; i <= 40; i++) {
      const th = 1.42 - i / 40 * 3.75; // de l'avant (bavette) vers le dos
      const xs = .2 + .03 * Math.sin(Math.min(1, Math.max(0, (1.42 - th) / 3.2)) * Math.PI);
      const o = V3(s * xs, .3, 0);
      const h = surf(torso, o, V3(0, Math.cos(th), Math.sin(th)));
      if (!h) continue;
      pts.push(h.p.add(h.n.clone().multiplyScalar(i < 4 ? .03 : .004))); nrm.push(h.n);
    }
    add(chest, bandGeo(pts, nrm, .085, .016), denim2);
    // gros bouton doré au départ de la bretelle
    const n0 = nrm[1], p0 = pts[1].clone().add(n0.clone().multiplyScalar(.018));
    const b = add(chest, btnGeo, gold, [p0.x, p0.y, p0.z]); b.quaternion.setFromUnitVectors(Y, n0);
    const rim = add(chest, btnRim, gold, [p0.x, p0.y, p0.z]); orient(rim, n0); rim.position.add(n0.clone().multiplyScalar(.018));
  }
  // col de chemise
  add(chest, new THREE.TorusGeometry(.14, .042, 12, 32), shirt, [0, .86, .008], [1, .92, 1], [Math.PI / 2 - .12, 0, 0]);
  // cou
  add(root, new THREE.CylinderGeometry(.122, .132, .3, 20), skin, [0, 1.4, .01]);

  /* =========================================================
     TÊTE
     ========================================================= */
  const head = new THREE.Group(); head.position.y = 1.8; root.add(head);
  const skull = add(head, new THREE.SphereGeometry(.34, 48, 32), skin, [0, 0, 0], [.95, 1.06, .97]);
  // mâchoire / menton allongé
  add(head, new THREE.SphereGeometry(.2, 32, 20), skin, [0, -.165, .095], [1.12, .92, 1.12]);
  const onSkull = (x, y) => surf(skull, V3(0, 0, 0), V3(x, y, 1));

  // nez rond
  add(head, new THREE.SphereGeometry(.104, 32, 24), noseM, [0, -.07, .338], [1, .93, .92]);

  // moustache touffue : grappes de lobes arrondis sous le nez, plus épaisse au centre
  {
    const lobe = new THREE.SphereGeometry(1, 24, 16);
    const LOBES = [ // [x, y, z, rx, ry, rz, rotZ]
      [.045, -.128, .335, .075, .05, .045, -.15],
      [.11, -.142, .312, .07, .052, .045, -.35],
      [.165, -.16, .272, .06, .048, .042, -.6],
      [.2, -.188, .225, .045, .04, .036, -.9],
      [.075, -.165, .318, .055, .04, .036, -.2],
      [.14, -.185, .282, .048, .036, .034, -.5]
    ];
    for (const sx of [-1, 1]) for (const [x, y, z, rx, ry, rz, r] of LOBES) {
      const m = add(head, lobe, stache, [sx * x, y, z], [rx, ry, rz]);
      m.rotation.set(0, sx * x * 2.2, sx * r);
    }
    add(head, lobe, stache, [0, -.13, .34], [.05, .045, .04]);
  }

  // bouche ouverte (demi-disque + langue), visible sous la moustache
  const mouthY = { smile: -.226, frown: -.274 };
  const mouth = (() => {
    const s = new THREE.Shape(); s.absarc(0, 0, .056, 0, Math.PI, false); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: .008, bevelEnabled: false, curveSegments: 20 });
    bendCyl(g, .3);
    const m = add(head, g, mouthM, [0, mouthY.smile, .018]);
    const ts = new THREE.Shape(); const a0 = .5, a1 = Math.PI - .5;
    ts.moveTo(.047 * Math.cos(a0), .047 * Math.sin(a0)); ts.absarc(0, 0, .047, a0, a1, false); ts.closePath();
    const tg = new THREE.ExtrudeGeometry(ts, { depth: .004, bevelEnabled: false, curveSegments: 16 });
    bendCyl(tg, .3);
    add(m, tg, tongueM, [0, 0, .006]);
    m.rotation.z = Math.PI;
    return m;
  })();

  // yeux en amande : blanc + iris bleu + pupille + reflet
  const eyes = [];
  const eyeWG = new THREE.SphereGeometry(.068, 28, 20), irisG = new THREE.SphereGeometry(.04, 24, 16),
        pupG = new THREE.SphereGeometry(.023, 16, 12), shineG = new THREE.SphereGeometry(.011, 10, 8);
  for (const s of [-1, 1]) {
    const h = onSkull(s * .27, .095);
    const eg = new THREE.Group();
    eg.position.copy(h.p).add(h.n.clone().multiplyScalar(-.024));
    orient(eg, h.n.clone().lerp(Z, .55).normalize());
    eg.rotateZ(-s * .06);
    head.add(eg); eyes.push(eg);
    add(eg, eyeWG, eyeW, null, [.74, 1.12, .55]);
    add(eg, irisG, iris, [s * .018, -.006, .022], [.9, 1.12, .45]);
    add(eg, pupG, pupil, [s * .019, -.007, .033], [.85, 1.15, .4]);
    add(eg, shineG, shine, [s * .019 + .012, .011, .038], [1, 1.15, .45]);
  }

  // sourcils épais et arqués
  {
    const s = new THREE.Shape(), N = 16, top = [], bot = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N * 2 - 1, x = .066 * t, th = .026 * (1 - .55 * t * t);
      const c = .02 * (1 - t * t);
      top.push([x, c + th / 2]); bot.push([x, c - th / 2]);
    }
    s.moveTo(...top[0]); top.slice(1).forEach(p => s.lineTo(...p)); bot.reverse().forEach(p => s.lineTo(...p)); s.closePath();
    for (const sd of [-1, 1]) {
      const g = new THREE.ExtrudeGeometry(s, { depth: .014, bevelEnabled: true, bevelThickness: .012, bevelSize: .008, bevelSegments: 3, curveSegments: 8 });
      g.rotateZ(-sd * .07);
      bendCyl(g, .31, sd * .1);
      add(head, g, stache, [0, .1, -.004]);
    }
  }

  // oreilles
  for (const s of [-1, 1]) {
    const e = add(head, new THREE.SphereGeometry(.086, 20, 14), skin, [s * .318, -.005, -.025], [.45, 1, .7], [0, s * .35, 0]);
    add(e, new THREE.SphereGeometry(.056, 14, 10), skinDark, [s * .04, -.004, .006], [.5, .74, .66]);
  }

  // joues rosées
  for (const s of [-1, 1]) {
    const h = onSkull(s * .55, -.22);
    const b = add(head, new THREE.CircleGeometry(.055, 20), blushM);
    b.position.copy(h.p).add(h.n.clone().multiplyScalar(.004)); orient(b, h.n);
  }

  // cheveux bruns : nuque, côtés, favoris et mèches
  add(head, new THREE.SphereGeometry(.348, 40, 14, Math.PI * .9, Math.PI * 1.2, Math.PI * .34, Math.PI * .4), hair, null, [.95, 1.06, .97]);
  {
    const tuftG = new THREE.SphereGeometry(.07, 14, 10);
    for (let i = 0; i < 6; i++) {
      const a = (i / 5 * 2 - 1) * 1.2; // tour de la nuque
      const x = Math.sin(a) * .285, z = -Math.cos(a) * .265;
      const t = add(head, tuftG, hair, [x, -.175 - .02 * Math.cos(a), z], [1.35, .8, .6]);
      t.rotation.order = 'YXZ'; t.rotation.y = a; t.rotation.x = .5;
    }
    for (const s of [-1, 1]) {
      const hs = onSkull(s * 3.4, .05);
      const sbm = add(head, tuftG, hair, null, [.6, 1.1, .22]);
      sbm.position.copy(hs.p); orient(sbm, hs.n); sbm.rotateZ(s * .15);
    }
  }

  /* ---------- casquette ---------- */
  const capG = new THREE.Group(); capG.position.set(0, .182, .004); capG.rotation.x = -.13; head.add(capG);
  {
    const prof = smooth([V2(.001, .33), V2(.14, .32), V2(.255, .275), V2(.33, .2), V2(.352, .12), V2(.34, .055), V2(.306, 0)], 30).reverse();
    const g = new THREE.LatheGeometry(prof, 56);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { // couronne bombée vers l'avant
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const f = z > 0 ? 1 + .07 * (z / .35) * Math.min(1, y / .15) : 1;
      p.setZ(i, z * f * .98); p.setX(i, x * .99); p.setY(i, y * (1 + .06 * Math.max(0, z / .35)));
    }
    g.computeVertexNormals();
    const capDome = add(capG, g, capM);
    // bandeau
    const band = smooth([V2(.33, .062), V2(.343, .045), V2(.333, .012), V2(.316, -.008), V2(.3, -.012)], 10).reverse();
    add(capG, new THREE.LatheGeometry(band, 56), capM, null, [.99, 1, .98]);
    // bouton du dessus
    add(capG, new THREE.SphereGeometry(.03, 14, 10), capDark, [0, .332, 0], [1, .45, 1]);
    // emblème L blanc
    const h = surf(capDome, V3(0, .1, 0), V3(0, .22, 1));
    h.n.x = 0; h.n.normalize(); // symétrie (couture du lathe à l'avant)
    const em = add(capG, dome(new THREE.CircleGeometry(.104, 40), .34), emblemM);
    em.position.copy(h.p).add(h.n.clone().multiplyScalar(.01)); orient(em, h.n);
    // visière : vrai arc courbé
    const s = new THREE.Shape(), N = 28, inner = [], outer = [];
    for (let i = 0; i <= N; i++) {
      const u = i / N * 2 - 1, a = u * 1.25, r0 = .3;
      const w = .175 * Math.pow(Math.max(0, 1 - u * u), .55);
      inner.push([r0 * Math.sin(a), r0 * Math.cos(a) - .01]);
      outer.push([(r0 + w) * Math.sin(a) * (1 - .05 * w), (r0 + w * 1.05) * Math.cos(a)]);
    }
    s.moveTo(...inner[0]); inner.slice(1).forEach(q => s.lineTo(...q)); outer.reverse().forEach(q => s.lineTo(...q)); s.closePath();
    const vg = new THREE.ExtrudeGeometry(s, { depth: .014, bevelEnabled: true, bevelThickness: .009, bevelSize: .009, bevelSegments: 3 });
    vg.rotateX(Math.PI / 2);
    const vp = vg.attributes.position;
    for (let i = 0; i < vp.count; i++) {
      const x = vp.getX(i), z = vp.getZ(i), d = Math.max(0, Math.hypot(x, z) - .3);
      vp.setY(i, vp.getY(i) - d * (.22 + 2.4 * x * x));
    }
    smoothNormals(vg);
    add(capG, vg, capM, [0, .006, 0], [1, 1, .98]);
  }

  /* =========================================================
     BRAS
     ========================================================= */
  const puffG = new THREE.SphereGeometry(.142, 24, 18);
  const upperG = new THREE.CapsuleGeometry(.106, .42, 6, 20);
  const elbowG = new THREE.SphereGeometry(.1, 18, 14);
  const foreG = new THREE.CapsuleGeometry(.094, .32, 6, 20);
  const cuffG = new THREE.LatheGeometry(smooth([V2(.082, -.37), V2(.1, -.4), V2(.124, -.47), V2(.132, -.505), V2(.122, -.515), V2(.09, -.5)], 14).reverse(), 28);
  const palmG = new THREE.SphereGeometry(.1, 24, 18);
  const fingerG = new THREE.CapsuleGeometry(.03, .06, 4, 10);
  const thumbG = new THREE.CapsuleGeometry(.034, .055, 4, 10);
  const arms = [];
  for (const s of [-1, 1]) {
    const sh = new THREE.Group(); sh.position.set(s * .54, 1.12, 0); root.add(sh);
    add(sh, puffG, shirt, [-s * .02, .01, 0], [1, 1, .95]);
    add(sh, upperG, shirt, [0, -.31, 0], [1, 1, .95]);
    const el = new THREE.Group(); el.position.y = -.62; sh.add(el);
    add(el, elbowG, shirt);
    add(el, foreG, shirt, [0, -.23, 0], [1, 1, .95]);
    // gant : manchette évasée, paume, 4 doigts suggérés, pouce
    add(el, cuffG, glove);
    add(el, palmG, glove, [0, -.585, 0], [1.02, .9, .74]);
    const fx = [-.052, -.018, .018, .052], fl = [.9, 1, 1, .85];
    fx.forEach((x, i) => {
      const f = add(el, fingerG, glove, [x, -.66 - .012 * fl[i], -.018], [1, fl[i], .9]);
      f.rotation.x = .5; f.rotation.z = -x * 1.2;
    });
    const th = add(el, thumbG, glove, [-s * .086, -.575, .012], null, [-.2, 0, -s * 1.0]);
    th.rotation.order = 'YXZ';
    arms.push({ sh, el, s, token: 0 });
  }

  root.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return { root, chest, head, eyes, mouth, arms, mouthY };
}
