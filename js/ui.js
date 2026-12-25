/* Connects the page to the simulation: controls, clock, charts, explanations. */
{
  'use strict';
  const C = window.FloraCore, W = window.FloraWorld, $ = id => document.getElementById(id);
  const opts = JSON.parse(JSON.stringify(W.DEFAULTS));
  const pad = n => String(Math.floor(n)).padStart(2, '0'), clockText = h => pad(h) + ':' + pad(h % 1 * 60);
  const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');

  const SCENES = {
    day: ['An ordinary day', {}],
    A: ['Paper scenario A: Snake plant', { species: 'snake', brain: 'paper', watering: 'station', room: 'arena', hour0: 0 }],
    B: ['Paper scenario B: Golden pothos', { species: 'pothos', brain: 'paper', watering: 'station', room: 'arena', hour0: 0 }],
    C: ['Paper scenario C: Peace lily', { species: 'lily', brain: 'paper', watering: 'station', room: 'arena', hour0: 0 }],
    trip: ['Everyone is away', { species: 'fern', routine: 'away', watering: 'both' }],
    busy: ['A distracted person', { species: 'lily', routine: 'home', watering: 'person', attention: 0.1 }],
    grey: ['Grey winter week', { species: 'cactus', cloud: 0.9, tempC: 17 }],
    heat: ['Heatwave', { species: 'fern', tempC: 34, cloud: 0 }],
    noisy: ['Bad sensors', { species: 'pothos', noise: 3, room: 'studio' }],
    real: ['Real-life drying speed', { species: 'pothos', dnom: 10, soil0: 45 }]
  };
  const RANGES = { dnom: v => v + '% a day', attention: v => v < 0.2 ? 'Barely' : v < 0.5 ? 'A bit' : v < 0.8 ? 'Quite' : 'Very', cloud: v => Math.round(v * 100) + '%', tempC: v => v + ' °C', noise: v => +v ? '×' + v : 'None', battWh: v => v + ' Wh' };
  const CUSTOM = { ck: ['k', v => '×' + v], ct: ['thirst', v => v + '%'], cd: ['dli', v => v + ' mol/m²'], ce: ['express', v => '×' + v] };
  const SELECTS = ['species', 'room', 'routine', 'watering', 'brain'];

  /* ---------- a setup can travel in the address: ?species=fern&room=studio ---------- */
  const q = new URLSearchParams(location.search);
  for (const [k, v] of q) {
    if (SELECTS.includes(k) && (k !== 'species' || C.SPECIES[v] || v === 'custom') && (k !== 'room' || W.ROOMS[v])) opts[k] = v;
    else if (k === 'quiet') opts.quiet = v !== '0';
    else if (typeof W.DEFAULTS[k] === 'number' && isFinite(+v) && v !== '') opts[k] = +v;
    else if (CUSTOM[k] && isFinite(+v)) opts.custom[CUSTOM[k][0]] = C.clamp(+v, +$(k).min, +$(k).max);
  }
  for (const k in RANGES) opts[k] = C.clamp(opts[k], +$(k).min, +$(k).max);
  for (const k of ['soil0', 'batt0']) opts[k] = C.clamp(opts[k], 0, 100);
  opts.hour0 = C.clamp(opts.hour0, 0, 23.99);
  if (!['v2', 'paper'].includes(opts.brain)) opts.brain = 'v2'; if (!['work', 'home', 'away'].includes(opts.routine)) opts.routine = 'work'; if (!['both', 'person', 'station'].includes(opts.watering)) opts.watering = 'both';

  let sim = new W.Sim(opts), playing = true, view = null, rate = 30;
  if (![...q.keys()].length) sim.advance(1500); // open with the morning already under way
  try { view = new window.FloraView($('view'), { keep: q.has('film') }); view.build(sim); } catch (e) { view = null; $('nogl').hidden = false; console.warn('3D view unavailable:', e); }

  /* ---------- controls ---------- */
  $('species').innerHTML = Object.entries(C.SPECIES).map(([k, s]) => `<option value="${k}">${s.name}</option>`).join('') + '<option value="custom">Your own plant</option>';
  $('scene').innerHTML = '<option value="">Your settings</option>' + Object.entries(SCENES).map(([k, s]) => `<option value="${k}">${s[0]}</option>`).join('');
  if (![...q.keys()].length) $('scene').value = 'day';

  const out = (id, text) => { $(id).closest('label').querySelector('output').textContent = text; };
  function showSettings() {
    for (const k of SELECTS) $(k).value = opts[k];
    for (const k in RANGES) { $(k).value = opts[k]; out(k, RANGES[k](opts[k])); }
    for (const k in CUSTOM) { $(k).value = opts.custom[CUSTOM[k][0]]; out(k, CUSTOM[k][1](opts.custom[CUSTOM[k][0]])); }
    $('quiet').checked = opts.quiet; $('custom').hidden = opts.species !== 'custom';
    const p = sim.profile; $('traits').textContent = `${p.temper}. Drinks at ${p.k}× the normal rate and asks for water below ${p.thirst}%.`;
    const old = opts.brain === 'paper'; $('watering').disabled = $('quiet').disabled = old; $('watering').title = old ? 'The original rules always use the water station' : '';
  }
  function restart() { sim = new W.Sim(opts); if (view) view.build(sim); showSettings(); drawAll(); }
  function change(k, v) {
    opts[k] = v; $('scene').value = '';
    if (k === 'room') return restart();
    sim.o[k] = v; if (k === 'brain') { sim.mem = C.newMemory(); sim.goalKey = ''; }
    if (k === 'species') { sim.mem = C.newMemory(); if (view) view.build(sim); }
    showSettings();
  }
  SELECTS.forEach(k => $(k).addEventListener('change', e => change(k, e.target.value)));
  Object.keys(RANGES).forEach(k => $(k).addEventListener('input', e => change(k, +e.target.value)));
  Object.keys(CUSTOM).forEach(k => $(k).addEventListener('input', e => { opts.custom[CUSTOM[k][0]] = sim.o.custom[CUSTOM[k][0]] = +e.target.value; showSettings(); }));
  $('quiet').addEventListener('change', e => change('quiet', e.target.checked));
  $('scene').addEventListener('change', e => { const s = SCENES[e.target.value]; if (!s) return; Object.assign(opts, JSON.parse(JSON.stringify(W.DEFAULTS)), s[1]); restart(); });
  $('reset').onclick = restart;
  $('play').onclick = () => { playing = !playing; $('play').textContent = playing ? 'Pause' : 'Play'; };
  $('aWater').onclick = () => sim.water(); $('aPet').onclick = () => sim.pet(); $('aLift').onclick = () => sim.lift(); $('aCall').onclick = () => sim.callPerson();
  $('vRoom').onclick = () => { if (view) { view.touched = false; view.home(); } }; $('vBot').onclick = () => { if (view) view.close(); };
  for (const [id, k] of [['sPath', 'path'], ['sGhost', 'ghost'], ['sHeat', 'heat']]) $(id).onchange = e => { if (view) view.show[k] = e.target.checked; };
  let down = null;
  $('view').addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
  $('view').addEventListener('pointerup', e => {
    if (!view || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
    const hit = view.pick(e); if (!hit) return;
    if (hit.robot) sim.pet(); else sim.sendPerson(hit.x, hit.y);
  });

  // inside a claude.ai page, downloads and address options do not work, so offer neither
  const embedded = /claude/.test(location.hostname); $('share').hidden = embedded;
  $('copyLink').onclick = async () => {
    const p = new URLSearchParams(); for (const k of [...SELECTS, ...Object.keys(RANGES), 'hour0', 'soil0', 'batt0']) if (opts[k] !== W.DEFAULTS[k]) p.set(k, opts[k]);
    if (!opts.quiet) p.set('quiet', '0'); if (opts.species === 'custom') for (const k in CUSTOM) p.set(k, opts.custom[CUSTOM[k][0]]);
    const url = location.href.split(/[?#]/)[0] + ([...p.keys()].length ? '?' + p : ''); let ok = true;
    try { await navigator.clipboard.writeText(url); } catch (e) { ok = false; history.replaceState(null, '', url); }
    $('copyLink').textContent = ok ? 'Link copied' : 'Link is in the address bar'; setTimeout(() => { $('copyLink').textContent = 'Copy link to this setup'; }, 2500);
  };
  $('csv').onclick = () => {
    const rows = ['hours,state,soil_pct,battery_pct,x_m,y_m,light_umol,light_today_mol,charging'].concat(sim.log.map(r => [(r.t / 3600).toFixed(3), C.STATE_NAMES[r.state], r.S.toFixed(2), r.B.toFixed(2), r.x.toFixed(3), r.y.toFixed(3), r.ppfd.toFixed(1), r.dli.toFixed(3), +r.charging].join(',')));
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([rows.join('\n')], { type: 'text/csv' })); a.download = 'florabot-data.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  { // on GitHub Pages, work out the repository's address from the page's own
    const m = /^([\w-]+)\.github\.io$/.exec(location.hostname); if (m) { const r = location.pathname.split('/')[1]; $('repo').href = `https://github.com/${m[1]}/${r && !r.includes('.') ? r : location.hostname}`; $('repo').hidden = false; }
  }

  /* ---------- battery and soil chart ---------- */
  let hover = null, geo = null;
  const LANES = [[5, 'Nominal'], [4, 'Sun'], [3, 'Asleep'], [2, 'Thirsty'], [1, 'Low battery']];
  function drawChart() {
    const box = $('chart'), w = box.clientWidth, H = box.clientHeight, L = 78, Rr = w - 62, top = 8, bot = 158, n = sim.log; if (w < 50) return;
    const now = sim.t, span = C.clamp(now, 6 * 3600, 72 * 3600), t0 = now > span ? now - span : 0, X = t => L + (t - t0) / span * (Rr - L), Y = v => bot - v / 100 * (bot - top);
    const rows = n.filter(r => r.t >= t0).concat({ t: now, S: sim.S, B: sim.B, state: sim.state }), every = Math.ceil(rows.length / 500), pts = rows.filter((r, i) => i % every === 0 || i === rows.length - 1);
    const line = k => pts.map((r, i) => (i ? 'L' : 'M') + X(r.t).toFixed(1) + ' ' + Y(r[k]).toFixed(1)).join('');
    let s = [0, 50, 100].map(v => `<line x1="${L}" x2="${Rr}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end">${v}%</text>`).join('');
    const th = sim.profile.thirst, end = pts[pts.length - 1];
    s += `<line x1="${L}" x2="${Rr}" y1="${Y(th)}" y2="${Y(th)}" stroke="var(--soil)" stroke-dasharray="3 5"/>`;
    s += `<path d="${line('B')}" fill="none" stroke="var(--batt)" stroke-width="2"/><path d="${line('S')}" fill="none" stroke="var(--soil)" stroke-width="2"/>`;
    let yb = Y(end.B), ys = Y(end.S); if (Math.abs(yb - ys) < 17) { const m = (yb + ys) / 2, d = yb <= ys ? -8.5 : 8.5; yb = m + d; ys = m - d; }
    s += `<circle cx="${X(now)}" cy="${Y(end.B)}" r="4" fill="var(--batt)"/><circle cx="${X(now)}" cy="${Y(end.S)}" r="4" fill="var(--soil)"/><text class="name" x="${Rr + 9}" y="${yb + 4}">Battery</text><text class="name" x="${Rr + 9}" y="${ys + 4}">Soil</text>`;
    LANES.forEach(([st, name], i) => { // one lane per state, so position tells them apart, not colour
      const y = bot + 14 + i * 18; s += `<text x="${L - 8}" y="${y + 11}" text-anchor="end">${name}</text><line x1="${L}" x2="${Rr}" y1="${y + 16}" y2="${y + 16}" stroke="var(--line)"/>`;
      for (let a = 0; a < rows.length; a++) if (rows[a].state === st) { let b = a; while (b + 1 < rows.length && rows[b + 1].state === st) b++; const x1 = X(rows[a].t), x2 = X(rows[Math.min(b + 1, rows.length - 1)].t); s += `<rect x="${x1}" y="${y + 3}" width="${Math.max(2, x2 - x1)}" height="10" rx="2" fill="var(--ink)" opacity=".75"/>`; a = b; }
    });
    const step = span > 40 * 3600 ? 12 : span > 14 * 3600 ? 6 : 2, first = Math.ceil((sim.hour0 + t0 / 3600) / step) * step;
    for (let h = first; (h - sim.hour0) * 3600 <= now || (t0 === 0 && (h - sim.hour0) * 3600 <= span); h += step) { const x = X((h - sim.hour0) * 3600); if (x > Rr) break; s += `<text x="${x}" y="${H - 6}" text-anchor="middle">${clockText(h % 24)}</text>`; }
    if (hover !== null) s += `<line x1="${X(hover.t)}" x2="${X(hover.t)}" y1="${top}" y2="${H - 24}" stroke="var(--ink)"/>`;
    box.innerHTML = `<svg viewBox="0 0 ${w} ${H}">${s}</svg><div id="tip" hidden></div>`; geo = { rows, X, L, Rr, t0, span };
    if (hover) { const t = $('tip'), h = (sim.hour0 + hover.t / 3600); t.hidden = false; t.innerHTML = `Day ${Math.floor(h / 24) + 1}, ${clockText(h % 24)}<br>Battery ${hover.B.toFixed(0)}%, soil ${hover.S.toFixed(0)}%<br>${C.STATE_NAMES[hover.state]}`; const x = X(hover.t); t.style.left = (x > w / 2 ? x - t.offsetWidth - 10 : x + 10) + 'px'; }
  }
  const chart = $('chart');
  chart.addEventListener('pointermove', e => { if (!geo) return; const t = geo.t0 + (e.clientX - chart.getBoundingClientRect().left - geo.L) / (geo.Rr - geo.L) * geo.span; hover = geo.rows.reduce((a, b) => Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a); drawChart(); });
  chart.addEventListener('pointerleave', () => { hover = null; drawChart(); }); chart.addEventListener('blur', () => { hover = null; drawChart(); });
  chart.addEventListener('keydown', e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!d || !geo) return; e.preventDefault(); let i = hover ? geo.rows.findIndex(r => r.t === hover.t) : geo.rows.length - 1; hover = geo.rows[C.clamp(i + d * (e.shiftKey ? 12 : 1), 0, geo.rows.length - 1)]; drawChart(); });

  /* ---------- numbers, log, explanations ---------- */
  function drawText() {
    const s = sim, st = s.stats, last = [...s.events].reverse().find(e => e.type !== 'person');
    $('time').textContent = clockText(s.hour); $('day').textContent = 'Day ' + s.day; $('mood').textContent = s.mood;
    $('why').textContent = s.lost && s.state ? 'Lost its place. Searching for two wall tags.' : s.pour > 0 ? 'Getting water.' : s.state === 5 && s.visitUntil > s.t ? 'All needs met. Visiting its person.' : s.charging && s.state === 1 ? `Charging, ${s.B.toFixed(0)}%.` : s.state === 5 && s.feeling.valence < 0.25 ? (s.S < s.profile.thirst + 10 ? 'Will be thirsty soon.' : 'Battery running down.') : last ? last.text : 'All needs met.';
    $('stats').innerHTML = [[s.B.toFixed(0) + '%', 'battery now, lowest ' + st.minB.toFixed(0) + '%'], [s.S.toFixed(0) + '%', 'soil moisture now'], [s.dli.toFixed(1) + ' of ' + s.profile.dli, 'light today, mol/m²'], [st.thirstH.toFixed(1) + ' h', 'spent below its thirst line'], [st.waterings, 'waterings'], [st.asks, 'times it asked a person'], [st.dist.toFixed(0) + ' m', 'driven'], [(s.posErr * 100).toFixed(0) + ' cm', 'off from where it thinks it is']].map(([a, b]) => `<div><dt>${b}</dt><dd>${a}</dd></div>`).join('');
    const key = s.events.length + '/' + (s.events[s.events.length - 1] || {}).t; if (key !== drawText.key) { drawText.key = key; $('log').innerHTML = s.events.slice(-40).reverse().map(e => `<li><span>Day ${e.day}, ${clockText(e.hour)}</span>${esc(e.text)}</li>`).join('') || '<li><span></span>Nothing yet.</li>'; }
    if (drawText.state !== s.state) { drawText.state = s.state; document.querySelectorAll('#ladder li').forEach((l, i) => l.classList.toggle('on', i === s.state)); }
    const e = s.feeling, d = $('dot'); if (d) { d.setAttribute('cx', 320 + e.valence * 270); d.setAttribute('cy', 270 - e.arousal * 240); }
  }
  $('ladder').innerHTML = [['Fault', 'Both floor sensors lose the floor', 'Stop the wheels, look alarmed'], ['Critical', 'Battery below 20%', 'Go to the dock and charge to 97%'], ['Distress', 'Soil below the species’ thirst line, or it would be by morning', 'Ask a person; after 30 minutes use the water station'], ['Dormant', '21:00 to 06:00', 'Sleep on the dock'], ['Sun-seeking', 'Behind on today’s light', 'Drive to the brightest reachable spot'], ['Nominal', 'Nothing else is true', 'Rest, and visit its person now and then']].map(r => `<li><b>${r[0]}</b><span>${r[1]}</span><span>${r[2]}</span></li>`).join('');
  {
    const face = (x, y, v, a, name) => { const h = 5 + 11 * a; return `<g transform="translate(${x} ${y})"><rect x="-34" y="-22" width="68" height="44" rx="10" fill="#0e1418"/><g fill="#a9f08f"><ellipse cx="-13" cy="-4" rx="5" ry="${h / 2}"/><ellipse cx="13" cy="-4" rx="5" ry="${h / 2}"/></g><path d="M-8 ${11 - v * 2}Q0 ${11 + v * 7} 8 ${11 - v * 2}" stroke="#a9f08f" stroke-width="2.5" fill="none" stroke-linecap="round"/><text y="42" text-anchor="middle">${name}</text></g>`; };
    $('affect').innerHTML = `<g stroke="#fff" opacity=".45"><path d="M50 270H590M320 20V270"/></g><text x="50" y="292">Unhappy</text><text x="590" y="292" text-anchor="end">Happy</text><text x="328" y="30">Alert</text><text x="328" y="262">Calm</text>` + face(110, 60, -1, 1, 'Pleading') + face(130, 180, -.6, .4, 'Wilting') + face(400, 170, .5, .4, 'Content') + face(530, 70, 1, .8, 'Delighted') + '<circle id="dot" r="10" fill="#f5b301" stroke="#fff" stroke-width="2" cx="450" cy="180"/>';
    const DATA = { 'Lowest battery in the week, %': [['Snake plant', 20, 45], ['Golden pothos', 20, 44], ['Peace lily', 20, 39]], 'Daily light, % of what the plant wants': [['Snake plant', 88, 179], ['Golden pothos', 62, 142], ['Peace lily', 68, 155]] };
    $('compare').innerHTML = Object.entries(DATA).map(([t, rows], i) => `<div><h4>${t}</h4>${rows.map(r => `<div class="row"><span>${r[0]}</span><span class="pair"><i style="--v:${r[1] / [50, 185][i] * 100}">${r[1]}${r === rows[0] ? ' paper rules' : ''}</i><i style="--v:${r[2] / [50, 185][i] * 100}">${r[2]}${r === rows[0] ? ' version 2' : ''}</i></span></div>`).join('')}</div>`).join('');
    // cutaway: drawn once, labels either side
    const lab = (x, y, tx, ty, a, b, end) => `<path d="M${x} ${y}L${tx} ${ty}" stroke="#fff" stroke-width="1.5"/><circle cx="${x}" cy="${y}" r="4" fill="#fff"/><text x="${tx + (end ? -8 : 8)}" y="${ty + 1}" ${end ? 'text-anchor="end"' : ''} font-weight="600">${a}</text><text class="s" x="${tx + (end ? -8 : 8)}" y="${ty + 20}" ${end ? 'text-anchor="end"' : ''}>${b}</text>`;
    const lf = (a, l, c) => `<path transform="translate(450 150) rotate(${a})" d="M0 0C-22 ${-l * .4} -16 ${-l * .8} 0 ${-l}C16 ${-l * .8} 22 ${-l * .4} 0 0" fill="${c}"/>`;
    $('cut').innerHTML = [-68, -42, 60, 36, -18, 14].map((a, i) => lf(a, 118 + i * 5, ['#1f5c38', '#2f7d43', '#256b3c', '#3a8f4e', '#3f9a55', '#2f7d43'][i])).join('') +
      '<path d="M372 150H528L508 262H392Z" fill="#8c3a1f"/><path d="M380 166H520L505 258H395Z" fill="#4a2f1d"/><path d="M362 140H538V158H362Z" fill="#b5502d"/>' +
      '<path d="M345 268Q345 262 352 262H548Q555 262 555 268L566 372Q567 398 542 398H358Q333 398 334 372Z" fill="#fbfaf5"/><path d="M356 274H544L554 370Q554 387 540 387H360Q346 387 346 370Z" fill="#dfe6df"/>' +
      '<rect x="372" y="338" width="156" height="38" rx="6" fill="#f5b301"/><rect x="447" y="338" width="4" height="38" fill="#b98600"/><rect x="388" y="286" width="84" height="38" rx="4" fill="#17603f"/><rect x="400" y="293" width="30" height="24" fill="#c9d2cc"/><rect x="484" y="290" width="44" height="30" rx="4" fill="#0e1418"/><path d="M493 306Q506 318 519 306" stroke="#a9f08f" stroke-width="3" fill="none"/>' +
      '<rect x="420" y="172" width="10" height="66" rx="4" fill="#e9eef0"/><circle cx="550" cy="276" r="9" fill="#20282e"/><circle cx="378" cy="404" r="32" fill="#20282e"/><circle cx="378" cy="404" r="11" fill="#f5b301"/><circle cx="522" cy="404" r="32" fill="#20282e"/><circle cx="522" cy="404" r="11" fill="#f5b301"/><rect x="446" y="396" width="14" height="12" fill="#20282e"/><path d="M250 437H650" stroke="#fff" stroke-width="3"/>' +
      lab(425, 200, 300, 120, 'Soil probe', 'Capacitive type', 1) + lab(410, 305, 300, 230, 'ESP32-S3', 'Brain and Wi-Fi', 1) + lab(395, 357, 300, 322, 'Battery', '2 lithium cells, 22 Wh', 1) + lab(378, 404, 300, 412, 'Wheel motors', 'With encoders', 1) +
      lab(552, 274, 620, 130, 'Camera', 'Reads tags on the walls') + lab(520, 300, 620, 214, 'Face', 'OLED screen') + lab(556, 340, 620, 298, 'Distance sensor', 'Sees feet and furniture') + lab(453, 404, 620, 382, 'Floor sensors', 'Stop at stairs, notice lifting');
  }

  /* ---------- main loop ---------- */
  const active = () => sim.busy || sim.pour > 0 || sim.fault > 0 || sim.p.task || sim.joy > 0.9 || (sim.asking && !sim.p.out && sim.goal && sim.goal.face);
  let last = performance.now(), textAt = 0, chartAt = 0;
  function drawAll() { drawText(); drawChart(); }
  function frame(now) {
    const dt = Math.min((now - last) / 1000, 0.1); last = now;
    if (playing) {
      const v = $('speed').value, want = v === 'auto' ? (sim.pour > 0 || sim.fault > 0 || sim.joy > 0.95 ? 1.6 : sim.asking && sim.goal && sim.goal.face && !sim.busy ? 25 : active() ? 5 : 1100) : +v;
      rate = v === 'auto' ? (want < rate ? want : Math.min(want, rate * (1 + dt * 5))) : want; // slow at once, speed up gently
      let left = rate * dt; const stop = performance.now() + 24;
      while (left > 1e-6 && performance.now() < stop) for (let i = 0; i < 40 && left > 1e-6; i++) { left -= sim.step(left); if (v === 'auto' && rate > 30 && active()) { left = 0; rate = 5; } }
    }
    if (view) view.render(playing ? dt : 0.0001);
    if (now - textAt > 150) { textAt = now; drawText(); }
    if (now - chartAt > 700 && !document.hidden) { chartAt = now; if (!hover) drawChart(); }
    if (!api.film) requestAnimationFrame(frame);
  }
  const api = window.FloraApp = { get sim() { return sim; }, get view() { return view; }, set(o) { Object.assign(opts, JSON.parse(JSON.stringify(W.DEFAULTS)), o); restart(); }, film: q.has('film'), SCENES };
  const sizer = new ResizeObserver(() => drawChart()); sizer.observe(chart);
  showSettings(); drawAll(); if (view) view.render(0);
  if (!api.film) requestAnimationFrame(frame);
}
