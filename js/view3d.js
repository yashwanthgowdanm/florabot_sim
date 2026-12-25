/* Draws the simulated home with three.js. Reads the Sim, never changes it. */
(function () {
  'use strict';
  const T = window.THREE, W = window.FloraWorld, C = window.FloraCore, PI = Math.PI;
  const col = h => new T.Color(h);
  const mat = (c, o) => new T.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.85, metalness: 0 }, o));
  function mesh(g, m, x, y, z, cast, recv) {
    const o = new T.Mesh(g, m); o.position.set(x || 0, y || 0, z || 0);
    o.castShadow = cast !== false; o.receiveShadow = recv !== false; return o;
  }
  const box = (w, h, d, m, x, y, z) => mesh(new T.BoxGeometry(w, h, d), m, x, y, z);
  const cyl = (r1, r2, h, m, x, y, z, n) => mesh(new T.CylinderGeometry(r1, r2, h, n || 28), m, x, y, z);
  const flat = o => { o.rotation.x = -PI / 2; return o; };
  function canvasTex(w, h, draw) {
    const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t;
  }

  /* ---------- plants ---------- */

  // half-width of a leaf at t = 0 (stem) to 1 (tip)
  const OUTLINE = {
    blade: t => Math.pow(Math.sin(PI * (t * 0.9 + 0.08)), 0.6) * (1.05 - 0.5 * t),
    heart: t => Math.pow(Math.sin(PI * Math.min(1, t * 0.86 + 0.14)), 0.7) * (1.1 - 0.5 * t),
    frond: (t, i) => (i % 2 ? 1 : 0.45) * Math.sin(PI * (t * 0.85 + 0.12))
  };
  // a flat strip that bends along its length
  function leaf(len, wid, bend, kind) {
    const n = 10, p = [], uv = [], idx = []; let z = 0, y = 0, a = 0;
    for (let i = 0; i <= n; i++) {
      const t = i / n, w = wid / 2 * OUTLINE[kind](t, i), f = w * 0.3;
      p.push(-w, y + f * Math.sin(a), z - f * Math.cos(a), 0, y, z, w, y + f * Math.sin(a), z - f * Math.cos(a));
      uv.push(0, t, 0.5, t, 1, t);
      y += Math.cos(a) * len / n; z += Math.sin(a) * len / n; a += bend / n;
      if (i < n) { const k = i * 3; idx.push(k, k + 1, k + 3, k + 1, k + 4, k + 3, k + 1, k + 2, k + 4, k + 2, k + 5, k + 4); }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals(); return g;
  }
  function makePlant(species, r) {
    const root = new T.Group(), leaves = [], two = { side: T.DoubleSide, roughness: 0.6 }, stemM = mat(0x6f9a4a);
    const greens = list => list.map(c => mat(c, two));
    function add(geo, m, turn, tilt, droop, stem) {
      const g = new T.Group(), l = new T.Group(), b = mesh(geo, m); g.rotation.y = turn; l.rotation.x = tilt; b.position.y = stem || 0;
      g.position.set(Math.sin(turn) * 0.03, 0, Math.cos(turn) * 0.03); l.add(b);
      if (stem) l.add(cyl(0.004, 0.005, stem, stemM, 0, stem / 2, 0, 6));
      g.add(l); root.add(g); leaves.push({ l, tilt, droop, ph: r() * 6 }); return l;
    }
    if (species === 'snake') {
      const m = mat(0xffffff, two); m.map = canvasTex(32, 128, (g, w, h) => {
        for (let i = 0; i < 26; i++) { g.fillStyle = i % 2 ? '#2d5c3a' : '#6c9d63'; g.fillRect(0, i * 5, w, 5); }
        g.fillStyle = '#d9cf6a'; g.fillRect(0, 0, 4, h); g.fillRect(w - 4, 0, 4, h);
      });
      for (let i = 0; i < 11; i++) add(leaf(0.24 + 0.2 * r(), 0.055, 0.15 + 0.2 * r(), 'blade'), m, i * 2.4, 0.06 + 0.16 * r(), 0.55);
    } else if (species === 'lily') {
      const g = greens([0x2f7d43, 0x3a8f4e, 0x276d3a]), white = mat(0xffffff, two), spike = mat(0xefe3a0);
      for (let i = 0; i < 17; i++) add(leaf(0.17 + 0.07 * r(), 0.075, 1 + 0.5 * r(), 'blade'), g[i % 3], i * 2.4, 0.25 + 0.7 * r(), 1, 0.07 + 0.08 * r());
      for (let i = 0; i < 3; i++) add(leaf(0.12, 0.08, 0.5, 'heart'), white, 0.5 + i * 2.1, 0.12 + 0.12 * i, 1.1, 0.27 + 0.03 * i).add(cyl(0.006, 0.008, 0.06, spike, 0, 0.32 + 0.03 * i, 0.014, 8));
    } else if (species === 'fern') {
      const g = greens([0x5fa844, 0x74b851, 0x4e943b]);
      for (let i = 0; i < 26; i++) add(leaf(0.24 + 0.12 * r(), 0.07, 1.7 + 0.6 * r(), 'frond'), g[i % 3], i * 2.4, 0.1 + 0.75 * r(), 0.8);
    } else if (species === 'cactus') {
      const m = mat(0x4f8f5b), pin = mat(0xf2ecd2), bloom = mat(0xe8467c);
      const cap = (rad, len, x, y, rz) => { const c = mesh(new T.CapsuleGeometry(rad, len, 8, 14), m, x, y, 0); c.rotation.z = rz || 0; root.add(c); };
      cap(0.062, 0.2, 0, 0.15); cap(0.03, 0.07, 0.105, 0.22); cap(0.026, 0.05, 0.075, 0.17, PI / 2); cap(0.03, 0.07, -0.105, 0.17); cap(0.026, 0.05, -0.075, 0.12, PI / 2);
      for (let i = 0; i < 60; i++) { const a = i * 2.4, n = mesh(new T.ConeGeometry(0.002, 0.018, 4), pin, 0.066 * Math.cos(a), 0.05 + i / 300, 0.066 * Math.sin(a), false, false); n.rotation.set(0, -a, -PI / 2); root.add(n); }
      for (let i = 0; i < 6; i++) root.add(mesh(new T.SphereGeometry(0.018, 8, 6), bloom, 0.02 * Math.cos(i), 0.315, 0.02 * Math.sin(i)));
    } else { // pothos, and "your plant"
      const g = greens([0x6fae3e, 0x86c14a, 0x5a9a3a, 0xa7cf5d]);
      for (let i = 0; i < 18; i++) add(leaf(0.11 + 0.03 * r(), 0.1, 0.8, 'heart'), g[i % 4], i * 2.4, 0.25 + 0.9 * r(), 0.9, 0.05 + 0.1 * r());
      for (let v = 0; v < 5; v++) for (let k = 0; k < 4; k++) { // vines over the rim
        const a = v * 1.257 + 0.6, d = k ? 0.145 + 0.008 * k : 0.1, h = new T.Group(), l = new T.Group();
        h.position.set(Math.sin(a) * d, 0.02 - k * 0.045, Math.cos(a) * d); h.rotation.y = a + (k % 2 ? 0.7 : -0.7); l.rotation.x = 1.9;
        l.add(mesh(leaf(0.075, 0.07, 0.6, 'heart'), g[(v + k) % 4])); h.add(l); root.add(h); leaves.push({ l, tilt: 1.9, droop: 0.5, ph: r() * 6 });
      }
    }
    return { root, leaves };
  }

  /* ---------- furniture ---------- */

  const FURNITURE = {
    sofa(g, o, M) {
      g.add(box(o.w, 0.3, o.d, M.cloth, 0, 0.23, 0), box(0.2, 0.42, o.d, M.cloth, -o.w / 2 + 0.1, 0.55, 0));
      for (const s of [-1, 1]) g.add(box(o.w, 0.24, 0.17, M.cloth, 0, 0.46, s * (o.d / 2 - 0.085)), box(o.w - 0.24, 0.12, o.d / 2 - 0.2, M.cloth2, 0.1, 0.43, s * (o.d / 4 - 0.09)));
      const c = box(0.12, 0.34, 0.34, M.pink, -0.16, 0.62, 0.42); c.rotation.z = 0.35; g.add(c);
    },
    bed(g, o, M) {
      g.add(box(o.w, 0.26, o.d, M.pale, 0, 0.15, 0), box(o.w - 0.06, 0.18, o.d - 0.06, M.white, 0, 0.36, 0), box(o.w - 0.02, 0.08, o.d * 0.62, M.cloth, 0, 0.45, o.d * 0.18), box(o.w, 0.75, 0.07, M.pale, 0, 0.42, -o.d / 2 + 0.03));
      for (const s of [-1, 1]) g.add(box(0.5, 0.12, 0.32, M.white, s * 0.36, 0.5, -o.d / 2 + 0.3));
    },
    table(g, o, M) {
      g.add(box(o.w, 0.05, o.d, M.wood, 0, 0.4, 0), cyl(0.04, 0.034, 0.09, M.white, 0.1, 0.47, 0.2), box(0.17, 0.03, 0.24, M.gold, -0.08, 0.44, -0.18));
      for (const a of [-1, 1]) for (const b of [-1, 1]) g.add(box(0.05, 0.38, 0.05, M.wood, a * (o.w / 2 - 0.05), 0.19, b * (o.d / 2 - 0.05)));
    },
    desk(g, o, M) {
      g.add(box(o.w, 0.04, o.d, M.pale, 0, 0.72, 0), box(o.w - 0.08, 0.7, 0.04, M.pale, 0, 0.35, o.d / 2 - 0.05), box(o.w - 0.08, 0.7, 0.35, M.pale, 0, 0.35, -o.d / 2 + 0.2),
        box(0.03, 0.32, 0.55, M.dark, 0.2, 1.0, 0), box(0.1, 0.1, 0.08, M.dark, 0.22, 0.79, 0), box(0.14, 0.015, 0.36, M.white, -0.12, 0.75, 0));
    },
    shelf(g, o, M, r) {
      g.add(box(o.w, 1.5, 0.03, M.pale, 0, 0.75, -o.d / 2 + 0.02));
      for (let k = 0; k < 4; k++) g.add(box(o.w, 0.035, o.d, M.pale, 0, 0.05 + k * 0.48, 0));
      for (const s of [-1, 1]) g.add(box(0.035, 1.5, o.d, M.pale, s * o.w / 2, 0.75, 0));
      const spine = [0xd9574a, 0x3f7f8c, 0xe8a13c, 0x5b8c5a, 0xf0e6d2, 0x7b5b8c].map(c => mat(c));
      for (let k = 0; k < 3; k++) for (let x = -o.w / 2 + 0.06; x < o.w / 2 - 0.3 * (k + 0.6);) { const w = 0.025 + r() * 0.03, h = 0.24 + r() * 0.13; g.add(box(w, h, 0.2, spine[Math.floor(r() * 6)], x, 0.068 + k * 0.48 + h / 2, 0)); x += w + 0.004; }
      g.add(mesh(new T.SphereGeometry(0.09, 20, 14), M.pink, o.w / 2 - 0.2, 0.64, 0));
    },
    pouf(g, o, M) { const m = mesh(new T.SphereGeometry(o.r, 28, 18), M.gold, 0, 0.17, 0); m.scale.y = 0.62; g.add(m); },
    lamp(g, o, M, r, view) {
      view.shade = mat(0xfff1d6, { side: T.DoubleSide, emissive: 0xffb45e, emissiveIntensity: 0 }); view.lampAt = [o.x, 1.45, -o.y];
      g.add(cyl(0.15, 0.16, 0.03, M.dark, 0, 0.015, 0), cyl(0.012, 0.012, 1.45, M.dark, 0, 0.74, 0, 8), mesh(new T.CylinderGeometry(0.11, 0.2, 0.26, 28, 1, true), view.shade, 0, 1.52, 0, false));
    }
  };

  /* ---------- the view ---------- */

  class View {
    constructor(canvas, opts) {
      opts = opts || {}; this.canvas = canvas;
      const r = this.r = new T.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: !!opts.keep });
      r.shadowMap.enabled = true; r.shadowMap.type = T.PCFSoftShadowMap; r.toneMapping = T.ACESFilmicToneMapping; r.toneMappingExposure = 1.3;
      this.ratio = opts.ratio || Math.min(window.devicePixelRatio || 1, 2);
      this.scene = new T.Scene(); this.scene.background = col(0xd7e9dc); this.cam = new T.PerspectiveCamera(36, 1, 0.1, 80);
      this.orbit = new T.OrbitControls(this.cam, canvas);
      Object.assign(this.orbit, { enableDamping: true, dampingFactor: 0.12, minDistance: 1.2, maxDistance: 19, maxPolarAngle: 1.5, zoomSpeed: 0.7 });
      this.orbit.addEventListener('start', () => { this.touched = true; });
      const s = this.sun = new T.DirectionalLight(0xffffff, 3); s.castShadow = true; s.shadow.mapSize.set(2048, 2048); s.shadow.bias = -0.0006; s.shadow.normalBias = 0.02;
      this.hemi = new T.HemisphereLight(0xffffff, 0xb89f80, 1); this.lamp = new T.PointLight(0xffc27a, 0, 7, 1.6); this.fill = new T.DirectionalLight(0xffffff, 0.5);
      this.scene.add(s, s.target, this.hemi, this.lamp, this.fill, this.fill.target);
      this.show = { path: true, ghost: true, heat: false, cone: true };
      this.time = 0; this.pose = {}; this.follow = false; this.valence = 0.5; this.arousal = 0.4; this.droop = 0;
    }

    build(sim) {
      if (this.world) { this.scene.remove(this.world); this.world.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } }); }
      const keepCam = this.room === sim.room, R = this.room = sim.room, w = this.world = new T.Group(), wd = R.window; this.sim = sim; this.scene.add(w);
      const wallH = 2.5, t = 0.12, wallM = mat(0xf1efe8), side = mat(0xdfe8df), trim = mat(0xffffff);

      const boards = canvasTex(1024, 1024, g => {
        const r = W.rng(2);
        for (let i = 0; i < 16; i++) for (let j = -1; j < 5; j++) {
          g.fillStyle = `hsl(${30 + r() * 5} ${36 + r() * 8}% ${58 + r() * 9}%)`; const y = j * 256 + (i % 2) * 128 + (i % 3) * 30; g.fillRect(i * 64, y, 63, 255);
          g.globalAlpha = 0.07; g.fillStyle = '#5b3a1e'; for (let k = 0; k < 5; k++) g.fillRect(i * 64 + r() * 60, y, 1.5, 255); g.globalAlpha = 1;
        }
      });
      boards.wrapS = boards.wrapT = T.RepeatWrapping; boards.repeat.set(R.W / 2.6, R.H / 2.6); boards.anisotropy = 8;
      this.floor = flat(mesh(new T.PlaneGeometry(R.W, R.H), mat(0xffffff, { map: boards, roughness: 0.7 }), R.W / 2, 0, -R.H / 2, false));
      w.add(this.floor, box(R.W + 0.24, 0.14, R.H + 0.24, mat(0xc9b593), R.W / 2, -0.075, -R.H / 2));

      // the far wall has a real opening, so the sun patch on the floor is a true projection
      const zb = -R.H - t / 2, x0 = wd.x - wd.w / 2, x1 = wd.x + wd.w / 2;
      w.add(box(x0 + t, wallH, t, wallM, (x0 - t) / 2, wallH / 2, zb), box(R.W - x1 + t, wallH, t, wallM, (x1 + R.W + t) / 2, wallH / 2, zb),
        box(wd.w, wd.z0, t, wallM, wd.x, wd.z0 / 2, zb), box(wd.w, wallH - wd.z1, t, wallM, wd.x, (wallH + wd.z1) / 2, zb));
      for (const x of [x0, wd.x, x1]) w.add(box(0.045, wd.z1 - wd.z0, 0.07, trim, x, (wd.z0 + wd.z1) / 2, zb + 0.02));
      for (const y of [wd.z0, wd.z1]) w.add(box(wd.w + 0.1, 0.05, y === wd.z0 ? 0.2 : 0.08, trim, wd.x, y, zb + 0.05));
      this.left = box(t, wallH, R.H, side, -t / 2, wallH / 2, -R.H / 2); this.right = box(t, wallH, R.H, side, R.W + t / 2, wallH / 2, -R.H / 2);
      // unseen roof and side blinds: they only stop the sun from coming in anywhere but the window
      const unseen = new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
      w.add(this.left, this.right, box(R.W + 0.3, 0.05, R.H + 0.3, unseen, R.W / 2, wallH + 0.03, -R.H / 2), box(0.05, wallH, R.H, unseen, -t, wallH / 2, -R.H / 2), box(0.05, wallH, R.H, unseen, R.W + t, wallH / 2, -R.H / 2));
      this.sky = mesh(new T.PlaneGeometry(90, 60), new T.MeshBasicMaterial({ color: 0xbfe3f5 }), R.W / 2, 4, -R.H - 14, false, false); w.add(this.sky);
      this.hill = new T.MeshBasicMaterial({ color: 0x7fb069 });
      for (const [x, s] of [[-3, 5], [4, 6.5], [11, 5]]) w.add(mesh(new T.CircleGeometry(s, 40), this.hill, x, -3.2 - s, -R.H - 12, false, false));

      const M = { wood: mat(0xa8703f), pale: mat(0xe2c79c), cloth: mat(0x3f7f8c), cloth2: mat(0x4c93a0), pink: mat(0xe58fa4), dark: mat(0x394149), white: mat(0xfaf8f2), gold: mat(0xe8a13c) }, fr = W.rng(5);
      this.shade = null; this.lampAt = [R.W * 0.5, 2.1, -R.H * 0.45];
      const rug = (x, y, a, b, c1, c2) => [[new T.CircleGeometry(1, 56), c1, 0.004], [new T.RingGeometry(0.8, 0.87, 56), c2, 0.006]].forEach(([g, c, h]) => { const m = flat(mesh(g, mat(c), x, h, -y, false)); m.scale.set(a, b, 1); w.add(m); });
      if (sim.o.room === 'living') rug(3.6, 2.7, 1.2, 0.95, 0xf0d9b8, 0xe58fa4);
      if (sim.o.room === 'studio') rug(3.1, 2.4, 0.75, 0.65, 0xcfe3d8, 0x4c93a0);
      if (sim.o.room === 'arena') { const m = new T.MeshBasicMaterial({ color: 0x8f7a5c, transparent: true, opacity: 0.35 }); for (let i = 1; i < 10; i++) w.add(mesh(new T.BoxGeometry(0.012, 0.002, R.H), m, i, 0.003, -R.H / 2, false, false), mesh(new T.BoxGeometry(R.W, 0.002, 0.012), m, R.W / 2, 0.003, -i, false, false)); }
      for (const o of R.obstacles) { const g = new T.Group(); g.position.set(o.x, 0, -o.y); FURNITURE[o.kind](g, o, M, fr, this); w.add(g); }

      const dock = new T.Group(); dock.position.set(R.dock.x, 0, -R.dock.y); dock.rotation.y = R.dock.th;
      this.dockLed = box(0.012, 0.02, 0.16, new T.MeshBasicMaterial({ color: 0xf5b301 }), 0.362, 0.27, 0);
      dock.add(cyl(0.21, 0.23, 0.018, mat(0x2b3640), 0, 0.009, 0, 40), box(0.05, 0.32, 0.3, M.white, 0.39, 0.16, 0), this.dockLed);
      const tap = new T.Group(), steel = mat(0xe9eef0, { roughness: 0.4 }); tap.position.set(R.water.x, 0, -R.water.y); tap.rotation.y = R.water.th;
      tap.add(cyl(0.21, 0.23, 0.018, mat(0x3b8fc4), 0, 0.009, 0, 40), box(0.09, 1.0, 0.12, steel, 0.38, 0.5, 0), cyl(0.09, 0.09, 0.32, mat(0x6fb9e0, { roughness: 0.2 }), 0.36, 1.16, 0), box(0.4, 0.035, 0.05, steel, 0.2, 0.97, 0), cyl(0.014, 0.014, 0.07, steel, 0.02, 0.93, 0));
      w.add(dock, tap);

      this.tagMeshes = sim.tags.map((k, i) => {
        const off = i === 0 ? 0.145 : i === 1 ? 0.125 : 0.012, tex = canvasTex(64, 64, g => {
          g.fillStyle = '#fff'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#111'; g.fillRect(8, 8, 48, 48); g.fillStyle = '#fff'; const r = W.rng(40 + i);
          for (let a = 2; a < 6; a++) for (let b = 2; b < 6; b++) if (r() < 0.45) g.fillRect(a * 8, b * 8, 8, 8);
        });
        const m = mesh(new T.PlaneGeometry(0.15, 0.15), mat(0xffffff, { map: tex, side: T.DoubleSide, emissive: 0xffffff, emissiveIntensity: 0.1 }), k.x + k.nx * off, 0.18, -(k.y + k.ny * off), false);
        m.rotation.y = Math.atan2(k.nx, -k.ny); w.add(m); return m;
      });

      this.person = this.makePerson(); w.add(this.person.root); this.makeRobot(sim); w.add(this.bot);

      const glow = (c, o) => new T.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false });
      this.pathLine = new T.Line(new T.BufferGeometry(), new T.LineDashedMaterial({ color: 0x17603f, dashSize: 0.09, gapSize: 0.06 })); this.pathLine.frustumCulled = false;
      this.ghost = flat(mesh(new T.RingGeometry(0.19, 0.215, 40), glow(0xe8467c, 0.9), 0, 0.022, 0, false, false));
      this.cone = flat(mesh(new T.CircleGeometry(1.1, 20, -0.56, 1.12), glow(0x3b8fc4, 0.18), 0, 0.03, 0, false, false));
      const hc = document.createElement('canvas'); hc.width = sim.gW; hc.height = sim.gH; this.heatTex = new T.CanvasTexture(hc); this.heatTex.colorSpace = T.SRGBColorSpace;
      this.heat = flat(mesh(new T.PlaneGeometry(R.W, R.H), new T.MeshBasicMaterial({ map: this.heatTex, transparent: true, depthWrite: false }), R.W / 2, 0.01, -R.H / 2, false, false)); this.heatAt = -9;
      const dg = new T.BufferGeometry(); dg.setAttribute('position', new T.Float32BufferAttribute(new Float32Array(90), 3));
      this.drops = new T.Points(dg, new T.PointsMaterial({ color: 0x3b9fe0, size: 0.024 })); this.drops.frustumCulled = false;
      w.add(this.pathLine, this.ghost, this.cone, this.heat, this.drops);
      this.pose = {}; if (!keepCam) { this.touched = false; this.home(); }
    }

    makePerson() {
      const root = new T.Group(), body = new T.Group(), skin = mat(0xb87f5c), shirt = mat(0xe8664f), jeans = mat(0x3b4d74), hair = mat(0x2d211c), shoe = mat(0xf3f0ea); root.add(body);
      const torso = mesh(new T.CapsuleGeometry(0.155, 0.36, 8, 18), shirt, 0, 1.12, 0); torso.scale.z = 0.72;
      const head = mesh(new T.SphereGeometry(0.115, 24, 18), skin, 0, 1.6, 0); head.scale.y = 1.12;
      const top = mesh(new T.SphereGeometry(0.126, 24, 14, 0, PI * 2, 0, PI * 0.55), hair, 0, 1.625, -0.015); top.rotation.x = -0.25;
      body.add(torso, head, top, cyl(0.045, 0.05, 0.1, skin, 0, 1.45, 0));
      const limb = (x, y, r, l, m, end) => { const g = new T.Group(); g.position.set(x, y, 0); g.add(mesh(new T.CapsuleGeometry(r, l, 6, 12), m, 0, -l / 2, 0), end); body.add(g); return g; };
      const foot = () => box(0.09, 0.06, 0.22, shoe, 0, -0.8, 0.045), hand = () => mesh(new T.SphereGeometry(0.043, 12, 10), skin, 0, -0.52, 0);
      const L = limb(-0.09, 0.85, 0.068, 0.72, jeans, foot()), Rr = limb(0.09, 0.85, 0.068, 0.72, jeans, foot()), A = limb(-0.205, 1.34, 0.043, 0.45, shirt, hand()), B = limb(0.205, 1.34, 0.043, 0.45, shirt, hand());
      const can = new T.Group(), blue = mat(0x3b8fc4, { roughness: 0.4 }), spout = cyl(0.012, 0.018, 0.22, blue, 0, -0.05, 0.13, 10); spout.rotation.x = 0.95;
      can.add(cyl(0.07, 0.08, 0.15, blue, 0, -0.08, 0), spout); can.position.y = -0.55; B.add(can);
      return { root, body, L, R: Rr, A, B, can };
    }

    makeRobot(sim) {
      const bot = this.bot = new T.Group(), hull = this.hull = new T.Group(), white = mat(0xf8f8f4, { roughness: 0.35 }), dark = mat(0x20282e, { roughness: 0.5 }), clay = mat(0xd9673f), hub = mat(0xf5b301);
      const spin = (pts, m) => mesh(new T.LatheGeometry(pts.map(p => new T.Vector2(p[0], p[1])), 48), m); bot.add(hull);
      this.soilM = mat(0x5a3d28);
      hull.add(spin([[0, 0.03], [0.14, 0.03], [0.165, 0.05], [0.17, 0.09], [0.165, 0.15], [0.15, 0.19], [0.135, 0.2], [0, 0.2]], white),
        spin([[0, 0.19], [0.1, 0.19], [0.135, 0.33], [0.145, 0.33], [0.145, 0.36], [0.125, 0.36], [0.12, 0.335], [0, 0.335]], clay), cyl(0.122, 0.122, 0.01, this.soilM, 0, 0.338, 0, 32));
      this.wheels = [-1, 1].map(s => { const g = new T.Group(), c = cyl(0.045, 0.045, 0.028, dark, 0, 0, 0, 24); c.rotation.x = PI / 2; g.add(c); g.position.set(0, 0.045, s * 0.155); for (let i = 0; i < 3; i++) { const b = box(0.06, 0.009, 0.031, hub, 0, 0, 0); b.rotation.z = i * PI / 3; g.add(b); } bot.add(g); return g; });
      const c = document.createElement('canvas'); c.width = 512; c.height = 256; this.faceTex = new T.CanvasTexture(c); this.faceTex.colorSpace = T.SRGBColorSpace; this.faceTex.anisotropy = 8;
      hull.add(mesh(new T.CylinderGeometry(0.1715, 0.1755, 0.122, 32, 1, true, PI / 2 - 0.76, 1.52), dark, 0, 0.115, 0, false), mesh(new T.CylinderGeometry(0.173, 0.177, 0.105, 32, 1, true, PI / 2 - 0.68, 1.36), new T.MeshBasicMaterial({ map: this.faceTex, toneMapped: false }), 0, 0.115, 0, false, false));
      const lens = cyl(0.011, 0.011, 0.02, dark, 0.158, 0.186, 0, 14); lens.rotation.z = PI / 2; hull.add(lens);
      this.led = flat(mesh(new T.TorusGeometry(0.153, 0.004, 8, 48), new T.MeshBasicMaterial({ color: 0x9be28a }), 0, 0.194, 0, false, false)); hull.add(this.led);
      this.plant = makePlant(sim.o.species, W.rng(9)); this.plant.root.position.y = 0.335; hull.add(this.plant.root);
    }

    drawFace(s) {
      const S = C.STATE, st = s.state, e = s.feeling, g = this.faceTex.image.getContext('2d'), t = this.time, asleep = st === S.DORMANT && !s.path.length, blink = t % 4.3 < 0.13;
      this.valence += (e.valence - this.valence) * 0.15; this.arousal += (e.arousal - this.arousal) * 0.15;
      const v = this.valence, h = asleep || blink ? 0 : 44 + 60 * this.arousal, glad = v > 0.8 && !asleep && !blink;
      const color = asleep ? '#9fb2c9' : { [S.FAULT]: '#ff7a6b', [S.CRITICAL]: '#ffc94d', [S.DISTRESS]: '#6fc7ff', [S.SUNSEEK]: '#ffd75e' }[st] || '#a9f08f';
      const look = asleep ? 0 : 12 * Math.sin(t * 0.7) + 8 * Math.sin(t * 1.9);
      g.fillStyle = '#0e1418'; g.fillRect(0, 0, 512, 256); g.fillStyle = g.strokeStyle = color; g.lineCap = 'round'; g.lineWidth = 14;
      for (const q of [-1, 1]) {
        const x = 256 + q * 92 + look, y = 104; g.beginPath();
        if (asleep) { g.arc(x, y - 6, 34, 0.25 * PI, 0.75 * PI); g.stroke(); }
        else if (glad) { g.arc(x, y + 26, 36, 1.2 * PI, 1.8 * PI); g.stroke(); }
        else if (!h) { g.moveTo(x - 28, y); g.lineTo(x + 28, y); g.stroke(); }
        else {
          g.ellipse(x, y, 32, h / 2, 0, 0, 7); g.fill();
          if (v < 0) { const d = -v * h * 0.62, y0 = y - h / 2; g.fillStyle = '#0e1418'; g.beginPath(); g.moveTo(x - 40, y0 - 8); g.lineTo(x + 40, y0 - 8); g.lineTo(x + 40, y0 + (q > 0 ? d : 0)); g.lineTo(x - 40, y0 + (q < 0 ? d : 0)); g.fill(); }
          g.fillStyle = '#fff'; g.beginPath(); g.arc(x + 9, y - h / 6, 7, 0, 7); g.fill(); g.fillStyle = color;
        }
      }
      const mx = 256 + look * 0.6; g.lineWidth = 11; g.beginPath();
      if (st === S.FAULT) g.arc(mx, 196, 13, 0, 7); else { const q = asleep ? 6 : v * 34; g.moveTo(mx - 34, 196 - q * 0.35); g.quadraticCurveTo(mx, 196 + q, mx + 34, 196 - q * 0.35); }
      g.stroke();
      if (asleep) { g.font = '600 34px sans-serif'; g.globalAlpha = 0.6 + 0.4 * Math.sin(t * 1.6); g.fillText('z', 408, 70); g.fillText('z', 434, 46); g.globalAlpha = 1; }
      this.faceTex.needsUpdate = true; this.led.material.color.set(color);
    }

    home() {
      const R = this.room, a = this.cam.aspect, span = Math.max(R.W, R.H * 1.15), d = span * Math.max(1.12, 1.5 / Math.max(a, 0.5));
      this.follow = false; this.orbit.target.set(R.W / 2, 0.35, -R.H * 0.47); this.cam.position.set(R.W * 0.5 + d * 0.24, d * 0.62 + 0.4, -R.H * 0.47 + d * 0.84); this.orbit.update();
    }
    close() {
      const s = this.sim, R = this.room, a = s.th; this.follow = true; this.touched = true; this.orbit.target.set(s.x, 0.32, -s.y);
      // in front of the face if nothing is in the way, otherwise swing round until the view is clear
      const clear = b => { for (let d = 0.45; d <= 2; d += 0.12) { const x = s.x + d * Math.cos(b), y = s.y + d * Math.sin(b); if (x < 0.15 || x > R.W - 0.15 || y > R.H - 0.15 || (y > 0 && !s.free(x, C.clamp(y, 0.2, R.H), 0.12)) || (!s.p.out && Math.hypot(x - s.p.x, y - s.p.y) < 0.4)) return false; } return true; };
      let b = a - 0.5; for (const o of [-0.5, 0.5, -0.9, 0.9, -1.3, 1.3, -1.8, 1.8, -2.4, 2.4, 3.1]) if (clear(a + o)) { b = a + o; break; }
      this.cam.position.set(s.x + 1.95 * Math.cos(b), 1.05, -s.y - 1.95 * Math.sin(b)); this.orbit.update();
    }
    size() {
      const c = this.canvas, w = c.clientWidth, h = c.clientHeight; if (!w || !h || (w === this.sw && h === this.sh)) return;
      this.sw = w; this.sh = h; this.r.setPixelRatio(this.ratio); this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
      if (this.room && !this.touched) this.home();
    }

    light(s) {
      const R = this.room, h = s.hour, q = W.sun(h), cl = s.o.cloud, day = q.up ? q.power : 0, low = q.up ? 1 - Math.min(1, q.el / 0.5) : 1, wx = R.window.x, far = 9;
      this.sun.position.set(wx + Math.sin(q.az) * far * Math.cos(q.el), Math.sin(q.el) * far + 1, -R.H - Math.cos(q.az) * Math.cos(q.el) * far); this.sun.target.position.set(wx, 1, -R.H);
      const sc = this.sun.shadow.camera, ext = Math.max(R.W, R.H) * 1.25; if (sc.right !== ext) { Object.assign(sc, { left: -ext, right: ext, top: ext, bottom: -ext, near: 0.5, far: 34 }); sc.updateProjectionMatrix(); }
      this.sun.color.setRGB(1, 0.96 - 0.28 * low, 0.88 - 0.5 * low); this.sun.intensity = 6 * day * Math.pow(1 - cl, 1.4);
      const night = 1 - Math.min(1, day * 1.6), room = night > 0.35 && h > 12 && h < 22.6 ? Math.min(1, (night - 0.35) * 3) : 0;
      this.hemi.intensity = 0.6 + 1.6 * day * (1 - 0.35 * cl) + 0.3 * room; this.hemi.color.setRGB(1 - 0.42 * night * (1 - room * 0.8), 1 - 0.3 * night * (1 - room * 0.5), 1);
      this.fill.position.set(R.W * 0.8, 5, 3); this.fill.target.position.set(R.W / 2, 0, -R.H / 2); this.fill.intensity = 0.35 + 0.6 * day;
      this.lamp.position.set(...this.lampAt); this.lamp.intensity = 7 * room; if (this.shade) this.shade.emissiveIntensity = 1.6 * room;
      const sky = col(0x182742).lerp(col(cl > 0.5 ? 0xd5dde0 : 0xa9dcf5), Math.min(1, day * 1.3)); if (q.up && low > 0.3 && cl < 0.6) sky.lerp(col(0xffc08a), (low - 0.3) * 0.7 * Math.min(1, day * 2));
      this.sky.material.color.copy(sky); this.hill.color.copy(col(0x22384a)).lerp(col(0x7fb069), Math.min(1, day * 1.2));
      this.scene.background.copy(col(0x24343a)).lerp(col(0xd7e9dc), 1 - night * 0.85);
    }

    render(dt) {
      const s = this.sim, R = this.room, P = this.pose, S = C.STATE; this.size(); this.time += dt; this.light(s);
      if (P.x === undefined) Object.assign(P, { x: s.x, y: s.y, th: s.th, px: s.p.x, py: s.p.y, pth: s.p.th, walk: 0, lift: 0, swing: 0 });
      const k = dt ? 1 - Math.exp(-dt * 14) : 1, ox = P.x, oy = P.y; // eased, so jumps in time look like quick moves
      P.x += (s.x - P.x) * k; P.y += (s.y - P.y) * k; P.th += C.wrap(s.th - P.th) * k; P.lift += ((s.fault > 0 ? 1 : 0) - P.lift) * (1 - Math.exp(-dt * 5));
      const beg = s.state === S.DISTRESS && s.goal && s.goal.face ? 0.07 * Math.sin(this.time * 9) : 0, joy = s.joy > 0.8 ? (s.joy - 0.8) * 5 : 0;
      this.bot.position.set(P.x, P.lift * 0.5, -P.y); this.bot.rotation.y = P.th; this.hull.rotation.x = beg + 0.05 * joy * Math.sin(this.time * 12) + 0.08 * P.lift * Math.sin(this.time * 7); this.hull.position.y = 0.018 * joy * Math.abs(Math.sin(this.time * 7));
      const roll = (P.x - ox) * Math.cos(P.th) + (P.y - oy) * Math.sin(P.th); this.wheels[0].rotation.z -= roll / 0.045; this.wheels[1].rotation.z -= roll / 0.045;
      const dry = C.clamp((s.profile.thirst * 1.15 - s.S) / Math.max(s.profile.thirst * 0.7, 5), 0, 1); this.droop += (dry - this.droop) * (dt ? Math.min(1, dt * 1.5) : 1);
      for (const l of this.plant.leaves) l.l.rotation.x = l.tilt + this.droop * l.droop + (0.02 + Math.min(0.04, Math.abs(s.v) * 0.12)) * Math.sin(this.time * (s.v ? 8 : 1.3) + l.ph);
      this.soilM.color.copy(col(0x9c7650)).lerp(col(0x3d2716), C.clamp(s.S / 80, 0, 1)); this.drawFace(s);
      this.dockLed.material.color.set(!s.charging ? 0xf5b301 : Math.sin(this.time * 4) > 0 ? 0x7be06a : 0x3f9c4a);

      const p = s.p, H = this.person, pour = p.task === 'pour'; H.root.visible = !p.out; if (p.out) { P.px = p.x; P.py = p.y; }
      const qx = P.px, qy = P.py; P.px += (p.x - P.px) * k; P.py += (p.y - P.py) * k; P.pth += C.wrap(p.th - P.pth) * Math.min(1, dt * 9);
      const went = Math.hypot(P.px - qx, P.py - qy); P.walk += Math.min(went, 0.2) * 5.2; P.swing += (C.clamp(went / Math.max(dt, 1e-3), 0, 1) * 0.55 * Math.sin(P.walk) - P.swing) * 0.4;
      H.root.position.set(P.px, 0, -P.py); H.root.rotation.y = P.pth + PI / 2; H.L.rotation.x = P.swing; H.R.rotation.x = -P.swing; H.A.rotation.x = -P.swing * 0.8;
      H.B.rotation.x = pour ? -0.95 : p.task ? -0.35 : P.swing * 0.8; H.can.visible = !!p.task; H.can.rotation.x = pour ? 1.25 : 0.35; H.body.rotation.x = pour ? 0.3 : 0;

      this.drops.visible = s.pour > 0;
      if (s.pour > 0) { const a = this.drops.geometry.attributes.position, top = s.atWater ? 0.9 : 0.75; for (let i = 0; i < 30; i++) { const f = (i / 30 + this.time * 1.7) % 1; a.setXYZ(i, P.x + 0.03 * Math.sin(i * 9), top - (top - 0.36) * f * f, -P.y + 0.03 * Math.cos(i * 7)); } a.needsUpdate = true; }
      this.pathLine.visible = this.show.path && s.path.length > 0;
      if (this.pathLine.visible) { this.pathLine.geometry.dispose(); this.pathLine.geometry = new T.BufferGeometry().setFromPoints([new T.Vector3(P.x, 0.02, -P.y)].concat(s.path.map(c => new T.Vector3(c[0], 0.02, -c[1])))); this.pathLine.computeLineDistances(); }
      const e = s.ekf.x, G = this.ghost, gs = 1 + Math.min(s.ekf.spread, 1) * 2; G.visible = this.show.ghost && s.o.noise > 0 && !P.lift; G.position.x += (e[0] - G.position.x) * k; G.position.z += (-e[1] - G.position.z) * k; G.scale.set(gs, gs, 1);
      this.cone.visible = this.show.cone && s.camera && s.seen.length > 0; this.cone.position.x = P.x; this.cone.position.z = -P.y; this.cone.rotation.z = P.th;
      this.tagMeshes.forEach((m, i) => { const on = s.seen.includes(i); m.material.emissive.set(on ? 0x59c8ff : 0xffffff); m.material.emissiveIntensity = on ? 0.9 : 0.1; });
      this.heat.visible = this.show.heat; if (this.show.heat && this.time - this.heatAt > 0.5) this.drawHeat(s);
      this.left.visible = this.cam.position.x > -0.05; this.right.visible = this.cam.position.x < R.W + 0.05; // look through the wall you are behind
      if (this.follow) { const t = this.orbit.target, mx = (P.x - t.x) * k, mz = (-P.y - t.z) * k; t.x += mx; t.z += mz; this.cam.position.x += mx; this.cam.position.z += mz; }
      if (!this.manual) this.orbit.update();
      this.r.render(this.scene, this.cam);
    }
    drawHeat(s) {
      this.heatAt = this.time; const g = this.heatTex.image.getContext('2d'), im = g.createImageData(s.gW, s.gH); let mx = 0; for (const v of s.heat) mx = Math.max(mx, Math.log1p(v));
      for (let j = 0; j < s.gH; j++) for (let i = 0; i < s.gW; i++) { const v = Math.log1p(s.heat[j * s.gW + i]) / (mx || 1), o = ((s.gH - 1 - j) * s.gW + i) * 4; im.data[o] = 232 + 13 * v; im.data[o + 1] = 70 + 130 * v; im.data[o + 2] = 124 - 90 * v; im.data[o + 3] = v ? 90 + 150 * v : 0; }
      g.putImageData(im, 0, 0); this.heatTex.needsUpdate = true;
    }
    pick(ev) {
      const b = this.canvas.getBoundingClientRect(), rc = new T.Raycaster(); rc.setFromCamera(new T.Vector2((ev.clientX - b.left) / b.width * 2 - 1, 1 - (ev.clientY - b.top) / b.height * 2), this.cam);
      if (rc.intersectObject(this.bot, true).length) return { robot: true };
      const f = rc.intersectObject(this.floor)[0]; return f ? { x: f.point.x, y: -f.point.z } : null;
    }
  }
  window.FloraView = View;
})();
