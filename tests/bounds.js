// Per-plate bottom/top bounds (plateBounds) vs the fixed built-in bounds: `node tests/bounds.js`.
// Simulated plates (10 samples + blank, 4PL truth, 1.5 % multiplicative + 0.004 OD additive noise) with different
// assay ranges; compares ED50 recovery of the fixed defaults and of the per-plate bounds. Exit code 1 on a failed check.
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const app = src.slice(src.indexOf('<script>', src.indexOf('Dual licenced')) + 8);
const appJs = app.slice(app.indexOf('<script>') + 8);
function grab(name) {
  const c = appJs.match(new RegExp(`^const ${name} *=[\\s\\S]*?;[ \\t]*$`, 'm'));
  if (c) return c[0];
  const i = appJs.search(new RegExp(`^(async )?function\\*? ${name}\\(`, 'm'));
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
const names = ['DEFAULT_FIT', 'model4PL', 'solveGaussian', 'levenbergMarquardt', 'inverse4PL', 'estimateIC50', 'fitBest4PL', 'plateBounds'];
const api = new Function(names.map(grab).join('\n') + `\nreturn {${names.join(',')}};`)();

let seed = 12345;
const rnd = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
const x = Array.from({length: 8}, (_, i) => 50 * Math.pow(3, i));
const clone = o => JSON.parse(JSON.stringify(o));
const median = a => { const b = a.slice().sort((p, q) => p - q), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };

function plate(BOT, TOP, noiseOD = 0.004) {
  const truth = [], series = new Map();
  for (let s = 0; s < 10; s++) {
    const ic = 250 * Math.exp(1.3 * rnd()), h = 1.0 + 0.4 * rnd();
    truth.push(ic);
    series.set('sample ' + (s + 1), x.map(v => (BOT + (TOP - BOT) / (1 + Math.pow(v / ic, h))) * Math.exp(0.015 * gauss()) + noiseOD * gauss()));
  }
  series.set('blank0', x.map(() => BOT + noiseOD * gauss()));
  return {series, truth};
}
function medianLogError(BOT, TOP, mode, plates = 25) {
  const errs = [];
  for (let k = 0; k < plates; k++) {
    const {series, truth} = plate(BOT, TOP);
    const fc = clone(api.DEFAULT_FIT); fc.userSet = [false, false, false, false];
    const use = mode === 'plate' ? api.plateBounds(series, fc) : fc;
    for (let s = 0; s < 10; s++) {
      const y = series.get('sample ' + (s + 1));
      try { const p = api.fitBest4PL(x, y, use); errs.push(Math.abs(Math.log(p[2] / truth[s]))); } catch (_) { errs.push(3); }
    }
  }
  return median(errs);
}

let failed = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) failed++; };
console.log('median |ln(fitted ED50 / true ED50)|, fixed bounds vs per-plate bounds');
const rows = [];
for (const [label, BOT, TOP] of [['like the built-in assay (bottom 0.03, top 2.6)', 0.03, 2.6], ['baseline near 0 (after 450-570)', 0.0, 2.6], ['top reaches only 1.8 OD', 0.03, 1.8],
    ['top reaches only 1.2 OD', 0.02, 1.2], ['top 3.2 OD', 0.03, 3.2], ['raised baseline 0.08', 0.08, 2.4]]) {
  seed = 777;
  const a = medianLogError(BOT, TOP, 'fixed'); seed = 777;
  const b = medianLogError(BOT, TOP, 'plate');
  rows.push([label, a, b]);
  console.log(`  ${label.padEnd(48)} fixed ${a.toFixed(4)}   per-plate ${b.toFixed(4)}`);
}
// Per-plate bounds must not be clearly worse anywhere, and clearly better where the fixed ones do not fit the assay.
rows.forEach(([label, a, b]) => check(b <= a * 1.15 + 0.003, 'not worse: ' + label));
const by = l => rows.find(r => r[0].startsWith(l));
check(by('top reaches only 1.8')[2] < by('top reaches only 1.8')[1], 'better when the top reaches only 1.8 OD');
check(by('baseline near 0')[2] < by('baseline near 0')[1] * 1.0 + 0.0005, 'baseline near 0: at least as good');

// Guards
const flat = new Map([['sample 1', x.map(() => 0.1)], ['blank0', [0.05, 0.9, 0.04, 0.5, 0.2, 0.7, 0.1, 0.8]]]);
const g = clone(api.DEFAULT_FIT);
const o = api.plateBounds(flat, g);
check(o.lower[0] === g.lower[0] && o.upper[0] === g.upper[0], 'scattered or high blanks keep the plate-wide bottom bound');
const off = clone(api.DEFAULT_FIT); off.dataBounds = false;
check(api.plateBounds(plate(0.03, 2.6).series, off) === off, 'dataBounds false returns the settings unchanged');
const set = clone(api.DEFAULT_FIT); set.userSet = [true, true, false, false];
check(api.plateBounds(plate(0.03, 2.6).series, set) === set, 'bottom and top set by the user: unchanged');
const topOnly = clone(api.DEFAULT_FIT); topOnly.userSet = [false, true, false, false];
const t = api.plateBounds(plate(0.03, 2.6).series, topOnly);
check(t.lower[1] === topOnly.lower[1] && t.upper[1] === topOnly.upper[1] && t.upper[0] !== topOnly.upper[0], 'a user-set top is kept while the bottom still follows the blanks');
console.log(failed ? '\nFAILED' : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
