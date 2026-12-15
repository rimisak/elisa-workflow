// Plate-map checks: `node tests/platemap.js`. Synthetic plates only (no lab data in the repo).
// Cuts the pure functions out of index.html by name (as tests/run.js does) and the inlined xlsx library out of its
// <script> tag, then builds plate maps as workbooks and checks parsing, compilation, pairing and the data split.
const fs = require('fs');
const path = require('path');
const lines = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').split('\n');
const first = lines.findIndex(l => l.startsWith('<script>'));
const firstEnd = lines.findIndex((l, k) => k >= first && l.includes('</script>'));
const xlsxSrc = lines.slice(first, firstEnd + 1).join('\n').replace(/^<script>/, '').replace(/<\/script>\s*$/, '');
const XLSX = (() => { const m = {exports: {}}; new Function('module', 'exports', 'window', 'self', xlsxSrc )(m, m.exports, undefined, undefined); return m.exports; })();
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
const names = ['BATCH_MAX', 'batchLabel', 'subOrigin', 'mapGroups', 'NOTES_SHEET', 'notesSheet', 'TEMPLATE_YELLOW', 'TEMPLATE_ORANGE', 'MAP_SHEETS', 'MAP_ROWS', 'SUB_LETTERS', 'mapSheetOf', 'mapName', 'parseDose', 'parseWell', 'parsePlateMap', 'MAP_LABEL', 'MAP_LOOKALIKE', 'MAP_STEPS', 'STD_MIN_DOSES', 'padSteps', 'fmtDose',
  'SINGLE_MAX_REPS', 'regionSeries', 'stdByName', 'planRegion', 'compileMap', 'pairMapPlates', 'buildSubBlocks', 'subReplicates', 'isIdentitySub', 'compileFiles',
  'exKey', 'getSeries', 'REP_CV_WARN', 'repStats', 'repMarkers',
  'SUBPLATES', 'subplateOf384', 'split384Text', 'mapAoa', 'mapWorkbook', 'mapBlocksFromNames', 'buildMapFromRecipe', 'MAP_NOTES',
  'parseCsvText', 'detectReader', 'splitReaderLine', 'readerNumber', 'pickDelimiter', 'blockWavelength', 'parseReaderText', 'readerToCanonicalText', 'normalizePlateText', 'parse384Blocks', 'parseWellList', 'plateReadProblem', 'READER_PATTERNS', 'fileWorkbook', 'cellReading', 'adapt384Text', 'adaptBuild', 'splitCombinedWorkbook', 'mapBytes'];
const api = new Function('XLSX', names.map(grab).join('\n') + `\nreturn {${names.join(',')}};`)(XLSX);

let failed = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) failed++; };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---- cells ----
check(eq(api.parseWell('EQ1 Sep-25@50'), {name: 'EQ1 Sep-25', dose: 50, bad: null}), 'name@dose');
check(api.parseWell('S1 1:150').dose === 150 && api.parseWell('S1 1:150').name === 'S1', 'name 1:dose');
check(api.parseWell('S1 (1/450)').dose === 450, 'name (1/dose)');
check(api.parseWell('Standard@0,64').dose === 0.64 && api.parseWell('Standard@0,64').name === 'standard', 'standard, decimal comma');
check(api.parseWell('water').name === 'blank' && api.parseWell('water').dose === null, 'water is a blank');
check(api.parseWell('S1@abc').bad === 'abc', 'bad dose is reported');
check(api.parseWell('  ') === null && api.parseWell(undefined) === null, 'empty cell');

// ---- a 384 plate like the lab's: columns 1-22 samples, 23 water, 24 standard; top (A-H) and bottom (I-P) regions ----
const STD = Array.from({length: 8}, (_, i) => 2000 / Math.pow(5, i)), SMP = Array.from({length: 8}, (_, i) => 50 * Math.pow(3, i));
function region(rowOff, label, spec) {   // spec: col (1-24) → name ('' = empty); standard columns listed in spec.std
  const rows = [];
  for (let i = 0; i < 8; i++) {
    const row = [MAP_ROWS[rowOff + i]];
    for (let c = 1; c <= 24; c++) {
      const n = spec[c];
      row.push(!n ? '' : n === 'Standard' ? `Standard@${STD[i]}` : n === 'water' ? 'water' : `${n}@${SMP[i]}`);
    }
    rows.push(row);
  }
  return [[label, ''], ['', ...Array.from({length: 24}, (_, i) => i + 1)], ...rows, []];
}
const MAP_ROWS = 'ABCDEFGHIJKLMNOP';
const spec22 = date => { const s = {}; for (let c = 1; c <= 22; c++) s[c] = `EQ${c} ${date}`; s[23] = 'water'; s[24] = 'Standard'; return s; };
function bookOf(aoa) { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Plate map'); return wb; }
const aoa1 = [['Standard unit', 'ng/mL'], [], ...region(0, 'P1 top', spec22('Sep-25')), ...region(8, 'P1 bottom', spec22('Nov-24'))];
// plate 2: 16 samples, two standard columns (22, 24) as replicates, water in 17-21 and 23
const spec16 = () => { const s = {}; for (let c = 1; c <= 16; c++) s[c] = `DL${c}`; for (const c of [17, 18, 19, 20, 21, 23]) s[c] = 'water'; s[22] = 'Standard'; s[24] = 'Standard'; return s; };
const aoa2 = [...region(0, 'P2 top', spec16()), ...region(8, 'P2 bottom', spec16())];
const wb = bookOf([...aoa1, ...aoa2]);
const pm = api.parsePlateMap(wb);
check(pm.unit === 'ng/mL' && pm.plates.length === 2 && pm.plates[0].regions.length === 2 && pm.plates[0].regions[0].label === 'top', 'parsePlateMap: unit, 2 plates, 2 regions each, label "top"');
check(pm.plates[0].regions[0].cells.length === 24 * 8, 'parsePlateMap: every labelled well is read');
const cm = api.compileMap(pm);
check(cm.errors.length === 0, 'compileMap: no errors' + (cm.errors.length ? ' (' + cm.errors.join(' | ') + ')' : ''));
check(eq(cm.ladders.std, STD) && eq(cm.ladders.smp, SMP), 'ladders: standard 2000 ÷5, samples 1:50 ×3');
const p1 = cm.plates[0];
check(p1.size === 384 && p1.subs.length === 6, 'plate 1: 384-well, 22 samples per region → 3 batches each (6 in all)');
check(p1.subs.every(s => s.nSamples <= 10 && s.names[11] === 'standard' && s.blank && s.names[0] === 'blank'), 'plate 1: at most 10 samples + blank + standard per batch');
check(p1.subs.slice(0, 3).map(s => s.nSamples).join() === '8,7,7' && p1.regionInfo[0].sizes.join() === '8,7,7', 'plate 1: 22 samples spread evenly (8, 7, 7)');
check(p1.subs[0].names[1] === 'EQ1 Sep-25' && p1.subs[1].names[1] === 'EQ9 Sep-25' && p1.subs[3].names[1] === 'EQ1 Nov-24', 'plate 1: names and region order (same sample on two dates stays two series)');
check(p1.subs[0].label === 'EQ1–EQ8' && p1.subs[3].region === 'bottom' && p1.subs[3].label === 'EQ1–EQ8', 'plate 1: batches are labelled by their first and last sample (shared date dropped)');
const p2 = cm.plates[1];
check(p2.subs.length === 4 && p2.subs.every(s => s.nSamples === 8 && s.blank && s.names[0] === 'blank'), 'plate 2: 16 samples + blank + standard → 2 balanced batches (8 + 8) per region, blank kept');
check(p2.notes.some(n => /2 wells per dose are averaged/.test(n)), 'plate 2: standard replicates reported');
const blankRefs = p2.subs[0].cols[0];
check(blankRefs.length === 8 && blankRefs.every(r => r && r.length >= 1), 'plate 2: blank column has wells in every row');
check(api.batchLabel(['A 1', 'A 2', 'A 3']) === 'A 1–A 3' && api.batchLabel(['X']) === 'X' && api.batchLabel(['S1 d', 'S2 d']) === 'S1–S2', 'batchLabel: first–last, shared trailing word dropped');

// ---- two standards in one plate block: each half uses its own ----
{
  const half = (off, tag, date) => region(off, 'x', spec22(date)).slice(2).filter(r => r.length).map(r => r.map(v => typeof v === 'string' && v.startsWith('Standard@') ? v.replace('Standard', 'Standard ' + tag) : v));
  const two = api.compileMap(api.parsePlateMap(bookOf([['Plate 1'], ...half(0, 'top', 'Sep-25'), ...half(8, 'bottom', 'Nov-24')])));
  check(two.errors.length === 0 && two.plates[0].subs.length === 6, 'two standards in one block: 3 batches per half, no errors' + (two.errors.length ? ' (' + two.errors.join(' | ') + ')' : ''));
  const s0 = two.plates[0].subs[0], s3 = two.plates[0].subs[3];
  check(s0.names[1] === 'EQ1 Sep-25' && s0.cols[11][0][0].r === 0 && s3.names[1] === 'EQ1 Nov-24' && s3.cols[11][0][0].r === 8, 'each half is fitted against the standard in its own rows (top standard A-H, bottom standard I-P)');
  check(s0.region === 'top' && s3.region === 'bottom' && s0.stdLabel === 'top', 'the standard names label the batches when the block has no title suffix');
  check(api.mapName('Standard curve') === 'standard' && api.mapName('STD bottom') === 'standard bottom' && api.mapName('standard-A') === 'standard A', 'mapName: "standard <label>" is a named standard');
  // a lone standard serves all samples, even those in the other half
  const lone = api.compileMap(api.parsePlateMap(bookOf([['Plate 1'], ...half(0, 'top', 'Sep-25'), ...region(8, 'x', Object.fromEntries(Array.from({length: 22}, (_, c) => [c + 1, 'B' + (c + 1)]))).slice(2).filter(r => r.length)])));
  check(lone.errors.length === 0 && lone.plates[0].subs.length === 5 && lone.plates[0].subs.every(s => s.cols[11][0][0].r === 0), 'a single standard serves the samples of both halves');
  // ambiguous: two standards in the same half
  const amb = api.compileMap(api.parsePlateMap(bookOf([['Plate 1'], ...half(0, 'top', 'Sep-25').map((r, k) => r.map((v, c) => c === 23 ? 'Standard other@' + STD[k] : v))])));
  check(amb.errors.some(e => /standards/.test(e)), 'ambiguous standards (two in one half) are reported');
  // two assays interleaved in one half: each sample names its standard ("S1-YU2" → "standard YU2")
  const mix = [['Plate 1'], ...Array.from({length: 8}, (_, i) => ['ABCDEFGH'[i], 'blank',
    ...Array.from({length: 8}, (_, c) => `S${c + 1}-${c % 2 ? 'anti10' : 'YU2'}@${SMP[i]}`), `standard anti10@${STD[i]}`, `Standard YU2@${STD[i]}`])];
  const im = api.compileMap(api.parsePlateMap(bookOf(mix)));
  const ims = im.plates[0] ? im.plates[0].subs : [];
  check(im.errors.length === 0 && ims.length === 2, 'interleaved assays: no errors, one batch per standard' + (im.errors.length ? ' (' + im.errors[0] + ')' : ''));
  check(ims.every(s => s.names.slice(1, 11).filter(Boolean).every(n => n.endsWith('-' + s.stdLabel)) && s.cols[11][0][0].c === (s.stdLabel === 'anti10' ? 9 : 10)),
    'interleaved assays: every sample is fitted against the standard its name points to');
  // ... and named blanks are matched the same way ("blank YU2" in column 1, "blank anti10" in column 2)
  const mixB = mix.map(r => r.length > 1 ? r.map((v, c) => c === 1 ? 'blank YU2' : v).concat(['blank anti10']) : r);
  const ib = api.compileMap(api.parsePlateMap(bookOf(mixB))), ibs = ib.plates[0] ? ib.plates[0].subs : [];
  check(ib.errors.length === 0 && ibs.length === 2 && ibs.every(s => s.cols[0][0][0].c === (s.stdLabel === 'YU2' ? 0 : 11)),
    'interleaved assays: each sample uses the blank its name points to' + (ib.errors.length ? ' (' + ib.errors[0] + ')' : ''));
  // notes: a standard the samples point to by name gets no "read as a standard" note, the confirmations are info, and two
  // blocks with the same notes ("top", "bottom") list each note once
  const twoBlocks = api.compileMap(api.parsePlateMap(bookOf([['Plate 1 top'], ...mixB.slice(1), ['Plate 1 bottom'], ...mixB.slice(1).map((r, i) => ['IJKLMNOP'[i], ...r.slice(1)])])));
  const tb = twoBlocks.plates[0] || {notes: [], info: []};
  // preview colours: one colour per standard; batches that share a standard share it
  const tg = twoBlocks.plates[0] ? api.mapGroups(twoBlocks.plates[0]) : {n: 0, of: []}, pg = api.mapGroups(p1);
  check(tg.n === 4 && new Set(tg.of).size === 4 && pg.n === 2 && pg.of.join() === '0,0,0,1,1,1',
    'plate map colours: one per standard (' + tg.of.join() + ' / ' + pg.of.join() + ')');
  check(twoBlocks.errors.length === 0 && !tb.notes.some(n => /read as a standard/.test(n)), 'interleaved assays: no "read as a standard" note for name-matched standards' + (tb.notes.length ? ' (' + tb.notes.join(' | ') + ')' : ''));
  check(tb.info.length === 2 && tb.info.every(n => n.startsWith('top, bottom: ')), 'notes shared by two blocks are listed once, naming both (' + tb.info.join(' | ') + ')');
  check(api.stdByName('Mouse 2', [{label: '2'}, {label: '3'}]) === null && api.stdByName('m3 yu2', [{label: 'YU2'}, {label: 'anti10'}]).label === 'YU2'
    && api.stdByName('YU2anti10', [{label: 'YU2'}, {label: 'anti10'}]) === null, 'stdByName: whole words only, position labels never match');
}

// ---- blanks: all blank wells serve all samples, unless the blanks carry different names ----
{
  const mk = (nameTop, nameBot) => {
    const half = (off, nm, date) => region(off, 'x', (() => { const sp = spec22(date); sp[23] = nm ? 'water' : ''; return sp; })()).slice(2).filter(r => r.length).map(r => r.map(v => v === 'water' && nm !== 'water' ? nm : v));
    return api.compileMap(api.parsePlateMap(bookOf([['Plate 1'], ...half(0, nameTop, 'Sep-25'), ...half(8, nameBot, 'Nov-24')])));
  };
  const same = mk('water', 'water'), named = mk('blank top', 'blank bottom'), one = mk('water', '');
  const halves = sub => new Set(sub.cols[0].filter(Boolean).flat().map(w => w.r >= 8 ? 1 : 0));
  check(same.errors.length === 0 && same.plates[0].subs.every(s => halves(s).size === 2), 'same blank name in both halves: every batch uses all blank wells (both halves)');
  check(same.plates[0].subs.every(s => s.cols[0].every(st => st && st.length === 2)), 'same blank name: two wells (one per half) averaged at each dose step');
  check(named.errors.length === 0 && named.plates[0].subs.length === 6, 'named blanks: no errors, 6 batches' + (named.errors.length ? ' ' + named.errors.join('|') : ''));
  const ns = named.plates[0].subs;
  check(ns.slice(0, 3).every(s => halves(s).size === 1 && halves(s).has(0)) && ns.slice(3).every(s => halves(s).size === 1 && halves(s).has(1)), 'named blanks: each half uses the blank of its own rows');
  check(one.errors.length === 0 && one.plates[0].subs.every(s => halves(s).size === 1 && halves(s).has(0) && s.cols[0].every(Boolean)), 'blank in one half only: every batch uses it, all 8 dose steps');
  check(api.mapName('Blank top') === 'blank top' && api.mapName('water') === 'blank' && api.mapName('blank1') === 'blank' && api.mapName('Buffer') === 'blank', 'mapName: blank synonyms, "blank <label>" is a named blank');
}

// ---- errors ----
// Since v1.103.0 a series may have 1-8 doses, its own ladder and an irregular one; more than 8 is still an error.
const four = api.compileMap(api.parsePlateMap(bookOf([['Plate 1'], ['A', 'S1@50', 'S1@150', 'S1@450'], ['B', 'S1@1350']])));
check(four.errors.length === 0 && api.compileMap(api.parsePlateMap(bookOf([['Plate 1'], ['A', ...Array.from({length: 9}, (_, k) => 'S1@' + (50 * 2 ** k))]]))).errors.some(e => /9 different doses/.test(e)),
  'a 4-dose series is fine, a 9-dose series is an error');
const mismatch = [['Plate 1'], ...Array.from({length: 8}, (_, i) => ['ABCDEFGH'[i], `X@${50 * Math.pow(3, i)}`, `Y@${100 * Math.pow(3, i)}`])];
const cmm = api.compileMap(api.parsePlateMap(bookOf(mismatch)));
check(cmm.errors.length === 0 && cmm.plates[0].subs[0].doses[0][1] === 150 && cmm.plates[0].subs[0].doses[1][1] === 300, 'two sample series with different dose ladders keep their own doses');
const irregular = [['Plate 1'], ...Array.from({length: 8}, (_, i) => ['ABCDEFGH'[i], `X@${[50, 150, 450, 800, 4050, 12150, 36450, 109350][i]}`])];
const cir = api.compileMap(api.parsePlateMap(bookOf(irregular)));
check(cir.errors.length === 0 && cir.plates[0].subs[0].doses[0][3] === 800, 'a dilution series that is not geometric is fitted with the doses as written');
const noDose = [['Plate 1'], ...Array.from({length: 8}, (_, i) => ['ABCDEFGH'[i], 'X', i === 0 ? 'Standard' : 'Standard'])];
check(api.compileMap(api.parsePlateMap(bookOf(noDose))).errors.length === 0, 'wells without doses are fine when a series has 8 wells (reading order)');
check(api.parsePlateMap(bookOf([['Plate 1'], ['A', '', '']])) .plates.length === 0, 'an empty block is not a plate');

// ---- series direction: doses decide, not the physical order ----
const up = [['Plate 1'], ...Array.from({length: 8}, (_, i) => ['ABCDEFGH'[i], `X@${SMP[7 - i]}`, `Standard@${STD[7 - i]}`])];
const cu = api.compileMap(api.parsePlateMap(bookOf(up)));
check(cu.errors.length === 0 && cu.plates[0].subs[0].cols[0][0][0].r === 7 && cu.plates[0].subs[0].cols[11][0][0].r === 7, 'a series pipetted H→A is put back in dose order');

// ---- the data: a synthetic BMG-style 384 export, cut by the map ----
const val = (r, c) => (r * 24 + c + 1) / 1000;   // 450 nm: well id
function csv384(id3) {
  const blk = (title, f) => [title, '', ',' + Array.from({length: 24}, (_, i) => i + 1).join(',') + ',', ...Array.from({length: 16}, (_, r) => MAP_ROWS[r] + ',' + Array.from({length: 24}, (_, c) => f(r, c)).join(','))];
  return ['User: USER', 'Test name: x', '', `ID1: file,ID2: 1,ID3: ${id3},`, 'Absorbance', '', ...blk('1. Raw Data (450 1)', val), '', ...blk('2. Raw Data (570 2)', () => 0.04), ''].join('\r\n');
}
const items = [{name: 'b.CSV', text: csv384('IV4_p2'), is384: true}, {name: 'a.CSV', text: csv384('IV4_p1'), is384: true}];
const plain = it => [{name: it.name, text: '', reader: 'x', warnings: []}];
const res = api.compileFiles(items, cm, plain);
check(res.length === 10, 'compileFiles: two 384 files → 10 batches (6 + 4)');
check(res[0].src === 'a.CSV' && res[0].how === 'plate number in the file' && res[6].src === 'b.CSV', 'files are paired by the plate number in the ID3 line and put in map order');
check(res[0].name === 'a.CSV · top · EQ1–EQ8' && res[3].name === 'a.CSV · bottom · EQ1–EQ8' && res[0].batch === 'EQ1–EQ8' && res[0].region === 'top' && res[0].origin.length > 8 * 9 - 1, 'batch names carry region and sample range; the origin wells are kept for the thumbnail');
const g0 = api.parseReaderText(res[0].text, 'x').blocks[0].rows;   // batch 1 of plate 1: blank, samples EQ1..EQ8 (cols 2-9), standard last (col 24)
check(Math.abs(g0[0][1] - val(0, 0)) < 1e-9 && Math.abs(g0[3][3] - val(3, 2)) < 1e-9 && Math.abs(g0[7][8] - val(7, 7)) < 1e-9, 'batch 1: sample columns hold their source wells (A1, D3, H8)');
check(Math.abs(g0[0][11] - val(0, 23)) < 1e-9 && Math.abs(g0[7][11] - val(7, 23)) < 1e-9, 'batch 1: standard column is source column 24');
const g1 = api.parseReaderText(res[1].text, 'x').blocks[0].rows;
check(Math.abs(g1[0][1] - val(0, 8)) < 1e-9 && Math.abs(g1[0][11] - val(0, 23)) < 1e-9, 'batch 2: starts at source column 9 and gets its own copy of the standard');
const g2 = api.parseReaderText(res[3].text, 'x').blocks[0].rows;
check(Math.abs(g2[0][1] - val(8, 0)) < 1e-9 && Math.abs(g2[7][11] - val(15, 23)) < 1e-9, 'bottom region reads rows I-P');
const r2a = api.compileFiles(items, cm, plain)[6], g4 = api.parseReaderText(r2a.text, 'x').blocks[0].rows;   // plate 2 subplate A: blank, DL1-DL8, standard = mean of cols 22 and 24
check(r2a.names[0] === 'blank' && r2a.names[1] === 'DL1' && r2a.names[11] === 'standard', 'plate 2: names row (blank, DL1…, standard)');
check(Math.abs(g4[0][11] - (val(0, 21) + val(0, 23)) / 2) < 1e-4 && Math.abs(g4[5][11] - (val(5, 21) + val(5, 23)) / 2) < 1e-4, 'plate 2: duplicate standard columns are averaged');
const blankMean = [16, 17, 18, 19, 20, 22].reduce((s, c) => s + val(2, c), 0) / 6;
check(Math.abs(g4[2][0] - blankMean) < 1e-4, 'plate 2: blank column = mean of the water wells in that row');

// ---- replicates: single readings kept for %CV, one replicate can be left out ----
{
  check(!res[0].reps, 'replicates: a batch without averaged wells carries none');
  const R = r2a.reps;   // plate 2 batch A: standard = columns 22 + 24, blank = six water wells per row
  check(R && JSON.stringify(R.wells[0][11]) === '["A22","A24"]' && R.wells[0][1] === null, 'replicates: the standard well lists its two source wells, single wells list none');
  check(Math.abs(R.vals[0][3][11][0] - val(3, 21)) < 1e-12 && Math.abs(R.vals[0][3][11][1] - val(3, 23)) < 1e-12 && R.vals[1][3][11].every(v => v === 0.04), 'replicates: each source well keeps its own 450 and 570 reading');
  check(R.wells[2][0].length === 6 && R.wells[2][0][0] === 'C17', 'replicates: the blank well lists its six water wells');
  const st = api.repStats(R, 3, 12, null, false), a = val(3, 21), b = val(3, 23), m = (a + b) / 2, sd = Math.abs(a - b) / Math.SQRT2;
  check(st.n === 2 && Math.abs(st.mean - m) < 1e-12 && Math.abs(st.cv - sd / m * 100) < 1e-9, `repStats: mean and %CV of two replicates (CV ${st.cv.toFixed(2)} %)`);
  const sb = api.repStats(R, 3, 12, null, true);
  check(Math.abs(sb.mean - (m - 0.04)) < 1e-12 && Math.abs(sb.cv - sd / (m - 0.04) * 100) < 1e-9, 'repStats: with background subtraction the CV is of signal − reference');
  const one = api.repStats(R, 3, 12, new Set(['D24']), true);
  check(one.n === 1 && one.cv === null && one.items[1].out && Math.abs(one.sig - a) < 1e-12, 'repStats: a left-out replicate drops out of n, mean and CV');
  const mk = api.repMarkers(4, R, new Set(['4|12|3|D24', '5|12|3|D24', '4|2|0|Z99']), true);
  check(mk.length === 1 && mk[0] === `4|12|3|ov|${Math.round((Math.round(a * 1e4) / 1e4 - 0.04) * 1e4) / 1e4}|0.04`, 'repMarkers: one override marker for this plate (other plates and stale keys ignored)');
  check(api.repMarkers(4, R, new Set(['4|12|3|D24', '4|12|3|D22']), false)[0] === '4|12|3', 'repMarkers: leaving every replicate out excludes the well');
  // getSeries reads the marker: the standard's 4th point becomes the remaining replicate, nothing else moves
  const grid = Array.from({length: 29}, () => new Array(14).fill(null));
  for (let i = 0; i < 8; i++) for (let c = 1; c <= 12; c++) grid[9 + i][c] = 0.5;
  grid[7][12] = 'standard'; grid[7][2] = 'S1';
  const sr = api.getSeries(grid, 0, new Set(['0|12|3|ov|0.123|0.04', '1|2|0|ov|9|']));
  check(sr.get('standard')[3] === 0.123 && sr.get('standard')[2] === 0.5 && sr.get('S1')[0] === 0.5, 'getSeries: a replicate marker replaces that well only (and only on its own plate)');
  check(api.REP_CV_WARN === 20, 'CV warning level is 20 %');
}

// pairing by order when the files carry no plate number
const noIds = [{name: 'z.CSV', text: csv384('x'), is384: true}, {name: 'y.CSV', text: csv384('x'), is384: true}];
check(api.pairMapPlates(cm, noIds).how === 'order' && eq(api.pairMapPlates(cm, noIds).pairs, [0, 1]), 'pairing falls back to file order');
// pairing by the file name in the title row
const hinted = api.compileMap(api.parsePlateMap(bookOf([['Plate 1', 'second.CSV'], ...region(0, 'x', spec22('d')).slice(1), ['Plate 2', 'first.CSV'], ...region(0, 'x', spec22('d')).slice(1)])));
check(eq(api.pairMapPlates(hinted, [{name: 'first.CSV', text: ''}, {name: 'second.CSV', text: ''}]).pairs, [1, 0]), 'pairing by the file name in the title row');

// a 96-well plate whose map is the usual layout passes through untouched
const usual = [['Plate 1'], ...Array.from({length: 8}, (_, i) => ['ABCDEFGH'[i], 'blank', ...Array.from({length: 10}, (_, c) => `S${c + 1}@${SMP[i]}`), `standard@${STD[i]}`])];
const cu96 = api.compileMap(api.parsePlateMap(bookOf(usual)));
check(cu96.errors.length === 0 && cu96.plates[0].size === 96 && cu96.plates[0].subs.length === 1 && api.isIdentitySub(cu96.plates[0].subs[0]), 'the usual 96-well layout is recognised as identity');
const csv96 = ['', '', '', 'ID1: keep me,ID2: x,ID3: y,', 'Absorbance', '', '1. Raw Data (450 1)', '', ',1,2,3,4,5,6,7,8,9,10,11,12,',
  ...Array.from({length: 8}, (_, r) => 'ABCDEFGH'[r] + ',' + Array.from({length: 12}, (_, c) => 0.1 + r * 0.01 + c * 0.001).join(',')), '', '2. Raw Data (570 2)', '', ',1,2,3,4,5,6,7,8,9,10,11,12,',
  ...Array.from({length: 8}, (_, r) => 'ABCDEFGH'[r] + ',' + Array(12).fill(0.04).join(',')), ''].join('\r\n');
const r96 = api.compileFiles([{name: 'p.CSV', text: csv96, is384: false}], cu96, plain);
check(r96.length === 1 && r96[0].name === 'p.CSV' && /ID1: keep me/.test(r96[0].text) && r96[0].names[1] === 'S1', '96-well identity plate keeps its file, IDs and name');
check(api.compileFiles([{name: 'p.CSV', text: csv96, is384: false}], cm, plain)[0].warnings.some(w => /384-well plate/.test(w)) , 'a 96-well file against a 384 map falls back with a warning');

// ---- export of ordinary Names metadata as a plate map reproduces the standard cut byte for byte ----
const rt = (n384) => {
  const files = ['one.CSV', 'two.CSV'], per = n384 ? 4 : 1;
  const nm = Array.from({length: 2 * per}, (_, k) => ['blank', ...Array.from({length: 10}, (_, j) => `k${k}s${j}`), 'standard']);
  const blocks = api.mapBlocksFromNames(nm, files, n384, STD, SMP);
  const wb = api.mapWorkbook(api.mapAoa('ng/mL', blocks), 24);
  const back = XLSX.read(XLSX.write(wb, {bookType: 'xlsx', type: 'array'}), {type: 'array'});   // through a real xlsx file
  const cmx = api.compileMap(api.parsePlateMap(back));
  const its = n384 ? [{name: 'two.CSV', text: csv384('x'), is384: true}, {name: 'one.CSV', text: csv384('y'), is384: true}] : [{name: 'two.CSV', text: csv96, is384: false}, {name: 'one.CSV', text: csv96, is384: false}];
  const mine = api.compileFiles(its, cmx, plain);
  return {cmx, mine, its, nm};
};
{
  const r = rt(true);
  check(r.cmx.errors.length === 0 && r.cmx.plates.length === 2 && r.cmx.plates.every(p => p.size === 384 && p.subs.length === 4), 'export (384): 2 plates × 4 subplates, no errors');
  const std0 = api.split384Text(r.its[1].text, 'one.CSV');   // map order: one.CSV first (paired by the file name in the title row)
  const wells = txt => JSON.stringify(api.parseReaderText(txt, 'x').blocks.map(b => b.rows));
  check(r.mine.length === 8 && r.mine.slice(0, 4).every((m, s) => wells(m.text) === wells(std0[s].text)), 'export (384): the standard interleaved cut and the exported map give identical plate data');
  check(r.mine[0].names.join() === r.nm[0].join() && r.mine[5].names.join() === r.nm[5].join(), 'export (384): names rows come back as written');
  const q = rt(false);
  check(q.mine.length === 2 && q.mine[0].name === 'one.CSV' && q.mine[0].text === q.its[1].text, 'export (96): the plate file passes through untouched');
}

// ---- recipe → map (what the AI returns), reading the real cells ----
{
  const aoa = Array.from({length: 30}, () => Array(10).fill(''));
  aoa[1][1] = 'P1 top'; aoa[1][4] = 'P1 bottom';
  for (let k = 0; k < 24; k++) { aoa[3 + k][1] = k === 23 ? 'Standard' : k === 22 ? 'water' : `M${k + 1}`; aoa[3 + k][2] = k >= 22 ? '' : 'Sep-25-2026'; aoa[3 + k][4] = k === 23 ? 'Standard' : k === 22 ? 'water' : `M${k + 1}`; aoa[3 + k][5] = k >= 22 ? '' : 'Nov-24-2026'; }
  const src = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(src, XLSX.utils.aoa_to_sheet(aoa), 'Sheet1');
  const rc = {unit: 'ng/mL', standard_doses: STD, sample_doses: SMP, plates: [{number: 1, file_name: 'one.CSV', regions: [
    {label: 'top', sheet: 'Sheet1', first_row: 'A', direction: 'down', first_column: 1, name_ranges: ['B4:B27', 'C4:C27']},
    {label: 'bottom', sheet: 'Sheet1', first_row: 'I', direction: 'down', first_column: 1, name_ranges: ['E4:E27', 'F4:F27']}]}]};
  const out = api.buildMapFromRecipe(src, rc);
  check(out.errors.length === 0, 'recipe: no errors' + (out.errors.length ? ' (' + out.errors.join(' | ') + ')' : ''));
  const back = XLSX.read(XLSX.write(api.mapWorkbook(out.aoa, 24), {bookType: 'xlsx', type: 'array'}), {type: 'array'});
  const c2 = api.compileMap(api.parsePlateMap(back));
  check(c2.errors.length === 0 && c2.plates[0].subs.length === 6 && c2.plates[0].subs[0].names[1] === 'M1 Sep-25-2026' && c2.plates[0].subs[3].names[1] === 'M1 Nov-24-2026', 'recipe: names are the cell texts joined (id + date), region by region');
  check(c2.plates[0].subs[0].names[11] === 'standard' && c2.plates[0].hint === 'one.CSV', 'recipe: standard recognised, file name kept as hint');
  const bad = api.buildMapFromRecipe(src, {...rc, sample_doses: [1, 2, 3]});
  check(!bad.errors.length && bad.warnings.some(e => /sample dilutions/.test(e)) && bad.aoa.some(r => r.some((v, k) => v === 'M1 Sep-25-2026' && r[k + 1] === 50)), 'recipe: a missing dose list falls back to the placeholder ladder with a warning');
  const half = api.buildMapFromRecipe(src, {...rc, plates: [{number: 1, regions: [rc.plates[0].regions[0], {...rc.plates[0].regions[1], first_row: 'Z'}]}]});
  check(!half.errors.length && half.blocks.length === 1 && half.warnings.some(e => /bottom left out/.test(e)), 'recipe: a region that does not fit is left out with a warning');
  const none = api.buildMapFromRecipe(src, {...rc, plates: [{number: 1, regions: [{...rc.plates[0].regions[0], first_row: 'Z'}]}]});
  check(none.errors.length === 1, 'recipe: nothing usable left is an error');
  const up = api.buildMapFromRecipe(src, {...rc, plates: [{number: 1, regions: [{...rc.plates[0].regions[0], direction: 'up'}]}]});
  check(up.aoa.some(r => r.some((v, k) => v === 'M1 Sep-25-2026' && r[k + 1] === 109350)), 'recipe: direction "up" reverses the doses (name and dose in separate cells)');
  check(up.aoa.merges.length > 0 && up.aoa.some(r => r.includes('dose')), 'writer: dose columns with a merged column number above each pair');
}

// ---- kit layouts: unknowns in replicate wells at one dilution, read off the standard ----
{
  // 96-well kit plate: standard in duplicate (columns 1-2), blank in H3/H4, 39 unknowns in side-by-side duplicates at 1:2.
  const S2 = Array.from({length: 8}, (_, i) => 1000 / Math.pow(2, i));
  const kit = [['Plate 1'], ['', ...Array.from({length: 12}, (_, i) => i + 1)]];
  for (let r = 0; r < 8; r++) {
    const row = ['ABCDEFGH'[r], `Standard@${S2[r]}`, `Standard@${S2[r]}`];
    for (let c = 3; c <= 12; c += 2) { const n = `U${((c - 3) >> 1) * 8 + r + 1}@2`; row.push(n, n); }
    kit.push(row);
  }
  kit[9][3] = 'blank'; kit[9][4] = 'blank';   // H3/H4 (would be U8) hold the blank
  const ck = api.compileMap(api.parsePlateMap(bookOf(kit))), kp = ck.plates[0];
  const allS = kp.subs.flatMap(s => s.names.filter(n => n && n !== 'blank' && n !== 'standard'));
  check(ck.errors.length === 0 && allS.length === 39 && kp.subs.length === 4 && kp.subs.every(s => s.names[11] === 'standard' && s.names[0] === 'blank'), 'kit layout: 39 duplicate unknowns → 4 batches with blank and standard');
  const s0 = kp.subs[0];
  check(s0.doses[1][0] === 2 && s0.doses[1].slice(1).every(v => v === null) && s0.cols[1][0].length === 2 && s0.cols[1].slice(1).every(x => !x), 'kit layout: an unknown is one step at its dose (1:2), both replicate wells averaged');
  const v96 = (r, c) => 0.1 + r * 0.1 + c * 0.01;
  const csvK = ['', '', '', 'ID1: kit,ID2: x,ID3: y,', 'Absorbance', '', '1. Raw Data (450 1)', '', ',1,2,3,4,5,6,7,8,9,10,11,12,',
    ...Array.from({length: 8}, (_, r) => 'ABCDEFGH'[r] + ',' + Array.from({length: 12}, (_, c) => v96(r, c)).join(',')), '', '2. Raw Data (570 2)', '', ',1,2,3,4,5,6,7,8,9,10,11,12,',
    ...Array.from({length: 8}, (_, r) => 'ABCDEFGH'[r] + ',' + Array(12).fill(0.04).join(',')), ''].join('\r\n');
  const rk = api.compileFiles([{name: 'kit.CSV', text: csvK, is384: false}], ck, plain);
  const gk = api.parseCsvText(rk[0].text).slice(9, 17).map(row => row.slice(1, 13));   // as the app reads it: 450 nm block
  check(rk.length === 4 && rk[0].names[1] === 'U1' && Math.abs(gk[0][1] - (v96(0, 2) + v96(0, 3)) / 2) < 1e-4 && gk.slice(1).every(row => row[1] === ''), 'kit layout: plate data holds the replicate mean at step 1, the other steps empty');
  // no doses: duplicates / triplicates are replicates of an undiluted sample, not dilution steps
  const neat = [['Plate 1'], ...Array.from({length: 8}, (_, i) => ['ABCDEFGH'[i], `Standard@${S2[i]}`, i < 3 ? 'X' : i < 5 ? 'Y' : 'water'])];
  const cn = api.compileMap(api.parsePlateMap(bookOf(neat))), ns = cn.plates[0].subs[0], xi = ns.names.indexOf('X'), yi = ns.names.indexOf('Y');
  check(cn.errors.length === 0 && ns.doses[xi][0] === 1 && ns.cols[xi][0].length === 3 && !ns.cols[xi][1] && ns.cols[yi][0].length === 2, 'undosed triplicate / duplicate: one undiluted step (1:1), wells averaged');
  check(cn.plates[0].notes.some(n => /2 samples \("X", "Y"\) have at most 4 wells without a dose: read as replicates of an undiluted sample/.test(n)), 'undosed replicates: the preview says how they are read');
  const five = [['Plate 1'], ...Array.from({length: 8}, (_, i) => ['ABCDEFGH'[i], `Standard@${S2[i]}`, i < 5 ? 'Z' : ''])];
  const cf = api.compileMap(api.parsePlateMap(bookOf(five))), fs0 = cf.plates[0].subs[0], zi = fs0.names.indexOf('Z');
  check(cf.errors.length === 0 && fs0.cols[zi].filter(Boolean).length === 5, 'more than 4 undosed wells stay a dilution series in reading order');
}

// ── reader files that are not a plain matrix ──
{
  const R = 'ABCDEFGHIJKLMNOP', od = (r, c) => +(0.1 + r * 0.05 + c * 0.01).toFixed(3);
  // BMG well list across (Well Row / Well Col / Content / Raw Data), after a hand-edited matrix without a 1…24 header.
  const wells = []; for (let r = 0; r < 16; r++) for (let c = 0; c < 24; c++) wells.push([R[r], c + 1]);
  const list = ['User: USER', 'Raw Data (450)', ',301,,,,,,,,,,302', ...Array.from({length: 16}, (_, r) => `${r < 8 ? 100 * 4 ** r : R[r]},` + Array.from({length: 24}, (_, c) => od(r, c)).join(',')), '',
    'Well Row,' + wells.map(w => w[0]).join(','), 'Well Col,' + wells.map(w => w[1]).join(','), 'Content,' + wells.map((w, k) => 'Sample X' + (k + 1)).join(','),
    'Raw Data (450),' + wells.map(w => od(R.indexOf(w[0]), w[1] - 1)).join(',')].join('\n');
  const b = api.parse384Blocks(list).blocks;
  check(b.length === 1 && b[0].wl === 450 && b[0].rows[15][23] === od(15, 23) && b[0].rows[3][7] === od(3, 7), 'a 384-well BMG well list is read (wavelength from the label)');
  check(api.split384Text(list, 'x.csv').length === 4, 'the well list is cut into four subplates');
  // The same list running down the sheet, 96 wells, two reads.
  const w96 = wells.filter(w => R.indexOf(w[0]) < 8 && w[1] <= 12);
  const down = ['Well Row,Well Col,Content,Raw Data (450),Raw Data (570)', ...w96.map(w => `${w[0]},${w[1]},S,${od(R.indexOf(w[0]), w[1] - 1)},0.05`)].join('\n');
  const n = api.normalizePlateText(down, 'd.csv'), g = api.parseCsvText(n.text);
  check(g[9][1] === od(0, 0) && g[16][12] === od(7, 11) && g[21][1] === 0.05, 'a 96-well well list running down the sheet is read with both reads');
  // A labelled matrix row with only a few wells left (others deleted by hand) still counts.
  const gaps = [',1,2,3,4,5,6,7,8,9,10,11,12', ...R.slice(0, 8).split('').map((l, r) => l + ',' + Array.from({length: 12}, (_, c) => r === 2 && c > 1 ? '' : od(r, c)).join(','))].join('\n');
  check(api.parseReaderText(gaps, 'g.csv').blocks.length === 1, 'a labelled row with gaps keeps the block');
  let msg = ''; try { api.normalizePlateText('a,b\n,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24\nA,x', 'h.csv'); } catch (e) { msg = e.message; }
  check(/384-well header/.test(msg) && !/switch on/.test(msg), 'an unreadable 384 file says what is missing: ' + msg.slice(0, 60));
}

// ── Claude's recipes: adapting an unreadable plate file, labels written once above several columns ──
{
  const R = 'ABCDEFGHIJKLMNOP', aoa = [['my plate'], ['', ...Array.from({length: 24}, (_, c) => 'S' + (c + 1))]];
  for (let r = 0; r < 16; r++) aoa.push([100 * 2 ** r, ...Array.from({length: 24}, (_, c) => r === 3 && c === 5 ? 'OVER' : +(0.1 + r * 0.01 + c * 0.001).toFixed(4))]);
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Sheet1');
  const res = api.adaptBuild(wb, 'odd.xlsx', {plates: [{name: '1', wells: '384', reads: [{wavelength: 450, sheet: 'Sheet1', range: 'B3:Y18'}]}]});
  const back = res.plates[0] && api.parse384Blocks(res.plates[0].text).blocks[0];
  check(res.errors.length === 0 && back && back.wl === 450 && back.rows[15][23] === 0.273 && back.rows[3][5] === null, 'an adapted 384 plate reads back (text cells become gaps)');
  const bad = api.adaptBuild(wb, 'odd.xlsx', {plates: [{name: '1', wells: '96', reads: [{wavelength: 450, sheet: 'Sheet1', range: 'B3:Y18'}]}]});
  check(!bad.plates.length && /16 × 24 cells, a 96-well plate needs 8 × 12/.test(bad.errors[0]), 'a range of the wrong size is refused: ' + bad.errors[0]);
  const csv = api.fileWorkbook(null, 'x;y\n' + R.slice(0, 8).split('').map((l, r) => Array.from({length: 12}, (_, c) => (0.2 + r * 0.1 + c * 0.01).toFixed(2).replace('.', ',')).join(';')).join('\n'));
  const r96 = api.adaptBuild(csv, 'semi.csv', {plates: [{name: 'p', wells: '96', reads: [{wavelength: 450, sheet: 'data', range: 'A2:L9'}]}]});
  check(r96.plates.length === 1 && api.parseReaderText(r96.plates[0].text, 'x').blocks[0].rows[7][11] === 1.01, 'a semicolon CSV with decimal commas is adapted as a 96-well plate');
  // A workbook with the app's own plate map sheet beside the readings is split.
  const comb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(comb, XLSX.utils.aoa_to_sheet([[''], ['', ...Array.from({length: 12}, (_, c) => c + 1)], ...R.slice(0, 8).split('').map((l, r) => [l, ...Array.from({length: 12}, (_, c) => 0.1 + r * 0.1)])]), 'Data');
  XLSX.utils.book_append_sheet(comb, XLSX.utils.aoa_to_sheet([['Plate 1'], ['', ...Array.from({length: 12}, (_, c) => c + 1)], ...R.slice(0, 8).split('').map((l, r) => [l, ...Array.from({length: 12}, (_, c) => c === 11 ? `standard@${1000 / 2 ** r}` : `s${c}@${50 * 3 ** r}`)])]), 'Plate map');
  const sp = api.splitCombinedWorkbook(comb);
  check(sp && sp.dataSheets.join() === 'Data' && XLSX.read(sp.mapBytes, {type: 'array'}).SheetNames.join() === 'Plate map', 'a plate file with a "Plate map" sheet is split into data and map');
  // Recipe with a subject label written once above several columns.
  const lay = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(lay, XLSX.utils.aoa_to_sheet([['', '301', '', '', '302', '', ''], ['', 'day 1', 'day 2', 'day 3', 'day 1', 'day 2', 'Standard']]), 'L');
  const mr = api.buildMapFromRecipe(lay, {unit: 'ng/mL', standard_doses: [800, 400, 200, 100, 50, 25, 12.5, 0], sample_doses: [100, 400, 1600, 6400, 25600, 102400, 409600, 0],
    plates: [{number: 1, file_name: '', regions: [{label: '', sheet: 'L', first_row: 'A', direction: 'down', first_column: 1, name_ranges: ['B1:G1', 'B2:G2']}]}]});
  const row0 = mr.blocks[0].cells[0], row7 = mr.blocks[0].cells[7];
  check(mr.errors.length === 0 && row0.join('|') === '301 day 1@100|301 day 2@100|301 day 3@100|302 day 1@100|302 day 2@100|standard@800', 'a label written once fills the columns to its right; the standard keeps its name: ' + row0.join('|'));
  check(row7.slice(0, 5).every(v => v === '') && row7[5] === 'standard@0', 'dose 0 leaves a sample well empty and makes the standard\'s zero calibrator');
}

// ---- the template's notes: they read back as no block, and the worked examples in them compile as described ----
{
  const viaFile = (blocks, n384) => { const wb = api.mapWorkbook(api.mapAoa('ng/mL', blocks), n384 ? 24 : 12, true);
    return api.compileMap(api.parsePlateMap(XLSX.read(XLSX.write(wb, {bookType: 'xlsx', type: 'array'}), {type: 'array'}))); };
  const ST = Array.from({length: 8}, (_, i) => 1000 / Math.pow(5, i)), SA = Array.from({length: 8}, (_, i) => 50 * Math.pow(3, i));
  const cols24 = Array.from({length: 24}, (_, j) => j + 1), cols12 = cols24.slice(0, 12);
  // the blank 384 template, as plateMapFromCurrent writes it
  const tpl = viaFile([1, 2].map(f => ({title: `Plate ${f}`, hint: `plate ${f}`, cols: cols24, rowOff: 0,
    cells: Array.from({length: 16}, (_, i) => cols24.map(c => c === 24 ? `standard@${ST[i % 8]}` : c === 23 ? 'blank' : `sample ${c + 22 * (i >> 3)}@${SA[i % 8]}`))})), true);
  check(tpl.errors.length === 0 && tpl.plates.length === 2 && tpl.plates.every(p => p.subs.length === 5 && p.subs.reduce((a, s) => a + s.nSamples, 0) === 44), 'template: the notes are not read as blocks, 2 plates × 44 samples in 5 batches' + (tpl.errors.length ? ' (' + tpl.errors.join(' | ') + ')' : ''));
  const heads = api.MAP_NOTES.filter(t => t.startsWith('## ')).length;
  const twb = XLSX.read(XLSX.write(api.mapWorkbook(api.mapAoa('ng/mL', []), 24, true), {bookType: 'xlsx', type: 'array'}), {type: 'array'});
  const nrows = XLSX.utils.sheet_to_json(twb.Sheets[api.NOTES_SHEET] || {}, {header: 1});
  check(twb.SheetNames.join() === 'Plate map,' + api.NOTES_SHEET && nrows.length === api.MAP_NOTES.length && heads >= 4 && !nrows.some(r => /^## /.test(String(r[0]))), 'template: the notes are on their own sheet, headings written without the marker');
  { // name cells (and the unit) yellow, dose cells orange
    const aoa = api.mapAoa('ng/mL', [{title: 'Plate 1', cols: cols12, rowOff: 0, cells: Array.from({length: 8}, () => cols12.map(() => ''))}]);
    const ws = api.mapWorkbook(aoa, 12, true).Sheets['Plate map'], rgb = (r, c) => { const x = ws[XLSX.utils.encode_cell({r, c})]; return x && x.s && x.s.fill.fgColor.rgb; };
    const doses = aoa.input.filter(e => e[2] === 'dose'), rest = aoa.input.filter(e => e[2] !== 'dose');
    check(doses.length === 96 && rest.length === 97 && doses.every(([r, c]) => rgb(r, c) === api.TEMPLATE_ORANGE) && rest.every(([r, c]) => rgb(r, c) === api.TEMPLATE_YELLOW)
      && doses.every(([r, c]) => aoa.find(l => l[1] === 'name')[c] === 'dose'), 'template: name cells yellow, dose cells orange');
  }
  const only = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(only, twb.Sheets['Plate map'], 'Plate map');
  check(api.parsePlateMap(only) !== null, 'template: the plate map sheet loads without the notes sheet');
  // A: 96-well, blank + 10 samples + standard
  const exA = viaFile([{title: 'Plate 1', cols: cols12, rowOff: 0, cells: Array.from({length: 8}, (_, i) => cols12.map(c => c === 1 ? 'blank' : c === 12 ? `standard@${ST[i]}` : `S${c - 1}@${SA[i]}`))}]);
  check(exA.errors.length === 0 && exA.plates[0].subs.length === 1 && exA.plates[0].subs[0].nSamples === 10, 'example A: one batch of 10 samples');
  // B: two assays in alternating columns, blanks named per assay, then all called "blank"
  const exB = blank => viaFile([{title: 'Plate 1', cols: cols24, rowOff: 0, cells: Array.from({length: 16}, (_, i) => cols24.map(c => {
    const a = c % 2 ? 'YU2' : 'anti10';
    if (i >= 8) return c <= 2 ? (blank ? 'blank' : `blank ${a}`) : '';
    return c <= 2 ? `standard ${a}@${ST[i]}` : `M${Math.ceil((c - 2) / 2)}-${a}@${SA[i]}`; }))}], true);
  [false, true].forEach(same => { const b = exB(same), subs = b.plates[0] ? b.plates[0].subs : [];
    check(b.errors.length === 0 && subs.length === 4 && subs.every(s => s.names.slice(1, 11).filter(Boolean).every(n => n.endsWith(s.stdLabel))), `example B (${same ? 'one blank' : 'blank per assay'}): every sample with its own assay's standard` + (b.errors.length ? ' (' + b.errors.join(' | ') + ')' : '')); });
  // C: one standard per half
  const exC = viaFile([{title: 'Plate 1', cols: cols24, rowOff: 0, cells: Array.from({length: 16}, (_, i) => cols24.map(c => c === 24 ? `standard ${i < 8 ? 'top' : 'bottom'}@${ST[i % 8]}` : c <= 4 ? `S${c + 4 * (i >> 3)}@${SA[i % 8]}` : ''))}], true);
  check(exC.errors.length === 0 && exC.plates[0].subs.length === 2 && exC.plates[0].subs.find(s => s.stdLabel === 'top').names.includes('S1') && exC.plates[0].subs.find(s => s.stdLabel === 'bottom').names.includes('S5'), 'example C: top samples use the top standard, bottom ones the bottom standard');
  // D: kit in duplicates (7 concentrations and 0; samples in two undosed wells)
  const kit = [1000, 500, 250, 125, 62.5, 31.25, 15.6, 0];
  const exD = viaFile([{title: 'Plate 1', cols: cols12, rowOff: 0, cells: Array.from({length: 8}, (_, i) => cols12.map(c => c <= 2 ? `standard@${kit[i]}` : `P${(c - 3) * 4 + (i >> 1) + 1}`))}]);
  const dS = exD.plates[0] ? exD.plates[0].subs : [];
  check(exD.errors.length === 0 && dS.reduce((a, s) => a + s.nSamples, 0) === 40 && dS.every(s => s.blank && s.doses[1][0] === 1 && s.doses[1][1] === null), 'example D: 40 samples read as undiluted duplicates, the zero calibrator as the blank' + (exD.errors.length ? ' (' + exD.errors.join(' | ') + ')' : ''));
}

console.log(failed ? `\n${failed} check(s) FAILED` : '\nall checks passed');
process.exit(failed ? 1 : 0);
