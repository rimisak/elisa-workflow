// Golden check: plateEntryGen output on a synthetic plate must not change when the layout code is refactored.
// `node tests/golden.js` compares with tests/golden-plate.json; `node tests/golden.js --write` regenerates it.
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
    if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) break;
  }
  return appJs.slice(i, k + 1);
}
const names = ['DEFAULT_FIT', 'STD_CON_FLOOR', 'roundCon', 'clampED50', 'model4PL', 'solveGaussian', 'levenbergMarquardt', 'inverse4PL',
  'estimateIC50', 'fitBest4PL', 'stdFitConfig', 'stdFitPoints', 'sampleChoicePoint', 'calculateConcentrations',
  'exKey', 'layoutFor', 'uniqDoses', 'getSeries', 'ec50Gen', 'plateEntryGen', 'drain', ...(appJs.includes('function plateLayout(') ? ['plateLayout', 'exclCells'] : [])];
const api = new Function(names.map(grab).join('\n') + `\nreturn {${names.join(',')}};`)();
const SA = Array.from({length: 8}, (_, i) => 50 * Math.pow(3, i));
const ST = Array.from({length: 8}, (_, i) => 1000 / Math.pow(5, i));
const curve = (b, t, ic, h, xs) => xs.map(v => b + (t - b) / (1 + Math.pow(v / ic, h)));
const grid = Array.from({length: 29}, () => Array(14).fill(''));
grid[7] = ['', 'blank', 's1', 's2', 's3', 's3', 's5', 's6', 's7', 's8', 's9', 's10', 'standard', ''];
for (let c = 1; c <= 12; c++) {
  const nm = grid[7][c];
  const y = nm === 'standard' ? curve(0.03, 2.8, 120, -1, ST) : nm === 'blank' ? Array(8).fill(0.04) : curve(0.03, 2.6, 60 * c, 1, SA);
  y.forEach((v, i) => { grid[9 + i][c] = Math.round((v + 0.01 * Math.sin(c * 7 + i * 3)) * 1000) / 1000; });
}
const meta = {seriesSA: SA, seriesST: ST, conDiv: 1000, universalStd: null};
const excl = new Set([api.exKey(0, 3, 2), api.exKey(0, 12, 7)]);
const r = api.drain(api.plateEntryGen(grid, 0, meta, api.DEFAULT_FIT, excl, () => {}));
const out = JSON.stringify(r, (k, v) => typeof v === 'number' ? Math.round(v * 1e9) / 1e9 : v, 1);
const f = path.join(__dirname, 'golden-plate.json');
if (process.argv.includes('--write')) { fs.writeFileSync(f, out); console.log('written', out.length); }
else { const ok = fs.readFileSync(f, 'utf8') === out; console.log(ok ? 'ok   golden plate unchanged' : 'FAIL golden plate differs'); if (!ok) process.exitCode = 1; }
// exclusion keys map back to the grid cells that get struck through (plate 0, series 3 dose 2 -> row 11, col 3)
if (api.exclCells) {
  const cells = api.exclCells(grid, excl);
  const ok = cells.size === 2 && cells.has('11|3') && cells.has('16|12');
  console.log(ok ? 'ok   excluded wells map to grid cells' : 'FAIL exclCells ' + [...cells]);
  if (!ok) process.exit(1);
}
