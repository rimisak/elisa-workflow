// Copy & paste review over all plates: `node tests/aibatch.js`. Checks how one pasted Claude reply is split into plate
// answers and validated (aiBatchParse, salvagePlateObjects); applying them uses the same path as the API review.
const fs = require('fs');
const path = require('path');
const lines = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').split('\n');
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
const names = ['AI_SCHEMA', 'AI_BATCH_SCHEMA', 'parseAnswerJson', 'salvagePlateObjects', 'aiBatchParse'];
const api = new Function(names.map(grab).join('\n') + `\nreturn {${names.join(',')}};`)();

let failed = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) failed++; };
const throws = f => { try { f(); return ''; } catch (e) { return e.message; } };
const plate = (n, extra) => ({plate: n, decision: 'accept', decisions: [{column: 3, dose_index: 7, action: 'exclude'}], invert: [], curve_reviews: [], notes: '', ...extra});

// 1. The schema asks for one entry per plate with the single-plate fields plus its number.
const it = api.AI_BATCH_SCHEMA.properties.plates.items;
check(it.required.includes('plate') && api.AI_SCHEMA.required.every(k => it.required.includes(k)), 'batch schema: plate number + every single-plate field required');

// 2. A complete answer, with a code fence and chat text around it.
let r = api.aiBatchParse('Here you go:\n```json\n' + JSON.stringify({plates: [plate(1), plate(2), plate(3, {decision: 'needs_human'})]}) + '\n```', [1, 2, 3]);
check(r.entries.length === 3 && !r.missing.length && !r.problems.length, 'complete answer: 3 plates, nothing missing');
check(r.entries[2].out.decision === 'needs_human' && r.entries[0].out.decisions[0].column === 3, 'complete answer: fields kept');

// 3. Missing, extra, duplicate and malformed plates.
r = api.aiBatchParse(JSON.stringify({plates: [plate(1), plate(1), plate(9), plate(2, {decision: 'maybe'}), plate(4, {decisions: [{column: 13, dose_index: 0, action: 'exclude'}]}), {notes: 'x'}]}), [1, 2, 3, 4]);
check(r.entries.map(e => e.plate).join() === '1', 'mixed answer: only plate 1 usable');
check(r.missing.join() === '2,3,4', 'mixed answer: plates 2, 3, 4 reported missing');
check(r.problems.some(p => /plate 1 was answered twice/.test(p)) && r.problems.some(p => /plate 9 was not in the prompt/.test(p))
  && r.problems.some(p => /plate 2: no valid "decision"/.test(p)) && r.problems.some(p => /plate 4: a decision/.test(p)) && r.problems.some(p => /no plate number/.test(p)), 'mixed answer: every problem named');

// 4. String numbers are accepted (models sometimes quote them).
r = api.aiBatchParse(JSON.stringify({plates: [plate('2', {decisions: [{column: '5', dose_index: '0', action: 'ignore'}]})]}), [2]);
check(r.entries.length === 1 && r.entries[0].out.decisions[0].column === 5 && r.entries[0].out.decisions[0].dose_index === 0, 'quoted numbers are read as numbers');

// 5. A reply cut off in the middle of plate 3: plates 1 and 2 are used, 3 is reported.
const full = JSON.stringify({plates: [plate(1), plate(2, {notes: 'brace } in "text"'}), plate(3)]});
r = api.aiBatchParse(full.slice(0, full.lastIndexOf('{"plate":3') + 25), [1, 2, 3]);
check(r.entries.map(e => e.plate).join() === '1,2' && r.missing.join() === '3', 'cut-off reply: complete plates kept, the cut one missing');
check(r.problems[0] === 'the reply looks cut off or incomplete', 'cut-off reply: reported as cut off');

// 6. Two replies pasted one after another (the chat continued the answer).
r = api.aiBatchParse(JSON.stringify({plates: [plate(1)]}) + '\n\n' + JSON.stringify({plates: [plate(2)]}), [1, 2]);
check(r.entries.map(e => e.plate).join() === '1,2' && !r.missing.length, 'two pasted replies: both plates used');

// 7. A single-plate answer (the per-plate prompt) still works, and is refused for a multi-plate prompt.
r = api.aiBatchParse(JSON.stringify({decision: 'accept', decisions: [], invert: [], curve_reviews: [], notes: ''}), [5]);
check(r.entries.length === 1 && r.entries[0].plate === 5, 'single-plate answer maps to the prompted plate');
check(/without a plate number/.test(throws(() => api.aiBatchParse(JSON.stringify({decision: 'accept', decisions: []}), [1, 2]))), 'single-plate answer refused for a 2-plate prompt');

// 8. Rubbish.
check(/No JSON answer found/.test(throws(() => api.aiBatchParse('Sorry, I cannot help with that.', [1]))), 'no JSON: plain-language error');
check(/no "plates" list/.test(throws(() => api.aiBatchParse('{"foo": 1}', [1]))), 'wrong JSON: no plates list');

console.log(failed ? `${failed} check(s) failed` : 'all checks passed');
process.exit(failed ? 1 : 0);
