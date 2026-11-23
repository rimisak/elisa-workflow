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
  'estimateIC50', 'fitBest4PL', 'stdFitConfig', 'stdFitPoints', 'sampleChoicePoint', 'calculateConcentrations', 'adaptFitDefaults', 'LAYOUT_SHEET', 'LAYOUT_SHEET_OLD', 'parseLayout', 'layoutFor', 'layoutCheck', 'textSig', 'layoutSig', 'remapSession'];
const XLSX = {utils: {sheet_to_json: ws => ws.rows}};   // parseLayout only reads rows
const api = new Function('XLSX', names.map(grab).join('\n') + `\nreturn {${names.join(',')}};`)(XLSX);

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

// 2. adaptFitDefaults only acts on low-signal runs and respects the Advanced sheet.
{
  const mk = scale => { const g = Array.from({length: 29}, () => Array(14).fill('')); curve(0.03, 2.8, 300, 1).forEach((v, i) => { for (let c = 1; c <= 12; c++) g[9 + i][c] = v * scale; }); return g; };
  const run = (scale, set) => { const m = {fit: clone(api.DEFAULT_FIT), fromSheet: set}; return [api.adaptFitDefaults(m, mk(scale), 1), m.fit]; };
  check(run(1, [0, 0, 0, 0])[0] === '', 'strong signal keeps the built-in bounds');
  check(run(0.3, [0, 0, 0, 0])[0] !== '', 'weak signal adapts the bounds');
  const [note, fit] = run(0.3, [0, 1, 0, 0]);
  check(fit.lower[1] === api.DEFAULT_FIT.lower[1] && note !== '', 'a top bound set on the Advanced sheet is not touched');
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

// 5. Layout sheet: well maps parse into series with doses, warnings catch the usual mistakes.
{
  const ST = [1000, 200, 40, 8, 1.6, 0.32, 0.064, 0.0128], SA = [50, 150, 450, 1350, 4050, 12150, 36450, 109350];
  const blank = () => Array.from({length: 8}, () => Array(13).fill(''));
  const wb = rows => ({Sheets: {Layout: {rows}}});
  check(api.parseLayout({Sheets: {}}, ST, SA) === null, 'no Layout sheet: null');
  check(api.parseLayout(wb([['All plates'], ...blank()]), ST, SA) === null, 'empty Layout block: ignored');
  check(api.parseLayout({Sheets: {[api.LAYOUT_SHEET]: {rows: [['All plates'], ['A', 'x@1', 'x@2', 'x@3']]}}}, ST, SA) !== null, 'the sheet "Layout (optional)" is read (and the old name "Layout" above)');
  // Plate 2: standard across row H (left to right), sample S1 down column 1 with a reversed series, duplicates of S2 in columns 3/4.
  const b = blank();
  for (let j = 0; j < 8; j++) b[7][j + 1] = 'Standard';
  for (let i = 0; i < 6; i++) b[i][1] = `S1@${SA[5 - i]}`;
  for (let i = 0; i < 4; i++) { b[i][3] = `S2@${SA[i]}`; b[i][4] = `S2@${SA[i]}`; }
  b[0][12] = 'BLANK 1';
  const L = api.parseLayout(wb([['Plate 2'], ...b]), ST, SA);
  const pl = api.layoutFor(L, 1), by = n => pl.find(s => s.name === n);
  check(pl && pl.length === 4 && api.layoutFor(L, 0) === null, 'plate 2 block found, plate 1 falls back to the Names layout');
  check(by('standard').role === 'standard' && by('standard').cells.map(c => c.dose).join() === ST.join(), 'standard along row H takes the standard series in reading order');
  check(by('S1').cells.map(c => c.dose).join() === [...SA].slice(0, 6).reverse().join(), 'explicit @dose gives a reversed series');
  check(by('S2').cells.length === 8 && by('S2').cells.filter(c => c.dose === 50).length === 2, 'replicates share a dose');
  check(by('blank 1') && by('blank 1').role === 'blank' && by('blank 1').cells[0].dose === null, 'blank names are normalised, no dose needed');
  const w = api.layoutCheck(L, 1, 1);
  check(w.some(x => /Plate 2 has no plate file/.test(x)) && w.some(x => /plate 1 has no block/.test(x)), 'warnings: block beyond the plates, plate without a block');
  const bad = blank(); bad[0][1] = 'X@abc'; bad[1][1] = 'X'; bad[0][2] = 'standard';
  const W = api.parseLayout(wb([['All plates'], ...bad]), ST, SA).warnings;
  check(W.some(x => /no valid dose/.test(x)) && W.some(x => /only 2 well/.test(x)), 'warnings: bad dose, series with fewer than 3 wells');
}

// 6. A saved session is remapped by file name + content + layout: a changed layout drops that plate's edits only.
{
  const sess = {files: [{name: 'a.csv', sig: 's1'}, {name: 'b.csv', sig: 's2', lay: 'L1'}, {name: 'c.csv', sig: 's3'}],
    excl: ['0|3|2', '1|3|2', '2|1|0'], accepted: [0, 1, 2], stdFrom: {}};
  const same = api.remapSession(sess, [{name: 'a.csv', sig: 's1'}, {name: 'b.csv', sig: 's2', lay: 'L1'}, {name: 'c.csv', sig: 's3'}]);
  check(same.excl.length === 3 && same.kept === 3, 'unchanged files and layouts keep every exclusion');
  const moved = api.remapSession(sess, [{name: 'c.csv', sig: 's3'}, {name: 'b.csv', sig: 's2', lay: 'L2'}, {name: 'a.csv', sig: 's1'}]);
  check(moved.excl.join() === '2|3|2,0|1|0' && moved.kept === 2 && moved.lost === 1, 'plates are matched by name; the plate with a changed layout loses its edits');
  const gone = api.remapSession(sess, [{name: 'a.csv', sig: 's1'}, {name: 'b.csv', sig: 's2'}]);
  check(!gone.excl.some(k => k.startsWith('1|')), 'a layout removed from a plate also drops its edits');
  const old = api.remapSession({files: [{name: 'a.csv', sig: 's1'}], excl: ['0|1|1'], accepted: []}, [{name: 'a.csv', sig: 's1'}]);
  check(old.excl.length === 1, 'sessions saved before layouts (no lay) still map onto layout-less plates');
  const m = {layout: api.parseLayout({Sheets: {Layout: {rows: [['Plate 2'], ['A', 'x@1', 'x@2', 'x@3']]}}}, [1], [1])};
  check(api.layoutSig(m, 0) === '' && api.layoutSig(m, 1) !== '', 'layoutSig: empty without a block, a signature with one');
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
