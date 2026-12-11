// Flexible plate maps (v1.103.0): `node tests/flexible.js`. Synthetic plates only (no lab data in the repo).
// Standards with a dose-0 well and fewer than 8 points, every series with its own dilution scheme, controls / QCs at one
// dilution, and names that only look like "standard" / "blank". Compiles a map, cuts synthetic plate data with it and
// fits the plate with the same functions the app (and its workers) use.
const fs = require('fs');
const path = require('path');
const lines = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').split('\n');
const first = lines.findIndex(l => l.startsWith('<script>'));
const firstEnd = lines.findIndex((l, k) => k >= first && l.includes('</script>'));
const xlsxSrc = lines.slice(first, firstEnd + 1).join('\n').replace(/^<script>/, '').replace(/<\/script>\s*$/, '');
const XLSX = (() => { const m = {exports: {}}; new Function('module', 'exports', 'window', 'self', xlsxSrc)(m, m.exports, undefined, undefined); return m.exports; })();
const i0 = lines.findIndex((l, k) => k > 600 && l.trim() === '<script>');
const i1 = lines.findIndex((l, k) => k > i0 && l.trim() === '</script>');
const appJs = lines.slice(i0 + 1, i1).join('\n');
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
const names = ['BATCH_MAX', 'batchLabel', 'MAP_SHEETS', 'MAP_ROWS', 'SUB_LETTERS', 'mapSheetOf', 'MAP_LABEL', 'mapName', 'MAP_LOOKALIKE', 'parseDose', 'parseWell',
  'parsePlateMap', 'MAP_STEPS', 'STD_MIN_DOSES', 'fmtDose', 'padSteps', 'SINGLE_MAX_REPS', 'regionSeries', 'planRegion', 'compileMap', 'buildSubBlocks',
  'DEFAULT_FIT', 'STD_CON_FLOOR', 'model4PL', 'solveGaussian', 'levenbergMarquardt', 'inverse4PL', 'exKey', 'colSteps', 'getSeries', 'estimateIC50',
  'fitBest4PL', 'clampED50', 'roundCon', 'ec50Gen', 'drain', 'stdFitPoints', 'sampleChoicePoint', 'stdFitConfig', 'calculateConcentrations',
  'assayDirection', 'spearman', 'competitiveFc', 'plateBounds', 'plateEntryGen'];
const api = new Function('XLSX', names.map(grab).join('\n') + `\nreturn {${names.join(',')}};`)(XLSX);

let failed = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) failed++; };
const near = (a, b, tol) => typeof a === 'number' && Math.abs(a - b) <= tol * Math.abs(b);
const bookOf = aoa => { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Plate map'); return wb; };
const compile = aoa => api.compileMap(api.parsePlateMap(bookOf(aoa)));
// One 96-well block from {"A1": "S1@100", …}.
const block = (wells, title = 'Plate 1') => [[title], ...'ABCDEFGH'.split('').map(r => [r, ...Array.from({length: 12}, (_, c) => wells[r + (c + 1)] || '')])];

// ---- names that only look like a standard / blank ----
check(api.mapName('Std serum 3') === 'Std serum 3' && api.mapName('Blank-ctrl') === 'Blank-ctrl' && api.mapName('Blankenship') === 'Blankenship' && api.mapName('Buffer control A') === 'Buffer control A',
  'mapName: "Std serum 3", "Blank-ctrl", "Blankenship", "Buffer control A" stay samples');
check(api.mapName('Std bottom') === 'standard bottom' && api.mapName('STD-B') === 'standard B' && api.mapName('standard IgG') === 'standard IgG' && api.mapName('blank1') === 'blank' && api.mapName('water 2') === 'blank 2',
  'mapName: "Std bottom", "STD-B", "standard IgG", "blank1", "water 2" are still standards / blanks');

// ---- the test plate ----
// col 12: standard 1000 ÷3, 7 points (A-G) + a 0 well (H); col 1: S1 1:100 ×2 (8 doses); col 2: S2 1:50 ×3 (6 doses, A-F);
// col 3: QC high (A-C) and QC low (D-F), each 3 wells at 1:200; col 4: "Std serum 3" 1:50 ×3 (a sample).
const STD7 = Array.from({length: 7}, (_, i) => 1000 / 3 ** i);
const S1D = Array.from({length: 8}, (_, i) => 100 * 2 ** i), S2D = Array.from({length: 6}, (_, i) => 50 * 3 ** i), SSD = Array.from({length: 8}, (_, i) => 50 * 3 ** i);
const wells = {};
STD7.forEach((d, i) => { wells['ABCDEFG'[i] + 12] = `Standard@${d}`; });
wells.H12 = 'Standard@0';
S1D.forEach((d, i) => { wells['ABCDEFGH'[i] + 1] = `S1@1:${d}`; });
S2D.forEach((d, i) => { wells['ABCDEF'[i] + 2] = `S2@${d}`; });
for (const r of 'ABC') wells[r + 3] = 'QC high@200';
for (const r of 'DEF') wells[r + 3] = 'QC low@200';
SSD.forEach((d, i) => { wells['ABCDEFGH'[i] + 4] = `Std serum 3@${d}`; });
const cm = compile(block(wells));
check(cm.errors.length === 0, 'compile: no errors' + (cm.errors.length ? ' (' + cm.errors.join(' | ') + ')' : ''));
const sub = cm.plates[0].subs[0], notes = cm.plates[0].notes.join(' | ');
check(sub && sub.names[0] === 'blank' && sub.cols[0].some(Boolean) && sub.cols[0].flat().filter(Boolean).every(w => w.r === 7 && w.c === 11), 'the standard\'s 0 dose becomes the blank (no blank in the map)');
check(sub.doses[11].filter(v => v !== null).length === 7 && near(sub.doses[11][6], 1000 / 729, 1e-5) && sub.doses[11][7] === null, 'standard: 7 points, its own concentrations');
check(sub.doses[1][1] === 200 && sub.doses[2].filter(v => v !== null).length === 6 && sub.doses[3][0] === 200 && sub.doses[3][1] === null, 'each series keeps its own doses (S1 ×2, S2 6 doses, QC one dose)');
check(sub.cols[3][0].length === 3, 'QC: the three replicate wells are averaged');
check(/Std serum 3" is read as a sample/.test(notes) && /no ED50/.test(notes) && /0 dose/.test(notes), 'the preview notes say what was done (look-alike name, QC without ED50, zero calibrator)');

// ---- errors that stay errors ----
const err = w => compile(block(w)).errors.join(' | ');
check(/dose 0 is only allowed for a standard/.test(err({A1: 'S1@0', B1: 'S1@50'})), 'a sample at dose 0 is an error');
check(/needs at least 4/.test(err({A12: 'Standard@100', B12: 'Standard@10', C12: 'Standard@1', D12: 'Standard@0'})), 'a standard with 3 concentrations is an error');
// a zero calibrator next to a blank: averaged into it
const withBlank = compile(block({...wells, A6: 'blank', B6: 'blank'}));
check(withBlank.errors.length === 0 && withBlank.plates[0].subs[0].cols[0].flat().filter(Boolean).length === 3, 'with a blank in the map, the 0 dose is averaged with it');

// ---- fit the plate ----
const STD_P = [0.05, 2.5, 100, -1];   // the true standard curve (rises with concentration)
const od = conc => api.model4PL(conc, STD_P);
const C0 = {S1: 50000, S2: 20000, 'QC high': 30000, 'QC low': 3000, 'Std serum 3': 10000};   // ng/mL in the undiluted sample
const plate = Array.from({length: 8}, () => Array(12).fill(null));
for (const [k, v] of Object.entries(wells)) {
  const w = api.parseWell(v), r = 'ABCDEFGH'.indexOf(k[0]), c = +k.slice(1) - 1;
  plate[r][c] = w.name === 'standard' ? (w.dose === 0 ? 0.05 : od(w.dose)) : od(C0[w.name] / w.dose);
}
const [blk] = api.buildSubBlocks([{wl: 450, rows: plate}], sub);
const mkGrid = rows => {
  const g = Array.from({length: 29}, () => Array(14).fill(null));
  sub.names.forEach((n, j) => { g[7][1 + j] = n; });
  rows.forEach((row, i) => row.forEach((v, j) => { g[9 + i][1 + j] = v; }));
  return g;
};
const meta = {seriesST: Array.from({length: 8}, (_, i) => 1000 / 5 ** i), seriesSA: Array.from({length: 8}, (_, i) => 50 * 3 ** i), colDoses: [sub.doses], conDiv: 1000};
const fc = JSON.parse(JSON.stringify(api.DEFAULT_FIT));
const run = (grid, excl) => api.drain(api.plateEntryGen(grid, 0, meta, fc, excl || new Set(), () => {}));
const res = run(mkGrid(blk.rows));
const con = name => res.conRow[1 + sub.names.indexOf(name)], ed = name => res.ec50Row[1 + sub.names.indexOf(name)];
check(near(res.plateChart.std.params[2], 100, 0.05) && res.plateChart.std.points.length === 7, 'standard: 7 points fitted, IC50 recovered ' + res.plateChart.std.params[2].toFixed(1));
for (const n of Object.keys(C0)) check(near(con(n), C0[n] / 1000, 0.05), `${n}: concentration ${con(n)} µg/mL (truth ${C0[n] / 1000})`);
// S2 stops at 6 doses before its curve reaches the top, so its ED50 is less certain (the default bounds decide the top).
check(near(ed('S1'), 50000 / 100, 0.05) && near(ed('S2'), 20000 / 100, 0.15), `ED50 on the series' own ladders: S1 ${ed('S1')} (500), S2 ${ed('S2')} (200)`);
const qc = res.plateChart.samples.find(s => s.name === 'QC high');
check(ed('QC high') === '/' && qc.fewDoses && qc.params === null && qc.dil === 200, 'QC: no ED50 by design, read at its own dilution (1:200)');
const s2 = res.plateChart.samples.find(s => s.name === 'S2');
check(s2.points.length === 6 && s2.points[5].x === S2D[5] && s2.doses.length === 6, 'S2: 6 points on its own doses');

// ---- a short series pipetted the wrong way round, marked inverted in the review ----
const col2 = 1 + sub.names.indexOf('S2'), flipped = blk.rows.map(r => r.slice());
for (let i = 0; i < 6; i++) flipped[i][col2 - 1] = blk.rows[5 - i][col2 - 1];
const inv = run(mkGrid(flipped), new Set([`0|${col2}|inv`]));
const s2i = inv.plateChart.samples.find(s => s.name === 'S2');
check(near(inv.conRow[col2], 20, 0.05) && s2i.points[0].row === 5 && s2i.points[5].row === 0, 'inverted 6-dose series: reversed over its own 6 wells (step 0 = row F)');

console.log(failed ? `\n${failed} check(s) FAILED` : '\nall checks passed');
process.exit(failed ? 1 : 0);
