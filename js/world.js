/* The simulated home: rooms, sunlight, sensors with noise, a person with a
 * routine, and a robot body driven by the brain in core.js.
 * Runs in the browser and, without graphics, in Node (tests and experiments). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.FloraWorld = factory(root.FloraCore);
})(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';
  const { clamp, wrap, STATE } = C;
  const CELL = 0.1;

  /* Metres. x runs right, y runs away from the camera; the window is in the far wall.
   * Obstacles: x, y = centre; w, d = size. walk: spots the person likes. */
  const ROOMS = {
    living: {
      name: 'Living room', W: 7, H: 5.6,
      window: { x: 3.9, w: 2.2, z0: 0.35, z1: 2.15 },
      dock: { x: 6.55, y: 1.5, th: 0 }, water: { x: 0.45, y: 4.3, th: Math.PI }, door: { x: 1.2, y: 0.3 },
      obstacles: [
        { kind: 'sofa', x: 0.52, y: 2.3, w: 0.95, d: 1.9 },
        { kind: 'table', x: 2.1, y: 2.3, w: 0.65, d: 1.05 },
        { kind: 'shelf', x: 0.72, y: 5.4, w: 1.4, d: 0.34 },
        { kind: 'desk', x: 6.6, y: 3.8, w: 0.7, d: 1.4 },
        { kind: 'pouf', x: 3.75, y: 1.15, r: 0.3 },
        { kind: 'lamp', x: 0.25, y: 3.45, r: 0.17 }
      ],
      walk: [{ x: 1.4, y: 2.3 }, { x: 5.9, y: 3.8 }, { x: 1.2, y: 4.85 }, { x: 4.6, y: 2.2 }]
    },
    studio: {
      name: 'Small studio', W: 4.8, H: 4.4,
      window: { x: 3.0, w: 1.5, z0: 0.5, z1: 2.05 },
      dock: { x: 4.35, y: 0.9, th: 0 }, water: { x: 0.45, y: 1.6, th: Math.PI }, door: { x: 1.4, y: 0.3 },
      obstacles: [
        { kind: 'bed', x: 0.85, y: 3.35, w: 1.5, d: 2.0 },
        { kind: 'table', x: 2.55, y: 1.45, w: 0.7, d: 0.7 },
        { kind: 'desk', x: 4.4, y: 2.5, w: 0.7, d: 1.2 },
        { kind: 'pouf', x: 3.3, y: 0.55, r: 0.26 }
      ],
      walk: [{ x: 3.7, y: 2.5 }, { x: 1.95, y: 3.0 }, { x: 1.9, y: 0.9 }]
    },
    arena: {
      name: 'Paper arena, 10 × 10 m', W: 10, H: 10,
      window: { x: 5, w: 3, z0: 0.3, z1: 2.3 },
      dock: { x: 9.55, y: 1.5, th: 0 }, water: { x: 0.45, y: 8.5, th: Math.PI }, door: { x: 2, y: 0.3 },
      obstacles: [],
      tags: [{ x: 10, y: 5, nx: -1, ny: 0 }, { x: 10, y: 8.5, nx: -1, ny: 0 }, { x: 0, y: 2, nx: 1, ny: 0 }, { x: 0, y: 5.2, nx: 1, ny: 0 }, { x: 2, y: 10, nx: 0, ny: -1 }, { x: 5.8, y: 0, nx: 0, ny: 1 }, { x: 8.3, y: 0, nx: 0, ny: 1 }],
      walk: [{ x: 5, y: 5 }, { x: 2.5, y: 3 }, { x: 7.5, y: 7 }, { x: 3, y: 7.5 }]
    }
  };

  const DEFAULTS = {
    species: 'lily', room: 'living', brain: 'v2', watering: 'both', routine: 'work',
    attention: 0.6, tempC: 22, cloud: 0.15, noise: 1, battWh: 22, dnom: 50, quiet: true,
    soil0: 70, batt0: 80, hour0: 7, seed: 7,
    vMax: 0.32, wMax: 1.9, kp: 2.6, battLow: 20,
    custom: { k: 1, thirst: 30, dli: 3, express: 1 }
  };
  const RADIUS = 0.17;

  function rng(seed) {                       // mulberry32: same seed, same day
    let a = seed >>> 0;
    const u = () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    u.gauss = () => Math.sqrt(-2 * Math.log(u() + 1e-12)) * Math.cos(6.283185307 * u());
    return u;
  }
  const hits = (o, x, y, m) => o.r ? Math.hypot(x - o.x, y - o.y) < o.r + m
    : Math.hypot(Math.max(Math.abs(x - o.x) - o.w / 2, 0), Math.max(Math.abs(y - o.y) - o.d / 2, 0)) < m;

  /* Sun up at 6, down at 20. Direction is where the sun stands, seen from the room. */
  function sun(hour) {
    const t = (hour - 6) / 14;
    if (t <= 0 || t >= 1) return { up: false, el: 0, az: 0, power: 0 };
    const el = Math.sin(Math.PI * t) * 0.95, az = (0.5 - t) * -2.0;
    return { up: true, el: Math.max(el, 0.03), az, power: Math.pow(Math.sin(Math.PI * t), 0.6) };
  }
  // light on the leaves, in micromol per m2 per second
  function lightAt(room, x, y, hour, cloud) {
    const s = sun(hour); if (!s.up) return 0;
    const w = room.window, dy = Math.max(room.H - y, 0.05), dx = x - w.x;
    const sky = s.power * (1 - 0.55 * cloud) * 95 * w.w / 2.2 * dy / Math.pow(dx * dx * 0.8 + dy * dy + 0.55, 1.0);
    const xh = x + dy * Math.tan(s.az), zh = 0.4 + dy / Math.cos(s.az) * Math.tan(s.el);
    const beam = Math.abs(xh - w.x) < w.w / 2 && zh > w.z0 && zh < w.z1;
    return sky + (beam ? 420 * s.power * Math.pow(1 - cloud, 1.5) : 0);
  }

  class Sim {
    constructor(opts) {
      this.o = Object.assign({}, DEFAULTS, opts, { custom: Object.assign({}, DEFAULTS.custom, opts && opts.custom) });
      const o = this.o; this.rand = rng(o.seed);
      this.room = ROOMS[o.room]; const R = this.room;
      this.t = 0; this.hour0 = o.hour0;
      this.S = o.soil0; this.B = o.batt0; this.dli = 0; this.mem = C.newMemory(); this.state = STATE.NOMINAL;
      const d = R.dock;
      this.x = d.x; this.y = d.y; this.th = Math.PI; this.v = 0; this.w = 0;
      this.ekf = new C.EKF(this.x, this.y, this.th);
      this.bias = [this.rand.gauss(), this.rand.gauss()];
      // tags on the walls: dock, water, beside the window, by the door
      this.tags = [
        { x: R.W, y: d.y, nx: -1, ny: 0 }, { x: 0, y: R.water.y, nx: 1, ny: 0 },
        { x: R.window.x + R.window.w / 2 + 0.25, y: R.H, nx: 0, ny: -1 }, { x: R.door.x + 0.9, y: 0, nx: 0, ny: 1 }
      ];
      if (R.tags) this.tags = this.tags.concat(R.tags);
      this.odo = [0, 0, 0]; this.sight = {}; this.lost = false; this.doubt = 0; this.explore = 0;
      this.seen = []; this.reject = 0; this.spinAt = -99; this.lastTagDist = 0;
      this.path = []; this.goal = null; this.goalKey = ''; this.mode = 'rest'; this.spin = 0; this.backoff = 0; this.block = 0;
      this.joy = 0.3; this.fault = 0; this.pour = 0; this.pourTo = 90; this.nextVisit = 1800; this.visitUntil = 0;
      this.lightClock = 0; this.sunSpot = null; this.tagClock = 0; this.brainClock = 0; this.askSince = 0; this.useStation = false; this.home = true;
      this.gW = Math.round(R.W / CELL); this.gH = Math.round(R.H / CELL);
      this.grid = this.makeGrid(RADIUS + 0.07); this.gridP = this.makeGrid(0.16);
      this.p = { x: R.walk[0].x, y: R.walk[0].y, th: 0, spot: 0, path: [], next: 1500, out: false, v: 0, task: null, attn: 0, forced: null };
      this.asking = false; this.lastAsk = -1e9;
      this.stats = { dist: 0, asks: 0, waterings: 0, thirstH: 0, bumps: 0, saves: 0, lost: 0, minS: this.S, minB: this.B, errMax: 0, errSum: 0, errN: 0, light: 0, hours: [0, 0, 0, 0, 0, 0], dead: 0, chargeH: 0 };
      this.heat = new Float32Array(this.gW * this.gH);
      this.log = []; this.logNext = 0; this.events = [];
      this.think(); this.record();
    }
    get profile() { return this.o.species === 'custom' ? Object.assign({ name: 'Your plant', temper: 'Custom' }, this.o.custom) : C.SPECIES[this.o.species]; }
    get hours() { return this.t / 3600; }
    get hour() { return (this.hour0 + this.t / 3600) % 24; }
    get day() { return Math.floor((this.hour0 + this.t / 3600) / 24) + 1; }
    get docked() { return Math.hypot(this.x - this.room.dock.x, this.y - this.room.dock.y) < 0.13; }
    get atWater() { return Math.hypot(this.x - this.room.water.x, this.y - this.room.water.y) < 0.13; }
    get posErr() { return Math.hypot(this.x - this.ekf.x[0], this.y - this.ekf.x[1]); }
    get lag() {                                // how far behind on light, 0 to 1
      const h = this.hour, want = this.profile.dli * clamp((h - 7) / 10, 0, 1);
      return h < 6 || h > 20 ? 0 : clamp((want + 0.25 * (h > 7.5) - this.dli) / this.profile.dli, 0, 1);
    }
    soilAfter(h) { return C.soilStep(this.S, this.profile.k, C.envFactor(this.o.tempC), h, this.o.dnom); }
    get ppfd() { return lightAt(this.room, this.x, this.y, this.hour, this.o.cloud); }
    get feeling() { return C.emotion(this.state, this.B, this.S, this.o.brain === 'v2' ? this.lag : 0, this.joy, this.profile); }
    get mood() { return C.moodName(this.state, this.feeling, this.docked); }
    say(type, text) { this.events.push({ t: this.t, hour: this.hour, day: this.day, type, text }); if (this.events.length > 400) this.events.shift(); }

    makeGrid(m) {
      const g = new Uint8Array(this.gW * this.gH), R = this.room;
      for (let j = 0; j < this.gH; j++) for (let i = 0; i < this.gW; i++) {
        const x = (i + .5) * CELL, y = (j + .5) * CELL;
        if (x < m || y < m || x > R.W - m || y > R.H - m || R.obstacles.some(o => hits(o, x, y, m))) g[j * this.gW + i] = 1;
      }
      return g;
    }
    free(x, y, m) { const R = this.room; return x > m && y > m && x < R.W - m && y < R.H - m && !R.obstacles.some(o => hits(o, x, y, m)); }
    route(grid, x0, y0, x1, y1, avoid) {
      let g = grid;
      if (avoid) {
        g = grid.slice();
        for (let j = 0; j < this.gH; j++) for (let i = 0; i < this.gW; i++) {
          const x = (i + .5) * CELL, y = (j + .5) * CELL;
          if (Math.hypot(x - avoid.x, y - avoid.y) < 0.46) g[j * this.gW + i] = 1;
        }
      }
      const c = v => Math.floor(v / CELL);
      const p = C.plan(g, this.gW, this.gH, c(x0), c(y0), c(x1), c(y1));
      if (!p) return null;
      const out = p.slice(1).map(q => [(q[0] + .5) * CELL, (q[1] + .5) * CELL]);
      const e = [x1, y1]; const last = out[out.length - 1];
      if (last && Math.hypot(last[0] - x1, last[1] - y1) < 0.12) out[out.length - 1] = e; else if (!last) out.push(e);
      return out;
    }

    /* ---- the robot decides what it wants, at 2 Hz ---- */
    think() {
      const o = this.o, v2 = o.brain === 'v2', prev = this.state;
            this.state = C.decide({ fault: this.fault > 0, B: this.B, S: this.S, hour: this.hour, lightLag: this.lag, morning: this.soilAfter(this.hour < 6.5 ? 6.5 - this.hour : 30.5 - this.hour) },
        { thirst: this.profile.thirst, battLow: o.battLow, battFull: 97, quiet: o.quiet, paper: !v2 }, this.mem);
      const s = this.state;
      if (s !== prev) this.say('state', { 0: 'Lifted off the floor. Motors off.', 1: `Battery at ${this.B.toFixed(0)}%. Heading to the dock.`, 2: this.S < this.profile.thirst ? `Soil at ${this.S.toFixed(0)}%. Needs water.` : `Soil at ${this.S.toFixed(0)}%. Asking early: it would run dry overnight.`, 3: v2 ? 'Night. Going to the dock to sleep.' : 'Night. Asleep on the spot.', 4: 'Behind on light. Looking for sun.', 5: 'All needs met.' }[s]);
      const R = this.room, person = !this.p.out;
      if (s !== STATE.DISTRESS) { this.asking = false; this.useStation = false; }
      if (s === STATE.FAULT) { this.go(null); return; }
      if (s === STATE.CRITICAL) { this.go({ key: 'dock', x: R.dock.x, y: R.dock.y, th: R.dock.th, dock: true }); return; }
      if (s === STATE.DISTRESS) {
        const mode = v2 ? o.watering : 'station';
        if (!this.asking) { this.asking = true; this.askSince = this.t; if (mode !== 'station') { this.stats.asks++; } }
        if (mode === 'both' && !this.useStation && (this.t - this.askSince > 1800 || !person)) { this.useStation = true; this.say('note', person ? 'No answer in 30 minutes. Using the water station.' : 'Nobody home. Using the water station.'); }
        if (mode === 'station' || this.useStation) this.go({ key: 'water', x: R.water.x, y: R.water.y, th: R.water.th, dock: true });
        else if (person) this.follow(0.75);
        else this.go({ key: 'door', x: R.door.x, y: R.door.y + 0.75, th: -Math.PI / 2 });
        return;
      }
      if (s === STATE.DORMANT) { this.go(v2 ? { key: 'dock', x: R.dock.x, y: R.dock.y, th: R.dock.th, dock: true } : null); return; }
      if (s === STATE.SUNSEEK) {
        if (!this.sunSpot || this.t - this.lightClock > 900) { this.sunSpot = this.bestLight(); this.lightClock = this.t; }
        this.go({ key: 'sun' + this.sunSpot.x.toFixed(1) + this.sunSpot.y.toFixed(1), x: this.sunSpot.x, y: this.sunSpot.y });
        return;
      }
      this.sunSpot = null;
      // Nominal: mostly still, with a visit to its person now and then
      if (this.t < this.visitUntil) { if (person) this.follow(1.0); else this.visitUntil = 0; return; }
      if (this.t > this.nextVisit) {
        this.nextVisit = this.t + (v2 ? 2400 + 3600 * this.rand() : 500 + 500 * this.rand());
        if (person && this.rand() < 0.65) { this.visitUntil = this.t + 240; }
        else { for (let i = 0; i < 40; i++) { const x = this.rand() * R.W, y = this.rand() * R.H; if (this.free(x, y, 0.4)) { this.go({ key: 'wander' + this.t, x, y }); break; } } }
      }
    }
    follow(gap) {
      const p = this.p, d = Math.hypot(p.x - this.ekf.x[0], p.y - this.ekf.x[1]);
      if (d < gap + 0.15) { this.goal = { key: 'person', face: true }; this.path = []; this.goalKey = 'person'; return; }
      const key = 'to' + p.x.toFixed(0) + ',' + p.y.toFixed(0);
      if (key === this.goalKey) return;
      let best = null, bd = 1e9;
      for (let a = 0; a < 16; a++) {
        const x = p.x + gap * Math.cos(a * Math.PI / 8), y = p.y + gap * Math.sin(a * Math.PI / 8);
        if (!this.free(x, y, RADIUS + 0.1)) continue;
        const q = Math.hypot(x - this.ekf.x[0], y - this.ekf.x[1]); if (q < bd) { bd = q; best = { x, y }; }
      }
      if (best) this.go({ key, x: best.x, y: best.y, person: true });
    }
    bestLight() {
      let best = { x: this.x, y: this.y }, bs = -1; const R = this.room, h = this.hour;
      for (let x = 0.4; x < R.W - 0.3; x += 0.2) for (let y = 0.4; y < R.H - 0.3; y += 0.2) {
        if (!this.free(x, y, RADIUS + 0.12)) continue;
        // average over the next half hour, since the patch moves
        let l = (lightAt(R, x, y, h, this.o.cloud) + lightAt(R, x, y, h + 0.25, this.o.cloud) + lightAt(R, x, y, h + 0.5, this.o.cloud)) / 3;
        l -= 3 * Math.hypot(x - this.x, y - this.y);
        if (l > bs) { bs = l; best = { x, y }; }
      }
      return best;
    }
    go(g) {
      if (!g) { this.goal = null; this.path = []; this.goalKey = ''; return; }
      if (g.key === this.goalKey) return;
      this.goalKey = g.key; this.goal = g; this.replan();
    }
    replan(avoid) {
      const g = this.goal; if (!g || g.face) return;
      const e = this.ekf.x; let tx = g.x, ty = g.y;
      if (g.dock) { tx -= 0.6 * Math.cos(g.th); ty -= 0.6 * Math.sin(g.th); }
      const near = Math.hypot(e[0] - g.x, e[1] - g.y) < 0.12;
      this.path = near ? [] : (this.route(this.grid, e[0], e[1], tx, ty, avoid) || []);
      if (g.dock && !near) this.path.push([g.x, g.y]);
    }

    /* ---- wheels ---- */
    drive(dt) {
      const o = this.o, e = this.ekf.x; let vc = 0, wc = 0;
      const canMove = this.B > 0.5 && this.fault <= 0;
      let working = false;
      if (canMove && this.backoff > 0) { this.backoff -= dt; vc = -0.12; working = true; if (this.backoff <= 0) this.recover(); }
      else if (canMove && this.spin > 0) { this.spin -= dt; wc = 1.3; working = true; if (this.spin <= 0 || this.ekf.spread < 0.045) { this.spin = 0; if (this.lost) this.explore = Math.max(this.explore, 2.5); else this.replan(); } }
      else if (canMove && this.lost) { // follow open floor by time-of-flight alone until two tags have been seen
        working = true; const a = this.ahead();
        if (a > 0.3 && this.explore > 0) { vc = 0.2; this.explore -= Math.abs(this.v) * dt; } else if (a <= 0.3) { wc = 1.4 * this.side; } else this.look();
      }
      else if (canMove && this.path.length) {
        working = true;
        const last = this.path.length === 1, [tx, ty] = this.path[0], d = Math.hypot(tx - e[0], ty - e[1]);
        const err = C.headingError(e[0], e[1], e[2], tx, ty);
        wc = C.headingCommand(err, o.kp, o.wMax);
        vc = o.vMax * Math.pow(Math.max(0, Math.cos(err)), 3) * (last ? clamp(d / 0.35, 0.18, 1) : 1);
        if (this.goal && this.goal.dock && last) vc = Math.min(vc, 0.14);
        const pd = Math.hypot(this.p.x - this.x, this.p.y - this.y), pa = Math.abs(wrap(Math.atan2(this.p.y - this.y, this.p.x - this.x) - this.th));
        if (!this.p.out && pd < 0.62 && pa < 0.9) { // time-of-flight sees the person's legs
          vc = 0; this.block += dt;
          if (this.block > 1.5) { this.block = 0; this.replan(this.p); }
        } else this.block = 0;
        if (d < (last ? 0.045 : 0.12)) { this.path.shift(); }
        const docking = this.goal && this.goal.dock && last;
        if (!docking && this.v > 0.02 && vc > 0 && this.ahead() < 0.12) { // an obstacle the map did not expect: the estimate is off
          this.backoff = 0.8; this.stats.saves++; this.surprise(0.12);
        } else if (!this.lost && this.ekf.spread > 0.2 && this.stats.dist - this.spinAt > 1.5) this.look();
      } else if (canMove && this.goal) {
        const g = this.goal;
        let want = g.face ? Math.atan2(this.p.y - e[1], this.p.x - e[0]) : g.th;
        if (g.dock && Math.hypot(this.x - g.x, this.y - g.y) >= 0.13 && !this.path.length) { // thinks it arrived, charger says no
          this.miss = (this.miss || 0) + 1; this.surprise(0.2); this.look(); this.say('note', 'Missed the contacts. Looking for a wall tag.');
        } else if (want !== undefined) { const er = wrap(want - e[2]); if (Math.abs(er) > (g.face ? 0.15 : 0.04)) { wc = C.headingCommand(er, o.kp, o.wMax); working = true; } }
      }
      const av = 0.6 * dt, aw = 7 * dt;
      this.v += clamp(vc - this.v, -av, av); this.w += clamp(wc - this.w, -aw, aw);
      if (Math.abs(this.v) < 1e-3 && !vc) this.v = 0; if (Math.abs(this.w) < 1e-2 && !wc) this.w = 0;
      if (this.v || this.w) {
        const n = C.integrate(this.x, this.y, this.th, this.v, this.w, dt);
        if (this.free(n[0], n[1], RADIUS)) { this.stats.dist += Math.hypot(n[0] - this.x, n[1] - this.y); this.x = n[0]; this.y = n[1]; }
        else if (this.backoff <= 0) { this.stats.bumps++; this.backoff = 0.9; this.v = 0; this.surprise(0.15); }
        else { this.v = 0; this.backoff = 0; this.recover(); }
        this.th = n[2];
        const k = o.noise, ds = this.v * dt, da = this.w * dt; // what the encoders report
        const slip = this.rand.gauss() * 0.05 * k, slipA = this.rand.gauss() * 0.05 * k;
        const mds = ds * (1 + 0.02 * k * this.bias[0] + slip), mda = da * (1 + 0.02 * k * this.bias[1] + slipA) + ds * 0.02 * k * this.bias[1];
        this.odo = C.integrate(...this.odo, mds, mda, 1);
        this.ekf.predict(mds, mda, 0.03 * k + 0.002, 0.05 * k + 0.002);
      }
      // wall tags at 5 Hz while driving
      this.tagClock += dt;
      const camera = working || this.asking && this.goal && this.goal.face;
      if (working && this.tagClock > 0.2) {
        this.tagClock = 0; this.seen = [];
        this.tags.forEach((g, i) => {
          const dx = g.x - this.x, dy = g.y - this.y, r = Math.hypot(dx, dy), b = wrap(Math.atan2(dy, dx) - this.th);
          if (r > 4.5 || r < 0.2 || Math.abs(b) > 0.56 || (-(dx * g.nx + dy * g.ny)) / r < 0.35 || this.occluded(this.x, this.y, g.x, g.y)) return;
          this.seen.push(i);
          const k = o.noise, sr = 0.04 * k * r + 0.004, sb = 0.022 * k + 0.002;
          const mr = r + this.rand.gauss() * sr, mb = b + this.rand.gauss() * sb, O = this.odo;
          this.sight[i] = { x: O[0] + mr * Math.cos(O[2] + mb), y: O[1] + mr * Math.sin(O[2] + mb), d: this.stats.dist };
          if (this.lost) this.tryFix(i);
          else if (this.ekf.correct(g.x, g.y, mr, mb, sr, sb)) this.reject = 0;
          else if (++this.reject > 6) this.getLost(); // tags keep disagreeing: trust them, not the wheels
        });
      }
      if (!working) this.seen = [];
      if (this.docked && !this.path.length && this.goal && this.goal.dock) { this.ekf.set(this.x, this.y, this.th, 0.008); this.lost = false; this.doubt = 0; } // contacts give an exact fix
      this.camera = camera;
      if (working) { const q = this.posErr; this.stats.errMax = Math.max(this.stats.errMax, q); this.stats.errSum += q * q; this.stats.errN++; }
      return working || this.v !== 0 || this.w !== 0;
    }
    surprise(s) { this.ekf.loosen(s); if (this.stats.dist - (this.doubtAt || 0) > 2) this.doubt = 0; this.doubtAt = this.stats.dist; if (++this.doubt > 2 && !this.lost) this.getLost(); }
    getLost() { this.lost = true; this.reject = 0; this.sight = {}; this.side = this.rand() < 0.5 ? 1 : -1; this.stats.lost++; this.look(); this.say('note', 'Lost its place. Searching for two wall tags.'); }
    tryFix(i) {
      const a = this.sight[i], g = this.tags[i];
      for (const j in this.sight) {
        const b = this.sight[j]; if (+j === i || this.stats.dist - b.d > 3) continue;
        const f = C.twoTagFix(this.tags[j].x, this.tags[j].y, b.x, b.y, g.x, g.y, a.x, a.y); if (!f) continue;
        const O = this.odo, c = Math.cos(f[2]), s = Math.sin(f[2]), x = f[0] + c * O[0] - s * O[1], y = f[1] + s * O[0] + c * O[1];
        if (x < 0 || y < 0 || x > this.room.W || y > this.room.H) continue;
        this.ekf.set(x, y, wrap(O[2] + f[2]), 0.12); this.lost = false; this.doubt = 0; this.spin = 0; this.replan(); this.say('note', 'Found its place again.'); return;
      }
    }
    recover() { if (this.lost) { this.spin = 0.8 + 3 * this.rand(); this.explore = 2.5; } else this.look(); } // lost: turn to a new direction and go on
    look() { this.spin = 5.2; this.spinAt = this.stats.dist; }
    ahead() { // clear distance in front of the shell, from the time-of-flight sensor
      let best = 0.5;
      for (const a of [-0.45, 0, 0.45]) for (let d = 0.02; d < best; d += 0.04) {
        const q = RADIUS + d; if (!this.free(this.x + q * Math.cos(this.th + a), this.y + q * Math.sin(this.th + a), 0)) { best = d; break; }
      }
      return best;
    }
    occluded(ax, ay, bx, by) {
      const n = Math.ceil(Math.hypot(bx - ax, by - ay) / 0.08);
      for (let i = 1; i < n; i++) { const x = ax + (bx - ax) * i / n, y = ay + (by - ay) * i / n; if (this.room.obstacles.some(o => hits(o, x, y, 0))) return true; }
      return false;
    }

    /* ---- the person ---- */
    human(dt) {
      const p = this.p, o = this.o, R = this.room, h = this.hour, wd = (this.day - 1) % 7 < 5;
      const should = !(h >= 22.5 || h < 6.5) && !(o.routine === 'work' && wd && h >= 9 && h < 17.5) && o.routine !== 'away';
      let moving = false;
      if (p.out) {
        if (should || p.task === 'can') { p.out = false; p.x = R.door.x; p.y = R.door.y; p.path = []; p.next = this.t; if (o.routine !== 'away') this.say('person', h > 12 ? 'Your person is home.' : 'Your person is up.'); }
        else return false;
      } else if (!should && !p.leaving && !p.task) { p.leaving = true; p.path = this.route(this.gridP, p.x, p.y, R.door.x, R.door.y) || []; }
      const pd = Math.hypot(p.x - this.x, p.y - this.y);
      if (p.task === 'can') {                    // on the way with a watering can
        if (pd < 0.85) { p.path = []; p.th = Math.atan2(this.y - p.y, this.x - p.x); if (this.pour <= 0) { this.pour = 6; this.pourTo = Math.min(this.S + p.dose, 92); p.task = 'pour'; } }
        else if (!p.path.length) p.path = (this.route(this.gridP, p.x, p.y, this.x, this.y) || []);
      } else if (p.task === 'pour') { if (this.pour <= 0) { p.task = null; p.attn = 0; p.next = this.t + 60; } return true; }
      else if (this.asking && this.state === STATE.DISTRESS && pd < 1.4 && !p.leaving) {
        p.attn += dt / (30 + 5400 * Math.pow(1 - o.attention, 2.2)) * (0.6 + 0.5 * this.profile.express);
        if (p.attn > 1) { p.task = 'can'; p.dose = 60; this.say('person', 'Your person noticed and is bringing water.'); }
      } else if (!p.path.length && !p.leaving && this.t > p.next) {
        let n = Math.floor(this.rand() * R.walk.length); if (n === p.spot) n = (n + 1) % R.walk.length;
        p.spot = n; p.path = this.route(this.gridP, p.x, p.y, R.walk[n].x, R.walk[n].y) || []; p.next = this.t + 1200 + 2400 * this.rand();
      }
      p.v = 0;
      if (p.path.length) {
        moving = true; const [tx, ty] = p.path[0], d = Math.hypot(tx - p.x, ty - p.y), st = 0.95 * dt;
        p.th += clamp(wrap(Math.atan2(ty - p.y, tx - p.x) - p.th), -5 * dt, 5 * dt);
        const nx = p.x + (tx - p.x) / Math.max(d, 1e-6) * Math.min(st, d), ny = p.y + (ty - p.y) / Math.max(d, 1e-6) * Math.min(st, d);
        if (Math.hypot(nx - this.x, ny - this.y) < 0.42 && Math.hypot(nx - this.x, ny - this.y) < pd) { // step around the robot
          const a = Math.atan2(ty - p.y, tx - p.x) + 1.2; const qx = p.x + Math.cos(a) * st, qy = p.y + Math.sin(a) * st;
          if (this.free(qx, qy, 0.12)) { p.x = qx; p.y = qy; }
          p.stuck = (p.stuck || 0) + dt; if (p.stuck > 3) { p.stuck = 0; p.path.shift(); }
        } else { p.x = nx; p.y = ny; }
        p.v = 0.95;
        if (d < st * 1.1) p.path.shift();
      } else if (p.leaving) { p.leaving = false; p.out = true; p.attn = 0; this.say('person', h > 21 || h < 6 ? 'Your person went to bed.' : 'Your person went out.'); }
      return moving || !!p.task;
    }

    /* ---- one step of everything; returns the time it covered ---- */
    step(maxDt) {
      const busy = this.busy || this.pour > 0 || this.fault > 0;
      const dt = Math.min(busy ? 0.05 : 5, maxDt), h = dt / 3600, st = this.stats;
      this.t += dt;
      this.brainClock += dt;
      if (this.brainClock >= 0.5) { this.brainClock = 0; this.think(); }
      const a = this.drive(dt), b = this.human(dt);
      this.busy = a || b || this.path.length > 0 || this.spin > 0 || this.lost;
      // plant
      this.S = this.soilAfter(h);
      const l = this.ppfd, before = this.hourBefore; this.hourBefore = this.hour;
      if (before !== undefined && before > 23 && this.hour < 1) { this.dli = 0; }
      this.dli += l * dt * 1e-6; st.light += l * dt * 1e-6;
      if (this.fault > 0) { this.fault -= dt; if (this.fault <= 0) { this.fault = 0; this.getLost(); this.goalKey = ''; this.say('note', 'Back on the floor. Working out where it is.'); } }
      // water
      const auto = this.state === STATE.DISTRESS && this.atWater && !this.path.length && Math.abs(this.v) < 0.01;
      if (auto && this.pour <= 0) { this.pour = 6; this.pourTo = 90; }
      if (this.pour > 0) {
        this.pour -= dt; this.S += (this.pourTo - this.S) * clamp(dt / 1.6, 0, 1);
        if (this.pour <= 0) { this.pour = 0; this.S = Math.max(this.S, this.pourTo); st.waterings++; this.joy = 1; this.visitUntil = 0; this.say('water', `Watered. Soil at ${this.S.toFixed(0)}%.`); }
      }
      // battery
      const charging = this.docked && Math.abs(this.v) < 0.01 && !this.path.length;
      const asleep = this.state === STATE.DORMANT && !a;
      const was = this.B; this.charging = charging && this.B < 100;
      this.B = C.batteryStep(this.B, this.o.battWh, C.loadWatts(asleep, this.camera, this.v, this.w), charging, h);
      if (this.B <= 0 && was > 0) { st.dead++; this.say('note', 'Battery empty. Carry it to the dock.'); }
      this.joy = Math.max(0.15, this.joy - dt / 900);
      // bookkeeping
      st.hours[this.state] += h; if (charging) st.chargeH += h;
      if (this.S < this.profile.thirst) st.thirstH += h;
      st.minS = Math.min(st.minS, this.S); st.minB = Math.min(st.minB, this.B);
      this.heat[Math.floor(this.y / CELL) * this.gW + Math.floor(this.x / CELL)] += dt;
      if (this.t >= this.logNext) this.record();
      return dt;
    }
    record() {
      this.logNext = this.t + 300;
      this.log.push({ t: this.t, S: this.S, B: this.B, state: this.state, x: this.x, y: this.y, dli: this.dli, ppfd: this.ppfd, charging: !!this.charging });
      if (this.log.length > 4100) this.log.splice(0, 100);
    }
    advance(sec) { let left = sec, n = 0; while (left > 1e-6 && n++ < 200000) left -= this.step(left); return n; }

    /* ---- things a visitor can do ---- */
    pet() { this.joy = 1; this.say('person', 'You gave it a pat.'); }
    lift() { this.fault = 5; this.v = this.w = 0; this.think(); }
    water() { if (this.pour <= 0) { this.pour = 6; this.pourTo = Math.min(this.S + 30, 100); this.busy = true; } }
    callPerson() { const p = this.p; p.task = 'can'; p.dose = 60; p.leaving = false; p.path = []; this.busy = true; this.say('person', 'You sent your person with the watering can.'); }
    sendPerson(x, y) { const p = this.p; if (p.out) return false; p.path = this.route(this.gridP, p.x, p.y, x, y) || []; p.task = null; p.leaving = false; p.next = this.t + 1800; this.busy = true; return true; }
  }

  return { ROOMS, DEFAULTS, CELL, RADIUS, sun, lightAt, Sim, rng };
});
