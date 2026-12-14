// Optional capacity regression: node tests/backup-large.cjs. Never bundled in APK.
// Exercises a document accepted by the importer, with genuine resumed study state.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {performance} = require('node:perf_hooks');
const context = {console}; context.window = context; vm.createContext(context);
for (const name of ['importer.js', 'study-model.js', 'backup.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'static', name), 'utf8'), context);
}
const count = 130000;
const section = '判断题\n' + Array.from({length:count/2}, (_, index) => `${index+1}.x\n答案:对\n`).join('');
const document = section + section;
assert.ok(document.length < 2000000, 'The document fits the current import text limit');
const parsed = context.QuestionImporter.parseText(document, 'large.docx');
assert.equal(parsed.questions.length, count, 'Every question in the valid document imports');
const bank = {id:'large', title:parsed.title, source_name:'large.docx', created_at:'2026-12-01T00:00:00.000Z',
  question_count:count, single_count:0, multiple_count:0, judgment_count:count,
  questions:parsed.questions.map((question, index) => ({...question, id:`large:${index}`}))};
const progress = {answers:Object.fromEntries(bank.questions.map(question => [question.id,
  {selected:['A'], correct:true, at:1700000000000}])), wrongMap:{}, wrongArchive:{}, bookmarks:[], lastIndex:0, exams:[]};
const state = context.ShitiStudy.createState(), model = context.ShitiStudy.create(state);
model.applyBank(bank, progress);
model.startSession('practice');
model.jumpQuestion(count - 1);
model.retryQuestion();
model.selectAnswer('B');
const saved = {...state.progress, session:model.sessionSnapshot(), checkpointRevision:9000000000000000};
const preferences = {appearance:'dark', activeBankId:bank.id};
function nodes(value) {
  if (value === null || typeof value !== 'object') return 1;
  let total = 1;
  for (const key of Object.keys(value)) total += nodes(value[key]);
  return total;
}
function digest(value) {
  const canonical = JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : item);
  return crypto.createHash('sha256').update(canonical).digest('hex');
}
const nodeCount = nodes({banks:[{bank, progress:saved}], preferences});
assert.ok(nodeCount > 3000000, 'Realistic history plus a session exceeds the old structural limit');
const bankDigest = digest(bank);
const expectedProgress = {...saved}; delete expectedProgress.checkpointRevision;
const progressDigest = digest(expectedProgress);
const started = performance.now();
const serialized = context.ShitiBackup.stringify([{bank, progress:saved}], preferences);
const bytes = Buffer.byteLength(serialized, 'utf8');
assert.ok(bytes < context.ShitiBackup.MAX_BYTES, 'This valid large bank and its history fit the file size limit');
const restored = context.ShitiBackup.parse(serialized);
assert.equal(restored.banks.length, 1);
assert.equal(digest(restored.banks[0].bank), bankDigest, 'All questions and metadata survive backup roundtrip');
assert.equal(digest(restored.banks[0].progress), progressDigest, 'All learning and session data survive backup roundtrip');
assert.equal(saved.checkpointRevision, 9000000000000000, 'Export leaves the device revision untouched');
assert.equal(restored.banks[0].progress.checkpointRevision, undefined, 'A local checkpoint revision is not portable');
const resumeState = context.ShitiStudy.createState(), resume = context.ShitiStudy.create(resumeState);
resume.applyBank(restored.banks[0].bank, restored.banks[0].progress);
const beforeResume = digest(resumeState.progress);
assert.equal(resume.restoreSession(restored.banks[0].progress.session), true);
assert.equal(resumeState.view, 'home');
assert.equal(resumeState.suspendedSession, true);
assert.equal(resumeState.index, count - 1);
assert.equal(resumeState.sessionQuestions.length, count);
assert.equal(JSON.stringify(resumeState.responses[`large:${count-1}`]), '["B"]');
assert.equal(resumeState.revealed[`large:${count-1}`], undefined, 'An unsubmitted answer remains unsubmitted');
assert.equal(resumeState.revealed['large:0'].correct, true, 'Previously submitted answers stay revealed');
assert.equal(digest(resumeState.progress), beforeResume, 'Restoring does not grade or modify history');
assert.equal(digest(bank), bankDigest, 'Backup does not mutate the live bank');
console.log(`backup-large: ${count} imported questions, ${document.length} text characters, ${bytes} bytes, ${nodeCount} nodes; full history/session roundtrip and resumed pending answer OK (${((performance.now()-started)/1000).toFixed(1)}s)`);
