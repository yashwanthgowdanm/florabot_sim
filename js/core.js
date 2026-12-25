/* FloraBot core: the robot's brain, with no graphics and no browser code.
 * The same maths lives in firmware/include/florabot_core.hpp; tests/parity.js
 * feeds both the same numbers and fails if they ever disagree.
 * Equation numbers refer to the original FloraBot paper. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FloraCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  /* k and thirst for the first three come from Table I of the paper.
   * Everything else here is a design default, meant to be tuned.
   * dli = light the plant wants per day (mol/m2/day). */
  const SPECIES = {
    snake:  { name: 'Snake plant',   k: 0.5, thirst: 15, dli: 2.0, express: 0.5, temper: 'Stoic',    fromPaper: true },
    pothos: { name: 'Golden pothos', k: 1.0, thirst: 30, dli: 3.0, express: 1.0, temper: 'Balanced', fromPaper: true },
    lily:   { name: 'Peace lily',    k: 1.8, thirst: 50, dli: 2.5, express: 1.6, temper: 'Needy',    fromPaper: true },
    fern:   { name: 'Boston fern',   k: 2.2, thirst: 55, dli: 3.0, express: 1.4, temper: 'Dramatic' },
    cactus: { name: 'Cactus',        k: 0.25, thirst: 8, dli: 6.0, express: 0.3, temper: 'Aloof' }
  };

  const D_NOM = 50;                 // % of soil moisture lost per day at k = 1, eq. (6); fast, for demos
  const STATE = { FAULT: 0, CRITICAL: 1, DISTRESS: 2, DORMANT: 3, SUNSEEK: 4, NOMINAL: 5 };
  const STATE_NAMES = ['Fault', 'Critical', 'Distress', 'Dormant', 'Sun-seeking', 'Nominal'];

  /* ---------- biology ---------- */

  // alpha_env in eq. (6). The paper leaves it as random noise; here warmth drives it.
  const envFactor = tempC => clamp(Math.pow(1.045, tempC - 22), 0.5, 2.2);

  // Eq. (5) and (6), written per hour so the result does not depend on the step size.
  const soilStep = (S, k, alpha, hours, dnom) => clamp(S - (dnom || D_NOM) / 24 * k * alpha * hours, 0, 100);

  /* ---------- battery: eq. (7) in real units ---------- */

  const POWER = {                   // watts, estimates to be replaced by INA219 readings
    sleep: 0.12, idle: 0.75, camera: 1.06, motorBase: 1.1, motorPerMps: 5.0, charge: 14
  };
  function loadWatts(asleep, cameraOn, v, w) {
    const wheel = Math.abs(v) + 0.09 * Math.abs(w);
    let p = asleep ? POWER.sleep : POWER.idle;
    if (cameraOn) p += POWER.camera;
    if (wheel > 0.005) p += POWER.motorBase + POWER.motorPerMps * wheel;
    return p;
  }
  function batteryStep(B, capWh, watts, charging, hours) {
    let net = -watts;
    if (charging) net += POWER.charge * clamp((102 - B) / 15, 0.08, 1); // tapers near full
    return clamp(B + net * hours / capWh * 100, 0, 100);
  }

  /* ---------- motion ---------- */

  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));                              // eq. (13)
  const headingError = (x, y, th, gx, gy) => wrap(Math.atan2(gy - y, gx - x) - th);    // eq. (12)
  const headingCommand = (e, kp, wMax) => clamp(kp * e, -wMax, wMax);                  // eq. (14)

  // Eq. (3) and (4), integrated at the midpoint heading: Euler drifts outward on curves.
  function integrate(x, y, th, v, w, dt) {
    const m = th + w * dt / 2;
    return [x + v * Math.cos(m) * dt, y + v * Math.sin(m) * dt, wrap(th + w * dt)];
  }

  /* ---------- decisions ---------- */

  const newMemory = () => ({ charge: false, thirst: false, sun: false });

  /* Priority order of eq. (8) to (11), plus a fault layer on top, a light layer
   * near the bottom, and latches so that no state can flicker at its threshold.
   * inp: {fault, B, S, hour, lightLag, morning}   morning = soil forecast for 06:30
   * cfg: {thirst, battLow, battFull, quiet, paper} */
  function decide(inp, cfg, mem) {
    const night = inp.hour >= 21 || inp.hour < 6;
    if (inp.B < cfg.battLow) mem.charge = true;
    else if (inp.B >= cfg.battFull) mem.charge = false;

    // ask in the evening for water that would otherwise run out overnight
    const evening = !cfg.paper && cfg.quiet && inp.hour >= 19.5 && inp.hour < 21;
    if (inp.S < cfg.thirst || (evening && inp.morning < cfg.thirst && inp.S < 80)) mem.thirst = true;
    else if (inp.S >= Math.min(cfg.thirst + 12, 95) && !(evening && inp.S < 80)) mem.thirst = false;

    if (cfg.paper) {
      if (mem.charge) return STATE.CRITICAL;
      if (inp.S < cfg.thirst) return STATE.DISTRESS;
      return night ? STATE.DORMANT : STATE.NOMINAL;
    }

    if (inp.lightLag > 0.12 && inp.hour >= 7 && inp.hour < 18.5) mem.sun = true;
    else if (inp.lightLag < 0.02 || inp.hour >= 19 || inp.hour < 6.5) mem.sun = false;

    if (inp.fault) return STATE.FAULT;
    if (mem.charge) return STATE.CRITICAL;
    const urgent = inp.S < cfg.thirst * 0.6;
    if (mem.thirst && (!night || !cfg.quiet || urgent)) return STATE.DISTRESS;
    if (night) return STATE.DORMANT;
    if (mem.sun) return STATE.SUNSEEK;
    return STATE.NOMINAL;
  }

  /* ---------- emotion engine ----------
   * The paper names one but gives no equations. This is the usual
   * valence/arousal plane: needs pull valence down and push arousal up,
   * scaled by how expressive the species is. */
  function emotion(state, B, S, lightLag, joy, cfg) {
    const water = clamp((cfg.thirst + 10 - S) / (cfg.thirst + 10), 0, 1);
    const power = clamp((30 - B) / 30, 0, 1);
    const light = clamp(lightLag, 0, 1) * 0.4;
    const need = clamp(Math.max(water, power, light) * (0.6 + 0.8 * cfg.express), 0, 1);
    let valence = clamp(0.55 + 0.45 * joy - 1.7 * need, -1, 1);
    let arousal = clamp(0.32 + 0.6 * need + 0.4 * joy, 0, 1);
    if (state === STATE.DORMANT) arousal = 0.05;
    if (state === STATE.FAULT) { valence = -0.6; arousal = 1; }
    return { valence, arousal };
  }
  function moodName(state, e, docked) {
    if (state === STATE.FAULT) return 'Startled';
    if (state === STATE.DORMANT) return 'Asleep';
    if (state === STATE.CRITICAL) return docked ? 'Recharging' : 'Worn out';
    if (e.valence > 0.75) return 'Delighted';
    if (e.valence > 0.25) return 'Content';
    if (e.valence > -0.15) return 'Uneasy';
    return e.arousal > 0.7 ? 'Pleading' : 'Wilting';
  }

  /* ---------- localisation: 3-state extended Kalman filter ----------
   * Wheel odometry predicts, wall tags (range + bearing) correct. */
  class EKF {
    constructor(x, y, th) { this.x = [x, y, th]; this.P = [1e-4, 0, 0, 0, 1e-4, 0, 0, 0, 1e-4]; }
    set(x, y, th, s) { this.x = [x, y, th]; const q = s * s; this.P = [q, 0, 0, 0, q, 0, 0, 0, q]; }
    predict(ds, dth, qd, qa) {
      const [x, y, th] = this.x, m = th + dth / 2, c = Math.cos(m), s = Math.sin(m);
      this.x = [x + ds * c, y + ds * s, wrap(th + dth)];
      const a = -ds * s, b = ds * c, P = this.P;
      // F P F'  with F = [1 0 a; 0 1 b; 0 0 1]
      const p02 = P[2] + a * P[8], p12 = P[5] + b * P[8];
      const p00 = P[0] + a * P[6] + a * p02, p01 = P[1] + a * P[7] + b * p02, p11 = P[4] + b * P[7] + b * p12;
      const vd = Math.pow(qd * Math.abs(ds), 2) + 1e-10;
      const va = Math.pow(qa * Math.abs(dth) + 0.5 * qd * Math.abs(ds), 2) + 1e-10;
      this.P = [p00 + vd, p01, p02, p01, p11 + vd, p12, p02, p12, P[8] + va];
    }
    // returns false if the reading is too unlikely and was ignored
    correct(tx, ty, range, bearing, sr, sb) {
      const dx = tx - this.x[0], dy = ty - this.x[1], r = Math.max(Math.hypot(dx, dy), 0.05), q = r * r;
      if (Math.abs(wrap(bearing - wrap(Math.atan2(dy, dx) - this.x[2]))) > 1.6) return false;
      const ok = this._scalar([-dx / r, -dy / r, 0], range - r, sr * sr);
      const dx2 = tx - this.x[0], dy2 = ty - this.x[1], q2 = Math.max(dx2 * dx2 + dy2 * dy2, 0.0025);
      return this._scalar([dy2 / q2, -dx2 / q2, -1], wrap(bearing - wrap(Math.atan2(dy2, dx2) - this.x[2])), sb * sb) && ok;
    }
    _scalar(H, innov, R) {
      const P = this.P, PH = [0, 1, 2].map(i => P[i * 3] * H[0] + P[i * 3 + 1] * H[1] + P[i * 3 + 2] * H[2]);
      const S = H[0] * PH[0] + H[1] * PH[1] + H[2] * PH[2] + R;
      if (innov * innov / S > 25) return false;
      const K = PH.map(v => v / S);
      this.x = [this.x[0] + K[0] * innov, this.x[1] + K[1] * innov, wrap(this.x[2] + K[2] * innov)];
      const N = P.slice();
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) N[i * 3 + j] = P[i * 3 + j] - K[i] * PH[j];
      this.P = N;
      return true;
    }
    // the estimate has proved wrong: widen it so the next tags can pull it back
    loosen(s) { const q = s * s; this.P[0] += q; this.P[4] += q; this.P[8] += q; }
    get spread() { return Math.sqrt(Math.max(this.P[0], 0) + Math.max(this.P[4], 0)); }
  }

  /* Where am I, from nothing? Two different tags, each noted in the wheel-odometry
   * frame (ux, uy), fix the full pose in closed form.
   * Returns [x0, y0, turn] so that world = (x0, y0) + R(turn) * odometry, or null. */
  function twoTagFix(ax, ay, aux, auy, bx, by, bux, buy) {
    const wx = bx - ax, wy = by - ay, ux = bux - aux, uy = buy - auy, L = Math.hypot(wx, wy), M = Math.hypot(ux, uy);
    if (L < 0.8 || Math.abs(L - M) > 0.12 * L + 0.05) return null;
    const turn = wrap(Math.atan2(wy, wx) - Math.atan2(uy, ux)), c = Math.cos(turn), s = Math.sin(turn);
    return [ax - (c * aux - s * auy), ay - (s * aux + c * auy), turn];
  }

  /* ---------- route planning: A* on an occupancy grid, then string-pulling ---------- */

  function lineFree(grid, W, H, ax, ay, bx, by) {
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) * 3));
    for (let i = 0; i <= n; i++) {
      const x = Math.floor(ax + (bx - ax) * i / n + 0.5), y = Math.floor(ay + (by - ay) * i / n + 0.5);
      if (x < 0 || y < 0 || x >= W || y >= H || grid[y * W + x]) return false;
    }
    return true;
  }
  function nearestFree(grid, W, H, x, y) {
    x = clamp(x, 0, W - 1); y = clamp(y, 0, H - 1);
    if (!grid[y * W + x]) return [x, y];
    for (let r = 1; r < Math.max(W, H); r++) {
      let best = null, bd = 1e9;
      for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
        const a = x + i, b = y + j;
        if (a < 0 || b < 0 || a >= W || b >= H || grid[b * W + a]) continue;
        const d = i * i + j * j;
        if (d < bd) { bd = d; best = [a, b]; }
      }
      if (best) return best;
    }
    return null;
  }
  // returns a list of [cellX, cellY] corners, or null when there is no way through
  function plan(grid, W, H, sx, sy, gx, gy) {
    const s = nearestFree(grid, W, H, sx, sy), g = nearestFree(grid, W, H, gx, gy);
    if (!s || !g) return null;
    const N = W * H, cost = new Float64Array(N).fill(Infinity), from = new Int32Array(N).fill(-1), done = new Uint8Array(N);
    const start = s[1] * W + s[0], goal = g[1] * W + g[0];
    const h = i => { const dx = Math.abs(i % W - g[0]), dy = Math.abs(((i / W) | 0) - g[1]); return Math.max(dx, dy) + 0.41421356 * Math.min(dx, dy); };
    const heap = [[h(start), start]]; cost[start] = 0;
    const less = (a, b) => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
    const push = e => { let i = heap.push(e) - 1; while (i) { const p = (i - 1) >> 1; if (!less(heap[i], heap[p])) break; [heap[i], heap[p]] = [heap[p], heap[i]]; i = p; } };
    const pop = () => { const t = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && less(heap[c + 1], heap[c])) c++; if (!less(heap[c], heap[i])) break; [heap[i], heap[c]] = [heap[c], heap[i]]; i = c; } } return t; };
    while (heap.length) {
      const c = pop()[1];
      if (done[c]) continue;
      done[c] = 1;
      if (c === goal) break;
      const cx = c % W, cy = (c / W) | 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        if (!i && !j) continue;
        const nx = cx + i, ny = cy + j;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const n = ny * W + nx;
        if (grid[n] || done[n] || (i && j && (grid[cy * W + nx] || grid[ny * W + cx]))) continue;
        const q = cost[c] + (i && j ? 1.41421356 : 1);
        if (q < cost[n] - 1e-9) { cost[n] = q; from[n] = c; push([q + h(n), n]); }
      }
    }
    if (!done[goal]) return null;
    const cells = []; for (let c = goal; c !== -1; c = from[c]) cells.push([c % W, (c / W) | 0]);
    cells.reverse();
    const out = [cells[0]]; let a = 0;
    while (a < cells.length - 1) {
      let b = cells.length - 1;
      while (b > a + 1 && !lineFree(grid, W, H, cells[a][0], cells[a][1], cells[b][0], cells[b][1])) b--;
      out.push(cells[b]); a = b;
    }
    return out;
  }

  return { SPECIES, STATE, STATE_NAMES, POWER, D_NOM, clamp, envFactor, soilStep, loadWatts, batteryStep,
    wrap, headingError, headingCommand, integrate, newMemory, decide, emotion, moodName, EKF, twoTagFix, plan, nearestFree, lineFree };
});
