// Regression checks for the fitting core. No dependencies: `node tests/run.js`.
// The app is one HTML file, so the pure functions are cut out of index.html by name and evaluated here.
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(process.argv[2] || path.join(__dirname, '..', 'index.html'), 'utf8');
const app = src.slice(src.indexOf('<script>', src.indexOf('Dual licenced')) + 8);
const appJs = app.slice(app.indexOf('<script>') + 8);   // third <script>: the app itself

// Returns the source of a top-level `function name(...) {...}` or `const NAME = ...;` by brace matching.
function grab(name) {
  const c = appJs.match(new RegExp(`^const ${name} *=[\\s\\S]*?;[ \\t]*$`, 'm'));
  if (c) return c[0];
  const i = appJs.search(new RegExp(`^(async )?function\\*? ${name}\\(`, 'm'));
  if (i < 0) throw new Error('not found: ' + name);
  let depth = 0, k = appJs.indexOf('{', i), str = null;
  for (; k < appJs.length; k++) {
    const ch = appJs[k];
    if (str) { if (ch === '\\') k++; else if (ch === str) str = null; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { str = ch; continue; }
    if (ch === '/' && appJs[k + 1] === '/') { k = appJs.indexOf('\n', k); continue; }
    if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) break;
  }
  return appJs.slice(i, k + 1);
}
const names = ['DEFAULT_FIT', 'ADAPT_MAX_OD', 'STD_CON_FLOOR', 'roundCon', 'clampED50', 'model4PL', 'solveGaussian', 'levenbergMarquardt', 'inverse4PL',
  'estimateIC50', 'fitBest4PL', 'stdFitConfig', 'stdFitPoints', 'sampleChoicePoint', 'calculateConcentrations', 'adaptFitDefaults',
  'exKey', 'getSeries', 'ec50Gen', 'drain', 'plateBounds', 'plateEntryGen'];
const api = new Function(names.map(grab).join('\n') + `\nreturn {${names.join(',')}};`)();

let failed = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) failed++; };
const near = (a, b, tol) => Math.abs(a - b) <= tol * Math.abs(b);
const clone = o => JSON.parse(JSON.stringify(o));
const x = Array.from({length: 8}, (_, i) => 50 * Math.pow(3, i));
const curve = (b, t, ic, h) => x.map(v => b + (t - b) / (1 + Math.pow(v / ic, h)));

// 1. 4PL recovers ED50 on clean curves, including a low-signal assay.
for (const tr of [[0.03, 2.8, 300, 1], [0.03, 2.2, 40, 0.8], [0.02, 1.2, 300, 1], [0.0, 0.8, 900, 1.3]]) {
  const y = curve(...tr), meta = {fit: clone(api.DEFAULT_FIT), fromSheet: [0, 0, 0, 0]};
  const grid = Array.from({length: 29}, () => Array(14).fill(''));
  y.forEach((v, i) => { for (let c = 1; c <= 12; c++) grid[9 + i][c] = v; });
  api.adaptFitDefaults(meta, grid, 1);
  const f = api.fitBest4PL(x, y, meta.fit);
  check(near(f[2], tr[2], 0.03), `ED50 recovered for truth ${JSON.stringify(tr)} -> ${f[2].toFixed(1)}`);
}

// 2. adaptFitDefaults only acts on low-signal runs and respects bounds the user set.
{
  const mk = scale => { const g = Array.from({length: 29}, () => Array(14).fill('')); curve(0.03, 2.8, 300, 1).forEach((v, i) => { for (let c = 1; c <= 12; c++) g[9 + i][c] = v * scale; }); return g; };
  const run = (scale, set) => { const m = {fit: clone(api.DEFAULT_FIT), fromSheet: set}; return [api.adaptFitDefaults(m, mk(scale), 1), m.fit]; };
  check(run(1, [0, 0, 0, 0])[0] === '', 'strong signal keeps the built-in bounds');
  check(run(0.3, [0, 0, 0, 0])[0] !== '', 'weak signal adapts the bounds');
  const [note, fit] = run(0.3, [0, 1, 0, 0]);
  check(fit.lower[1] === api.DEFAULT_FIT.lower[1] && note !== '', 'a top bound set by the user is not touched');
}

// 3. The standard well reads back its own starting concentration for any standard dilution factor, even when
//    the first well is excluded (the old code assumed a 1:5 series there).
for (const dil of [2, 3, 5]) {
  const seriesST = Array.from({length: 8}, (_, i) => 1000 / Math.pow(dil, i));
  const rising = seriesST.map(c => 0.03 + (2.8 - 0.03) / (1 + Math.pow(c / 120, -1)));
  rising[0] = null;   // first standard well excluded: the first usable well is the 2nd dilution
  const series = new Map([['standard', rising], ['s1', curve(0.03, 2.8, 300, 1)]]);
  const r = api.calculateConcentrations(series, seriesST, [50, 150, 450, 1350, 4050, 12150, 36450, 109350], api.DEFAULT_FIT, null, 1000);
  check(near(r.conRow[1], 1, 0.05), `standard dilution 1:${dil}: standard reads ${r.conRow[1]} ug/mL (expected 1)`);
}

// 4. Samples are read off inside the standard's quantifiable window, not at a fixed 1.5 OD.
{
  const seriesST = Array.from({length: 8}, (_, i) => 1000 / Math.pow(3, i));
  const rising = (top) => seriesST.map(c => 0.03 + (top - 0.03) / (1 + Math.pow(c / 120, -1)));
  const SA = [50, 150, 450, 1350, 4050, 12150, 36450, 109350];
  const run = (top, sample, fc) => api.calculateConcentrations(new Map([['standard', rising(top)], ['s1', sample]]), seriesST, SA, fc || api.DEFAULT_FIT, null, 1000);
  const hi = run(3.0, [2.6, 2.0, 1.2, 0.6, 0.3, 0.15, 0.08, 0.05]);
  check(hi.sampleChoices[1].chosenVal === 2.6, `standard up to 3 OD: reads the 2.6 OD point (chose ${hi.sampleChoices[1].chosenVal})`);
  const fl = clone(api.DEFAULT_FIT); fl.lower[1] = 1.0; fl.p0[1] = 1.2; fl.upper[1] = 1.4;   // bounds adapted to a low-signal assay
  const lo = run(1.2, [1.4, 1.1, 0.6, 0.3, 0.15, 0.08, 0.05, 0.04], fl);
  check(lo.sampleChoices[1].chosenVal < 1.2 && lo.sampleChoices[1].chosenVal > 0.5, `standard up to 1.2 OD: skips the 1.4 OD point (chose ${lo.sampleChoices[1].chosenVal})`);
  const over = run(3.0, [2.95, 2.95, 2.95, 2.95, 2.95, 2.95, 2.95, 2.95]);
  check(over.sampleChoices[1].over && over.sampleChoices[1].chosenVal === over.stdRange.highOD, 'all readings above the ceiling: the ceiling is the stand-in');
  const fc = clone(api.DEFAULT_FIT); fc.odCeiling = 1.5;
  check(run(3.0, [2.6, 2.0, 1.2, 0.6, 0.3, 0.15, 0.08, 0.05], fc).sampleChoices[1].chosenVal === 1.2, 'an explicit ceiling OD overrides the automatic one');
}

// 5. Single-dilution samples (kit layout): one reading at dose step 0, read off the standard, no ED50 and no failed fit.
{
  const seriesST = Array.from({length: 8}, (_, i) => 1000 / Math.pow(2, i)), SA = Array.from({length: 8}, (_, i) => 2 * Math.pow(3, i));
  const std = [0.05, 2.6, 300, -1.1], od = c => std[0] + (std[1] - std[0]) / (1 + Math.pow(c / std[2], std[3]));
  const grid = Array.from({length: 29}, () => Array(14).fill(''));
  grid[7] = ['', 'blank', 'U1', 'U2', '', '', '', '', '', '', '', '', 'standard', ''];
  seriesST.forEach((c, i) => { grid[9 + i][12] = od(c); grid[9 + i][1] = 0.05; });
  grid[9][2] = od(125);   // U1 reads like 125 ng/mL at 1:2 → 250 ng/mL = 0.25 µg/mL
  grid[9][3] = od(60);
  const meta = {seriesST, seriesSA: SA, conDiv: 1000, universalStd: null};
  const e = api.drain(api.plateEntryGen(grid, 0, meta, api.DEFAULT_FIT, new Set(), () => {}));
  const u1 = e.plateChart.samples.find(q => q.name === 'U1');
  check(u1 && u1.single && !u1.params && u1.points.length === 1, 'single-dilution sample: one point, marked single, no curve');
  check(near(e.conRow[2], 0.25, 0.03), `single-dilution sample read off the standard x its dilution: ${e.conRow[2]} ug/mL (expected 0.25)`);
  check(e.ec50Row[2] === '/' && near(e.conRow[3], 0.12, 0.03), `second unknown: ED50 "/", concentration ${e.conRow[3]} (expected 0.12)`);
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
