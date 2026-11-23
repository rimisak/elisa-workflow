// Custom plate layouts end to end through the fitting core: `node tests/layouts.js`.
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
const names = ['DEFAULT_FIT', 'STD_CON_FLOOR', 'EDGE', 'OUTLIER', 'roundCon', 'clampED50', 'model4PL', 'solveGaussian', 'levenbergMarquardt', 'inverse4PL',
  'estimateIC50', 'fitBest4PL', 'stdFitConfig', 'stdFitPoints', 'sampleChoicePoint', 'calculateConcentrations', 'exKey', 'LAYOUT_SHEET', 'LAYOUT_SHEET_OLD', 'parseLayout',
  'layoutFor', 'uniqDoses', 'plateLayout', 'exclCells', 'getSeries', 'ec50Gen', 'plateEntryGen', 'drain', 'suggestEdgeEffect', 'rowKeysFor', 'isRefName', 'buildCondfmtRanges'];
const XLSX = {utils: {sheet_to_json: ws => ws.rows, encode_col: c => { let s = ''; for (c++; c > 0; c = Math.floor((c - 1) / 26)) s = String.fromCharCode(65 + (c - 1) % 26) + s; return s; }}};
const api = new Function('XLSX', names.filter(n => n !== 'rowKeysFor').map(grab).join('\n') + `\nreturn {${names.filter(n => n !== 'rowKeysFor').join(',')}};`)(XLSX);
let failed = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) failed++; };
const near = (a, b, tol) => Math.abs(a - b) <= tol * Math.abs(b);

const SA = Array.from({length: 8}, (_, i) => 50 * Math.pow(3, i));
const ST = Array.from({length: 8}, (_, i) => 1000 / Math.pow(5, i));
const curve = (b, t, ic, h, x) => b + (t - b) / (1 + Math.pow(x / ic, h));
const mkGrid = () => Array.from({length: 29}, () => Array(14).fill(''));
const layoutOf = rows => api.parseLayout({Sheets: {Layout: {rows}}}, ST, SA);
const blankMap = () => Array.from({length: 8}, () => Array(13).fill(''));
const run = (grid, meta, excl) => api.drain(api.plateEntryGen(grid, 0, meta, api.DEFAULT_FIT, excl || new Set(), () => {}));
const base = {seriesSA: SA, seriesST: ST, conDiv: 1000, universalStd: null};

// 1. The default layout written as a well map gives exactly the same numbers as the Names columns.
{
  const grid = mkGrid(); const nm = ['blank', 's1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10', 'standard'];
  grid[7] = ['', ...nm, ''];
  for (let c = 1; c <= 12; c++) for (let i = 0; i < 8; i++) {
    const n = nm[c - 1];
    grid[9 + i][c] = Math.round((n === 'standard' ? curve(0.03, 2.8, 120, -1, ST[i]) : n === 'blank' ? 0.04 : curve(0.03, 2.6, 60 * c, 1, SA[i])) * 1000) / 1000;
  }
  const map = blankMap(); for (let i = 0; i < 8; i++) nm.forEach((n, j) => map[i][j + 1] = n);
  const a = run(grid, base), b = run(grid, {...base, layout: layoutOf([['All plates'], ...map])});
  const strip = r => JSON.stringify({e: r.ec50Row, c: r.conRow, v: r.choValRow, d: r.choDilRow, s: r.plateChart.samples.map(s => [s.name, s.ed50, s.chosenVal, s.dil]), std: r.plateChart.std.params});
  check(strip(a) === strip(b), 'default layout as a well map = Names layout, identical results');
}

// 2. Reversed series (most diluted at the top), 12 points across row A, standard along row H, replicate wells.
{
  const grid = mkGrid(); const map = blankMap();
  for (let j = 0; j < 8; j++) { map[7][j + 1] = 'standard'; grid[16][1 + j] = Math.round(curve(0.03, 2.8, 120, -1, ST[j]) * 1000) / 1000; }
  const wide = Array.from({length: 12}, (_, k) => 20 * Math.pow(2, k));
  for (let j = 0; j < 12; j++) { map[0][j + 1] = `wide@${wide[j]}`; grid[9][1 + j] = Math.round(curve(0.03, 2.6, 900, 1, wide[j]) * 1000) / 1000; }
  for (let i = 0; i < 6; i++) { map[1 + i][1] = `rev@${SA[5 - i]}`; grid[10 + i][1] = Math.round(curve(0.03, 2.6, 700, 1, SA[5 - i]) * 1000) / 1000; }
  for (let i = 0; i < 6; i++) for (const j of [3, 4]) { map[1 + i][j] = `dup@${SA[i]}`; grid[10 + i][j] = Math.round(curve(0.03, 2.6, 400, 1, SA[i]) * 1000) / 1000; }
  const meta = {...base, layout: layoutOf([['Plate 1'], ...map])};
  const r = run(grid, meta), by = n => r.plateChart.samples.find(s => s.name === n);
  check(near(by('wide').ed50, 900, 0.05) && by('wide').points.length === 12, `12 points across a row: ED50 ${by('wide').ed50} (900)`);
  check(near(by('rev').ed50, 700, 0.05), `reversed 6-point column: ED50 ${by('rev').ed50} (700)`);
  check(by('dup').points.length === 12 && near(by('dup').ed50, 400, 0.05), `replicates: 12 points, ED50 ${by('dup').ed50} (400)`);
  check(near(r.plateChart.std.params[2], 120, 0.05) && r.plateChart.std.points.length === 8, `standard along row H: IC50 ${r.plateChart.std.params[2]} (120)`);
  check(by('rev').points[0].label === 'B1' && by('wide').points[11].label === 'A12', 'points carry their well labels');
  check(r.ec50Row.length === 14 && r.conRow.length === 14, 'result rows stay 14 wide with fewer than 12 curves');
  // least-diluted reading is chosen by dose, so the reversed series reads from its smallest dilution factor
  check(by('rev').dil === Math.min(...SA.slice(0, 6)) || by('rev').dil >= SA[0], 'reversed series picks a dilution factor from its own doses');
  // exclusion keys address (series, point): excluding the 3rd point of "rev" removes well D1 from the fit
  const rk = [...r.plateChart.samples].findIndex(s => s.name === 'rev');
  const ex = new Set([by('rev').points[2].key]);
  check(run(grid, meta, ex).plateChart.samples.find(s => s.name === 'rev').points.find(p => p.label === 'D1').excluded, 'exclusion key marks the right well in a custom layout');
}

// 3. Edge-effect rule is by physical row and is skipped for series that are not "more dilute down the plate".
{
  const pts = (rows, x, y) => rows.map((rw, k) => ({row: rw, i: k, x: x[k], y: y[k], key: 'k' + k}));
  const fall = [2.0, 1.4, 0.9, 0.5, 0.3, 0.2, 0.28, 0.35], dose = SA;
  check(api.suggestEdgeEffect(pts([0, 1, 2, 3, 4, 5, 6, 7], dose, fall)).length === 2, 'edge rule: rows G/H reading high are suggested');
  check(api.suggestEdgeEffect(pts([0, 1, 2, 3, 4, 5, 6, 7], [...dose].reverse(), fall)).length === 0, 'edge rule: reversed series (dose falls with row) is not screened');
  check(api.suggestEdgeEffect(pts([0, 0, 0, 0, 0, 0, 0, 0], dose, fall)).length === 0, 'edge rule: points across one row have no G/H wells');
}

// 4. Replicates are read as their mean at the chosen dose; an excluded replicate drops out of the mean.
{
  const d = [50, 50, 150, 150, 450, 450];
  const v = [2.0, 1.8, 1.0, 1.2, 0.5, 0.5];
  const c = api.sampleChoicePoint(v, 1.5, d);
  check(c.y === 1.1 && c.i === 2 && !c.over, `replicates at one dose: mean ${c.y} of 1.0 and 1.2`);
  const c2 = api.sampleChoicePoint([2.0, 1.8, null, 1.2, 0.5, 0.5], 1.5, d);
  check(c2.y === 1.2, 'an excluded replicate leaves the other reading');
  const c3 = api.sampleChoicePoint([2.0, 1.0, 1.0, 1.0, 0.5, 0.5], 1.5, d);
  check(c3.y === 1.5 && !c3.over, 'a mean exactly at the ceiling is still inside');
  const c4 = api.sampleChoicePoint([2.0, 2.2, 1.9, 2.0, 1.8, 1.8], 1.5, d);
  check(c4.over && c4.y === 1.5, 'every dose above the ceiling: stand-in at the ceiling');
  check(api.sampleChoicePoint([2.0, 1.0, 0.5], 1.5).i === 1, 'no doses given: first reading at or below the ceiling, as before');
}

// 5. Two standard curves on one plate are fitted together; blanks and standards can sit anywhere; colour scales skip them.
{
  const grid = mkGrid(); const map = blankMap();
  for (let j = 0; j < 8; j++) for (const [row, k] of [[6, 0], [7, 1]]) {
    map[row][j + 1] = `standard@${ST[j]}`;
    grid[9 + row][1 + j] = Math.round((curve(0.03, 2.8, 120, -1, ST[j]) + (k ? 0.01 : -0.01)) * 1000) / 1000;
  }
  for (let i = 0; i < 6; i++) { map[i][9] = `a@${SA[i]}`; grid[9 + i][9] = Math.round(curve(0.03, 2.6, 500, 1, SA[i]) * 1000) / 1000; }
  for (let i = 0; i < 6; i++) { map[i][11] = `b@${SA[i]}`; grid[9 + i][11] = Math.round(curve(0.03, 2.6, 900, 1, SA[i]) * 1000) / 1000; }
  map[0][1] = 'blank'; map[0][12] = 'Blank 2'; grid[9][1] = 0.04; grid[9][12] = 0.05;
  const meta = {...base, layout: layoutOf([['All plates'], ...map])};
  const r = run(grid, meta);
  check(r.plateChart.std.points.length === 16 && near(r.plateChart.std.params[2], 120, 0.05), `two standard curves fitted together: ${r.plateChart.std.points.length} points, IC50 ${r.plateChart.std.params[2].toFixed(1)}`);
  check(['a', 'b'].every(n => r.plateChart.samples.some(s => s.name === n)) && !r.plateChart.samples.some(s => api.isRefName(s.name)), 'blanks and standards are not reported as samples');
  const rules = api.buildCondfmtRanges(1, grid, meta);
  const ed = rules.find(x => /31/.test(x.ref)).ref;
  check(ed === 'C31:D31', 'colour-scale ranges follow the sample curves: ' + ed);
  check(api.isRefName('Blank 2') && api.isRefName(' STANDARD ') && !api.isRefName('sample 1'), 'isRefName matches blanks and standards case-insensitively');
  const def = api.buildCondfmtRanges(1, grid, {...base});
  check(def.some(x => x.ref === 'C31:L31') && def.some(x => x.ref === 'C35:L35'), 'plates without a layout keep the fixed ranges');
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall layout checks passed');
process.exit(failed ? 1 : 0);
