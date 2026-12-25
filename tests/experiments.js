/* npm run experiments
 * Same homes, same plants, same noise: the paper's rules against the upgraded brain. */
'use strict';
const C = require('../js/core.js'), W = require('../js/world.js');
const DAYS = 7, rows = [];
for (const species of ['snake', 'pothos', 'lily']) for (const brain of ['paper', 'v2']) {
  const a = { n: 0, asks: 0, thirst: 0, minB: 100, dist: 0, light: 0, bumps: 0, wat: 0 };
  for (const room of Object.keys(W.ROOMS)) for (let seed = 1; seed <= 5; seed++) {
    const s = new W.Sim({ species, brain, room, seed, routine: 'work' }); s.advance(DAYS * 86400);
    a.n++; a.thirst += s.stats.thirstH / DAYS; a.minB = Math.min(a.minB, s.stats.minB); a.dist += s.stats.dist / DAYS; a.asks += s.stats.asks / DAYS;
    a.light += s.stats.light / DAYS / s.profile.dli * 100; a.bumps += s.stats.bumps; a.wat += s.stats.waterings / DAYS;
  }
  rows.push({ plant: C.SPECIES[species].name, brain, 'hours thirsty / day': (a.thirst / a.n).toFixed(2), 'waterings / day': (a.wat / a.n).toFixed(2), 'light, % of need': (a.light / a.n).toFixed(0), 'lowest battery %': a.minB.toFixed(0), 'metres driven / day': (a.dist / a.n).toFixed(0), 'metres per touch': (a.dist * DAYS / Math.max(a.bumps, 1)).toFixed(0) });
}
console.log(`${DAYS} days, 3 rooms, 5 seeds each (${rows.length * 15} runs)`); console.table(rows);
