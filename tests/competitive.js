// Competitive ELISA (OD falls with concentration): `node tests/competitive.js`.
// Synthetic plates only. A competitive plate has a falling standard and samples that rise with dilution; the fit
// must detect that from the standard, mirror the Hill ranges, read samples off upwards from the floor and swap
// the < / > limits. A sandwich plate must come out exactly as before. Exit code 1 on a failed check.
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const app = src.slice(src.indexOf('<script>', src.indexOf('Dual licenced')) + 8);
const appJs = app.slice(app.indexOf('<script>') + 8);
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
    if (ch === '{') depth++; else if (ch === '}' && --depth === 0) break;
  }
  return appJs.slice(i, k + 1);
}
// OUTLIER / EDGE are multi-line object literals; grab them by brace matching like functions.
function grabConst(name) {
  const i = appJs.search(new RegExp(`^const ${name} *= *\\{`, 'm'));
  let depth = 0, k = appJs.indexOf('{', i);
  for (; k < appJs.length; k++) { if (appJs[k] === '{') depth++; else if (appJs[k] === '}' && --depth === 0) break; }
  return appJs.slice(i, k + 1) + ';';
}
const names = ['DEFAULT_FIT', 'STD_CON_FLOOR', 'model4PL', 'solveGaussian', 'levenbergMarquardt', 'inverse4PL', 'exKey', 'getSeries', 'estimateIC50',
  'fitBest4PL', 'clampED50', 'roundCon', 'ec50Gen', 'drain', 'stdFitPoints', 'sampleChoicePoint', 'stdFitConfig', 'calculateConcentrations',
  'assayDirection', 'spearman', 'competitiveFc', 'plateBounds', 'plateEntryGen', 'fitImpact', 'suggestOutliers', 'suggestEdgeEffect'];
const api = new Function(grabConst('OUTLIER') + '\n' + grabConst('EDGE') + '\n' + names.map(grab).join('\n') + `\nreturn {${names.join(',')}};`)();

let failed = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) failed++; };
const clone = o => JSON.parse(JSON.stringify(o));
let seed = 4242;
const rnd = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());

const seriesST = Array.from({length: 8}, (_, i) => 1000 / Math.pow(3, i));   // ng/mL, row A highest
const seriesSA = Array.from({length: 8}, (_, i) => 50 * Math.pow(3, i));
const meta = {seriesST, seriesSA, conDiv: 1000, universalStd: null};
// Truth: OD = f(concentration in the well). Sandwich rises with concentration, competitive falls.
const odOf = (conc, competitive) => competitive
  ? 0.12 + (1.8 - 0.12) / (1 + Math.pow(conc / 40, 1.1))        // B0 1.8 OD, NSB 0.12 OD, IC50 40 ng/mL
  : 0.03 + (2.6 - 0.03) / (1 + Math.pow(conc / 120, -1.0));
const stock = [2000, 8000, 30000, 120000, 500000, 4000, 15000, 60000, 250000, 1e6];   // ng/mL in the neat samples
function plateGrid(competitive, noise = 0.01) {
  const g = Array.from({length: 29}, () => Array(14).fill(''));
  const names = [...stock.map((_, i) => 'S' + (i + 1)), 'blank', 'standard'];
  names.forEach((n, c) => g[7][c + 1] = n);
  for (let r = 0; r < 8; r++) {
    stock.forEach((s, c) => g[9 + r][c + 1] = odOf(s / seriesSA[r], competitive) * Math.exp(noise * gauss()));
    g[9 + r][11] = (competitive ? 0.11 : 0.03) + 0.004 * gauss();
    g[9 + r][12] = odOf(seriesST[r], competitive) * Math.exp(noise * gauss());
  }
  return g;
}
const run = (grid, fc) => api.drain(api.plateEntryGen(grid, 0, meta, fc || clone(api.DEFAULT_FIT), new Set(), () => {}));
const reportedCon = (e, c) => e.conRow[c];   // column 1..10 = S1..S10, µg/mL
const errOf = (e, c) => Math.abs(Math.log(reportedCon(e, c) / (stock[c - 1] / 1000)));
const median = a => { const b = a.slice().sort((p, q) => p - q), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
// Samples whose dilution ladder crosses the standard's quantifiable window, i.e. which should be recoverable.
const readable = c => seriesSA.some(d => { const conc = stock[c - 1] / d; return conc > 3 && conc < 600; });

// 1. Direction detection from the standard wells.
{
  const fall = seriesST.map(c => odOf(c, true)), rise = seriesST.map(c => odOf(c, false));
  check(api.assayDirection(fall, seriesST, api.DEFAULT_FIT) === 'competitive', 'falling standard -> competitive');
  check(api.assayDirection(rise, seriesST, api.DEFAULT_FIT) === 'sandwich', 'rising standard -> sandwich');
  check(api.assayDirection(seriesST.map(() => 0.05), seriesST, api.DEFAULT_FIT) === 'sandwich', 'flat standard (not pipetted) -> sandwich');
  check(api.assayDirection([null, null, 0.5, 0.4, null, null, null, null], seriesST, api.DEFAULT_FIT) === 'sandwich', 'too few standard readings -> sandwich');
  check(api.assayDirection(rise, seriesST, {...api.DEFAULT_FIT, assay: 'competitive'}) === 'competitive', 'user setting wins over the data');
  check(api.assayDirection(rise, seriesST, api.DEFAULT_FIT, [0.1, 1.8, 40, 1.1]) === 'competitive', 'a borrowed curve brings its direction');
  // No usable standard: the samples decide (3 in 4 of the clear ones rising with dilution), one reversed sample does not.
  const fcS = {...api.DEFAULT_FIT, sampleAxis: seriesSA}, flat = seriesST.map(() => 0.05);
  const up = seriesSA.map(d => odOf(20000 / d, true)), down = seriesSA.map(d => odOf(20000 / d, false));
  const samples = k => new Map(Array.from({length: 8}, (_, i) => ['S' + i, i < k ? up : down]));
  check(api.assayDirection(flat, seriesST, fcS, null, samples(8)) === 'competitive', 'flat standard, samples rising with dilution -> competitive');
  check(api.assayDirection(flat, seriesST, fcS, null, samples(1)) === 'sandwich', 'flat standard, one reversed sample -> sandwich');
  check(api.assayDirection(rise, seriesST, fcS, null, samples(8)) === 'sandwich', 'a usable standard outranks the samples');
}

// 2. Mirrored Hill ranges.
{
  const c = api.competitiveFc(clone(api.DEFAULT_FIT), new Map()), sf = api.stdFitConfig(c), ss = api.stdFitConfig(api.DEFAULT_FIT);
  check(c.lower[3] < 0 && c.upper[3] < 0 && sf.lower[3] > 0 && sf.upper[3] > 0, 'competitive: sample Hill negative, standard Hill positive');
  check(ss.lower[3] < 0 && ss.upper[3] < 0, 'sandwich: standard Hill still negative');
  check(api.competitiveFc(c) === c, 'competitiveFc is idempotent');
}

// 3. A competitive plate: concentrations recovered, no edge-effect suggestions on the rising samples.
{
  seed = 4242;
  const e = run(plateGrid(true)), pc = e.plateChart;
  check(pc.fc && pc.fc.competitive, 'competitive plate is fitted as competitive');
  check(pc.std.params[3] > 0, `standard fitted falling (Hill ${pc.std.params[3].toFixed(2)})`);
  check(Math.abs(Math.log(pc.std.params[2] / 40)) < 0.15, `standard IC50 recovered (${pc.std.params[2].toFixed(1)} vs 40)`);
  const cols = stock.map((_, i) => i + 1).filter(readable), err = median(cols.map(c => errOf(e, c)));
  check(err < 0.1, `sample concentrations recovered: median |ln error| ${err.toFixed(3)} over ${cols.length} samples`);
  check(pc.samples.every(s => !s.params || s.params[3] < 0), 'sample curves fitted rising with dilution');
  const edgeSug = pc.samples.flatMap(s => api.suggestOutliers(s.points, s.params, pc.fc, false, pc.std.range.highOD));
  check(edgeSug.length === 0, `no outliers suggested on a clean competitive plate (${edgeSug.length})`);

  // Without the fix (forced sandwich) the same plate is wrong: this is the silent misfit the change removes.
  seed = 4242;
  const old = run(plateGrid(true), {...clone(api.DEFAULT_FIT), assay: 'sandwich'});
  const errOld = median(cols.map(c => errOf(old, c)));
  check(errOld > 5 * err && errOld > 0.3, `forced sandwich misfits the competitive plate (median |ln error| ${errOld.toFixed(3)})`);
}

// 4. Limits: a very concentrated sample sits at the floor (OD low) -> '>', a sample with almost no analyte -> '<'.
{
  const base = clone(api.DEFAULT_FIT); base.lower[1] = 1.0; base.p0[1] = 1.5;   // top below the built-in 1.9 OD (plateBounds does this on a real plate)
  const fc = api.competitiveFc(base, new Map());
  const std = seriesST.map(c => odOf(c, true));
  const hiSample = seriesSA.map(() => 0.121), loSample = seriesSA.map(() => 1.79);
  const r = api.calculateConcentrations(new Map([['standard', std], ['hi', hiSample], ['lo', loSample]]), seriesST, seriesSA, fc, null, 1000);
  const [, hi, lo] = r.sampleChoices;
  check(r.stdRange.competitive && hi.over && hi.chosenVal === r.stdRange.lowOD, 'every reading below the floor: floor is the stand-in, marked over');
  check(lo.chosenVal === 1.79 && !lo.over, 'least-diluted reading inside the window is used');
  // limitInfo's rule, restated: competitive -> over or <= floor is '>', >= ceiling is '<'.
  check(lo.chosenVal >= r.stdRange.highOD, 'near-B0 sample sits above the ceiling (reported "<" by limitInfo)');
}

// 5. Sandwich plates are unchanged by the new code path.
{
  seed = 99;
  const e = run(plateGrid(false));
  seed = 99;
  const forced = run(plateGrid(false), {...clone(api.DEFAULT_FIT), assay: 'sandwich'});
  check(!e.plateChart.fc || !e.plateChart.fc.competitive, 'sandwich plate stays sandwich');
  check(JSON.stringify(e.conRow) === JSON.stringify(forced.conRow), 'auto and forced sandwich give identical results');
  const cols = stock.map((_, i) => i + 1).filter(readable), err = median(cols.map(c => errOf(e, c)));
  check(err < 0.1, `sandwich concentrations recovered: median |ln error| ${err.toFixed(3)}`);
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
