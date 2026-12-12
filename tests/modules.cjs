// Module contracts run without a document, localStorage, Android or app controller.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const runtime = vm.createContext({});
for (const name of ['study-model.js', 'study-repository.js', 'views.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../static', name), 'utf8'), runtime, { filename: name });
}
const { ShitiStudy: Model, ShitiRepository: Repository, ShitiViews: Views } = runtime;
const clone = value => JSON.parse(JSON.stringify(value));
const bank = { id: 'module-test', title: '<img src=x onerror=bad()>', source_name: '虚构.docx', questions: [
  { id: 'q1', kind: 'single', stem: '<script>bad()</script>', options: [{ key: 'A', text: '甲' }, { key: 'B', text: '乙' }], answer: ['B'], explanation: '虚构解析' },
  { id: 'q2', kind: 'multiple', stem: '虚构多选', options: [{ key: 'A', text: '甲' }, { key: 'B', text: '乙' }, { key: 'C', text: '丙' }], answer: ['A', 'C'] },
  { id: 'q3', kind: 'judgment', stem: '虚构判断', options: [{ key: 'A', text: '正确' }, { key: 'B', text: '错误' }], answer: ['A'] },
] };
const settings = { singleCount: 1, multipleCount: 1, judgmentCount: 1, singleScore: 2, multipleScore: 3, judgmentScore: 4, shuffleOptions: true };
function fixture(saved) {
  const state = Model.createState(), study = Model.create(state);
  study.applyBank(clone(bank), saved);
  state.loading = false;
  state.banks = [state.bank];
  return { state, study };
}
function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}
function renderFrozen(state) {
  const snapshot = clone(state);
  deepFreeze(snapshot);
  const study = Model.create(snapshot);
  const views = Views.create(snapshot, study, Model, { getPreference: () => 'dark' });
  const before = JSON.stringify(snapshot);
  const page = views.renderPage(), dialog = views.renderDialog();
  assert.equal(views.renderPage(), page, 'repeat rendering stays stable');
  assert.equal(JSON.stringify(snapshot), before, 'rendering cannot change any state');
  assert.doesNotMatch(page + dialog, /<script>bad\(\)<\/script>|<img src=x onerror=bad\(\)>/);
  return { page, dialog };
}
function modelAndViews() {
  assert.equal(runtime.document, undefined);
  assert.equal(runtime.localStorage, undefined);
  const saved = { answers: { q1: { selected: ['A'], correct: false } }, lastIndex: -2 };
  const original = JSON.stringify(saved);
  const { state, study } = fixture(saved);
  study.startSession('practice');
  assert.equal(state.index, 0, 'invalid historic index stays within the question list');
  assert.equal(study.jumpQuestion(0.5), undefined);
  assert.equal(study.jumpQuestion(-1), undefined);
  study.retryQuestion();
  assert.equal(study.selectAnswer('Z'), false);
  study.selectAnswer('B'); study.submitAnswer();
  assert.equal(state.progress.wrongMap.q1.streak, 1);
  const result = study.finishSession();
  assert.equal(result.correct, 1);
  assert.equal(result.unanswered, 2);
  assert.equal(state.progress.wrongMap.q1.streak, 1, 'finishing does not count an already submitted answer twice');
  assert.equal(study.finishSession(), undefined, 'finishing is idempotent');
  assert.equal(study.selectAnswer('A'), false, 'review cannot mutate answers');
  assert.equal(JSON.stringify(saved), original, 'migrated input remains an independent snapshot');
  state.responses.q1.push('A');
  assert.deepEqual(clone(result.responses.q1), ['B'], 'result responses are independent');
  renderFrozen(state);

  const ordinary = JSON.stringify(state.progress.answers);
  for (let round = 0; round < 3; round++) {
    study.startSession('archive'); study.selectAnswer('B'); study.submitAnswer(); study.finishSession();
  }
  assert.equal(JSON.stringify(state.progress.answers), ordinary);
  assert.equal(state.progress.wrongMap.q1.streak, 1, 'permanent archive practice leaves retry streak unchanged');
  assert.equal(state.progress.wrongArchive.q1.attempts, 3);
  assert.equal(state.progress.wrongArchive.q1.correctAttempts, 3);
  assert.match(renderFrozen(state).page, /本题在错题库练习 3 次/);
  for (let round = 0; round < 2; round++) {
    study.startSession('wrong'); study.selectAnswer('B'); study.submitAnswer(); study.finishSession();
  }
  assert.equal(state.progress.wrongMap.q1, undefined);
  assert.ok(state.progress.wrongArchive.q1, 'three correct retry attempts retain the permanent archive');

  const large = fixture();
  large.state.questions = Array.from({ length: 130000 }, (_, index) => ({ ...bank.questions[2], id: 'large-' + index }));
  large.study.startRandom({ singleCount: 0, multipleCount: 0, judgmentCount: 130000 });
  assert.equal(large.state.sessionQuestions.length, 130000, 'large valid banks do not overflow the function argument stack');

  const second = fixture();
  assert.deepEqual(clone(second.state.progress.answers), {}, 'model instances do not share progress');
  const paperSettings = { ...settings };
  second.study.startExam(paperSettings);
  paperSettings.singleScore = 999;
  assert.equal(second.state.examSettings.singleScore, 2, 'caller changes cannot alter an ongoing exam');
  assert.deepEqual(clone(second.state.sessionQuestions.map(q => q.kind)), ['single', 'multiple', 'judgment']);
  for (let i = 0; i < 3; i++) {
    second.study.jumpQuestion(i);
    for (const key of second.study.currentQuestion().answer) second.study.selectAnswer(key);
    second.study.submitAnswer();
    assert.deepEqual(clone(second.state.progress.answers), {}, 'exam grades only on finish');
  }
  const selectedBeforePause = JSON.stringify(second.state.responses);
  second.study.leaveSession('home');
  assert.equal(second.study.selectAnswer('A'), false);
  assert.equal(second.study.resumeSession(), true);
  assert.equal(JSON.stringify(second.state.responses), selectedBeforePause);
  const exam = second.study.finishSession();
  assert.equal(exam.score, 9); assert.equal(exam.total, 9);
  for (const question of bank.questions) {
    assert.deepEqual(clone(second.state.progress.answers[question.id].selected).sort(), [...question.answer].sort(), 'shuffled responses save canonical keys');
  }
  assert.equal(second.state.progress.exams.length, 1);
  assert.equal(second.study.finishSession(), undefined);
  renderFrozen(second.state);
  for (const bad of [NaN, Infinity, -1, 1.2, 1001]) {
    assert.throws(() => second.study.startExam({ ...settings, singleScore: bad }), /分值/);
  }
  assert.throws(() => second.study.startRandom({ ...settings, singleCount: 2 }), /题量/);
  assert.throws(() => second.study.startRandom({ ...settings, singleCount: 0, multipleCount: 0, judgmentCount: 0 }), /至少/);

  // Every page and dialog is rendered from an immutable state without the controller.
  const pages = fixture({ answers: { q1: { correct: false, selected: ['A'] } }, bookmarks: ['q1'] });
  for (const mode of ['practice', 'memorize', 'wrong', 'archive', 'bookmarks', 'random', 'exam']) {
    if (mode === 'random') pages.study.startRandom(settings);
    else if (mode === 'exam') pages.study.startExam(settings);
    else pages.study.startSession(mode);
    renderFrozen(pages.state);
    if (!['memorize', 'exam'].includes(mode)) {
      for (const key of pages.study.currentQuestion().answer) pages.study.selectAnswer(key);
      pages.study.submitAnswer();
    }
    pages.state.questionMapOpen = true;
    renderFrozen(pages.state);
    pages.study.finishSession();
    const resultPage = renderFrozen(pages.state).page;
    const active = resultPage.match(/class="nav-item active" data-action="nav" data-view="([^"]+)"/)[1];
    assert.equal(active, ({ random: 'random-setup', exam: 'exam-setup', memorize: 'memorize', archive: 'archive' })[mode] || 'practice');
  }
  for (const view of ['home', 'random-setup', 'exam-setup']) {
    pages.state.view = view; renderFrozen(pages.state);
  }
  for (const type of ['appearance', 'import-guide', 'rename-bank', 'delete-bank', 'finish']) {
    pages.state.dialog = { type, bankTitle: bank.title, unanswered: 2 };
    assert.match(renderFrozen(pages.state).dialog, /ui-dialog/);
  }
  pages.state.dialog = null; pages.state.importOpen = true;
  renderFrozen(pages.state);
  const empty = fixture(); empty.study.clearBank(); empty.state.banks = [];
  assert.match(renderFrozen(empty.state).page, /empty-home/);
  console.log('model/views: isolated instances, independent snapshots, grading, wrong-library rules, shuffled answers, pause/resume, immutable pages/dialogs and escaping OK');
}
async function repositoryContracts() {
  const stored = new Map(), events = [];
  let release, fail = false, failDelete = false;
  let gate = new Promise(resolve => { release = resolve; });
  const storage = {
    async saveProgress(id, progress) {
      events.push(['write', id, clone(progress)]);
      await gate;
      if (fail) throw new Error('temporary write failure');
      stored.set(id, clone(progress));
    },
    async getProgress(id) { events.push(['read', id]); return clone(stored.get(id) || null); },
    async getBank(id) { return { ...bank, id }; },
    async deleteBank(id) { if (failDelete) throw new Error('temporary delete failure'); stored.delete(id); },
    async saveBank(value) { return value; },
  };
  const prefs = new Map();
  const repo = Repository.create(storage, { getItem: key => prefs.get(key), setItem: (key, value) => prefs.set(key, value) });
  const progress = { answers: { q1: { selected: ['A'] } } };
  const first = repo.saveProgress('a', progress);
  progress.answers.q1.selected[0] = 'B';
  const second = repo.saveProgress('a', progress);
  const loading = repo.loadBank('a');
  await Promise.resolve(); await Promise.resolve();
  assert.equal(events.filter(event => event[0] === 'read').length, 0, 'load waits for queued writes');
  release(); await Promise.all([first, second]);
  assert.deepEqual(events.filter(event => event[0] === 'write').map(event => event[2].answers.q1.selected), [['A'], ['B']]);
  assert.deepEqual((await loading).progress.answers.q1.selected, ['B']);
  fail = true;
  await assert.rejects(repo.saveProgress('a', { revision: 3 }), /temporary write/);
  fail = false;
  assert.equal((await repo.loadBank('a')).progress.revision, 3, 'load retries the unsaved snapshot');
  fail = true;
  await assert.rejects(repo.saveProgress('a', { revision: 4 }));
  failDelete = true;
  await assert.rejects(repo.deleteBank('a'), /delete/);
  fail = false; failDelete = false;
  assert.equal((await repo.loadBank('a')).progress.revision, 4, 'failed delete retains pending data');
  fail = true;
  await assert.rejects(repo.saveProgress('a', { revision: 5 }));
  await repo.deleteBank('a');
  fail = false;
  await repo.flushProgress();
  assert.equal(stored.has('a'), false, 'deleted bank has no retry that resurrects its progress');
  await assert.rejects(repo.saveProgress('a', { revision: 6 }), /删除/, 'late writes cannot recreate deleted progress');
  let releaseDelete;
  const deleteGate = new Promise(resolve => { releaseDelete = resolve; });
  storage.deleteBank = async id => { await deleteGate; stored.delete(id); };
  await repo.saveProgress('b', { revision: 1 });
  const deleting = repo.deleteBank('b');
  await assert.rejects(repo.saveProgress('b', { revision: 2 }), /删除/, 'writes during deletion are blocked');
  let idle = false;
  repo.whenIdle().then(() => { idle = true; });
  await Promise.resolve(); await Promise.resolve();
  assert.equal(idle, false, 'the persistence queue includes deletion');
  releaseDelete(); await deleting;
  assert.equal(stored.has('b'), false);
  await repo.saveProgress('c', { revision: 7 });
  assert.equal(stored.get('c').revision, 7, 'deleting one bank does not block others');
  repo.rememberBank('b'); assert.equal(repo.activeBankId(), 'b');
  await assert.rejects(repo.importBank({ questions: [] }, 'empty.docx'), /没有识别/);
  assert.equal((await repo.importBank({ questions: bank.questions }, '题库.docx')).title, '题库');
  const unavailablePrefs = Repository.create(storage, { getItem() { throw new Error(); }, setItem() { throw new Error(); } });
  assert.equal(unavailablePrefs.activeBankId(), null);
  unavailablePrefs.rememberBank('b');
  console.log('repository: ordered snapshot writes, flush-before-read, failure retry, failed/successful deletion and preference fallback OK');
}
(async () => { modelAndViews(); await repositoryContracts(); })().catch(error => { console.error(error); process.exitCode = 1; });
