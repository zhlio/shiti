// Run with `node tests/smoke.cjs`; exercises the browser app without a server.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
// Synthetic test data stays outside the packaged app.
const bankData = {
  title: '导入测试题库', source_name: 'test.docx',
  questions: Array.from({ length: 16 }, (_, index) => ({
    number: index + 1, kind: index < 12 ? 'single' : 'multiple',
    stem: `测试题 ${index + 1}`,
    options: [{ key: 'A', text: '选项甲' }, { key: 'B', text: '选项乙' }, { key: 'C', text: '选项丙' }],
    answer: index < 12 ? ['B'] : ['A', 'B'], explanation: '用于验证答题流程的虚构题目。',
  })),
};
const appSource = ['study-model.js', 'study-repository.js', 'backup.js', 'views.js', 'app.js']
  .map(name => fs.readFileSync(path.join(root, 'static', name), 'utf8')).join('\n');
assert.doesNotMatch(appSource, /\b(?:window\.)?(?:alert|confirm|prompt)\s*\(/, 'use the app dialog rather than native dialogs');
assert.equal(fs.existsSync(path.join(root, 'static/sample-bank.js')), false, 'the app must not bundle extra automated test banks');
assert.doesNotMatch(fs.readFileSync(path.join(root, 'static/index.html'), 'utf8'), /sample-bank/);

const listeners = new Map();
const dialogListeners = new Map();
const documentListeners = new Map();
const pressTimers = [];
const runPressTimer = () => {
  const timer = pressTimers.at(-1);
  assert.ok(timer, 'a bank press timer should exist');
  if (timer.active) { timer.active = false; timer.callback(); }
};
let sessionMarkup = '', fullRenders = 0;
const scrollCalls = [], questionScrolls = [];
const appElement = {
  _html: '',
  get innerHTML() { return this._html; },
  set innerHTML(value) { this._html = value; sessionMarkup = ''; fullRenders++; },
  addEventListener(name, callback) {
    const callbacks = listeners.get(name) || [];
    callbacks.push(callback); listeners.set(name, callbacks);
  },
  setAttribute(name, value) { this[name] = value; },
  removeAttribute(name) { delete this[name]; },
  querySelectorAll() { return [finishButton]; },
};
const dialogButtons = ['cancel-dialog', 'confirm-dialog'].map(action => ({
  dataset: { action },
  focus() { context.document.activeElement = this; },
}));
const appearanceButtons = Object.fromEntries(['system', 'light', 'dark'].map(theme => [theme, {
  dataset: { action: 'set-appearance', theme },
  focus() { context.document.activeElement = this; },
}]));
const bankNameInput = {
  value: '', disabled: false,
  setAttribute(name, value) { this[name] = value; },
  removeAttribute(name) { delete this[name]; },
  focus() { context.document.activeElement = this; },
};
const bankNameError = { textContent: '' };
const dialogElement = {
  innerHTML: '',
  addEventListener(name, callback) { dialogListeners.set(name, callback); },
  querySelector(selector) {
    if (selector === '[data-action="cancel-dialog"]') return dialogButtons[0];
    if (selector === '#bank-name-input') return bankNameInput;
    if (selector === '[aria-pressed="true"]') return appearanceButtons[themePreference];
    const theme = selector.match(/^\[data-theme="(system|light|dark)"\]$/)?.[1];
    return theme ? appearanceButtons[theme] : null;
  },
  querySelectorAll(selector) {
    if (selector === 'button, input') return [...dialogButtons, bankNameInput];
    return this.innerHTML.includes('appearance-dialog')
      ? [...Object.values(appearanceButtons), dialogButtons[0]] : dialogButtons;
  },
};
const visibleButtonRect = () => ({left:10,right:100,width:90,height:44});
const finishButton = { isConnected: true, getBoundingClientRect:visibleButtonRect, focus() { context.document.activeElement = this; } };
const clickDialog = (action, extra = {}) => dialogListeners.get('click')({ target: {
  closest: () => ({ dataset: { action, ...extra } }), classList: { contains: () => false },
} });
const visibleMarkup = () => sessionMarkup || appElement.innerHTML;
const sessionElement = { set outerHTML(value) { sessionMarkup = value; } };
const dispatch = (name, event) => (listeners.get(name) || []).forEach(callback => callback(event));
const swipe = (fromX, toX, fromY = 100, toY = 100, cancelled = false) => {
  const target = { closest: selector => selector === '.session-page' ? {} : null };
  dispatch('touchstart', { target, touches: [{ clientX: fromX, clientY: fromY }] });
  if (cancelled) dispatch('touchcancel', {});
  dispatch('touchend', { changedTouches: [{ clientX: toX, clientY: toY }] });
};
const clickAction = (action, extra = {}, detail = 1) => {
  let prevented = false;
  const target = { dataset: { action, ...extra }, classList: { contains: () => false },
    closest: selector => selector === '[data-action]' ? target : null };
  dispatch('click', { target, detail, preventDefault() { prevented = true; } });
  return prevented;
};
const toastMessages = [];
const toastElement = { appendChild(element) { toastMessages.push(element.innerHTML); } };
const progress = new Map();
const banks = new Map();
const local = new Map();
let themePreference = 'system';
let deleteCalls = 0;
const renameCalls = [];
const bankLabels = ['sample', 'sample', 'sample', 'other'].map(id => ({
  dataset: { bankTitle: id }, textContent: id === 'sample' ? bankData.title : '保留的题库',
}));
const bankButtons = ['sample', 'other'].map(id => ({
  dataset: { action: 'select-bank', id }, isConnected: true, getBoundingClientRect:visibleButtonRect,
  setAttribute(name, value) { this[name] = value; },
  focus() { context.document.activeElement = this; },
  closest(selector) { return selector === '[data-action="select-bank"]' ? this : null; },
}));
const formValues = { singleCount: 1, singleScore: 2, multipleCount: 1, multipleScore: 3, judgmentCount: 0, judgmentScore: 2 };
const previewElements = Object.fromEntries(['preview-count', 'preview-score', 'preview-composition', 'random-preview-count', 'random-preview-composition'].map(id => [id, { innerHTML: '', textContent: '' }]));
const storage = {
  async listBanks() { return [...banks.values()].map(({ questions, ...summary }) => summary); },
  async saveBank(bank) {
    const stored = { ...bank, id: bank.id || 'sample', created_at: new Date().toISOString(),
      question_count: bank.questions.length,
      single_count: bank.questions.filter(q => q.kind === 'single').length,
      multiple_count: bank.questions.filter(q => q.kind === 'multiple').length,
      judgment_count: bank.questions.filter(q => q.kind === 'judgment').length,
      questions: bank.questions.map((q, index) => ({ ...q, id: `${bank.id || 'sample'}:${index + 1}` })) };
    banks.set(stored.id, stored);
    return stored;
  },
  async getBank(id) { return banks.get(id) || null; },
  async getProgress(id) { return progress.get(id) || null; },
  async saveProgress(id, value) { progress.set(id, value); },
  async renameBank(id, title) {
    renameCalls.push([id, title]);
    const bank = banks.get(id);
    if (!bank) throw new Error('题库不存在');
    bank.title = title;
    return { ...bank };
  },
  async deleteBank(id) { deleteCalls++; banks.delete(id); progress.delete(id); },
};
const context = {
  innerWidth: 360,
  window: { StudyStorage: storage, ShitiTheme: {
    getPreference: () => themePreference,
    setPreference(value) { themePreference = value; local.set('shiti:appearance', value); },
  } },
  document: {
    activeElement: finishButton,
    documentElement: { classList: { add() {}, remove() {} } },
    getElementById(id) {
      if (id === 'app') return appElement;
      if (id === 'toast-root') return toastElement;
      if (id === 'dialog-root') return dialogElement;
      if (id === 'bank-name-input') return bankNameInput;
      if (id === 'bank-name-error') return bankNameError;
      if (previewElements[id]) return previewElements[id];
      if (id === 'exam-form' || id === 'random-form') return { reportValidity: () => true };
      return null;
    },
    querySelector(selector) {
      if (!appElement.innerHTML.includes('class="session-page"')) return null;
      if (selector === '.session-page') return sessionElement;
      if (selector === '.session-page .question-column') return { scrollIntoView: options => questionScrolls.push(options) };
      return null;
    },
    querySelectorAll(selector) {
      if (selector === '[data-bank-title]') return bankLabels;
      if (selector === '[data-action="select-bank"]') return bankButtons;
      return [];
    },
    addEventListener(name, callback) { documentListeners.set(name, callback); },
    createElement() { return { classList: { add() {} }, remove() {} }; },
  },
  localStorage: {
    getItem: key => local.get(key) || null,
    setItem: (key, value) => local.set(key, value),
  },
  FormData: class { get(key) { return formValues[key] == null ? null : String(formValues[key]); } },
  // Older Android WebViews do not expose the global cloning API.
  structuredClone: process.argv.includes('--legacy-webview') ? undefined : structuredClone,
  setTimeout(callback, delay) {
    if (delay === 550) { const timer = { callback, active: true }; pressTimers.push(timer); return timer; }
    return setTimeout(callback, delay);
  },
  clearTimeout(timer) {
    if (timer && typeof timer === 'object' && 'active' in timer) timer.active = false;
    else clearTimeout(timer);
  },
  scrollTo(options) { scrollCalls.push(options); },
  confirm: () => { throw new Error('Native confirm must not be used'); },
  alert: () => { throw new Error('Native alert must not be used'); },
  prompt: () => { throw new Error('Native prompt must not be used'); },
  console,
};
vm.createContext(context);
vm.runInContext(appSource +
  '\n globalThis.testApp = { state, boot, loadBank, startSession, updateSelection, submitAnswer, retryQuestion, startRandom, moveQuestion, startExam, finishSession };', context);

(async () => {
  for (let i = 0; i < 20 && context.testApp.state.loading; i++) await new Promise(resolve => setTimeout(resolve, 10));
  const { state, startSession, updateSelection, submitAnswer, retryQuestion, startRandom, moveQuestion, startExam, finishSession } = context.testApp;
  assert.equal(state.questions.length, 0, 'fresh installs must start with an empty library');
  assert.equal(banks.size, 0, 'startup must not save any built-in questions');
  assert.match(appElement.innerHTML, /导入我的题库/);
  await context.testApp.boot();
  assert.equal(banks.size, 0, 'reopening an empty library must not seed questions');
  await storage.saveBank(bankData);
  await context.testApp.boot();
  assert.equal(state.questions.length, bankData.questions.length, 'already imported banks survive startup');
  assert.match(appElement.innerHTML, /顺序练习/);

  startSession('practice');
  assert.doesNotMatch(visibleMarkup(), /class="number-grid"|返回总览|原题第|question-origin/);
  assert.match(visibleMarkup(), /class="question-pager"[\s\S]*data-action="prev-question"[\s\S]*data-action="next-question"/);
  assert.match(visibleMarkup(), /data-action="finish-session"/);
  clickAction('toggle-question-map');
  assert.match(visibleMarkup(), /class="number-grid"/);
  clickAction('toggle-question-map');
  assert.doesNotMatch(visibleMarkup(), /class="number-grid"/);
  const first = state.sessionQuestions[state.index];
  updateSelection(first.answer[0]);
  submitAnswer();
  assert.equal(state.revealed[first.id].correct, true);
  assert.match(visibleMarkup(), /正确答案/);

  startSession('memorize');
  assert.match(visibleMarkup(), /知识解析/);

  startSession('practice');
  state.index = 1;
  const wrongQuestion = state.sessionQuestions[state.index];
  const wrongKey = wrongQuestion.options.find(option => !wrongQuestion.answer.includes(option.key)).key;
  updateSelection(wrongKey);
  submitAnswer();
  assert.equal(state.progress.wrongMap[wrongQuestion.id].streak, 0);
  assert.doesNotMatch(visibleMarkup(), /错题连对 0\/3/);
  assert.match(visibleMarkup(), /本题已加入错题库/);
  startSession('wrong');
  assert.equal(state.sessionQuestions.length, 1, 'a fresh mistake belongs in the wrong-answer set');
  startSession('practice');
  state.index = 1;
  for (let streak = 1; streak <= 3; streak++) {
    retryQuestion();
    for (const key of wrongQuestion.answer) updateSelection(key);
    submitAnswer();
    assert.equal(state.progress.wrongMap[wrongQuestion.id]?.streak, streak === 3 ? undefined : streak);
  }

  formValues.singleCount = 2;
  formValues.multipleCount = 1;
  startRandom();
  assert.equal(state.sessionQuestions.length, 3);
  assert.deepEqual(Array.from(state.sessionQuestions, q => q.kind), ['single', 'single', 'multiple']);
  assert.equal(new Set(state.sessionQuestions.map(q => q.id)).size, 3);
  assert.equal(state.questionMapOpen, false);
  const beforeSwipeRenders = fullRenders;
  scrollCalls.length = 0;
  questionScrolls.length = 0;
  const sessionTarget = { closest: selector => selector === '.session-page' ? {} : null };
  dispatch('touchstart', { target: sessionTarget, touches: [{ clientX: 200, clientY: 100 }] });
  dispatch('touchend', { changedTouches: [{ clientX: 95, clientY: 102 }] });
  assert.equal(state.index, 1);
  dispatch('touchstart', { target: sessionTarget, touches: [{ clientX: 200, clientY: 100 }] });
  dispatch('touchend', { changedTouches: [{ clientX: 120, clientY: 260 }] });
  assert.equal(state.index, 1);

  assert.equal(fullRenders, beforeSwipeRenders, 'swipe should preserve the outer page');
  assert.equal(scrollCalls.length, 0, 'swipe must not scroll the outer page back to zero');
  assert.equal(questionScrolls.length, 1);
  assert.equal(questionScrolls[0].behavior, 'instant');

  // A selected answer is retained when skipping a question, and is graded on finish.
  state.index = 0;
  const [rightQ, wrongQ, skippedQ] = state.sessionQuestions;
  state.progress.wrongMap[rightQ.id] = { streak: 0 };
  for (const key of rightQ.answer) updateSelection(key);
  submitAnswer();
  submitAnswer(); // a duplicate click must not advance the streak
  assert.equal(state.progress.wrongMap[rightQ.id].streak, 1);
  moveQuestion(1);
  updateSelection(wrongQ.options.find(o => !wrongQ.answer.includes(o.key)).key);
  moveQuestion(1);
  moveQuestion(-1);
  assert.equal(state.responses[wrongQ.id].length, 1);
  const examCount = state.progress.exams.length;
  context.window.scrollY = 420;
  context.document.activeElement = finishButton;
  const beforeDialogRenders = fullRenders;
  const beforeDialogMarkup = visibleMarkup();
  const beforeDialogProgress = JSON.stringify(state.progress);
  finishSession();
  assert.equal(state.view, 'random');
  assert.equal(state.dialog?.type, 'finish');
  assert.match(dialogElement.innerHTML, /role="dialog"[\s\S]*还有 1 题未作答/);
  assert.doesNotMatch(dialogElement.innerHTML, /网址|确定结束|https?:\/\//);
  assert.equal(appElement.inert, true);
  assert.equal(context.document.activeElement, dialogButtons[0]);
  documentListeners.get('keydown')({ key: 'Tab', shiftKey: true, preventDefault() {} });
  assert.equal(context.document.activeElement, dialogButtons[1]);
  documentListeners.get('keydown')({ key: 'Tab', shiftKey: false, preventDefault() {} });
  assert.equal(context.document.activeElement, dialogButtons[0]);
  clickAction('next-question');
  documentListeners.get('keydown')({ key: 'ArrowRight' });
  dispatch('touchstart', { target: sessionTarget, touches: [{ clientX: 200, clientY: 100 }] });
  dispatch('touchend', { changedTouches: [{ clientX: 95, clientY: 102 }] });
  assert.equal(state.index, 1, 'the modal must block background navigation');
  clickDialog('cancel-dialog');
  assert.equal(state.dialog, null);
  assert.equal(dialogElement.innerHTML, '');
  assert.equal(appElement.inert, false);
  assert.equal(context.document.activeElement, finishButton);
  assert.equal(scrollCalls.at(-1).top, 420);
  assert.equal(fullRenders, beforeDialogRenders, 'opening and cancelling must preserve the question DOM');
  assert.equal(visibleMarkup(), beforeDialogMarkup);
  assert.equal(JSON.stringify(state.progress), beforeDialogProgress);
  finishSession();
  documentListeners.get('keydown')({ key: 'Escape', preventDefault() {} });
  assert.equal(state.dialog, null);
  finishSession();
  assert.equal(context.window.ShitiDialogs.dismiss(), true, 'Android back should dismiss the modal');
  assert.equal(context.window.ShitiDialogs.dismiss(), false);
  finishSession();
  clickDialog('confirm-dialog');
  clickDialog('confirm-dialog'); // duplicate taps must not count twice
  assert.equal(state.view, 'results');
  assert.deepEqual([state.examResult.score, state.examResult.total, state.examResult.correct, state.examResult.wrong, state.examResult.unanswered], [1, 3, 1, 1, 1]);
  assert.equal(state.progress.wrongMap[rightQ.id].streak, 1, 'finish must not count a submitted answer twice');
  assert.equal(state.progress.wrongMap[wrongQ.id].streak, 0);
  assert.equal(state.progress.exams.length, examCount, 'practice must not increase exam count');
  const snapshot = JSON.stringify(state.progress);
  finishSession();
  assert.equal(JSON.stringify(state.progress), snapshot);
  assert.match(appElement.innerHTML, /本轮练习已结束|逐题回顾/);

  // Back-to-back sessions reset the answer-card and timer state.
  state.questionMapOpen = true;
  formValues.singleCount = 1;
  startExam();
  assert.equal(state.questionMapOpen, false);
  assert.equal(state.sessionQuestions.length, 2);
  for (const question of state.sessionQuestions) {
    for (const key of question.answer) updateSelection(key);
    state.index++;
  }
  state.index = 0;
  finishSession();
  assert.equal(state.dialog, null, 'fully answered exams finish directly');
  assert.equal(state.examResult.score, 5);
  assert.equal(state.examResult.total, 5);
  assert.equal(state.examResult.correct, 2);
  assert.match(appElement.innerHTML, /逐题回顾/);
  const afterExam = JSON.stringify(state.progress);
  startSession('practice');
  assert.ok(Object.keys(state.responses).length, 'saved answers should still be visible');
  finishSession();
  assert.match(dialogElement.innerHTML, /还有 16 题未作答/);
  clickDialog('confirm-dialog');
  assert.equal(state.examResult.correct, 0, 'history must not count as a new attempt');
  assert.equal(state.examResult.score, 0);
  assert.equal(state.examResult.unanswered, bankData.questions.length);
  assert.equal(JSON.stringify(state.progress), afterExam);
  startSession('memorize');
  moveQuestion(1);
  finishSession();
  assert.equal(state.examResult.visited.length, 2);
  assert.equal(JSON.stringify(state.progress), afterExam, 'memorization must not grade answers');
  assert.match(appElement.innerHTML, /本轮背题已结束/);
  for (const [single, multiple] of [[0, 2], [2, 0]]) {
    formValues.singleCount = single; formValues.multipleCount = multiple;
    startRandom();
    assert.equal(state.sessionQuestions.length, 2);
    assert.equal(state.sessionQuestions[0].kind, single ? 'single' : 'multiple');
  }

  // Appearance uses the same dialog and applies choices without replacing a question.
  startSession('practice');
  context.window.scrollY = 345;
  context.document.activeElement = finishButton;
  const themeMarkup = visibleMarkup();
  const themeRenders = fullRenders;
  clickAction('open-appearance');
  assert.equal(state.dialog?.type, 'appearance');
  assert.match(dialogElement.innerHTML, /data-theme="system"[\s\S]*data-theme="light"[\s\S]*data-theme="dark"/);
  assert.match(dialogElement.innerHTML, /data-action="cancel-dialog">完成/);
  clickDialog('set-appearance', { theme: 'dark' });
  assert.equal(themePreference, 'dark');
  assert.equal(local.get('shiti:appearance'), 'dark');
  assert.match(dialogElement.innerHTML, /data-theme="dark" aria-pressed="true"/);
  assert.equal(fullRenders, themeRenders);
  assert.equal(visibleMarkup(), themeMarkup);
  clickDialog('set-appearance', { theme: 'light' });
  assert.equal(themePreference, 'light');
  clickDialog('set-appearance', { theme: 'system' });
  assert.equal(themePreference, 'system');
  clickDialog('cancel-dialog');
  assert.equal(state.dialog, null);
  assert.equal(context.document.activeElement, finishButton);
  assert.equal(scrollCalls.at(-1).top, 345);
  assert.equal(fullRenders, themeRenders);
  assert.equal(visibleMarkup(), themeMarkup);
  context.window.scrollY = 390;
  clickAction('open-appearance');
  assert.equal(context.window.ShitiDialogs.dismiss(), true, 'native back closes appearance dialog');
  assert.equal(scrollCalls.at(-1).top, 390);
  assert.equal(fullRenders, themeRenders);

  // Swiping left past the final question asks before finishing; right goes back.
  formValues.singleCount = 2; formValues.multipleCount = 1;
  startRandom();
  state.index = 1;
  swipe(100, 205);
  assert.equal(state.index, 0, 'a right swipe before the last question goes back');
  moveQuestion(1);
  moveQuestion(1);
  assert.match(visibleMarkup(), /向左滑动结束答题/);
  swipe(220, 100, 100, 260);
  swipe(220, 170);
  swipe(220, 100, 100, 100, true);
  assert.equal(state.dialog, null, 'vertical, short and cancelled gestures do not finish');
  const lastRandom = state.sessionQuestions[state.index];
  for (const key of lastRandom.answer) updateSelection(key);
  const beforeSwipeSelection = JSON.stringify(state.responses);
  const beforeSwipeProgress = JSON.stringify(state.progress);
  const beforeLastSwipeRenders = fullRenders;
  context.window.scrollY = 460;
  context.document.activeElement = finishButton;
  swipe(220, 100);
  assert.equal(state.dialog?.type, 'finish');
  assert.equal(state.dialog.unanswered, 2);
  assert.equal(state.index, 2);
  assert.equal(state.examResult, null);
  clickDialog('cancel-dialog');
  assert.equal(state.dialog, null);
  assert.equal(state.index, 2);
  assert.equal(JSON.stringify(state.responses), beforeSwipeSelection);
  assert.equal(JSON.stringify(state.progress), beforeSwipeProgress);
  assert.equal(context.document.activeElement, finishButton);
  assert.equal(scrollCalls.at(-1).top, 460);
  assert.equal(fullRenders, beforeLastSwipeRenders);
  swipe(220, 100);
  await clickDialog('confirm-dialog');
  await clickDialog('confirm-dialog');
  assert.equal(state.view, 'results');
  assert.deepEqual([state.examResult.score, state.examResult.correct, state.examResult.unanswered], [1, 1, 2]);

  formValues.singleCount = 1; formValues.multipleCount = 0;
  startRandom();
  assert.equal(state.sessionQuestions.length, 1);
  swipe(100, 220);
  assert.equal(state.index, 0);
  assert.equal(state.dialog, null, 'right swipe on a single question must not finish');
  assert.match(visibleMarkup(), /向左滑动结束答题/);
  swipe(220, 100);
  assert.equal(state.dialog?.type, 'finish', 'single-question practice also confirms');
  clickDialog('cancel-dialog');
  assert.equal(state.index, 0);

  startSession('memorize');
  state.index = state.sessionQuestions.length - 1;
  swipe(220, 100);
  assert.equal(state.dialog?.type, 'finish', 'memorization also confirms on the last question');
  assert.equal(state.dialog.unanswered, 0);
  clickDialog('cancel-dialog');
  assert.equal(state.view, 'memorize');

  formValues.singleCount = 1; formValues.multipleCount = 1;
  startExam();
  for (const question of state.sessionQuestions) {
    for (const key of question.answer) updateSelection(key);
    state.index++;
  }
  state.index = state.sessionQuestions.length - 1;
  const examHistoryBeforeSwipe = state.progress.exams.length;
  swipe(220, 100);
  assert.equal(state.dialog?.type, 'finish', 'all-answered exam still confirms on final swipe');
  assert.equal(state.dialog.unanswered, 0);
  clickDialog('cancel-dialog');
  assert.equal(state.view, 'exam');
  swipe(220, 100);
  await clickDialog('confirm-dialog');
  await clickDialog('confirm-dialog');
  assert.equal(state.view, 'results');
  assert.equal(state.examResult.score, 5);
  assert.equal(state.progress.exams.length, examHistoryBeforeSwipe + 1);

  // On a completed final question, a reverse gesture goes back without
  // submitting. Only the forward gesture opens the finish confirmation.
  for (const mode of ['practice', 'random', 'exam']) {
    formValues.singleCount = 1; formValues.multipleCount = 1;
    if (mode === 'practice') startSession('practice');
    else if (mode === 'random') startRandom();
    else startExam();
    for (let i = 0; i < state.sessionQuestions.length; i++) {
      state.index = i;
      if (mode !== 'exam') retryQuestion();
      for (const key of state.sessionQuestions[i].answer) updateSelection(key);
      if (mode !== 'exam') submitAnswer();
    }
    const finalIndex = state.index;
    const answersBeforeBack = JSON.stringify(state.responses);
    const historyBeforeBack = state.progress.exams.length;
    swipe(100, 220);
    assert.equal(state.index, finalIndex - 1, `${mode}: right swipe on final question goes back`);
    assert.equal(state.dialog, null, `${mode}: back gesture must not open finish confirmation`);
    assert.equal(state.examResult, null, `${mode}: back gesture must not submit`);
    assert.equal(state.progress.exams.length, historyBeforeBack);
    assert.equal(JSON.stringify(state.responses), answersBeforeBack);
    swipe(220, 100);
    assert.equal(state.index, finalIndex);
    assert.equal(state.dialog, null, `${mode}: reaching final question must not submit`);
    const responsesBeforeFinish = JSON.stringify(state.responses);
    const progressBeforeFinish = JSON.stringify(state.progress);
    const historyCount = state.progress.exams.length;
    swipe(220, 100);
    assert.equal(state.dialog?.type, 'finish', `${mode}: next gesture on completed final question must confirm finish`);
    assert.equal(state.dialog.unanswered, 0);
    assert.equal(state.index, finalIndex);
    clickDialog('cancel-dialog');
    assert.equal(JSON.stringify(state.responses), responsesBeforeFinish);
    assert.equal(JSON.stringify(state.progress), progressBeforeFinish);
    swipe(220, 100);
    await clickDialog('confirm-dialog');
    await clickDialog('confirm-dialog');
    assert.equal(state.view, 'results');
    assert.equal(state.examResult.correct, state.sessionQuestions.length);
    assert.equal(state.examResult.unanswered, 0);
    assert.equal(state.progress.exams.length, historyCount + (mode === 'exam' ? 1 : 0));
  }

  // Android back walks overlays, sessions, then the two-press exit affordance.
  const back = context.window.ShitiNavigation.back;
  assert.equal(back(), true);
  assert.equal(state.view, 'home', 'back from a result returns to the overview');
  assert.equal(state.suspendedSession, false, 'a completed round cannot be resumed');
  assert.equal(back(), true);
  assert.match(toastMessages.at(-1), /再按一次返回键退出拾题/);
  assert.equal(back(), false, 'a second home back within two seconds exits');

  formValues.singleCount = 1; formValues.multipleCount = 1;
  startExam();
  assert.doesNotMatch(visibleMarkup(), /data-action="go-home"/, 'exam has no return button above the question');
  const pendingAnswer = state.sessionQuestions[0];
  updateSelection(pendingAnswer.answer[0]);
  moveQuestion(1);
  state.questionMapOpen = true;
  const pendingResponses = JSON.stringify(state.responses);
  const pendingProgress = JSON.stringify(state.progress);
  const pendingIndex = state.index;
  const pendingStartedAt = state.sessionStartedAt;
  const pendingExamCount = state.progress.exams.length;
  clickAction('open-appearance');
  assert.equal(back(), true);
  assert.equal(state.dialog, null, 'back closes a shared dialog first');
  assert.equal(state.view, 'exam');
  context.window.scrollY = 388;
  clickAction('open-import');
  assert.equal(state.dialog?.type, 'import-guide');
  assert.equal(state.importOpen, false, 'format guidance appears before opening file import');
  assert.match(dialogElement.innerHTML, /DOCX/);
  assert.match(dialogElement.innerHTML, /PDF/);
  assert.equal(back(), true);
  assert.equal(state.dialog, null);
  assert.equal(state.importOpen, false);
  assert.equal(JSON.stringify(state.responses), pendingResponses);
  assert.equal(state.index, pendingIndex);
  assert.equal(scrollCalls.at(-1).top, 388);
  clickAction('open-import');
  assert.equal(state.dialog?.type, 'import-guide');
  await clickDialog('confirm-dialog');
  assert.equal(state.dialog, null);
  assert.equal(state.importOpen, true);
  state.importing = true;
  assert.equal(back(), true);
  assert.equal(state.importOpen, true, 'back is consumed during import');
  state.importing = false;
  assert.equal(back(), true);
  assert.equal(state.importOpen, false);
  assert.equal(scrollCalls.at(-1).top, 388, 'closing import restores the question scroll');
  state.sideOpen = true;
  context.window.scrollY = 399;
  assert.equal(back(), true);
  assert.equal(state.sideOpen, false);
  assert.equal(state.view, 'exam', 'closing the sidebar does not leave the exam');
  assert.equal(scrollCalls.at(-1).top, 399);
  clickAction('nav', { view: 'home' });
  assert.equal(state.view, 'home');
  assert.equal(state.suspendedSession, true);
  assert.match(appElement.innerHTML, /继续本轮模拟考试/);
  assert.equal(JSON.stringify(state.responses), pendingResponses);
  assert.equal(JSON.stringify(state.progress), pendingProgress);
  assert.equal(state.progress.exams.length, pendingExamCount);
  state.suspendedAt -= 5000;
  clickAction('resume-session');
  assert.equal(state.view, 'exam');
  assert.equal(state.suspendedSession, false);
  assert.equal(state.index, pendingIndex);
  assert.equal(state.questionMapOpen, true);
  assert.equal(JSON.stringify(state.responses), pendingResponses);
  assert.equal(JSON.stringify(state.progress), pendingProgress);
  assert.equal(state.progress.exams.length, pendingExamCount, 'resuming does not grade an answer');
  assert.ok(state.sessionStartedAt >= pendingStartedAt + 5000, 'the timer skips time on the overview');
  clickAction('open-exam-setup');
  assert.equal(state.view, 'exam-setup');
  assert.equal(state.suspendedSession, true, 'opening setup keeps the pending exam');
  assert.equal(back(), true);
  assert.equal(state.view, 'home');
  assert.equal(state.suspendedSession, true);
  clickAction('resume-session');
  assert.equal(state.view, 'exam');
  assert.equal(JSON.stringify(state.responses), pendingResponses);
  assert.equal(back(), true);
  assert.equal(state.view, 'home');
  assert.equal(state.suspendedSession, true);
  assert.equal(back(), true, 'returning from a child page resets the exit timer');
  assert.equal(back(), false);

  startSession('memorize');
  assert.equal(state.suspendedSession, false, 'starting a new round replaces the suspended exam');
  assert.match(visibleMarkup(), /data-action="go-home">[\s\S]*返回总览/);
  const memorizationRenders = fullRenders;
  const memorizationScrolls = questionScrolls.length;
  const outerScrolls = scrollCalls.length;
  moveQuestion(1);
  assert.equal(fullRenders, memorizationRenders, 'memorization switches only the session');
  assert.equal(questionScrolls.length, memorizationScrolls + 1);
  assert.equal(scrollCalls.length, outerScrolls, 'switching a memorization question does not jump to page top');
  const memorizationProgress = JSON.stringify(state.progress);
  clickAction('go-home');
  assert.equal(state.view, 'home');
  assert.equal(state.suspendedSession, true);
  assert.match(appElement.innerHTML, /继续本轮背题/);
  clickAction('resume-session');
  assert.equal(state.view, 'memorize');
  assert.equal(state.index, 1);
  assert.equal(JSON.stringify(state.progress), memorizationProgress, 'returning and resuming does not count an answer');

  // Deleting a bank is scoped to that bank and never uses the browser's dialog.
  await storage.saveBank({ id: 'other', title: '保留的题库', questions: bankData.questions.slice(0, 2) });
  const otherProgress = { answers: { 'other:1': { selected: ['A'], correct: false } },
    bookmarks: ['other:1'], lastIndex: 0, exams: [], wrongMap: { 'other:1': { streak: 0 } },
    wrongArchive: { 'other:1': { addedAt: 1, attempts: 0, correctAttempts: 0 } } };
  progress.set('other', otherProgress);
  state.banks = await storage.listBanks();

  // A bank name opens for editing only after a deliberate long press.
  const pressBank = (button, pointerId) => dispatch('pointerdown', {
    target: button, button: 0, isPrimary: true, pointerId, clientX: 100, clientY: 100,
  });
  pressBank(bankButtons[0], 1);
  documentListeners.get('pointerup')({ pointerId: 1 });
  runPressTimer();
  assert.equal(state.dialog, null, 'a short tap does not rename');
  pressBank(bankButtons[0], 2);
  documentListeners.get('pointermove')({ pointerId: 2, clientX: 113, clientY: 100 });
  runPressTimer();
  assert.equal(state.dialog, null, 'moving beyond the threshold cancels a long press');
  pressBank(bankButtons[0], 3);
  documentListeners.get('pointercancel')({ pointerId: 3 });
  runPressTimer();
  assert.equal(state.dialog, null, 'a cancelled pointer does not rename');
  pressBank(bankButtons[0], 4);
  documentListeners.get('scroll')({});
  runPressTimer();
  assert.equal(state.dialog, null, 'scrolling cancels a long press');
  clickAction('select-bank', { id: 'sample' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(state.dialog, null, 'an ordinary bank click does not open rename');

  startSession('practice');
  state.index = 10;
  const activeQuestion = state.sessionQuestions[state.index];
  updateSelection(activeQuestion.answer[0]);
  const beforeRenameResponses = JSON.stringify(state.responses);
  const beforeRenameMarkup = visibleMarkup();
  const beforeRenameRenders = fullRenders;
  context.window.scrollY = 515;
  pressBank(bankButtons[0], 5);
  runPressTimer();
  assert.equal(state.dialog?.type, 'rename-bank');
  assert.equal(state.dialog.bankId, 'sample');
  assert.match(dialogElement.innerHTML, /id="rename-bank-form"[\s\S]*id="bank-name-input"/);
  assert.equal(clickAction('select-bank', { id: 'sample' }), true, 'the trailing click is suppressed');
  clickDialog('cancel-dialog');
  assert.equal(state.dialog, null);
  assert.equal(state.bank.id, 'sample');
  assert.equal(state.index, 10);
  assert.equal(JSON.stringify(state.responses), beforeRenameResponses);
  assert.equal(scrollCalls.at(-1).top, 515);
  assert.equal(fullRenders, beforeRenameRenders);
  assert.equal(visibleMarkup(), beforeRenameMarkup);
  assert.equal(renameCalls.length, 0);

  pressBank(bankButtons[0], 6);
  runPressTimer();
  bankNameInput.value = '   ';
  dialogListeners.get('submit')({ target: { id: 'rename-bank-form' }, preventDefault() {} });
  assert.match(bankNameError.textContent, /请输入题库名称/);
  assert.equal(renameCalls.length, 0);
  bankNameInput.value = 'x'.repeat(101);
  dialogListeners.get('submit')({ target: { id: 'rename-bank-form' }, preventDefault() {} });
  assert.match(bankNameError.textContent, /最多 100 个字符/);
  assert.equal(renameCalls.length, 0);
  bankNameInput.value = '  我的新题库  ';
  dialogListeners.get('input')({ target: { id: 'bank-name-input', removeAttribute() {} } });
  assert.equal(bankNameError.textContent, '');
  dialogListeners.get('submit')({ target: { id: 'rename-bank-form' }, preventDefault() {} });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(renameCalls.at(-1), ['sample', '我的新题库']);
  assert.equal(banks.get('sample').title, '我的新题库');
  assert.equal(state.bank.title, '我的新题库');
  assert.equal(state.banks.find(bank => bank.id === 'sample').title, '我的新题库');
  assert.ok(bankLabels.slice(0, 3).every(label => label.textContent === '我的新题库'));
  assert.equal(bankLabels[3].textContent, '保留的题库');
  assert.match(bankButtons[0]['aria-label'], /我的新题库/);
  assert.equal(state.view, 'practice');
  assert.equal(state.index, 10);
  assert.equal(JSON.stringify(state.responses), beforeRenameResponses);
  assert.equal(fullRenders, beforeRenameRenders);
  assert.equal(visibleMarkup(), beforeRenameMarkup);
  assert.equal(scrollCalls.at(-1).top, 515);

  let menuPrevented = false;
  dispatch('contextmenu', { target: bankButtons[1], preventDefault() { menuPrevented = true; } });
  assert.equal(menuPrevented, true);
  assert.equal(state.dialog?.type, 'rename-bank');
  assert.equal(state.dialog.bankId, 'other');
  bankNameInput.value = '另一份题库';
  dialogListeners.get('submit')({ target: { id: 'rename-bank-form' }, preventDefault() {} });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(banks.get('other').title, '另一份题库');
  assert.equal(bankLabels[3].textContent, '另一份题库');
  assert.ok(bankLabels.slice(0, 3).every(label => label.textContent === '我的新题库'));
  assert.equal(state.bank.id, 'sample', 'renaming another bank must not switch banks');
  assert.equal(state.bank.title, '我的新题库');
  assert.equal(state.index, 10);
  assert.equal(JSON.stringify(state.responses), beforeRenameResponses);
  assert.equal(fullRenders, beforeRenameRenders);
  assert.equal(clickAction('select-bank', { id: 'other' }), true, 'context menu trailing click is suppressed');

  pressBank(bankButtons[0], 7);
  runPressTimer();
  clickDialog('cancel-dialog');
  assert.equal(clickAction('select-bank', { id: 'sample' }, 0), false, 'keyboard activation is never suppressed');
  await new Promise(resolve => setImmediate(resolve));
  pressBank(bankButtons[0], 8);
  runPressTimer();
  clickDialog('cancel-dialog');
  pressBank(bankButtons[0], 9);
  documentListeners.get('pointerup')({ pointerId: 9 });
  assert.equal(clickAction('select-bank', { id: 'sample' }), false, 'a new short tap after cancel still selects');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(state.bank.id, 'sample');

  state.bank.title = '<img src=x onerror=alert(1)>';
  const banksBeforeDelete = [...banks.keys()];
  const progressBeforeDelete = JSON.stringify(state.progress);
  const deleteCountBefore = deleteCalls;
  context.window.scrollY = 625;
  clickAction('delete-bank');
  assert.equal(state.dialog?.type, 'delete-bank');
  assert.match(dialogElement.innerHTML, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(dialogElement.innerHTML, /<img src=x onerror=/);
  clickDialog('cancel-dialog');
  assert.equal(state.dialog, null);
  assert.deepEqual([...banks.keys()], banksBeforeDelete);
  assert.equal(JSON.stringify(state.progress), progressBeforeDelete);
  assert.equal(deleteCalls, deleteCountBefore);
  assert.equal(scrollCalls.at(-1).top, 625);
  clickAction('delete-bank');
  await clickDialog('confirm-dialog');
  await clickDialog('confirm-dialog');
  assert.equal(deleteCalls, deleteCountBefore + 1, 'duplicate confirmation deletes once');
  assert.equal(banks.has('sample'), false);
  assert.equal(progress.has('sample'), false);
  assert.equal(banks.has('other'), true);
  assert.equal(progress.get('other'), otherProgress);
  assert.equal(state.bank.id, 'other');
  assert.equal(state.dialog, null);

  // Option order is decided once per random/exam session. Saved answers use
  // the bank's original letters while the active session uses displayed ones.
  await storage.saveBank({ id: 'shuffle', title: '虚构选项测试', questions: [
    { kind: 'single', stem: '单选：原 B 正确', options: [
      { key: 'A', text: '甲' }, { key: 'B', text: '乙' }, { key: 'C', text: '丙' },
    ], answer: ['B'], explanation: '原 B 正确。' },
    { kind: 'multiple', stem: '多选：原 A、B 正确', options: [
      { key: 'A', text: '甲' }, { key: 'B', text: '乙' }, { key: 'C', text: '丙' },
    ], answer: ['A', 'B'], explanation: '原 A、B 正确。' },
  ] });
  await context.testApp.loadBank('shuffle');
  const originalBank = JSON.stringify(state.questions);
  context.originalRandom = vm.runInContext('Math.random', context);
  vm.runInContext('Math.random = () => 0', context);
  formValues.singleCount = 1; formValues.multipleCount = 1;
  formValues.singleScore = 2; formValues.multipleScore = 3;
  formValues.shuffleOptions = null;
  startRandom();
  assert.equal(state.randomSettings.shuffleOptions, false);
  assert.equal(state.sessionQuestions[0], state.questions[0]);
  assert.equal(state.sessionQuestions[0].options[0].sourceKey, undefined);
  assert.deepEqual(Array.from(state.sessionQuestions[0].answer), ['B']);
  startExam();
  assert.equal(state.examSettings.shuffleOptions, false);
  assert.equal(state.sessionQuestions[1].options[0].sourceKey, undefined);

  formValues.shuffleOptions = 'on';
  startRandom();
  assert.equal(state.randomSettings.shuffleOptions, true);
  const randomSingle = state.sessionQuestions[0];
  const randomMulti = state.sessionQuestions[1];
  assert.equal(randomSingle === state.questions[0], false, 'shuffle must clone the question');
  assert.deepEqual(Array.from(randomSingle.options, option => option.sourceKey), ['B', 'C', 'A']);
  assert.deepEqual(Array.from(randomSingle.options, option => option.key), ['A', 'B', 'C']);
  assert.deepEqual(Array.from(randomSingle.answer), ['A']);
  assert.deepEqual(Array.from(randomSingle.originalAnswer), ['B']);
  assert.deepEqual(Array.from(randomMulti.answer), ['A', 'C']);
  assert.deepEqual(Array.from(randomMulti.originalAnswer), ['A', 'B']);
  assert.equal(JSON.stringify(state.questions), originalBank, 'shuffling never edits the bank');
  updateSelection('A');
  submitAnswer();
  assert.equal(state.revealed[randomSingle.id].correct, true);
  assert.deepEqual(Array.from(state.progress.answers[randomSingle.id].selected), ['B']);
  assert.match(visibleMarkup(), /解析原选项对照/);
  moveQuestion(1);
  updateSelection('A');
  updateSelection('C');
  const randomOrder = JSON.stringify(state.sessionQuestions.map(q => q.options));
  const pendingRandom = JSON.stringify(state.responses);
  clickAction('nav', { view: 'home' });
  clickAction('resume-session');
  assert.equal(state.view, 'random');
  assert.equal(state.index, 1);
  assert.equal(JSON.stringify(state.sessionQuestions.map(q => q.options)), randomOrder);
  assert.equal(JSON.stringify(state.responses), pendingRandom);
  submitAnswer();
  assert.equal(state.revealed[randomMulti.id].correct, true);
  assert.deepEqual(Array.from(state.progress.answers[randomMulti.id].selected).sort(), ['A', 'B']);
  finishSession();
  assert.deepEqual([state.examResult.score, state.examResult.correct], [2, 2]);
  assert.deepEqual(Array.from(state.examResult.responses[randomSingle.id]), ['A']);
  assert.deepEqual(Array.from(state.examResult.responses[randomMulti.id]), ['A', 'C']);
  assert.equal(JSON.stringify(state.examResult.questions.map(q => q.options)), randomOrder);
  const finishedRandom = JSON.stringify(state.progress);
  finishSession();
  assert.equal(JSON.stringify(state.progress), finishedRandom, 'results do not reshuffle or regrade');

  startRandom();
  const recoveryQuestion = state.sessionQuestions[0];
  updateSelection('B'); // Display B is original C after the deterministic shuffle.
  submitAnswer();
  assert.equal(state.progress.wrongMap[recoveryQuestion.id].streak, 0);
  assert.deepEqual(Array.from(state.progress.answers[recoveryQuestion.id].selected), ['C']);
  for (let streak = 1; streak <= 3; streak++) {
    retryQuestion();
    updateSelection('A');
    submitAnswer();
    assert.equal(state.progress.wrongMap[recoveryQuestion.id]?.streak, streak === 3 ? undefined : streak);
  }
  assert.deepEqual(Array.from(state.progress.answers[recoveryQuestion.id].selected), ['B']);

  startExam();
  const examSingle = state.sessionQuestions[0];
  const examMulti = state.sessionQuestions[1];
  assert.equal(state.examSettings.shuffleOptions, true);
  assert.deepEqual(Array.from(examSingle.options, option => option.sourceKey), ['B', 'C', 'A']);
  updateSelection('A');
  moveQuestion(1);
  updateSelection('A'); updateSelection('C');
  const examOrder = JSON.stringify(state.sessionQuestions.map(q => q.options));
  const pendingExam = JSON.stringify(state.responses);
  clickAction('nav', { view: 'home' });
  clickAction('resume-session');
  assert.equal(state.view, 'exam');
  assert.equal(JSON.stringify(state.sessionQuestions.map(q => q.options)), examOrder);
  assert.equal(JSON.stringify(state.responses), pendingExam);
  const examsBefore = state.progress.exams.length;
  finishSession(); // Exam answers are selected but intentionally never submitted.
  assert.deepEqual([state.examResult.score, state.examResult.correct, state.examResult.unanswered], [5, 2, 0]);
  assert.deepEqual(Array.from(state.progress.answers[examSingle.id].selected), ['B']);
  assert.deepEqual(Array.from(state.progress.answers[examMulti.id].selected).sort(), ['A', 'B']);
  assert.equal(state.progress.exams.length, examsBefore + 1);
  finishSession();
  assert.equal(state.progress.exams.length, examsBefore + 1);
  assert.equal(JSON.stringify(state.examResult.questions.map(q => q.options)), examOrder);

  startExam();
  const incompleteSingle = state.sessionQuestions[0];
  updateSelection('A');
  const beforeIncompleteExam = state.progress.exams.length;
  finishSession();
  assert.equal(state.dialog?.type, 'finish');
  await clickDialog('confirm-dialog');
  await clickDialog('confirm-dialog');
  assert.deepEqual([state.examResult.score, state.examResult.unanswered], [2, 1]);
  assert.deepEqual(Array.from(state.progress.answers[incompleteSingle.id].selected), ['B']);
  assert.equal(state.progress.exams.length, beforeIncompleteExam + 1);

  startSession('practice');
  assert.equal(state.sessionQuestions[0], state.questions[0]);
  assert.equal(state.sessionQuestions[0].options[0].sourceKey, undefined);
  assert.deepEqual(Array.from(state.responses[state.questions[0].id]), ['B']);
  assert.equal(JSON.stringify(state.questions), originalBank);
  vm.runInContext('Math.random = globalThis.originalRandom', context);
  // The permanent archive has its own attempts and never consumes the
  // three-correct recovery record or contributes to ordinary practice totals.
  await storage.saveBank({ id: 'archive-history', title: '虚构永久错题测试', questions: [
    { kind: 'single', stem: '历史错题甲', options: [{ key: 'A', text: '甲' }, { key: 'B', text: '乙' }], answer: ['B'] },
    { kind: 'single', stem: '历史错题乙', options: [{ key: 'A', text: '甲' }, { key: 'B', text: '乙' }], answer: ['A'] },
    { kind: 'multiple', stem: '普通多选题', options: [{ key: 'A', text: '甲' }, { key: 'B', text: '乙' }, { key: 'C', text: '丙' }], answer: ['A', 'C'] },
  ] });
  const legacyProgress = {
    answers: {
      'archive-history:1': { selected: ['B'], correct: true, at: 100 },
      'archive-history:2': { selected: ['B'], correct: false, at: 200 },
      'archive-history:3': { selected: ['A', 'C'], correct: true, at: 300 },
    },
    wrongMap: { 'archive-history:1': { streak: 2, addedAt: 50 } },
    bookmarks: ['archive-history:1'], lastIndex: 2,
    exams: [{ score: 2, total: 3, correct: 2, count: 3, at: 400 }],
  };
  await storage.saveProgress('archive-history', structuredClone(legacyProgress));
  await context.testApp.loadBank('archive-history');
  await vm.runInContext('repository.whenIdle()', context);
  const archivedIds = ['archive-history:1', 'archive-history:2'];
  assert.deepEqual(Object.keys(state.progress.wrongArchive).sort(), archivedIds,
    'migration includes active recovery questions and historical wrong answers, not correct-only questions');
  assert.deepEqual(Object.keys(progress.get('archive-history').wrongArchive).sort(), archivedIds,
    'migration is saved for later app starts');
  const ordinaryRecord = () => JSON.stringify({ answers: state.progress.answers,
    wrongMap: state.progress.wrongMap, bookmarks: state.progress.bookmarks,
    lastIndex: state.progress.lastIndex, exams: state.progress.exams });
  const ordinaryBeforeArchive = ordinaryRecord();
  const ordinaryStatsBeforeArchive = JSON.stringify(vm.runInContext('study.stats()', context));
  assert.match(appElement.innerHTML, /data-action="nav" data-view="archive"/);
  assert.match(appElement.innerHTML, /data-action="start-archive"/);
  assert.deepEqual(JSON.parse(JSON.stringify(vm.runInContext('study.archiveStats()', context))),
    { count: 2, practiced: 0, attempts: 0, accuracy: 0 });
  clickAction('nav', { view: 'archive' });
  assert.equal(state.mode, 'archive');
  assert.equal(state.view, 'archive');
  assert.deepEqual(Array.from(state.sessionQuestions, q => q.id).sort(), archivedIds);
  const archiveFirst = state.sessionQuestions[0];
  const archiveSecond = state.sessionQuestions[1];
  const firstAttempts = state.progress.wrongArchive[archiveFirst.id].attempts;
  const firstCorrect = state.progress.wrongArchive[archiveFirst.id].correctAttempts;
  for (let attempt = 1; attempt <= 3; attempt++) {
    if (attempt > 1) retryQuestion();
    for (const key of archiveFirst.answer) updateSelection(key);
    submitAnswer();
    submitAnswer();
    assert.equal(state.progress.wrongArchive[archiveFirst.id].attempts, firstAttempts + attempt);
    assert.equal(state.progress.wrongArchive[archiveFirst.id].correctAttempts, firstCorrect + attempt);
    assert.equal(ordinaryRecord(), ordinaryBeforeArchive,
      'archive answers leave ordinary totals and recovery streaks untouched');
  }
  assert.ok(state.progress.wrongArchive[archiveFirst.id], 'three archive successes never remove the question');
  const afterArchiveSubmissions = JSON.stringify(state.progress.wrongArchive);
  finishSession();
  assert.equal(state.dialog?.type, 'finish');
  clickDialog('cancel-dialog');
  assert.equal(state.view, 'archive');
  assert.equal(JSON.stringify(state.progress.wrongArchive), afterArchiveSubmissions);
  finishSession();
  await clickDialog('confirm-dialog');
  await clickDialog('confirm-dialog');
  assert.equal(state.view, 'results');
  assert.equal(state.examResult.mode, 'archive');
  assert.equal(JSON.stringify(state.progress.wrongArchive), afterArchiveSubmissions,
    'finishing cannot count an already submitted archive answer again');
  assert.equal(ordinaryRecord(), ordinaryBeforeArchive);

  clickAction('start-archive');
  updateSelection(archiveFirst.options.find(option => !archiveFirst.answer.includes(option.key)).key);
  moveQuestion(1);
  for (const key of archiveSecond.answer) updateSelection(key);
  const secondAttempts = state.progress.wrongArchive[archiveSecond.id].attempts;
  const secondCorrect = state.progress.wrongArchive[archiveSecond.id].correctAttempts;
  finishSession(); // Both archive answers were selected but never submitted.
  assert.equal(state.view, 'results');
  assert.equal(state.examResult.correct, 1);
  assert.equal(state.progress.wrongArchive[archiveFirst.id].attempts, firstAttempts + 4);
  assert.equal(state.progress.wrongArchive[archiveFirst.id].correctAttempts, firstCorrect + 3);
  assert.equal(state.progress.wrongArchive[archiveSecond.id].attempts, secondAttempts + 1);
  assert.equal(state.progress.wrongArchive[archiveSecond.id].correctAttempts, secondCorrect + 1);
  assert.equal(state.progress.wrongArchive[archiveFirst.id].lastAnswer.correct, false);
  assert.equal(state.progress.wrongArchive[archiveSecond.id].lastAnswer.correct, true);
  assert.deepEqual(Array.from(state.progress.wrongArchive[archiveSecond.id].lastAnswer.selected), archiveSecond.answer);
  assert.equal(ordinaryRecord(), ordinaryBeforeArchive);
  assert.equal(JSON.stringify(vm.runInContext('study.stats()', context)), ordinaryStatsBeforeArchive,
    'archive practice does not change overview ordinary statistics');
  assert.deepEqual(JSON.parse(JSON.stringify(vm.runInContext('study.archiveStats()', context))),
    { count: 2, practiced: 2, attempts: 5, accuracy: 80 });
  const archiveAfterFinish = JSON.stringify(state.progress.wrongArchive);
  finishSession();
  assert.equal(JSON.stringify(state.progress.wrongArchive), archiveAfterFinish);
  await vm.runInContext('repository.whenIdle()', context);
  await context.testApp.loadBank('archive-history');
  assert.equal(JSON.stringify(state.progress.wrongArchive), archiveAfterFinish,
    'archive attempts and retained questions survive loading the bank again');
  assert.equal(ordinaryRecord(), ordinaryBeforeArchive);

  // All normal answer flows collect errors in both stores. Recovery still
  // removes its own entry after three successes while the archive retains it.
  for (const mode of ['practice', 'random', 'exam']) {
    const bankId = `archive-from-${mode}`;
    await storage.saveBank({ id: bankId, title: '虚构错题收录测试', questions: [
      { kind: 'single', stem: '乙为正确答案', options: [{ key: 'A', text: '甲' }, { key: 'B', text: '乙' }], answer: ['B'] },
    ] });
    await context.testApp.loadBank(bankId);
    formValues.singleCount = 1; formValues.multipleCount = 0; formValues.shuffleOptions = null;
    if (mode === 'practice') startSession('practice');
    else if (mode === 'random') startRandom();
    else startExam();
    const collectedId = state.sessionQuestions[0].id;
    updateSelection('A');
    if (mode === 'exam') finishSession();
    else submitAnswer();
    assert.ok(state.progress.wrongArchive[collectedId], `${mode}: ordinary mistakes enter the permanent archive`);
    assert.equal(state.progress.wrongMap[collectedId].streak, 0);
    assert.equal(state.progress.answers[collectedId].correct, false);
    const archiveEntryBeforeRecovery = JSON.stringify(state.progress.wrongArchive[collectedId]);
    startSession('wrong');
    for (let streak = 1; streak <= 3; streak++) {
      if (streak > 1) retryQuestion();
      updateSelection('B');
      submitAnswer();
      assert.equal(state.progress.wrongMap[collectedId]?.streak, streak === 3 ? undefined : streak);
    }
    assert.ok(state.progress.wrongArchive[collectedId], 'ordinary recovery never deletes the permanent archive entry');
    assert.equal(JSON.stringify(state.progress.wrongArchive[collectedId]), archiveEntryBeforeRecovery,
      'ordinary recovery does not contribute to archive practice statistics');
    await vm.runInContext('repository.whenIdle()', context);
    await context.testApp.loadBank(bankId);
    assert.equal(state.progress.wrongMap[collectedId], undefined);
    assert.ok(state.progress.wrongArchive[collectedId]);
    clickAction('start-archive');
    assert.equal(state.sessionQuestions[0].id, collectedId,
      'a recovered question remains available through the archive entry');
  }
  // Judgment answers are exclusive choices with fixed correct/incorrect
  // labels, including when other question types have their options shuffled.
  await context.testApp.loadBank('shuffle');
  clickAction('open-exam-setup');
  assert.match(appElement.innerHTML, /name="judgmentCount"[^>]*max="0"[^>]*value="0"/,
    'older banks without judgments start with zero judgment questions');
  await storage.saveBank({ id: 'judgment-flow', title: '三题型流程测试', questions: [
    { kind: 'judgment', stem: '一加一等于二。', options: [{ key: 'A', text: '正确' }, { key: 'B', text: '错误' }], answer: ['A'], explanation: '这句话正确。' },
    { kind: 'single', stem: '单选乙。', options: [{ key: 'A', text: '甲' }, { key: 'B', text: '乙' }, { key: 'C', text: '丙' }], answer: ['B'] },
    { kind: 'multiple', stem: '多选甲和乙。', options: [{ key: 'A', text: '甲' }, { key: 'B', text: '乙' }, { key: 'C', text: '丙' }], answer: ['A', 'B'] },
    { kind: 'judgment', stem: '一加一等于三。', options: [{ key: 'A', text: '正确' }, { key: 'B', text: '错误' }], answer: ['B'], explanation: '这句话错误。' },
  ] });
  await context.testApp.loadBank('judgment-flow');
  assert.match(appElement.innerHTML, /单选 1 · 多选 1 · 判断 2/);
  state.examSettings.judgmentCount = 5;
  state.randomSettings.judgmentCount = 5;
  for (const setup of ['open-random-setup', 'open-exam-setup']) {
    clickAction(setup);
    assert.match(appElement.innerHTML, /name="judgmentCount"[^>]*max="2"[^>]*value="2"/);
    const singlePosition = appElement.innerHTML.indexOf('<h3>单选题</h3>');
    const multiplePosition = appElement.innerHTML.indexOf('<h3>多选题</h3>');
    const judgmentPosition = appElement.innerHTML.indexOf('<h3>判断题</h3>');
    assert.ok(singlePosition < multiplePosition && multiplePosition < judgmentPosition);
  }
  Object.assign(formValues, { singleCount: 1, multipleCount: 1, judgmentCount: 2,
    singleScore: 2, multipleScore: 3, judgmentScore: 4, shuffleOptions: 'on' });
  vm.runInContext('updatePreview(); updateRandomPreview()', context);
  assert.equal(previewElements['preview-count'].innerHTML, '4<small> 道</small>');
  assert.equal(previewElements['preview-score'].innerHTML, '13<small> 分</small>');
  assert.equal(previewElements['preview-composition'].textContent, '单选 1 · 多选 1 · 判断 2');
  assert.equal(previewElements['random-preview-count'].innerHTML, '4<small> 道</small>');
  assert.equal(previewElements['random-preview-composition'].textContent, '单选 1 · 多选 1 · 判断 2');
  for (const invalidCount of [-1, 0.5, 3, NaN, Infinity, 1000000]) {
    formValues.judgmentCount = invalidCount;
    clickAction('open-random-setup'); startRandom();
    assert.equal(state.view, 'random-setup', 'invalid judgment count cannot start random practice');
    clickAction('open-exam-setup'); startExam();
    assert.equal(state.view, 'exam-setup', 'invalid judgment count cannot start an exam');
  }
  formValues.judgmentCount = 2;
  for (const invalidScore of [-1, NaN, Infinity, 0.1, 1000.5, 1000000]) {
    formValues.judgmentScore = invalidScore;
    clickAction('open-exam-setup'); startExam();
    assert.equal(state.view, 'exam-setup', 'invalid judgment score cannot start an exam');
  }
  formValues.judgmentScore = 4;
  vm.runInContext('Math.random = () => 0', context);
  startRandom();
  assert.deepEqual(Array.from(state.sessionQuestions, q => q.kind), ['single', 'multiple', 'judgment', 'judgment']);
  for (const q of state.sessionQuestions.filter(q => q.kind === 'judgment')) {
    assert.deepEqual(Array.from(q.options, o => [o.key, o.text]), [['A', '正确'], ['B', '错误']]);
    assert.equal(q.options[0].sourceKey, undefined, 'judgment options are never shuffled');
  }
  state.index = 2;
  const judgmentQuestion = state.sessionQuestions[state.index];
  updateSelection('A'); updateSelection('B');
  assert.deepEqual(Array.from(state.responses[judgmentQuestion.id]), ['B'], 'judgment options are mutually exclusive');
  assert.match(visibleMarkup(), /判断题/);
  assert.match(visibleMarkup(), /请选择正确或错误/);
  clickAction('nav', { view: 'home' }); clickAction('resume-session');
  assert.equal(state.mode, 'random');
  assert.equal(state.index, 2);
  assert.deepEqual(Array.from(state.responses[judgmentQuestion.id]), ['B']);
  submitAnswer();
  assert.match(visibleMarkup(), /正确答案<\/span><strong>(正确|错误)<\/strong>/);

  startExam();
  assert.deepEqual(Array.from(state.sessionQuestions, q => q.kind), ['single', 'multiple', 'judgment', 'judgment']);
  for (let i = 0; i < state.sessionQuestions.length; i++) {
    state.index = i;
    for (const key of state.sessionQuestions[i].answer) updateSelection(key);
  }
  const lastJudgment = state.sessionQuestions[state.index];
  swipe(100, 220);
  assert.equal(state.index, 2);
  assert.equal(state.dialog, null);
  swipe(220, 100); swipe(220, 100);
  assert.equal(state.dialog?.type, 'finish');
  await clickDialog('confirm-dialog');
  assert.deepEqual([state.examResult.score, state.examResult.total, state.examResult.correct], [13, 13, 4]);
  clickAction('review-question', { index: '3' });
  assert.match(visibleMarkup(), /正确答案<\/span><strong>(正确|错误)<\/strong>/);
  assert.match(visibleMarkup(), /你的答案<\/span><strong>(正确|错误)<\/strong>/);
  assert.deepEqual(Array.from(state.progress.answers[lastJudgment.id].selected), Array.from(lastJudgment.answer));

  startSession('practice');
  state.index = 0; retryQuestion();
  const ordinaryJudgment = state.sessionQuestions[0];
  updateSelection('B'); submitAnswer();
  assert.equal(state.progress.wrongMap[ordinaryJudgment.id].streak, 0);
  assert.ok(state.progress.wrongArchive[ordinaryJudgment.id]);
  clickAction('toggle-bookmark');
  startSession('bookmarks');
  assert.equal(state.sessionQuestions[0].kind, 'judgment');
  startSession('memorize');
  assert.match(visibleMarkup(), /判断题/);
  assert.match(visibleMarkup(), /正确答案<\/span><strong>正确<\/strong>/);
  startSession('wrong');
  state.index = state.sessionQuestions.findIndex(q => q.id === ordinaryJudgment.id);
  for (let streak = 1; streak <= 3; streak++) {
    if (streak > 1) retryQuestion();
    updateSelection('A'); submitAnswer();
    assert.equal(state.progress.wrongMap[ordinaryJudgment.id]?.streak, streak === 3 ? undefined : streak);
  }
  const mainJudgmentRecord = JSON.stringify(state.progress.answers);
  clickAction('start-archive');
  state.index = state.sessionQuestions.findIndex(q => q.id === ordinaryJudgment.id);
  updateSelection('A'); submitAnswer();
  assert.equal(JSON.stringify(state.progress.answers), mainJudgmentRecord);
  assert.ok(state.progress.wrongArchive[ordinaryJudgment.id]);
  await vm.runInContext('repository.whenIdle()', context);
  await context.testApp.loadBank('judgment-flow');
  startSession('practice');
  assert.deepEqual(Array.from(state.responses[ordinaryJudgment.id]), ['A']);
  Object.assign(formValues, { singleCount: 0, multipleCount: 0, judgmentCount: 2 });
  startRandom();
  assert.deepEqual(Array.from(state.sessionQuestions, q => q.kind), ['judgment', 'judgment']);
  startExam();
  assert.deepEqual(Array.from(state.sessionQuestions, q => q.kind), ['judgment', 'judgment']);
  for (let i = 0; i < state.sessionQuestions.length; i++) {
    state.index = i;
    updateSelection(state.sessionQuestions[i].answer[0]);
  }
  finishSession();
  assert.deepEqual([state.examResult.score, state.examResult.total], [8, 8]);
  vm.runInContext('Math.random = globalThis.originalRandom', context);

  // Optional built-in content installs once; later boots preserve local edits,
  // deletion and the user's selected bank. A failed install can be retried.
  const builtinId = 'builtin-test-75-v1';
  const builtinKey = `shiti:${builtinId}:installed`;
  const selectedBeforeBuiltin = state.bank.id;
  const progressBeforeBuiltin = JSON.stringify(state.progress);
  context.window.ShitiBuiltinBank = { id: builtinId, title: '虚构内置安装测试', questions: [
    { kind: 'judgment', stem: '内置测试描述。', options: [{ key: 'A', text: '正确' }, { key: 'B', text: '错误' }], answer: ['A'] },
  ] };
  const originalSaveBank = storage.saveBank;
  let builtinSaves = 0, failBuiltinInstall = false;
  storage.saveBank = async bank => {
    if (bank.id === builtinId) {
      if (failBuiltinInstall) throw new Error('测试写入失败');
      builtinSaves++;
    }
    return originalSaveBank(bank);
  };
  await vm.runInContext('repository.whenIdle()', context);
  await context.testApp.boot();
  assert.equal(builtinSaves, 1);
  assert.equal(local.get(builtinKey), '1');
  assert.equal(state.bank.id, selectedBeforeBuiltin);
  assert.equal(JSON.stringify(state.progress), progressBeforeBuiltin);
  banks.get(builtinId).title = '本地修改的内置题库';
  banks.get(builtinId).questions[0].stem = '本地保留的题干';
  local.delete(builtinKey); // A pre-existing library is preserved even without the install marker.
  await context.testApp.boot();
  await context.testApp.boot();
  assert.equal(builtinSaves, 1);
  assert.equal(banks.get(builtinId).title, '本地修改的内置题库');
  assert.equal(banks.get(builtinId).questions[0].stem, '本地保留的题干');
  await storage.deleteBank(builtinId);
  await context.testApp.boot();
  assert.equal(banks.has(builtinId), false, 'deleted built-in content must not return at each launch');
  assert.equal(builtinSaves, 1);
  local.delete(builtinKey);
  failBuiltinInstall = true;
  await context.testApp.boot();
  assert.equal(local.has(builtinKey), false, 'failed installation must remain retryable');
  assert.equal(state.bank.id, selectedBeforeBuiltin, 'failed built-in install still loads the selected existing bank');
  failBuiltinInstall = false;
  await context.testApp.boot();
  assert.equal(builtinSaves, 2);
  assert.equal(local.get(builtinKey), '1');
  assert.equal(state.bank.id, selectedBeforeBuiltin);
  assert.equal(JSON.stringify(state.progress), progressBeforeBuiltin);
  storage.saveBank = originalSaveBank;
  delete context.window.ShitiBuiltinBank;
  // Delayed storage must never replace newer in-memory learning records.
  await vm.runInContext('repository.whenIdle()', context);
  await context.testApp.loadBank('judgment-flow');
  startSession('practice'); state.index = 0; retryQuestion();
  const delayedQuestion = state.sessionQuestions[0];
  const actualSaveProgress = storage.saveProgress;
  const actualGetProgress = storage.getProgress;
  let releaseWrite;
  const writeGate = new Promise(resolve => { releaseWrite = resolve; });
  storage.saveProgress = async (...args) => { await writeGate; return actualSaveProgress(...args); };
  let readsBeforeWrite = 0;
  storage.getProgress = async (...args) => { readsBeforeWrite++; return actualGetProgress(...args); };
  updateSelection('B'); submitAnswer();
  const reloadDuringWrite = context.testApp.loadBank('judgment-flow');
  await new Promise(resolve => setTimeout(resolve, 0));
  const earlyReads = readsBeforeWrite;
  releaseWrite();
  await reloadDuringWrite;
  await vm.runInContext('repository.whenIdle()', context);
  storage.saveProgress = actualSaveProgress;
  storage.getProgress = actualGetProgress;
  assert.equal(earlyReads, 0, 'switching banks waits for submitted answers to finish saving');
  assert.equal(state.progress.answers[delayedQuestion.id].correct, false);
  assert.ok(state.progress.wrongArchive[delayedQuestion.id]);

  // The latest bank selection wins even when storage completes out of order.
  const actualGetBank = storage.getBank;
  let releaseBank;
  const bankGate = new Promise(resolve => { releaseBank = resolve; });
  storage.getBank = async id => { if (id === 'archive-history') await bankGate; return actualGetBank(id); };
  const earlierLoad = context.testApp.loadBank('archive-history');
  await new Promise(resolve => setTimeout(resolve, 0));
  await context.testApp.loadBank('judgment-flow');
  releaseBank();
  await earlierLoad;
  storage.getBank = actualGetBank;
  assert.equal(state.bank.id, 'judgment-flow', 'a slow previous selection must not overwrite the latest bank');
  const intactBank = state.bank;
  const intactProgress = JSON.stringify(state.progress);
  storage.getProgress = async () => { throw new Error('测试读取失败'); };
  await assert.rejects(context.testApp.loadBank('archive-history'), /测试读取失败/);
  storage.getProgress = actualGetProgress;
  assert.equal(state.bank, intactBank, 'failed progress read cannot pair a new bank with old learning records');
  assert.equal(JSON.stringify(state.progress), intactProgress);

  // A failed save remains retryable after storage becomes available again.
  startSession('practice'); state.index = 0; retryQuestion();
  storage.saveProgress = async () => { throw new Error('临时存储失败'); };
  updateSelection('A'); submitAnswer();
  await vm.runInContext('repository.whenIdle().catch(() => {})', context);
  const unsavedAnswer = JSON.stringify(state.progress.answers[delayedQuestion.id]);
  await assert.rejects(context.testApp.loadBank('archive-history'), /临时存储失败/);
  assert.equal(state.bank.id, 'judgment-flow');
  assert.equal(JSON.stringify(state.progress.answers[delayedQuestion.id]), unsavedAnswer);
  storage.saveProgress = actualSaveProgress;
  await context.testApp.loadBank('archive-history');
  await context.testApp.loadBank('judgment-flow');
  assert.equal(JSON.stringify(state.progress.answers[delayedQuestion.id]), unsavedAnswer,
    'recovering storage retries the in-memory answer before switching');
  startSession('practice'); state.index = 0; retryQuestion();
  storage.saveProgress = async () => { throw new Error('删除前存储失败'); };
  updateSelection('B'); submitAnswer();
  await vm.runInContext('repository.whenIdle().catch(() => {})', context);
  storage.saveProgress = actualSaveProgress;
  await vm.runInContext("deleteBank('judgment-flow')", context);
  assert.equal(banks.has('judgment-flow'), false);
  assert.equal(progress.has('judgment-flow'), false);
  assert.notEqual(state.bank?.id, 'judgment-flow');
  await context.testApp.loadBank('archive-history');
  assert.equal(progress.has('judgment-flow'), false, 'failed writes cannot resurrect deleted progress');

  // Import keeps the originally selected document while parsing is in flight.
  const importFile = { name: 'original.docx', size: 10 };
  const otherFile = { name: 'other.pdf', size: 20 };
  state.importOpen = true; state.importFile = importFile;
  let releaseImport;
  context.window.QuestionImporter = { parseDocument: async file => {
    assert.equal(file, importFile);
    await new Promise(resolve => { releaseImport = resolve; });
    return { questions: bankData.questions.slice(0, 1) };
  } };
  const importPromise = vm.runInContext('doImport()', context);
  context.otherImportFile = otherFile;
  vm.runInContext('setImportFile(otherImportFile)', context);
  const fileDuringImport = state.importFile;
  releaseImport(); await importPromise;
  assert.equal(fileDuringImport, importFile, 'busy imports must ignore replacement file selections');
  assert.equal(state.bank.title, 'original');
  assert.equal(state.bank.source_name, 'original.docx');

  // Unstarted setup values survive full shell renders, such as opening a drawer.
  Object.assign(formValues, { singleCount: 1, multipleCount: 0, judgmentCount: 0,
    singleScore: 7.5, multipleScore: 3, judgmentScore: 2, shuffleOptions: 'on' });
  clickAction('open-exam-setup');
  vm.runInContext('updatePreview()', context);
  clickAction('toggle-side');
  assert.match(appElement.innerHTML, /name="singleScore"[^>]*value="7\.5"/);
  assert.equal(state.examDraft.shuffleOptions, true);
  clickAction('open-random-setup');
  vm.runInContext('updateRandomPreview()', context);
  clickAction('toggle-side');
  assert.equal(state.randomDraft.singleCount, 1);
  assert.equal(state.randomDraft.multipleCount, 0);
  assert.equal(state.randomDraft.shuffleOptions, true);
  for (const [setup, update] of [['open-exam-setup', 'updatePreview'], ['open-random-setup', 'updateRandomPreview']]) {
    clickAction(setup);
    formValues.singleCount = '';
    vm.runInContext(`${update}()`, context);
    clickAction('toggle-side');
    assert.match(appElement.innerHTML, /name="singleCount"[^>]*value=""/,
      'cleared count fields remain empty after a shell render');
    clickAction('open-import'); await clickDialog('confirm-dialog');
    clickAction('close-import');
    assert.match(appElement.innerHTML, /name="singleCount"[^>]*value=""/,
      'closing import must not turn an unfinished count into zero');
    formValues.singleCount = 1;
    vm.runInContext(`${update}()`, context);
  }
  // Editing a future setup must not alter a suspended exam's scoring contract.
  startExam();
  const examQuestion = state.sessionQuestions[0];
  for (const key of examQuestion.answer) updateSelection(key);
  clickAction('open-exam-setup');
  formValues.singleScore = 2;
  vm.runInContext('updatePreview()', context);
  clickAction('go-home'); clickAction('resume-session');
  finishSession();
  assert.equal(state.examResult.score, 7.5);
  assert.equal(state.examResult.total, 7.5);
  await context.testApp.loadBank('archive-history');
  assert.equal(state.examDraft, null, 'setup drafts belong to the bank being configured');
  assert.equal(state.randomDraft, null);
  // A deleted bank stays unusable even if the subsequent list refresh fails.
  const doomed = await storage.saveBank({ id: 'delete-refresh-failure', title: '删除后刷新失败', questions: bankData.questions.slice(0, 1) });
  await context.testApp.loadBank(doomed.id);
  startSession('practice');
  const originalListBanks = storage.listBanks;
  storage.listBanks = async () => { throw new Error('测试列表读取失败'); };
  await vm.runInContext("deleteBank('delete-refresh-failure')", context);
  storage.listBanks = originalListBanks;
  assert.equal(state.bank, null, 'a completed delete clears the active bank before refreshing its list');
  assert.equal(state.sessionQuestions.length, 0);
  assert.equal(state.view, 'home');
  updateSelection('A'); submitAnswer();
  await vm.runInContext('repository.whenIdle()', context);
  assert.equal(progress.has(doomed.id), false, 'failed list refresh cannot permit orphan progress');
  assert.ok(toastMessages.some(message => message.includes('题库已删除，刷新列表失败')));
  console.log('Smoke test passed: empty startup, practice, exam, dialogs, deletion, renaming, option shuffling, permanent archive isolation, judgments and built-in installation.');
})().catch(error => { console.error(error); process.exitCode = 1; });
