/* npm test
 * 1. the paper's three scenarios, rebuilt from its own equations and plots
 * 2. JavaScript brain against C++ brain on random inputs (needs g++)
 * 3. safety: long simulated runs that must never go wrong */
'use strict';
const path = require('path'), os = require('os'), fs = require('fs'), { execFileSync, spawnSync } = require('child_process');
const C = require('../js/core.js'), W = require('../js/world.js');
let failed = 0;
const check = (name, ok, info) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${info ? '  (' + info + ')' : ''}`); if (!ok) failed++; };
const near = (a, b, tol) => Math.abs(a - b) <= tol;

console.log('\n1. Paper scenarios');
/* Rates read off Figures 2 to 4: battery 80% falling 5.6%/h, charging about 50%/h,
 * arrival at the dock at hour dockAt, watering at hour waterAt. */
function paper(sp, dockAt, waterAt) {
  const p = C.SPECIES[sp], dt = 0.005; let S = 70, B = 80, charging = false, thirstyAt = null;
  const mem = C.newMemory(), time = {};
  for (let h = 0; h < 24 - 1e-9; h += dt) {
    S = C.soilStep(S, p.k, 1, dt);
    if (h >= dockAt && mem.charge) charging = true;
    B = charging ? B + 50 * dt : B - 5.6 * dt; if (B >= 100) { B = 100; charging = false; }
    if (waterAt && Math.abs(h - waterAt) < dt / 2) S = 100;
    if (thirstyAt === null && S < p.thirst) thirstyAt = h;
    const s = C.decide({ B, S, hour: h, lightLag: 0, morning: 100 }, { thirst: p.thirst, battLow: 20, battFull: 100, paper: true }, mem);
    time[s] = (time[s] || 0) + dt / 24 * 100;
  }
  return { S, thirstyAt, time };
}
const A = paper('snake', 12, 0), B = paper('pothos', 10.9, 0), L = paper('lily', 12, 14.43);
check('Snake plant: 70% falls to 45% in 24 h, never thirsty', near(A.S, 45, 0.1) && A.thirstyAt === null, A.S.toFixed(1) + '%');
check('Golden pothos: thirsty at hour 19', near(B.thirstyAt, 19.2, 0.1), B.thirstyAt.toFixed(1) + ' h');
check('Peace lily: thirsty at hour 5', near(L.thirstyAt, 5.33, 0.1), L.thirstyAt.toFixed(1) + ' h');
check('Peace lily: thirsty share matches the pie in Fig. 4 (about 25%), not the 40% in the text', near(L.time[2], 25.5, 1.5), L.time[2].toFixed(1) + '%');

console.log('\n2. JavaScript against C++');
const exe = path.join(os.tmpdir(), 'flora_parity' + process.pid);
if (spawnSync('g++', ['--version']).error) console.log('skip g++ not found');
else {
  execFileSync('g++', ['-std=c++17', '-O1', '-o', exe, path.join(__dirname, 'parity.cpp')], { stdio: 'inherit' });
  const r = W.rng(1), u = (a, b) => a + (b - a) * r(), input = [], want = [];
  const q = (line, ans) => { input.push(line); if (ans) want.push([line, ans]); };
  for (let i = 0; i < 3000; i++) { const a = [u(0, 100), u(0.2, 3), u(5, 40), u(0, 5), u(5, 60)]; q('soil ' + a.join(' '), [C.soilStep(a[0], a[1], C.envFactor(a[2]), a[3], a[4])]); }
  for (let i = 0; i < 3000; i++) { const a = [u(0, 9), u(0, 9), u(-3.1, 3.1), u(0, 9), u(0, 9), 2.6, 1.9], e = C.headingError(...a.slice(0, 5)); q('head ' + a.join(' '), [e, C.headingCommand(e, 2.6, 1.9)]); }
  for (let k = 0; k < 40; k++) {
    q('reset'); const m = C.newMemory(), quiet = r() < .5, paper = r() < .3, thirst = u(8, 55); let bt = 80, s = 70, h = u(0, 24);
    for (let i = 0; i < 500; i++) {
      bt = C.clamp(bt + u(-6, 5.6), 0, 100); s = C.clamp(s + u(-6, 5.6), 0, 100); h = (h + 0.1) % 24;
      const f = r() < .02, l = u(0, .3), mo = s - u(0, 40);
      q(['fsm', +f, bt, s, h, l, mo, thirst, +quiet, +paper].join(' '), [C.decide({ fault: f, B: bt, S: s, hour: h, lightLag: l, morning: mo }, { thirst, battLow: 20, battFull: 97, quiet, paper }, m)]);
    }
  }
  for (let i = 0; i < 2000; i++) { const s = Math.floor(u(0, 6)), a = [u(0, 100), u(0, 100), u(0, 1), u(0, 1), u(8, 55), u(.3, 1.6)], e = C.emotion(s, a[0], a[1], a[2], a[3], { thirst: a[4], express: a[5] }); q(['emo', s, ...a].join(' '), [e.valence, e.arousal]); }
  q('eset 2 2 0.3 0.1'); const f = new C.EKF(0, 0, 0); f.set(2, 2, .3, .1);
  for (let i = 0; i < 2000; i++) {
    const a = [u(-.01, .03), u(-.08, .08), .03, .05]; f.predict(...a); q('epre ' + a.join(' '), [...f.x, f.spread]);
    if (i % 5 === 0) { const t = [u(0, 7), u(0, 6)], dx = t[0] - f.x[0], dy = t[1] - f.x[1], b = [...t, Math.max(.05, Math.hypot(dx, dy) + u(-.1, .1)), C.wrap(Math.atan2(dy, dx) - f.x[2] + u(-.05, .05)), .1, .03], ok = f.correct(...b); q('ecor ' + b.join(' '), [...f.x, f.spread, +ok]); }
  }
  for (let i = 0; i < 500; i++) { // a random pose, two tags, exact or slightly wrong readings
    const x = u(0, 6), y = u(0, 5), t = u(-3, 3), A = [u(0, 7), u(0, 6)], B = [u(0, 7), u(0, 6)], e = i % 2 ? 0 : 0.05;
    const inv = p => { const a = p[0] - x + u(-e, e), b = p[1] - y + u(-e, e); return [a * Math.cos(t) + b * Math.sin(t), -a * Math.sin(t) + b * Math.cos(t)]; };
    const args = [...A, ...inv(A), ...B, ...inv(B)], f = C.twoTagFix(...args); q('fix ' + args.join(' '), f ? [1, ...f] : [0, 0, 0, 0]);
    if (f && !e && (!near(f[0], x, 1e-6) || !near(f[1], y, 1e-6))) check('two-tag fix recovers the pose', false);
  }
  for (const room of Object.keys(W.ROOMS)) {
    const s = new W.Sim({ room }); q(`grid ${s.gW} ${s.gH} ${Array.from(s.grid).join('')}`);
    for (let i = 0; i < 60; i++) { const a = [u(0, s.gW), u(0, s.gH), u(0, s.gW), u(0, s.gH)].map(Math.floor), p = C.plan(s.grid, s.gW, s.gH, ...a); let len = 0; if (p) for (let j = 1; j < p.length; j++) len += Math.hypot(p[j][0] - p[j - 1][0], p[j][1] - p[j - 1][1]); q('plan ' + a.join(' '), [+!!p, len]); }
  }
  const out = execFileSync(exe, { input: input.join('\n') + '\n', maxBuffer: 1e8 }).toString().trim().split('\n'); fs.unlinkSync(exe);
  const bad = {}, n = {};
  want.forEach(([line, ans], i) => {
    const op = line.split(' ')[0], got = out[i].split(' ').map(Number); n[op] = (n[op] || 0) + 1;
    // two equally short routes may bend at different corners, so lengths get 6%
    const ok = ans.every((v, j) => near(v, got[j], op === 'plan' ? 0.06 * v + 1e-3 : 1e-6 * (1 + Math.abs(v))));
    if (!ok) { bad[op] = bad[op] || []; bad[op].push([line.slice(0, 120), ans, got]); }
  });
  const label = { soil: 'soil model', head: 'steering', fsm: 'decisions', emo: 'emotion', epre: 'position: wheels', ecor: 'position: tags', fix: 'recovery from two tags', plan: 'route planning' };
  for (const op of Object.keys(n)) { check(`${label[op]}: ${n[op]} cases`, !bad[op], bad[op] && JSON.stringify(bad[op][0])); }
}

console.log('\n3. Long runs');
let worst = { B: 100, bumps: 0 }, dead = 0, stuck = [], runs = 0, miles = 0, days = 0;
for (const room of Object.keys(W.ROOMS)) for (const species of Object.keys(C.SPECIES)) for (const noise of [0, 1, 2]) for (const routine of ['home', 'work', 'away']) {
  const s = new W.Sim({ room, species, noise, routine, seed: 11 + runs }); s.advance(3 * 86400);
  runs++; days += 3; dead += s.stats.dead; miles += s.stats.dist; worst.B = Math.min(worst.B, s.stats.minB); worst.bumps += s.stats.bumps;
  if (s.hours < 71.9 || !s.free(s.x, s.y, W.RADIUS - 0.01) || s.S < s.profile.thirst * 0.5) stuck.push([room, species, noise, routine, s.S.toFixed(0)].join('/'));
}
check(`${runs} runs, ${days} simulated days: battery never empty`, dead === 0, 'lowest ' + worst.B.toFixed(0) + '%');
check('no plant left far below its thirst line, no robot stuck', !stuck.length, stuck.slice(0, 6).join(', '));
console.log(`     ${(miles / 1000).toFixed(1)} km driven, one touch every ${(miles / Math.max(1, worst.bumps)).toFixed(0)} m`);
{
  const s = new W.Sim({ hour0: 10 }); s.advance(600); const x = s.x, y = s.y; s.lift(); s.advance(4);
  check('lifting the robot stops the wheels', s.state === C.STATE.FAULT && Math.hypot(s.x - x, s.y - y) < 0.02);
}
{ const a = new W.Sim({ seed: 3 }), b = new W.Sim({ seed: 3 }); a.advance(86400); b.advance(86400); check('same seed gives the same day', a.S === b.S && a.x === b.x && a.stats.dist === b.stats.dist); }
console.log(failed ? `\n${failed} failed` : '\nAll passed'); process.exit(failed ? 1 : 0);
