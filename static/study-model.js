/** Answering rules and session state. No DOM, storage or Android dependencies. */
(function (root) {
'use strict';
const asInt = (value, fallback = 0) => Number.isFinite(Number(value)) ? Math.trunc(Number(value)) : fallback;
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
  saved = cloneStudyData(saved || {});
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
    entry.attempts = asInt(entry.attempts) + 1;
    entry.correctAttempts = asInt(entry.correctAttempts) + (correct ? 1 : 0);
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
  const duration = Math.round((Date.now() - state.sessionStartedAt) / 1000);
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
  if (String(state.bank?.id) !== String(bank.id)) { state.examDraft = null; state.randomDraft = null; }
  state.bank = bank;
  state.questions = bank.questions || [];
  state.progress = progress;
  state.view = 'home'; state.sessionQuestions = []; state.index = 0;
  state.responses = {}; state.revealed = {}; state.sideOpen = false;
  state.suspendedSession = false; state.suspendedAt = 0; state.backPressAt = 0;
  return Boolean(saved && (!saved.wrongMap || !saved.wrongArchive));
}
function clearBank() {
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
  leaveSession, resumeSession, finishSession, unansweredCount, toggleBookmark };
}
root.ShitiStudy = { createState, create, asInt, answerOf, sameAnswers, normalizeProgress, questionTypes, questionType };
})(typeof window !== 'undefined' ? window : globalThis);
