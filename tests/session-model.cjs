// Cross-restart session contracts, without a browser, Android or structuredClone.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
let now = 1000000;
class Clock extends Date { static now() { return now; } }
const math = Object.create(Math); math.random = () => 0;
const runtime = vm.createContext({ Date: Clock, Math: math });
vm.runInContext(fs.readFileSync(path.join(__dirname, '../static/study-model.js'), 'utf8'), runtime);
const M = runtime.ShitiStudy;
const clone = value => JSON.parse(JSON.stringify(value));
const bank = { id: 'resume-bank', title: '虚构续答题库', questions: [
  { id: 'q1', number: 1, kind: 'single', stem: '独有题干甲', options: [{key:'A',text:'甲'},{key:'B',text:'乙'},{key:'C',text:'丙'}], answer:['B'], explanation:'独有解析甲' },
  { id: 'q2', number: 2, kind: 'multiple', stem: '独有题干乙', options: [{key:'A',text:'甲'},{key:'B',text:'乙'},{key:'C',text:'丙'}], answer:['A','C'], explanation:'独有解析乙' },
  { id: 'q3', number: 3, kind: 'judgment', stem: '独有题干丙', options: [{key:'A',text:'正确'},{key:'B',text:'错误'}], answer:['A'], explanation:'独有解析丙' },
] };
const saved = { answers: { q1:{selected:['A'],correct:false},q2:{selected:['B'],correct:false} },
  bookmarks:['q1','q2'], wrongMap:{q1:{streak:0},q2:{streak:0}},
  wrongArchive:{q1:{attempts:2,correctAttempts:1},q2:{attempts:3,correctAttempts:1}}, exams:[],lastIndex:0 };
const settings = {singleCount:1,multipleCount:1,judgmentCount:1,singleScore:2.5,multipleScore:3,judgmentScore:4,shuffleOptions:true};
function fixture(progress = saved, content = bank) {
  const state = M.createState(), study = M.create(state);
  study.applyBank(clone(content), clone(progress)); state.loading = false;
  return { state, study };
}
function start(study, mode) {
  if (mode === 'exam') study.startExam(settings);
  else if (mode === 'random') study.startRandom(settings);
  else study.startSession(mode);
}
for (const mode of ['practice','random','exam','memorize','wrong','archive','bookmarks']) {
  const first = fixture(); start(first.study, mode);
  if (!['exam','memorize'].includes(mode)) {
    first.study.retryQuestion();
    for (const key of first.study.currentQuestion().answer) first.study.selectAnswer(key);
    first.study.submitAnswer();
  } else if (mode === 'exam') first.study.selectAnswer(first.study.currentQuestion().answer[0]);
  first.study.jumpQuestion(1);
  if (mode !== 'memorize') {
    first.study.retryQuestion();
    first.study.selectAnswer(first.study.currentQuestion().answer[0]);
  }
  first.state.questionMapOpen = true;
  now += 2100;
  const snapshot = first.study.sessionSnapshot();
  const snapshotJson = JSON.stringify(snapshot);
  assert.equal(snapshot.version, 1); assert.equal(snapshot.mode, mode);
  assert.equal(snapshot.elapsedMs, 2100);
  assert.doesNotMatch(snapshotJson, /独有题干|独有解析/, 'checkpoint must not duplicate question content');
  const progress = clone(first.state.progress);
  now += 86400000; // App is killed and phone remains off for one day.
  const next = fixture({...progress, session:clone(snapshot)});
  assert.equal(Object.hasOwn(next.state.progress,'session'), false);
  assert.equal(next.study.restoreSession(snapshot), true, mode);
  assert.equal(next.state.view, 'home'); assert.equal(next.state.suspendedSession, true);
  assert.equal(next.state.index, 1); assert.equal(next.state.questionMapOpen, true);
  assert.deepEqual(clone(next.state.sessionQuestions), clone(first.state.sessionQuestions), 'question and option order survive restart');
  assert.deepEqual(clone(next.state.responses), clone(first.state.responses));
  assert.deepEqual(clone(next.state.revealed), clone(first.state.revealed));
  assert.deepEqual(clone(next.state.progress), progress, 'restoring must not count any answer again');
  assert.deepEqual(clone(next.study.sessionSnapshot()), clone(snapshot), 'a restored pause is stable');
  now += 20000; // Reading the overview also does not count as answering time.
  assert.equal(next.study.sessionSnapshot().elapsedMs, 2100);
  next.study.resumeSession(); now += 1000;
  assert.equal(next.study.sessionSnapshot().elapsedMs, 3100);
  const beforeFinish = clone(next.state.progress);
  next.study.finishSession();
  assert.equal(next.state.examResult.duration, 3);
  assert.equal(next.study.sessionSnapshot(), null, 'finishing clears the resumable checkpoint');
  const completedProgress = JSON.stringify(next.state.progress);
  next.study.finishSession();
  assert.equal(JSON.stringify(next.state.progress), completedProgress);
  if (mode === 'archive') {
    assert.deepEqual(clone(next.state.progress.answers), beforeFinish.answers);
    assert.deepEqual(clone(next.state.progress.wrongMap), beforeFinish.wrongMap);
    assert.equal(next.state.progress.wrongArchive.q1.attempts, beforeFinish.wrongArchive.q1.attempts,
      'the already submitted archived answer is not counted twice after restart');
  }
  assert.equal(JSON.stringify(snapshot), snapshotJson, 'restore/finish leave the input snapshot untouched');
}
// Pausing before a checkpoint excludes time outside the active question screen.
const paused = fixture(); paused.study.startSession('memorize'); now += 2500;
paused.study.leaveSession('home'); now += 60000;
assert.equal(paused.study.sessionSnapshot().elapsedMs, 2500);
// A question removed from the retry list during this round must remain resumable.
const cleared = fixture({...saved,wrongMap:{q1:{streak:2}}}); cleared.study.startSession('wrong');
cleared.study.selectAnswer('B'); cleared.study.submitAnswer();
assert.equal(cleared.state.progress.wrongMap.q1, undefined);
const clearedCopy = fixture(cleared.state.progress);
assert.equal(clearedCopy.study.restoreSession(cleared.study.sessionSnapshot()), true);
assert.equal(clearedCopy.state.sessionQuestions[0].id, 'q1');
clearedCopy.study.resumeSession(); clearedCopy.study.finishSession();
assert.equal(clearedCopy.state.progress.wrongMap.q1, undefined);
assert.ok(clearedCopy.state.progress.wrongArchive.q1);
// Independent copies protect both saved checkpoints and restored drafts.
const shuffled = fixture(); shuffled.study.startExam(settings);
shuffled.study.selectAnswer(shuffled.study.currentQuestion().answer[0]);
const good = shuffled.study.sessionSnapshot();
const goodJson = JSON.stringify(good);
shuffled.state.responses.q1.push('C');
assert.equal(JSON.stringify(good),goodJson);
const renamed = fixture(saved,{...bank,title:'重命名后的题库'});
assert.equal(renamed.study.restoreSession(good),true, 'renaming a bank does not invalidate progress');
renamed.state.responses.q1.push('C');
assert.equal(JSON.stringify(good),goodJson);
assert.deepEqual(clone(M.normalizeSession(good,bank)), clone(good));
assert.equal(M.normalizeSession(null,bank),null);
// Each failure leaves the entire existing state unchanged, including an active round.
const corruptions = [
  x => {x.version=2;}, x => {x.bankId='other';}, x=>{x.bankFingerprint='forged';}, x=>{x.unknown=1;},
  x=>{delete x.visited;}, x=>{x.index=-1;}, x=>{x.index=0.5;}, x=>{x.elapsedMs=-1;}, x=>{x.elapsedMs=Infinity;},
  x=>{x.questionIds[1]=x.questionIds[0];}, x=>{x.questionIds[0]='missing';},
  x=>{x.responses.q1=['Z'];}, x=>{x.responses.q1=['A','B'];}, x=>{x.responses.missing=['A'];},
  x=>{x.optionOrders.q1=['A','A','B'];}, x=>{x.optionOrders.q3=['A','B'];},
  x=>{delete x.optionOrders.q1;}, x=>{x.attempted=['missing'];}, x=>{x.visited=[];},
  x=>{x.examSettings.singleCount=2;}, x=>{x.examSettings.singleScore=0.1;},
  x=>{x.revealed.q1={correct:true};}, x=>{x.attempted=[];}, x=>{x.questionMapOpen='yes';},
  x=>{x.randomSettings.shuffleOptions='true';}, x=>{x.responses.q1={length:1};},
];
for (const corrupt of corruptions) {
  const target = fixture(); target.study.startSession('memorize');
  const before = JSON.stringify(target.state), bad=clone(good); corrupt(bad);
  assert.equal(target.study.restoreSession(bad),false);
  assert.equal(JSON.stringify(target.state),before,'invalid checkpoints cannot partially replace a session');
  assert.throws(()=>M.normalizeSession(bad,bank));
}
for (const edit of [
  b=>{b.questions[0].stem+='变更';}, b=>{b.questions[0].options[0].text+='变更';},
  b=>{b.questions[0].answer=['A'];}, b=>{b.questions[0].explanation+='变更';},
  b=>{b.questions[0].kind='multiple';}, b=>{b.questions.reverse();},
]) {
  const changed=clone(bank);edit(changed);const target=fixture(saved,changed);
  const before=JSON.stringify(target.state);
  assert.equal(target.study.restoreSession(good),false,'changed question content invalidates an old option mapping');
  assert.equal(JSON.stringify(target.state),before);
}
const archive = fixture(); archive.study.startSession('archive');
const noArchive = fixture({...saved,wrongArchive:{}});
assert.equal(noArchive.study.restoreSession(archive.study.sessionSnapshot()),false);
const cyclic = {}; cyclic.session = cyclic;
assert.deepEqual(clone(M.normalizeProgress({...saved,session:cyclic})), clone(M.normalizeProgress(saved)),
  'session payloads are not cloned or mixed into ordinary progress');
const cyclicTarget = fixture(); const cyclicBefore = JSON.stringify(cyclicTarget.state);
assert.equal(cyclicTarget.study.restoreSession(cyclic),false);
assert.equal(JSON.stringify(cyclicTarget.state),cyclicBefore);
const empty = fixture(); empty.study.clearBank();
assert.equal(empty.study.sessionSnapshot(),null); assert.equal(empty.study.restoreSession(good),false);
console.log('session model: seven modes, shuffled options, restart timing, independent snapshots, cleared retry entries, immutable rejection and content compatibility OK');

// Accepted backup limits must remain usable after more study and elapsed time.
vm.runInContext(fs.readFileSync(path.join(__dirname, '../static/backup.js'), 'utf8'), runtime);
const portableBank = { ...clone(bank), created_at: '2026-12-01T00:00:00.000Z' };
const boundary = fixture(); boundary.study.startSession('archive');
const longSession = boundary.study.sessionSnapshot(); longSession.elapsedMs = Number.MAX_SAFE_INTEGER;
const atLimit = clone(saved);
atLimit.wrongArchive.q1 = { attempts: Number.MAX_SAFE_INTEGER, correctAttempts: Number.MAX_SAFE_INTEGER };
atLimit.session = longSession;
const portable = runtime.ShitiBackup.parse(runtime.ShitiBackup.stringify([{ bank: portableBank, progress: atLimit }]));
const continued = fixture(portable.banks[0].progress, portable.banks[0].bank);
assert.equal(continued.study.restoreSession(portable.banks[0].progress.session), true);
continued.study.resumeSession(); now += 2000;
continued.study.retryQuestion(); continued.study.selectAnswer('B'); continued.study.submitAnswer();
assert.equal(continued.state.progress.wrongArchive.q1.attempts, Number.MAX_SAFE_INTEGER);
assert.equal(continued.state.progress.wrongArchive.q1.correctAttempts, Number.MAX_SAFE_INTEGER);
continued.study.retryQuestion(); continued.study.selectAnswer('A'); continued.study.submitAnswer();
assert.equal(continued.state.progress.wrongArchive.q1.attempts, Number.MAX_SAFE_INTEGER);
assert.equal(continued.state.progress.wrongArchive.q1.lastAnswer.correct, false);
const boundedSnapshot = continued.study.sessionSnapshot();
assert.equal(boundedSnapshot.elapsedMs, Number.MAX_SAFE_INTEGER);
assert.doesNotThrow(() => runtime.ShitiBackup.parse(runtime.ShitiBackup.stringify([
  { bank: portableBank, progress: { ...continued.state.progress, session: boundedSnapshot } }
])));
assert.equal(continued.study.finishSession().duration, Math.round(Number.MAX_SAFE_INTEGER / 1000));
const rollbackClock = fixture(); rollbackClock.study.startSession('practice'); now -= 1000;
assert.equal(rollbackClock.study.sessionSnapshot().elapsedMs, 0);
assert.equal(rollbackClock.study.finishSession().duration, 0);
console.log('numeric boundaries: imported maximum counters remain writable/exportable; elapsed saturation and clock rollback OK');
