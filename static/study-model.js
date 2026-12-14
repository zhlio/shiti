/** Answering rules and session state. No DOM, storage or Android dependencies. */
(function (root) {
'use strict';
const asInt = (value, fallback = 0) => Number.isFinite(Number(value)) ? Math.trunc(Number(value)) : fallback;
const boundedCount = value => Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.trunc(value)));
const answerOf = q => Array.isArray(q.answer) ? q.answer.map(x => String(x).toUpperCase()) : String(q.answer || '').toUpperCase().replace(/[^A-Z]/g, '').split('');
const sameAnswers = (a, b) => [...a].sort().join('') === [...b].sort().join('');
function randShuffle(items) {
  const shuffled = [...items];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}
function prepareSessionQuestions(questions, shuffleOptions) {
  if (!shuffleOptions) return questions;
  return questions.map(question => {
    if (question.kind === 'judgment') return question;
    const originalAnswer = answerOf(question);
    const options = randShuffle(question.options || []).map((option, index) => ({
      ...option,
      key: String.fromCharCode(65 + index),
      sourceKey: String(option.key).toUpperCase(),
    }));
    return {
      ...question,
      options,
      originalAnswer,
      answer: options.filter(option => originalAnswer.includes(option.sourceKey)).map(option => option.key),
    };
  });
}
function canonicalSelection(question, selected) {
  return selected.map(key => question.options.find(option => option.key === key)?.sourceKey || key);
}
function cloneStudyData(value) {
  // Progress and responses contain JSON data only, matching local storage.
  // Older Android WebViews lack structuredClone; keep independent snapshots
  // without making answer submission depend on that optional API.
  return JSON.parse(JSON.stringify(value));
}

function normalizeProgress(saved) {
  // Session checkpoints are validated separately; do not duplicate their
  // question order or let a corrupt checkpoint prevent learning records loading.
  saved = cloneStudyData(Object.fromEntries(['answers', 'wrongMap', 'wrongArchive', 'bookmarks', 'lastIndex', 'exams']
    .map(key => [key, saved?.[key]])));
  const answers = saved.answers || {};
  const wrongMap = saved?.wrongMap || Object.fromEntries(
    Object.entries(answers).filter(([, answer]) => answer?.correct === false).map(([id]) => [id, { streak: 0 }])
  );
  const wrongArchive = saved.wrongArchive || {};
  if (!saved?.wrongArchive) {
    const ids = new Set([...Object.keys(wrongMap), ...Object.keys(answers).filter(id => answers[id]?.correct === false)]);
    ids.forEach(id => { wrongArchive[id] = { addedAt: wrongMap[id]?.addedAt || answers[id]?.at || Date.now(), attempts: 0, correctAttempts: 0 }; });
  }
  return { answers, bookmarks: saved?.bookmarks || [], lastIndex: asInt(saved?.lastIndex), exams: saved?.exams || [], wrongMap, wrongArchive };
}
const questionTypes = [
  { kind: 'single', label: '单选题' },
  { kind: 'multiple', label: '多选题' },
  { kind: 'judgment', label: '判断题' },
];
function questionType(question) {
  return questionTypes.find(type => type.kind === question?.kind) || questionTypes[0];
}

const sessionModes = ['practice', 'random', 'exam', 'memorize', 'wrong', 'archive', 'bookmarks'];
const paperCountKeys = ['singleCount', 'multipleCount', 'judgmentCount'];
const examSettingKeys = [...paperCountKeys, 'singleScore', 'multipleScore', 'judgmentScore', 'shuffleOptions'];
const randomSettingKeys = [...paperCountKeys, 'shuffleOptions'];
const snapshotKeys = ['version', 'bankId', 'bankFingerprint', 'mode', 'index', 'questionIds', 'optionOrders',
  'responses', 'revealed', 'attempted', 'visited', 'elapsedMs', 'examSettings', 'randomSettings', 'questionMapOpen'];
const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
function record(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function exactKeys(value, keys) {
  return record(value) && Object.keys(value).length === keys.length && keys.every(key => own(value, key));
}
function questionFingerprint(bank) {
  // A content-change detector, not an authenticity signature. Hash one question
  // at a time so a large bank never needs a second full serialized copy.
  let first = 2166136261, second = 5381, length = 0;
  for (const question of bank.questions) {
    const text = JSON.stringify([String(question.id), question.kind, question.number ?? null, question.stem,
      question.options.map(option => [option.key, option.text]), answerOf(question), question.explanation ?? '']);
    length += text.length;
    for (let index = 0; index < text.length; index++) {
      const code = text.charCodeAt(index);
      first = Math.imul(first ^ code, 16777619);
      second = Math.imul(second, 33) ^ code;
    }
  }
  return `q1:${bank.questions.length}:${length}:${(first >>> 0).toString(16)}:${(second >>> 0).toString(16)}`;
}
function validateSession(snapshot, bank, fingerprint) {
  const invalid = () => { throw new Error('续答记录损坏或与当前题库不兼容。'); };
  const value = cloneStudyData(snapshot);
  if (!bank || !Array.isArray(bank.questions) || !exactKeys(value, snapshotKeys) || value.version !== 1 ||
      value.bankId !== String(bank.id) || value.bankFingerprint !== fingerprint || !sessionModes.includes(value.mode) ||
      !Number.isSafeInteger(value.elapsedMs) || value.elapsedMs < 0 || typeof value.questionMapOpen !== 'boolean') invalid();
  const bankQuestions = new Map(bank.questions.map(question => [String(question.id), question]));
  if (bankQuestions.size !== bank.questions.length) invalid();
  const ids = value.questionIds;
  if (!Array.isArray(ids) || !ids.length || ids.length > bankQuestions.size || new Set(ids).size !== ids.length ||
      ids.some(id => typeof id !== 'string' || !bankQuestions.has(id)) ||
      !Number.isInteger(value.index) || value.index < 0 || value.index >= ids.length) invalid();
  const idSet = new Set(ids);
  const dictionary = data => record(data) && Object.keys(data).every(id => idSet.has(id));
  const idList = data => Array.isArray(data) && new Set(data).size === data.length && data.every(id => typeof id === 'string' && idSet.has(id));
  if (!dictionary(value.optionOrders) || !dictionary(value.responses) || !dictionary(value.revealed) ||
      !idList(value.attempted) || !idList(value.visited) || !value.visited.includes(ids[value.index])) invalid();
  for (const [settings, keys] of [[value.examSettings, examSettingKeys], [value.randomSettings, randomSettingKeys]]) {
    if (!exactKeys(settings, keys) || typeof settings.shuffleOptions !== 'boolean' ||
        !paperCountKeys.every(key => Number.isSafeInteger(settings[key]) && settings[key] >= 0)) invalid();
  }
  if (!['singleScore', 'multipleScore', 'judgmentScore'].every(key => {
    const score = value.examSettings[key];
    return Number.isFinite(score) && score >= 0 && score <= 1000 && Number.isInteger(score * 2);
  })) invalid();
  const paper = value.mode === 'exam' || value.mode === 'random';
  const settings = value.mode === 'exam' ? value.examSettings : value.randomSettings;
  const counts = { single: 0, multiple: 0, judgment: 0 };
  let previousKind = -1;
  const questions = ids.map(id => {
    const question = bankQuestions.get(id);
    const typeIndex = questionTypes.findIndex(type => type.kind === question.kind);
    if (typeIndex < 0 || !Array.isArray(question.options) || !question.options.length) invalid();
    if (paper && typeIndex < previousKind) invalid();
    previousKind = typeIndex;
    counts[question.kind]++;
    const shuffled = paper && settings.shuffleOptions && question.kind !== 'judgment';
    if (own(value.optionOrders, id) !== shuffled) invalid();
    if (!shuffled) return question;
    const order = value.optionOrders[id];
    const optionsByKey = new Map(question.options.map(option => [String(option.key).toUpperCase(), option]));
    if (!Array.isArray(order) || order.length !== optionsByKey.size || new Set(order).size !== order.length ||
        order.some(key => typeof key !== 'string' || !optionsByKey.has(key))) invalid();
    const options = order.map((sourceKey, index) => ({ ...optionsByKey.get(sourceKey), key: String.fromCharCode(65 + index), sourceKey }));
    const originalAnswer = answerOf(question);
    return { ...question, options, originalAnswer, answer: options.filter(option => originalAnswer.includes(option.sourceKey)).map(option => option.key) };
  });
  if (paper && questionTypes.some(type => counts[type.kind] !== settings[type.kind + 'Count'])) invalid();
  if (['practice', 'memorize'].includes(value.mode) &&
      (ids.length !== bank.questions.length || ids.some((id, index) => id !== String(bank.questions[index].id)))) invalid();
  const byId = new Map(questions.map(question => [String(question.id), question]));
  const attempted = new Set(value.attempted);
  for (const [id, selected] of Object.entries(value.responses)) {
    const question = byId.get(id);
    if (!Array.isArray(selected) || new Set(selected).size !== selected.length ||
        selected.some(key => typeof key !== 'string' || !question.options.some(option => option.key === key)) ||
        (question.kind !== 'multiple' && selected.length > 1) ||
        (selected.length && !attempted.has(id) && (value.mode !== 'practice' || !own(value.revealed, id)))) invalid();
  }
  for (const [id, revealed] of Object.entries(value.revealed)) {
    const selected = value.responses[id];
    if (!record(revealed) || Object.keys(revealed).some(key => !['correct', 'wrongResult'].includes(key)) ||
        typeof revealed.correct !== 'boolean' || !selected?.length ||
        revealed.correct !== sameAnswers(selected, answerOf(byId.get(id)))) invalid();
    if (revealed.wrongResult != null) {
      const result = revealed.wrongResult;
      if (!exactKeys(result, ['streak', 'cleared']) || !Number.isInteger(result.streak) || result.streak < 0 || result.streak > 3 ||
          result.cleared !== (result.streak === 3) || (!revealed.correct && result.streak !== 0) ||
          (revealed.correct && result.streak === 0)) invalid();
    }
  }
  if (value.mode === 'exam' && Object.keys(value.revealed).length) invalid();
  if (value.mode === 'memorize' && (Object.keys(value.responses).length || Object.keys(value.revealed).length || value.attempted.length)) invalid();
  return { snapshot: value, questions };
}
function normalizeSession(snapshot, bank) {
  if (snapshot === null) return null;
  try { return validateSession(snapshot, bank, questionFingerprint(bank)).snapshot; }
  catch { throw new Error('续答记录损坏或与当前题库不兼容。'); }
}

function createState() {
return {
  banks: [], bank: null, questions: [], view: 'home', mode: 'practice',
  index: 0, sessionQuestions: [], responses: {}, revealed: {},
  importOpen: false, importFile: null, importing: false, loading: true,
  examSettings: { singleCount: 20, singleScore: 2, multipleCount: 10, multipleScore: 3, judgmentCount: 5, judgmentScore: 2, shuffleOptions: false },
  randomSettings: { singleCount: 10, multipleCount: 5, judgmentCount: 5, shuffleOptions: false },
  examDraft: null, randomDraft: null,
  sessionStartedAt: 0, examResult: null, reviewIndex: 0, sideOpen: false,
  questionMapOpen: false, visited: [], attempted: [],
  dialog: null, deletingBankId: null,
  suspendedSession: false, suspendedAt: 0, backPressAt: 0,
  progress: { answers: {}, bookmarks: [], lastIndex: 0, exams: [], wrongMap: {}, wrongArchive: {} },
};
}
function create(state) {
let bankFingerprint = state.bank ? questionFingerprint(state.bank) : null;
function readProgress() {
  return state.progress;
}
function registerAnswer(progress, questionId, correct) {
  const id = String(questionId);
  const previous = progress.wrongMap[id];
  if (!correct) {
    if (!progress.wrongArchive[id]) progress.wrongArchive[id] = { addedAt: Date.now(), attempts: 0, correctAttempts: 0 };
    progress.wrongMap[id] = { streak: 0, addedAt: previous?.addedAt || Date.now() };
    return { streak: 0, cleared: false };
  }
  if (!previous) return null;
  const streak = Math.min(3, asInt(previous.streak) + 1);
  if (streak >= 3) {
    delete progress.wrongMap[id];
    return { streak: 3, cleared: true };
  }
  progress.wrongMap[id] = { ...previous, streak };
  return { streak, cleared: false };
}
function recordStudyAnswer(progress, question, selected, correct) {
  const id = String(question.id);
  const answer = { selected: canonicalSelection(question, selected), correct, at: Date.now() };
  if (state.mode === 'archive') {
    const entry = progress.wrongArchive[id];
    entry.attempts = boundedCount(asInt(entry.attempts) + 1);
    entry.correctAttempts = Math.min(entry.attempts, boundedCount(asInt(entry.correctAttempts) + (correct ? 1 : 0)));
    entry.lastAnswer = answer;
    return null;
  }
  const wrongResult = registerAnswer(progress, id, correct);
  progress.answers[id] = answer;
  return wrongResult;
}
function archiveStats() {
  const entries = Object.values(readProgress().wrongArchive);
  let attempts = 0, correct = 0, practiced = 0;
  for (const entry of entries) {
    attempts += asInt(entry.attempts);
    correct += asInt(entry.correctAttempts);
    if (entry.attempts > 0) practiced++;
  }
  return { count: entries.length, practiced, attempts, accuracy: attempts ? Math.round(correct / attempts * 100) : 0 };
}
function stats() {
  const p = readProgress();
  const answers = Object.values(p.answers);
  const practiced = answers.length;
  const correct = answers.reduce((count, answer) => count + (answer.correct ? 1 : 0), 0);
  return { practiced, correct, accuracy: practiced ? Math.round(correct / practiced * 100) : 0, bookmarks: p.bookmarks.length, exams: p.exams.length };
}
function isSessionView() { return ['practice', 'random', 'wrong', 'archive', 'memorize', 'exam'].includes(state.view); }
function currentQuestion() { return state.sessionQuestions[state.index]; }
function sessionTypePosition() {
  const type = questionType(currentQuestion());
  let position = 0, total = 0;
  state.sessionQuestions.forEach((question, index) => {
    if (questionType(question).kind !== type.kind) return;
    total++;
    if (index <= state.index) position++;
  });
  return { ...type, position, total };
}

function questionStatus(q) {
  if (state.mode === 'exam') return (state.responses[q.id] || []).length ? 'answered' : '';
  if (state.revealed[q.id]) return state.revealed[q.id].correct ? 'right' : 'wrong';
  return (state.responses[q.id] || []).length ? 'answered' : '';
}
function resetSessionState() {
  state.questionMapOpen = false;
  state.sessionStartedAt = Date.now();
  state.examResult = null;
  state.visited = [String(currentQuestion().id)];
  state.attempted = [];
  state.suspendedSession = false;
  state.suspendedAt = 0;
  state.backPressAt = 0;
}
function suspendCurrentSession() {
  if (!isSessionView() || !state.sessionQuestions.length) return;
  state.suspendedSession = true;
  state.suspendedAt = Date.now();
}
function startSession(mode) {
  if (!state.bank) return { message: '请先导入题库。', tone: 'error' };
  const progress = readProgress();
  let questions = state.questions;
  if (mode === 'wrong') questions = questions.filter(q => progress.wrongMap[String(q.id)]);
  if (mode === 'archive') questions = questions.filter(q => progress.wrongArchive[String(q.id)]);
  if (mode === 'bookmarks') questions = questions.filter(q => progress.bookmarks.includes(String(q.id)));
  if (!questions.length) return { message: ['wrong', 'archive'].includes(mode) ? '目前没有错题，继续保持！' : '目前没有收藏的题目。' };
  state.mode = mode; state.view = mode === 'memorize' ? 'memorize' : mode === 'wrong' ? 'wrong' : mode === 'archive' ? 'archive' : 'practice';
  state.sessionQuestions = questions; state.index = mode === 'practice' ? Math.max(0, Math.min(progress.lastIndex, questions.length - 1)) : 0;
  state.responses = {}; state.revealed = {};
  if (mode === 'practice') {
    for (const q of questions) {
      const previous = progress.answers[String(q.id)];
      if (previous?.selected?.length) {
        state.responses[q.id] = previous.selected;
        state.revealed[q.id] = { correct: !!previous.correct };
      }
    }
  }
  resetSessionState();
  return null;
}
function selectAnswer(key) {
  const q = currentQuestion();
  if (!q || !isSessionView() || state.mode === 'memorize' || state.revealed[q.id] || !q.options.some(option => option.key === key)) return false;
  const selected = state.responses[q.id] || [];
  state.responses[q.id] = q.kind === 'multiple' ? (selected.includes(key) ? selected.filter(x => x !== key) : [...selected, key]) : [key];
  if (!state.attempted.includes(String(q.id))) state.attempted.push(String(q.id));
  return true;
}
function submitAnswer() {
  const q = currentQuestion();
  if (!q || state.revealed[q.id] || !isSessionView() || ['exam', 'memorize'].includes(state.mode)) return;
  const selected = state.responses[q.id] || [];
  if (!selected.length) throw new Error('请先选择答案。');
  if (!state.attempted.includes(String(q.id))) state.attempted.push(String(q.id));
  const correct = sameAnswers(selected, answerOf(q));
  const p = readProgress();
  const wrongResult = recordStudyAnswer(p, q, selected, correct);
  state.revealed[q.id] = { correct, wrongResult };
  if (state.mode === 'practice') p.lastIndex = state.index;
  return true;
}
function retryQuestion() {
  const q = currentQuestion(); if (!q || state.mode === 'exam' || state.mode === 'memorize') return;
  delete state.responses[q.id];
  delete state.revealed[q.id];
  return true;
}
function jumpQuestion(index) {
  if (!isSessionView() || !Number.isInteger(index) || index < 0 || index >= state.sessionQuestions.length) return;
  state.index = index;
  const id = String(currentQuestion().id);
  if (!state.visited.includes(id)) state.visited.push(id);
  if (state.mode === 'practice') { const p = readProgress(); p.lastIndex = index; }
  return true;
}
function resumeSession() {
  if (!state.suspendedSession || !state.bank || !state.sessionQuestions.length) return;
  if (state.suspendedAt) state.sessionStartedAt += Date.now() - state.suspendedAt;
  state.suspendedSession = false;
  state.suspendedAt = 0;
  state.backPressAt = 0;
  state.view = ({ exam: 'exam', memorize: 'memorize', random: 'random', wrong: 'wrong', archive: 'archive' })[state.mode] || 'practice';
  return true;
}
function finishSession() {
  if (!isSessionView() || !state.sessionQuestions.length) return;
  const exam = state.mode === 'exam';
  const memorize = state.mode === 'memorize';
  // History stays visible during sequential practice, but only attempts made
  // in this session belong to its result.
  const attempted = new Set(state.attempted);
  const responses = Object.fromEntries(Object.entries(state.responses).filter(([id]) => attempted.has(id)));
  const unanswered = state.sessionQuestions.filter(q => !(responses[q.id] || []).length).length;
  let score = 0, total = 0, correct = 0;
  const wrongResults = {};
  const p = readProgress();
  for (const q of state.sessionQuestions) {
    const selected = responses[q.id] || [];
    const right = selected.length > 0 && sameAnswers(selected, answerOf(q));
    const points = exam ? (q.kind === 'judgment' ? state.examSettings.judgmentScore : q.kind === 'single' ? state.examSettings.singleScore : state.examSettings.multipleScore) : 1;
    total += points;
    if (right) { correct++; score += points; }
    if (!memorize && selected.length) {
      // Submitting a practice answer already updated progress. Finishing must
      // not turn one correct attempt into two steps towards clearing a mistake.
      if (exam || !state.revealed[q.id]) {
        wrongResults[q.id] = recordStudyAnswer(p, q, selected, right);
      } else {
        wrongResults[q.id] = state.revealed[q.id].wrongResult;
      }
    }
  }
  const duration = Math.round(boundedCount(Date.now() - state.sessionStartedAt) / 1000);
  const result = { mode: state.mode, questions: [...state.sessionQuestions], responses: cloneStudyData(responses), wrongResults, score, total, correct, wrong: state.sessionQuestions.length - correct - unanswered, unanswered, duration, visited: [...state.visited] };
  if (exam) {
    p.exams.unshift({ score, total, correct, count: state.sessionQuestions.length, at: Date.now() });
    p.exams = p.exams.slice(0, 20);
  }
  state.suspendedSession = false;
  state.suspendedAt = 0;
  state.backPressAt = 0;
  state.examResult = result; state.reviewIndex = 0; state.view = 'results';
  return result;
}


function leaveSession(view = 'home') {
  suspendCurrentSession();
  state.view = view;
  state.sideOpen = false;
  state.backPressAt = 0;
}
function applyBank(bank, saved) {
  const progress = normalizeProgress(saved);
  const fingerprint = questionFingerprint(bank);
  if (String(state.bank?.id) !== String(bank.id)) { state.examDraft = null; state.randomDraft = null; }
  state.bank = bank;
  bankFingerprint = fingerprint;
  state.questions = bank.questions || [];
  state.progress = progress;
  state.view = 'home'; state.sessionQuestions = []; state.index = 0;
  state.responses = {}; state.revealed = {}; state.sideOpen = false;
  state.suspendedSession = false; state.suspendedAt = 0; state.backPressAt = 0;
  return Boolean(saved && (!saved.wrongMap || !saved.wrongArchive));
}
function clearBank() {
  bankFingerprint = null;
  state.bank = null; state.questions = []; state.progress = normalizeProgress(null);
  state.sessionQuestions = []; state.responses = {}; state.revealed = {}; state.examResult = null;
  state.examDraft = null; state.randomDraft = null;
  state.suspendedSession = false; state.suspendedAt = 0; state.backPressAt = 0;
  state.view = 'home'; state.sideOpen = false;
}
function startPaper(mode, settings) {
  const pools = { single: [], multiple: [], judgment: [] };
  for (const question of state.questions) {
    if (pools[question.kind]) pools[question.kind].push(question);
  }
  const counts = questionTypes.map(type => settings[type.kind + 'Count']);
  if (questionTypes.some((type, index) => !Number.isInteger(counts[index]) || counts[index] < 0 || counts[index] > pools[type.kind].length)) {
    throw new Error('题量超出题库范围，请调整后再试。');
  }
  if (counts.reduce((sum, count) => sum + count, 0) === 0) throw new Error('至少选择一道题。');
  if (mode === 'exam' && !questionTypes.every(type => {
    const score = settings[type.kind + 'Score'];
    return Number.isFinite(score) && score >= 0 && score <= 1000 && Number.isInteger(score * 2);
  })) throw new Error('每题分值须为 0～1000，且为 0.5 的倍数。');
  const questions = [];
  for (const type of questionTypes) {
    const sampled = randShuffle(pools[type.kind]).slice(0, settings[type.kind + 'Count']);
    for (const question of sampled) questions.push(question);
  }
  state[mode + 'Settings'] = { ...settings };
  state[mode + 'Draft'] = null;
  state.sessionQuestions = prepareSessionQuestions(questions, settings.shuffleOptions);
  state.mode = mode; state.view = mode; state.index = 0;
  state.responses = {}; state.revealed = {};
  resetSessionState();
}
function unansweredCount() {
  const attempted = new Set(state.attempted);
  return state.sessionQuestions.filter(q => !attempted.has(String(q.id)) || !(state.responses[q.id] || []).length).length;
}
function sessionSnapshot() {
  if (!state.bank || state.examResult || !state.sessionQuestions.length || (!isSessionView() && !state.suspendedSession)) return null;
  const stoppedAt = state.suspendedSession ? state.suspendedAt : Date.now();
  const settingCopy = (settings, keys) => Object.fromEntries(keys.map(key => [key, settings[key]]));
  return cloneStudyData({
    version: 1, bankId: String(state.bank.id), bankFingerprint,
    mode: state.mode, index: state.index, questionIds: state.sessionQuestions.map(question => String(question.id)),
    optionOrders: Object.fromEntries(state.sessionQuestions.filter(question => question.originalAnswer)
      .map(question => [String(question.id), question.options.map(option => option.sourceKey)])),
    responses: state.responses, revealed: state.revealed, attempted: state.attempted, visited: state.visited,
    elapsedMs: boundedCount(stoppedAt - state.sessionStartedAt),
    examSettings: settingCopy(state.examSettings, examSettingKeys), randomSettings: settingCopy(state.randomSettings, randomSettingKeys),
    questionMapOpen: state.questionMapOpen,
  });
}
function restoreSession(snapshot) {
  if (!snapshot || !state.bank) return false;
  try {
    const restored = validateSession(snapshot, state.bank, bankFingerprint);
    const value = restored.snapshot;
    if (value.mode === 'archive' && value.questionIds.some(id => !own(state.progress.wrongArchive, id))) return false;
    const now = Date.now();
    Object.assign(state, {
      mode: value.mode, index: value.index, sessionQuestions: restored.questions,
      responses: value.responses, revealed: value.revealed, attempted: value.attempted, visited: value.visited,
      examSettings: value.examSettings, randomSettings: value.randomSettings,
      questionMapOpen: value.questionMapOpen, sessionStartedAt: now - value.elapsedMs,
      view: 'home', suspendedSession: true, suspendedAt: now, examResult: null, reviewIndex: 0,
      examDraft: null, randomDraft: null, sideOpen: false, backPressAt: 0,
    });
    return true;
  } catch { return false; }
}
function toggleBookmark() {
  const q = currentQuestion(); if (!q) return null;
  const p = readProgress(), id = String(q.id);
  const added = !p.bookmarks.includes(id);
  p.bookmarks = added ? [...p.bookmarks, id] : p.bookmarks.filter(value => value !== id);
  return added;
}
return { readProgress, stats, archiveStats, currentQuestion, isSessionView, sessionTypePosition, questionStatus,
  applyBank, clearBank, startSession, selectAnswer, submitAnswer, retryQuestion, jumpQuestion,
  startExam: settings => startPaper('exam', settings), startRandom: settings => startPaper('random', settings),
  leaveSession, resumeSession, finishSession, unansweredCount, toggleBookmark, sessionSnapshot, restoreSession };
}
root.ShitiStudy = { createState, create, asInt, answerOf, sameAnswers, normalizeProgress, normalizeSession, questionTypes, questionType };
})(typeof window !== 'undefined' ? window : globalThis);
