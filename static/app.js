/**
 * 拾题交互入口：练习、背题、考试、分组答题卡与应用内弹窗。
 * 通过 StudyStorage 保存学习记录，导入文档交由 QuestionImporter 解析。
 */
const app = document.getElementById('app');
const toastRoot = document.getElementById('toast-root');
const dialogRoot = document.getElementById('dialog-root');

const ICONS = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z"/>',
  layers: '<path d="m12 2 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5"/><path d="m3 17 9 5 9-5"/>',
  exam: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4.5V3h6v1.5M9 10h6M9 14h6M9 18h4"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  back: '<path d="m15 18-6-6 6-6"/>',
  upload: '<path d="M12 16V3m-5 5 5-5 5 5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  close: '<path d="M18 6 6 18M6 6l12 12"/>',
  star: '<path d="m12 2 3.1 6.3 7 1-5.1 5 .9 7-5.9-3.2-5.9 3.2.9-7-5.1-5 7-1L12 2Z"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  spark: '<path d="m12 2 1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8L12 2ZM19 17l.7 2.3L22 20l-2.3.7L19 23l-.7-2.3L16 20l2.3-.7L19 17Z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
  trash: '<path d="M4 7h16m-10 4v7m4-7v7M6 7l1 14h10l1-14M9 7V4h6v3"/>',
  file: '<path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9l-7-7Z"/><path d="M13 2v7h7M8 13h8m-8 4h8"/>',
  trophy: '<path d="M8 21h8m-4-4v4M7 4h10v6a5 5 0 0 1-10 0V4ZM7 6H4v2a4 4 0 0 0 4 4m9-6h3v2a4 4 0 0 1-4 4"/>',
  moon: '<path d="M20.5 13A8.5 8.5 0 0 1 11 3.5 8.5 8.5 0 1 0 20.5 13Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
  system: '<rect x="5" y="2" width="14" height="20" rx="3"/><path d="M10 5h4m-3 14h2"/>',
  edit: '<path d="m15 5 4 4M4 20l4-1L20 7a2.8 2.8 0 0 0-4-4L4 15l-1 6 5-2"/>',
};
const icon = (name, size = 20) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const asInt = (value, fallback = 0) => Number.isFinite(Number(value)) ? Math.trunc(Number(value)) : fallback;
const answerOf = q => Array.isArray(q.answer) ? q.answer.map(x => String(x).toUpperCase()) : String(q.answer || '').toUpperCase().replace(/[^A-Z]/g, '').split('');
const sameAnswers = (a, b) => [...a].sort().join('') === [...b].sort().join('');
function answerLabel(question, selected) {
  return selected.map(key => question.kind === 'judgment' ? ({ A: '正确', B: '错误' })[key] || key : key).join('、');
}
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
const fmtDate = value => { const d = new Date(value); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' }); };
const safeGet = key => { try { return localStorage.getItem(key); } catch { return null; } };
const safeSet = (key, value) => { try { localStorage.setItem(key, value); } catch { /* IndexedDB remains the source of truth. */ } };

const state = {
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

function readProgress() {
  return state.progress;
}
function normalizeProgress(saved) {
  const answers = saved?.answers || {};
  const wrongMap = saved?.wrongMap || Object.fromEntries(
    Object.entries(answers).filter(([, answer]) => answer?.correct === false).map(([id]) => [id, { streak: 0 }])
  );
  const wrongArchive = cloneStudyData(saved?.wrongArchive || {});
  if (!saved?.wrongArchive) {
    const ids = new Set([...Object.keys(wrongMap), ...Object.keys(answers).filter(id => answers[id]?.correct === false)]);
    ids.forEach(id => { wrongArchive[id] = { addedAt: wrongMap[id]?.addedAt || answers[id]?.at || Date.now(), attempts: 0, correctAttempts: 0 }; });
  }
  return { answers, bookmarks: saved?.bookmarks || [], lastIndex: asInt(saved?.lastIndex), exams: saved?.exams || [], wrongMap, wrongArchive };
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
let progressWrite = Promise.resolve();
const pendingProgress = new Map();
async function writeProgressSnapshot(id, snapshot) {
  await window.StudyStorage.saveProgress(id, snapshot);
  if (pendingProgress.get(id) === snapshot) pendingProgress.delete(id);
}
async function flushProgress() {
  await progressWrite.catch(() => {});
  if (!pendingProgress.size) return;
  // Keep the last unsaved snapshot after transient storage failures, then
  // retry before switching banks instead of reading stale disk records.
  progressWrite = progressWrite.catch(() => {}).then(async () => {
    for (const [id, snapshot] of [...pendingProgress]) await writeProgressSnapshot(id, snapshot);
  });
  await progressWrite;
}
function saveProgress(p) {
  state.progress = p;
  const id = state.bank.id, snapshot = cloneStudyData(p);
  pendingProgress.set(id, snapshot);
  progressWrite = progressWrite.catch(() => {}).then(() => writeProgressSnapshot(id, snapshot));
  progressWrite.catch(err => toast(`保存进度失败：${err.message}`, 'error'));
  const wrongCount = Object.keys(p.wrongArchive).length;
  document.querySelectorAll('[data-wrong-count]').forEach(el => { el.textContent = wrongCount; });
}
function stats() {
  const p = readProgress();
  const answers = Object.values(p.answers);
  const practiced = answers.length;
  const correct = answers.reduce((count, answer) => count + (answer.correct ? 1 : 0), 0);
  return { practiced, correct, accuracy: practiced ? Math.round(correct / practiced * 100) : 0, bookmarks: p.bookmarks.length, exams: p.exams.length };
}
function toast(message, tone = 'info') {
  message = String(message);
  if (message.includes('不支持本地题库存储')) message = '当前应用环境无法使用本地题库存储，请更新拾题后重试。';
  const el = document.createElement('div');
  el.className = `toast toast-${tone}`;
  el.innerHTML = `${icon(tone === 'error' ? 'close' : 'check', 17)}<span>${escapeHtml(message)}</span>`;
  toastRoot.appendChild(el);
  setTimeout(() => { el.classList.add('toast-out'); setTimeout(() => el.remove(), 250); }, 3500);
}
let bankLoadSequence = 0;
async function loadBank(id) {
  const request = ++bankLoadSequence;
  try {
    // Read only committed learning records. Bank and progress are replaced
    // together, and a slower previous selection cannot overwrite a newer one.
    await flushProgress();
    if (request !== bankLoadSequence) return false;
    const bank = await window.StudyStorage.getBank(id);
    if (request !== bankLoadSequence) return false;
    if (!bank) throw new Error('题库不存在或已被删除。');
    const saved = await window.StudyStorage.getProgress(id);
    if (request !== bankLoadSequence) return false;
    const progress = normalizeProgress(saved);
    if (String(state.bank?.id) !== String(bank.id)) { state.examDraft = null; state.randomDraft = null; }
    state.bank = bank;
    state.questions = bank.questions || [];
    state.progress = progress;
    if (saved && (!saved.wrongMap || !saved.wrongArchive)) saveProgress(state.progress);
    state.view = 'home'; state.sessionQuestions = []; state.index = 0;
    state.responses = {}; state.revealed = {}; state.sideOpen = false;
    state.suspendedSession = false; state.suspendedAt = 0; state.backPressAt = 0;
    safeSet('zhixu:bank', String(id));
    render();
    return true;
  } catch (error) {
    if (request === bankLoadSequence) throw error;
    return false;
  }
}
async function installBuiltinBank() {
  const bank = window.ShitiBuiltinBank;
  if (!bank) return;
  const installedKey = `shiti:${bank.id}:installed`;
  if (safeGet(installedKey) === '1') return;
  if (!await window.StudyStorage.getBank(bank.id)) await window.StudyStorage.saveBank(bank);
  safeSet(installedKey, '1');
}
async function boot() {
  render();
  try {
    try { await installBuiltinBank(); }
    catch (err) { toast(`内置题库载入失败：${err.message}`, 'error'); }
    state.banks = await window.StudyStorage.listBanks();
    const saved = safeGet('zhixu:bank');
    const active = state.banks.find(b => String(b.id) === saved) || state.banks[0];
    if (active) await loadBank(active.id);
  } catch (err) { toast(err.message, 'error'); }
  state.loading = false;
  render();
}

function shell(content) {
  const bank = state.bank;
  const total = bank?.question_count || state.questions.length;
    const nav = [
    ['home', 'grid', '学习总览'], ['practice', 'book', '顺序练习'],
    ['random-setup', 'spark', '随机练习'], ['memorize', 'layers', '背题模式'],
    ['exam-setup', 'exam', '模拟考试'], ['archive', 'target', '错题库'],
  ];
  return `<div class="app-shell">
    <aside class="sidebar ${state.sideOpen ? 'sidebar-open' : ''}">
      <div class="brand"><span class="brand-mark"><i></i><i></i><i></i></span><span>拾题<span class="brand-dot">.</span></span></div>
      <div class="sidebar-label">学习空间</div>
      <nav class="main-nav" aria-label="主导航">
        ${nav.map(([view, glyph, label]) => `<button class="nav-item ${state.view === view || (view === 'random-setup' && state.view === 'random') || (view === 'exam-setup' && ['exam', 'results'].includes(state.view)) ? 'active' : ''}" data-action="nav" data-view="${view}">${icon(glyph, 19)}<span>${label}</span>${view === 'practice' && total ? `<small>${total}</small>` : view === 'archive' ? `<small data-wrong-count>${Object.keys(readProgress().wrongArchive).length}</small>` : ''}</button>`).join('')}
      </nav>
      <div class="sidebar-label bank-label"><span>我的题库</span><small>长按重命名</small></div>
      <div class="bank-list">${state.banks.map(b => `<button class="bank-item ${String(bank?.id) === String(b.id) ? 'active' : ''}" data-action="select-bank" data-id="${escapeHtml(b.id)}" aria-label="${escapeHtml(b.title)}，长按重命名"><span class="bank-item-icon">${icon('file', 17)}</span><span class="bank-item-text" data-bank-title="${escapeHtml(b.id)}">${escapeHtml(b.title)}</span>${String(bank?.id) === String(b.id) ? '<span class="bank-active-dot"></span>' : ''}</button>`).join('')}</div>
      <button class="sidebar-add" data-action="open-import">${icon('upload', 18)}<span>导入新题库</span></button>
      ${bank ? `<button class="sidebar-delete" data-action="delete-bank">${icon('trash', 15)} 删除当前题库</button>` : ''}
      <div class="sidebar-spacer"></div>
      <div class="sidebar-footer"><span class="footer-avatar">学</span><div><strong>我的学习空间</strong></div></div>
    </aside>
    <div class="content-wrap">
      <header class="topbar"><button class="mobile-menu" data-action="toggle-side" aria-label="打开菜单">${icon('grid', 21)}</button><span class="topbar-breadcrumb">学习空间 <span>/</span> <strong>${escapeHtml(viewTitle())}</strong></span><div class="topbar-right"><span class="today-pill">${icon('spark', 16)} 今日也要加油</span><button class="appearance-trigger" data-action="open-appearance" aria-haspopup="dialog" aria-label="外观设置">${icon('moon', 18)}<span>外观</span></button><button class="topbar-upload" data-action="open-import">${icon('upload', 17)}<span>导入题库</span></button></div></header>
      <main class="page ${isSessionView() ? 'session-main' : ''}">${content}</main>
    </div>
    ${state.sideOpen ? '<div class="side-scrim" data-action="toggle-side"></div>' : ''}
    ${state.importOpen ? importModal() : ''}
  </div>`;
}
function isSessionView() { return ['practice', 'random', 'wrong', 'archive', 'memorize', 'exam'].includes(state.view); }
function renderOverviewButton() {
  return `<button class="light-btn overview-return-btn" type="button" data-action="go-home">${icon('back', 17)} 返回总览</button>`;
}
function renderShuffleSetting(enabled) {
  return `<label class="shuffle-setting"><span class="shuffle-setting-copy"><strong>选项乱序</strong><small>单选、多选随机排列选项，判断题保持原序</small></span><input type="checkbox" name="shuffleOptions" value="on" role="switch" aria-label="选项乱序" ${enabled ? 'checked' : ''}><span class="setting-switch" aria-hidden="true"></span></label>`;
}
function viewTitle() { if (state.view === 'results') return state.examResult?.mode === 'exam' ? '考试结果' : '练习结果'; return ({ home: '学习总览', practice: '顺序练习', 'random-setup': '随机练习', random: '随机练习', memorize: '背题模式', wrong: '错题重练', archive: '错题库', 'exam-setup': '模拟考试', exam: '模拟考试', results: '考试结果' })[state.view] || '学习总览'; }
function suspendedModeLabel() {
  return ({ practice: '顺序练习', random: '随机练习', wrong: '错题重练', archive: '错题库', bookmarks: '收藏练习', memorize: '背题', exam: '模拟考试' })[state.mode] || '练习';
}
function renderSuspendedSession() {
  if (!state.suspendedSession || !state.sessionQuestions.length) return '';
  const answered = state.sessionQuestions.filter(q => state.attempted.includes(String(q.id)) && (state.responses[q.id] || []).length).length;
  const detail = state.mode === 'memorize' ? `已看到 ${state.visited.length} / ${state.sessionQuestions.length} 题` : `本轮已作答 ${answered} / ${state.sessionQuestions.length} 题`;
  return `<section class="resume-card"><span class="resume-icon">${icon(state.mode === 'exam' ? 'exam' : state.mode === 'memorize' ? 'layers' : 'book', 23)}</span><div class="resume-copy"><span class="eyebrow">CONTINUE YOUR SESSION</span><h2>继续本轮${suspendedModeLabel()}</h2><p>停在第 ${state.index + 1} 题 · ${detail}，答题状态已保留</p></div><button class="primary-btn" data-action="resume-session">${state.mode === 'memorize' ? '继续背题' : state.mode === 'exam' ? '继续考试' : '继续答题'} ${icon('arrow', 17)}</button></section>`;
}

function renderHome() {
  const bank = state.bank;
  if (!bank) return `<div class="empty-home"><div class="empty-orbit">${icon('book', 38)}</div><span class="eyebrow">开始你的学习之旅</span><h1>把题库变成进步</h1><p>导入本机 DOCX 或 PDF 试题文档，立即开始练习、背题和模拟考试。</p><button class="primary-btn" data-action="open-import">${icon('upload', 18)} 导入我的题库</button></div>`;
  const s = stats();
  const total = bank.question_count || state.questions.length;
  const single = bank.single_count ?? state.questions.filter(q => q.kind === 'single').length;
  const multiple = bank.multiple_count ?? state.questions.filter(q => q.kind === 'multiple').length;
  const judgment = bank.judgment_count ?? state.questions.filter(q => q.kind === 'judgment').length;
  const percent = total ? Math.min(100, Math.round(s.practiced / total * 100)) : 0;
  const wrongCount = Object.keys(readProgress().wrongMap).length;
  const archive = archiveStats();
  return `<div class="home-page">
    <div class="welcome"><div><div class="eyebrow">YOUR LEARNING DASHBOARD <span class="eyebrow-line"></span></div><h1>好好练习，<em>稳稳进步。</em></h1><p>打开题库，找到今天的节奏。每一题，都让你离目标更近一点。</p></div><div class="welcome-date"><span>${new Date().toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' })}</span><small>${new Date().toLocaleDateString('zh-CN', { weekday: 'long' })}</small></div></div>
    ${renderSuspendedSession()}
    <section class="hero-card"><div class="hero-copy"><div class="hero-kicker"><span class="live-dot"></span> 正在学习的题库</div><h2 data-bank-title="${escapeHtml(bank.id)}">${escapeHtml(bank.title)}</h2><p>${escapeHtml(bank.source_name || '我的专属题库')} · 共 ${total} 道题目</p><button class="hero-button" data-action="start-practice">${state.suspendedSession ? '开始新的顺序练习' : '继续顺序练习'} ${icon('arrow', 18)}</button></div><div class="hero-art" aria-hidden="true"><div class="hero-ring ring-one"></div><div class="hero-ring ring-two"></div><div class="hero-orbit orbit-one"></div><div class="hero-orbit orbit-two"></div><div class="hero-art-card"><span>LEARNING<br>IN PROGRESS</span><strong>${percent}<small>%</small></strong><i></i><i></i><i></i></div></div></section>
    <div class="stat-grid"><div class="stat-card"><span class="stat-icon violet">${icon('book', 21)}</span><div><small>题库总量</small><strong>${total}</strong><span>单选 ${single} · 多选 ${multiple} · 判断 ${judgment}</span></div></div><div class="stat-card"><span class="stat-icon blue">${icon('target', 21)}</span><div><small>已练题目</small><strong>${s.practiced}</strong><span>已完成 ${percent}%</span></div></div><div class="stat-card"><span class="stat-icon mint">${icon('check', 21)}</span><div><small>练习正确率</small><strong>${s.accuracy}<small>%</small></strong><span>${s.practiced ? `答对 ${s.correct} 道题` : '从第一题开始吧'}</span></div></div><div class="stat-card"><span class="stat-icon orange">${icon('trophy', 21)}</span><div><small>模拟考试</small><strong>${s.exams}</strong><span>累计完成场次</span></div></div></div>
    <div class="section-heading"><div><span class="eyebrow">CHOOSE YOUR PATH</span><h2>开始学习</h2></div><span>按自己的节奏，找到合适的练习方式</span></div>
    <div class="mode-grid"><button class="mode-card" data-action="start-practice"><span class="mode-icon practice">${icon('book', 25)}</span><span class="mode-no">01 / PRACTICE</span><strong>顺序练习</strong><span class="mode-desc">按题库原有顺序逐题作答，提交后立即查看答案与解析。</span><span class="mode-link">开始练习 ${icon('arrow', 17)}</span></button><button class="mode-card" data-action="open-random-setup"><span class="mode-icon random">${icon('spark', 25)}</span><span class="mode-no">02 / SHUFFLE</span><strong>随机练习</strong><span class="mode-desc">自选单选、多选、判断题量，随机抽题练习，换个顺序巩固知识。</span><span class="mode-link">随机抽题 ${icon('arrow', 17)}</span></button><button class="mode-card" data-action="start-memorize"><span class="mode-icon memorize">${icon('layers', 25)}</span><span class="mode-no">03 / REVIEW</span><strong>背题模式</strong><span class="mode-desc">题目、答案与解析同时呈现，快速建立知识点记忆。</span><span class="mode-link">开始背题 ${icon('arrow', 17)}</span></button><button class="mode-card" data-action="open-exam-setup"><span class="mode-icon exam">${icon('exam', 25)}</span><span class="mode-no">04 / EXAM</span><strong>模拟考试</strong><span class="mode-desc">自由设置单选、多选、判断题量和分值，完成一次真实测验。</span><span class="mode-link">配置试卷 ${icon('arrow', 17)}</span></button>    <button class="mode-card" data-action="start-archive"><span class="mode-icon practice">${icon('target', 25)}</span><span class="mode-no">05 / MISTAKES</span><strong>错题库</strong><span class="mode-desc">永久收录 ${archive.count} 道错题，练对也保留。已练 ${archive.practiced} 道 · 累计 ${archive.attempts} 次 · 正确率 ${archive.accuracy}%。</span><span class="mode-link">练习错题 ${icon('arrow', 17)}</span></button></div>
    <div class="home-lower"><div class="progress-card"><div class="card-top"><div><span class="eyebrow">KEEP GOING</span><h3>你的学习进度</h3></div><span class="progress-percent">${percent}%</span></div><div class="progress-track"><span style="width:${percent}%"></span></div><div class="progress-bottom"><span>已练 ${s.practiced} / ${total} 题</span><span>再进一步，就离目标更近</span></div></div><div class="quick-card"><span class="eyebrow">QUICK ACCESS</span><h3>针对性复习</h3><button data-action="start-wrong" ${wrongCount ? '' : 'disabled'}><span>${icon('target', 17)} 错题重练</span><strong>${wrongCount} 题 ${icon('chevron', 16)}</strong></button><button data-action="start-bookmarks" ${s.bookmarks ? '' : 'disabled'}><span>${icon('star', 17)} 我的收藏</span><strong>${s.bookmarks} 题 ${icon('chevron', 16)}</strong></button></div></div>
  </div>`;
}

function currentQuestion() { return state.sessionQuestions[state.index]; }
const questionTypes = [
  { kind: 'single', label: '单选题' },
  { kind: 'multiple', label: '多选题' },
  { kind: 'judgment', label: '判断题' },
];
function questionType(question) {
  return questionTypes.find(type => type.kind === question?.kind) || questionTypes[0];
}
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

function renderQuestionCard(q, context = 'practice', position) {
  if (!q) return '';
  const selected = state.responses[q.id] || [];
  const shown = context === 'memorize' || context === 'review' || (context !== 'exam' && !!state.revealed[q.id]);
  const correct = answerOf(q);
  const right = shown && sameAnswers(selected, correct);
  const p = readProgress();
  const bookmarked = p.bookmarks.includes(String(q.id));
  const inArchive = state.mode === 'archive';
  const wrongEntry = inArchive ? null : p.wrongMap[String(q.id)];
  const wrongResult = state.revealed[q.id]?.wrongResult;
  const streak = wrongResult?.streak ?? wrongEntry?.streak ?? 0;
  const wrongBadge = streak > 0 || wrongResult?.cleared ? `<span class="wrong-streak ${wrongResult?.cleared ? 'cleared' : ''}">${wrongResult?.cleared ? '连对 3/3 · 已移出错题重练' : `错题连对 ${streak}/3`}</span>` : '';
  const options = (q.options || []).map(opt => {
    const key = String(opt.key).toUpperCase();
    const chosen = selected.includes(key);
    const isCorrect = correct.includes(key);
    let cls = chosen ? 'selected' : '';
    if (shown) cls = isCorrect ? 'correct' : (chosen ? 'incorrect' : '');
    return `<button class="option ${cls}" data-action="choose-option" data-key="${escapeHtml(key)}" aria-pressed="${chosen}" ${shown || context === 'review' ? 'disabled' : ''}><span class="option-letter">${escapeHtml(key)}</span><span class="option-text">${escapeHtml(opt.text)}</span>${shown && isCorrect ? `<span class="option-mark">${icon('check', 17)}</span>` : ''}${shown && chosen && !isCorrect ? `<span class="option-mark">${icon('close', 16)}</span>` : ''}</button>`;
  }).join('');
  const optionOrderNote = q.originalAnswer && q.explanation && q.explanation !== '暂无' && q.options.some(option => option.sourceKey !== option.key)
    ? `<div class="option-order-note">解析原选项对照：${[...q.options].sort((a, b) => a.sourceKey.localeCompare(b.sourceKey)).map(option => `原 ${escapeHtml(option.sourceKey)} → 本题 ${escapeHtml(option.key)}`).join(' · ')}</div>`
    : '';
  const explanation = shown ? `<div class="answer-panel ${context === 'memorize' ? 'memory-panel' : right ? 'right-panel' : 'wrong-panel'}"><div class="answer-heading"><span class="answer-icon">${icon(context === 'memorize' || right ? 'check' : 'info', 19)}</span><strong>${context === 'memorize' ? '知识解析' : context === 'review' ? '本题解析' : right ? '回答正确，继续保持！' : '再记住这个知识点'}</strong></div><div class="answer-row"><span>正确答案</span><strong>${escapeHtml(answerLabel(q, correct))}</strong></div>${context === 'review' ? `<div class="answer-row"><span>你的答案</span><strong>${selected.length ? escapeHtml(answerLabel(q, selected)) : '未作答'}</strong></div>` : ''}${wrongResult ? `<div class="streak-note">${wrongResult.cleared ? '已经连续答对 3 次，本题已移出错题重练，错题库仍会保留。' : wrongResult.streak ? `已连续答对 ${wrongResult.streak}/3 次，再接再厉。` : '本题已加入错题库并列入错题重练，连续答对 3 次后从错题重练移出。'}</div>` : ''}${inArchive ? `<div class="streak-note">本题在错题库练习 ${asInt(p.wrongArchive[q.id]?.attempts)} 次，答对 ${asInt(p.wrongArchive[q.id]?.correctAttempts)} 次。记录永久保留。</div>` : ''}${optionOrderNote}<div class="analysis-text">${escapeHtml(q.explanation && q.explanation !== '暂无' ? q.explanation : '这道题暂时没有详细解析。')}</div></div>` : '';
  return `<div class="question-card"><div class="question-top"><div class="question-meta"><span class="type-pill ${q.kind === 'multiple' ? 'multi' : ''}">${q.kind === 'judgment' ? '判断题' : q.kind === 'multiple' ? '多选题' : '单选题'}</span>${wrongBadge}</div>${context !== 'review' && state.view !== 'results' ? `<button class="bookmark-btn ${bookmarked ? 'bookmarked' : ''}" data-action="toggle-bookmark" aria-label="${bookmarked ? '取消收藏' : '收藏题目'}">${icon('star', 20)}</button>` : ''}</div><div class="question-title"><span class="question-ordinal">${String(position ?? (isSessionView() ? sessionTypePosition().position : state.index + 1)).padStart(2, '0')}.</span><h2>${escapeHtml(q.stem)}</h2></div><p class="selection-hint">${q.kind === 'judgment' ? '判断正误 · 请选择正确或错误' : q.kind === 'multiple' ? '多项选择 · 请选择所有正确答案' : '单项选择 · 请选择一个正确答案'}</p><div class="option-list">${options}</div>${explanation}</div>`;
}
function questionStatus(q) {
  if (state.mode === 'exam') return (state.responses[q.id] || []).length ? 'answered' : '';
  if (state.revealed[q.id]) return state.revealed[q.id].correct ? 'right' : 'wrong';
  return (state.responses[q.id] || []).length ? 'answered' : '';
}
function renderQuestionNav(progress = sessionTypePosition()) {
  const grouped = { single: [], multiple: [], judgment: [] };
  state.sessionQuestions.forEach((question, index) => {
    grouped[questionType(question).kind].push({ question, index });
  });
  const groups = questionTypes.map(type => {
    const questions = grouped[type.kind];
    if (!questions.length) return '';
    return `<section class="question-type-group" data-question-kind="${type.kind}" aria-labelledby="map-heading-${type.kind}"><h4 id="map-heading-${type.kind}">${type.label}</h4><div class="number-grid">${questions.map(({ question, index }, localIndex) => `<button class="number-btn ${index === state.index ? 'current' : ''} ${questionStatus(question)}" data-action="jump-question" data-index="${index}" aria-label="${type.label}第 ${localIndex + 1} 题" aria-current="${index === state.index ? 'true' : 'false'}">${localIndex + 1}</button>`).join('')}</div></section>`;
  }).join('');
  return `<div class="question-nav-card"><div class="question-nav-head"><div><span class="eyebrow">${progress.label}</span><h3>答题卡</h3></div><strong>${progress.position}<span> / ${progress.total}</span></strong></div>${groups}<div class="nav-legend"><span><i class="legend-current"></i> 当前</span><span><i class="legend-done"></i> ${state.mode === 'exam' ? '已作答' : '已完成'}</span><span><i class="legend-pending"></i> 未作答</span></div></div>`;
}
function renderSession() {
  const q = currentQuestion();
  if (!q) return `<div class="empty-panel"><h2>这里还没有题目</h2><button class="primary-btn" data-action="go-home">返回首页</button></div>`;
  const progress = sessionTypePosition();
  const exam = state.mode === 'exam';
  const memorize = state.mode === 'memorize';
  const revealed = !!state.revealed[q.id];
  return `<div class="session-page">
    <div class="question-column">
      ${memorize ? renderOverviewButton() : ''}
      <div class="session-counter"><span>${progress.label} · 第 ${progress.position} / ${progress.total} 题</span><span class="swipe-hint">${state.index === state.sessionQuestions.length - 1 ? '向左滑动结束答题' : '左右滑动切题'}</span></div>
      ${renderQuestionCard(q, state.mode, progress.position)}
      ${!exam && !memorize ? `<div class="answer-submit-row">${revealed ? '<button class="light-btn retry-btn" data-action="retry-question">再次作答</button>' : `<button class="primary-btn" data-action="submit-answer">提交答案 ${icon('check', 17)}</button>`}</div>` : ''}
      <div class="question-pager">
        <button class="light-btn" data-action="prev-question" ${state.index === 0 ? 'disabled' : ''}>${icon('back', 17)} 上一题</button>
        <button class="primary-btn" data-action="next-question" ${state.index === state.sessionQuestions.length - 1 ? 'disabled' : ''}>下一题 ${icon('arrow', 17)}</button>
      </div>
    </div>
    <section class="session-map">
      <button class="map-toggle" data-action="toggle-question-map" aria-expanded="${state.questionMapOpen}" aria-controls="session-question-map"><span>${icon('grid', 18)} 答题卡</span><span>${state.questionMapOpen ? '收起' : '展开'} ${icon('chevron', 16)}</span></button>
      ${state.questionMapOpen ? `<div id="session-question-map">${renderQuestionNav(progress)}</div>` : ''}
    </section>
    <button class="light-btn finish-session-btn" data-action="finish-session">${icon('check', 18)} 结束答题</button>
  </div>`;
}

// Keep the surrounding page in place when interacting with a question.
function refreshSession(showQuestionStart = false) {
  const scrollTop = window.scrollY || 0;
  const session = document.querySelector('.session-page');
  if (session && isSessionView()) session.outerHTML = renderSession();
  else render();
  if (showQuestionStart) {
    document.querySelector('.session-page .question-column')?.scrollIntoView({ block: 'start', behavior: 'instant' });
  } else {
    scrollTo({ top: scrollTop, behavior: 'instant' });
  }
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
function returnHome() {
  suspendCurrentSession();
  state.view = 'home';
  state.sideOpen = false;
  state.backPressAt = 0;
  render();
  scrollTo({ top: 0, behavior: 'instant' });
}
function openSetup(view) {
  suspendCurrentSession();
  state.view = view;
  state.sideOpen = false;
  state.backPressAt = 0;
  render();
  scrollTo({ top: 0, behavior: 'instant' });
}
function resumeSession() {
  if (!state.suspendedSession || !state.bank || !state.sessionQuestions.length) return;
  if (state.suspendedAt) state.sessionStartedAt += Date.now() - state.suspendedAt;
  state.suspendedSession = false;
  state.suspendedAt = 0;
  state.backPressAt = 0;
  state.view = ({ exam: 'exam', memorize: 'memorize', random: 'random', wrong: 'wrong', archive: 'archive' })[state.mode] || 'practice';
  render();
  refreshSession(true);
}
function closeSideMenu() {
  state.sideOpen = false;
  const sidebar = document.querySelector('.sidebar');
  if (sidebar?.classList && document.querySelector('.side-scrim')) {
    sidebar.classList.remove('sidebar-open');
    document.querySelector('.side-scrim').remove();
  } else {
    const scrollTop = window.scrollY || 0;
    render();
    scrollTo({ top: scrollTop, behavior: 'instant' });
  }
}
function closeImport() {
  if (!state.importOpen || state.importing) return false;
  const scrollTop = window.scrollY || 0;
  state.importOpen = false;
  state.importFile = null;
  render();
  scrollTo({ top: scrollTop, behavior: 'instant' });
  return true;
}

function renderExamSetup() {
  if (!state.bank) return renderHome();
  const single = state.questions.filter(q => q.kind === 'single').length;
  const multiple = state.questions.filter(q => q.kind === 'multiple').length;
  const judgment = state.questions.filter(q => q.kind === 'judgment').length;
  const s = state.examDraft || state.examSettings;
  const initialSingleCount = state.examDraft ? s.singleCount : Math.min(s.singleCount, single);
  const initialMultipleCount = state.examDraft ? s.multipleCount : Math.min(s.multipleCount, multiple);
  const initialJudgmentCount = state.examDraft ? s.judgmentCount : Math.min(s.judgmentCount ?? 5, judgment);
  const judgmentScore = s.judgmentScore ?? 2;
  const total = Number(initialSingleCount) + Number(initialMultipleCount) + Number(initialJudgmentCount);
  const score = initialSingleCount * s.singleScore + initialMultipleCount * s.multipleScore + initialJudgmentCount * judgmentScore;
  return `<div class="setup-page">${renderOverviewButton()}<div class="setup-heading"><span class="eyebrow">BUILD YOUR EXAM</span><h1>配置一场模拟考试<span>。</span></h1><p>按你的备考目标设置题型、数量和分值，系统将从当前题库随机抽题。</p></div><div class="setup-layout"><form id="exam-form" class="setup-form"><div class="setup-form-head"><span class="setup-form-icon">${icon('exam', 23)}</span><div><h2>试卷设置</h2><p data-bank-title="${escapeHtml(state.bank.id)}">${escapeHtml(state.bank.title)}</p></div></div><div class="setup-group"><div class="setup-group-head"><div><span class="group-num">01</span><h3>单选题</h3><span class="available-pill">题库可用 ${single} 道</span></div><p>每题仅有一个正确答案</p></div><div class="field-row"><label>抽取数量 <span>道</span><input name="singleCount" type="number" min="0" max="${single}" step="1" value="${escapeHtml(initialSingleCount)}" required></label><label>每题分数 <span>分</span><input name="singleScore" type="number" min="0" max="1000" step="0.5" value="${escapeHtml(s.singleScore)}" required></label></div></div><div class="setup-group"><div class="setup-group-head"><div><span class="group-num">02</span><h3>多选题</h3><span class="available-pill">题库可用 ${multiple} 道</span></div><p>需选择所有正确选项</p></div><div class="field-row"><label>抽取数量 <span>道</span><input name="multipleCount" type="number" min="0" max="${multiple}" step="1" value="${escapeHtml(initialMultipleCount)}" required></label><label>每题分数 <span>分</span><input name="multipleScore" type="number" min="0" max="1000" step="0.5" value="${escapeHtml(s.multipleScore)}" required></label></div></div><div class="setup-group"><div class="setup-group-head"><div><span class="group-num">03</span><h3>判断题</h3><span class="available-pill">题库可用 ${judgment} 道</span></div><p>判断题目描述是否正确</p></div><div class="field-row"><label>抽取数量 <span>道</span><input name="judgmentCount" type="number" min="0" max="${judgment}" step="1" value="${escapeHtml(initialJudgmentCount)}" required></label><label>每题分数 <span>分</span><input name="judgmentScore" type="number" min="0" max="1000" step="0.5" value="${escapeHtml(judgmentScore)}" required></label></div></div>${renderShuffleSetting(s.shuffleOptions)}<div class="setup-note">${icon('info', 18)} 多选题需完全选对才得分；未答题记 0 分。</div><button class="primary-btn setup-start" data-action="start-exam" type="button">开始模拟考试 ${icon('arrow', 18)}</button></form><aside class="paper-preview"><div class="paper-preview-top"><span class="eyebrow">PAPER PREVIEW</span><div class="paper-graphic"><span></span><span></span><span></span></div><h2>你的专属试卷</h2><p>准备好检验学习成果了吗？</p></div><div class="paper-summary"><div><span>预计题量</span><strong id="preview-count">${total}<small> 道</small></strong></div><div><span>试卷总分</span><strong id="preview-score">${score}<small> 分</small></strong></div><div><span>试卷构成</span><strong class="composition" id="preview-composition">单选 ${initialSingleCount} · 多选 ${initialMultipleCount} · 判断 ${initialJudgmentCount}</strong></div></div><div class="paper-foot">${icon('spark', 18)} 沉着作答，你已经准备好了</div></aside></div></div>`;
}

function renderRandomSetup() {
  if (!state.bank) return renderHome();
  const availableSingle = state.questions.filter(q => q.kind === 'single').length;
  const availableMultiple = state.questions.filter(q => q.kind === 'multiple').length;
  const availableJudgment = state.questions.filter(q => q.kind === 'judgment').length;
  const settings = state.randomDraft || state.randomSettings;
  const single = state.randomDraft ? settings.singleCount : Math.min(settings.singleCount, availableSingle);
  const multiple = state.randomDraft ? settings.multipleCount : Math.min(settings.multipleCount, availableMultiple);
  const judgment = state.randomDraft ? settings.judgmentCount : Math.min(settings.judgmentCount ?? 5, availableJudgment);
  return `<div class="setup-page">${renderOverviewButton()}
    <div class="setup-heading"><span class="eyebrow">SHUFFLE & PRACTICE</span><h1>换个顺序，继续练习<span>。</span></h1><p>设定单选、多选和判断题的数量，随机抽题，按单选、多选、判断的顺序练习；每题提交后立即查看解析。</p></div>
    <div class="setup-layout"><form id="random-form" class="setup-form">
      <div class="setup-form-head"><span class="setup-form-icon">${icon('spark', 23)}</span><div><h2>随机练习设置</h2><p data-bank-title="${escapeHtml(state.bank.id)}">${escapeHtml(state.bank.title)}</p></div></div>
      <div class="setup-group"><div class="setup-group-head"><div><span class="group-num">01</span><h3>单选题</h3><span class="available-pill">题库可用 ${availableSingle} 道</span></div></div><div class="field-row single-field"><label>抽取数量 <span>道</span><input name="singleCount" type="number" min="0" max="${availableSingle}" step="1" value="${escapeHtml(single)}" required></label></div></div>
      <div class="setup-group"><div class="setup-group-head"><div><span class="group-num">02</span><h3>多选题</h3><span class="available-pill">题库可用 ${availableMultiple} 道</span></div></div><div class="field-row single-field"><label>抽取数量 <span>道</span><input name="multipleCount" type="number" min="0" max="${availableMultiple}" step="1" value="${escapeHtml(multiple)}" required></label></div></div>
      <div class="setup-group"><div class="setup-group-head"><div><span class="group-num">03</span><h3>判断题</h3><span class="available-pill">题库可用 ${availableJudgment} 道</span></div></div><div class="field-row single-field"><label>抽取数量 <span>道</span><input name="judgmentCount" type="number" min="0" max="${availableJudgment}" step="1" value="${escapeHtml(judgment)}" required></label></div></div>
      ${renderShuffleSetting(settings.shuffleOptions)}
      <div class="setup-note">${icon('info', 18)} 题目从当前题库随机抽取，答错会自动加入错题库。</div>
      <button class="primary-btn setup-start" data-action="start-random" type="button">开始随机练习 ${icon('arrow', 18)}</button>
    </form><aside class="paper-preview random-preview"><div class="paper-preview-top"><span class="eyebrow">RANDOM PRACTICE</span><div class="paper-graphic"><span></span><span></span><span></span></div><h2>让知识换个方式出现</h2><p>随机抽题，巩固每一个知识点</p></div><div class="paper-summary"><div><span>预计题量</span><strong id="random-preview-count">${Number(single) + Number(multiple) + Number(judgment)}<small> 道</small></strong></div><div><span>练习构成</span><strong class="composition" id="random-preview-composition">单选 ${single} · 多选 ${multiple} · 判断 ${judgment}</strong></div></div><div class="paper-foot">${icon('spark', 18)} 答完即看解析，轻松查漏补缺</div></aside></div></div>`;
}

function renderResults() {
  const r = state.examResult;
  if (!r) return renderHome();
  const exam = r.mode === 'exam';
  const memorize = r.mode === 'memorize';
  const q = r.questions[state.reviewIndex];
  const selected = r.responses[q.id] || [];
  state.responses = r.responses;
  state.index = state.reviewIndex;
  const right = selected.length > 0 && sameAnswers(selected, answerOf(q));
  state.revealed[q.id] = { correct: right, wrongResult: r.wrongResults?.[q.id] || null };
  const percent = r.total ? Math.round(r.score / r.total * 100) : 0;
  const retryAction = ({ exam: 'open-exam-setup', random: 'open-random-setup', memorize: 'start-memorize', wrong: 'start-wrong', archive: 'start-archive', bookmarks: 'start-bookmarks' })[r.mode] || 'start-practice';
  const status = memorize ? (r.visited.includes(String(q.id)) ? '已背题' : '未背题') : (selected.length ? right ? '回答正确' : '回答错误' : '未作答');
  return `<div class="results-page">
    ${renderOverviewButton()}
    <div class="result-hero"><div class="result-hero-copy">
      <span class="result-hero-eyebrow">${exam ? 'EXAM COMPLETED' : 'PRACTICE COMPLETED'}</span>
      <h1>${exam ? '考试已结束' : memorize ? '本轮背题已结束' : '本轮练习已结束'}</h1>
      <p>${exam ? '按试卷设置计分，可在下方查看每题答案与解析。' : memorize ? '背题模式只记录浏览情况，不计算得分或错题次数。' : '每题 1 分，未答题记 0 分。已选择但未提交的答案已一并判题。'}</p>
      <div class="result-actions"><button class="result-main-btn" data-action="${retryAction}">${exam ? '再考一次' : '继续练习'} ${icon('arrow', 18)}</button><button class="result-link" data-action="go-home">返回首页</button></div>
    </div><div class="score-orb"><div><span>${memorize ? '本轮已背' : '本轮得分'}</span><strong>${memorize ? r.visited.length : r.score}<small> / ${r.total}</small></strong><span>${memorize ? '题目' : `${percent}% 得分率`}</span></div></div></div>
    <div class="result-metrics">
      ${memorize ? `<div><span>已背题目</span><strong>${r.visited.length}<small> 题</small></strong></div><div><span>未背题目</span><strong>${r.total - r.visited.length}<small> 题</small></strong></div><div><span>本轮题量</span><strong>${r.total}<small> 题</small></strong></div>` : `<div><span>答对题目</span><strong class="green-text">${r.correct}<small> 题</small></strong></div><div><span>答错题目</span><strong class="red-text">${r.wrong}<small> 题</small></strong></div><div><span>未作答</span><strong>${r.unanswered}<small> 题</small></strong></div>`}
      <div><span>总用时</span><strong>${Math.floor(r.duration / 60)}<small> 分 ${r.duration % 60} 秒</small></strong></div>
    </div>
    <div class="review-heading"><div><span class="eyebrow">ANSWER REVIEW</span><h2>逐题回顾</h2></div><span>点击题号查看作答与解析</span></div>
    <div class="review-numbers">${r.questions.map((item, i) => `<button class="review-number ${i === state.reviewIndex ? 'active' : ''} ${memorize ? r.visited.includes(String(item.id)) ? 'right' : 'empty' : (r.responses[item.id] || []).length ? sameAnswers(r.responses[item.id], answerOf(item)) ? 'right' : 'wrong' : 'empty'}" data-action="review-question" data-index="${i}" aria-label="查看第 ${i + 1} 题">${i + 1}</button>`).join('')}</div>
    <div class="review-status ${memorize || right ? 'review-right' : 'review-wrong'}">${icon(memorize || right ? 'check' : 'close', 18)} 第 ${state.reviewIndex + 1} 题 · ${status}</div>
    ${renderQuestionCard(q, memorize ? 'memorize' : 'review')}
    <div class="review-bottom"><button class="light-btn" data-action="prev-review" ${state.reviewIndex === 0 ? 'disabled' : ''}>${icon('back', 17)} 上一题</button><button class="primary-btn" data-action="next-review" ${state.reviewIndex === r.questions.length - 1 ? 'disabled' : ''}>下一题 ${icon('arrow', 17)}</button></div>
  </div>`;
}

function importModal() {
  return `<div class="modal-backdrop" data-action="close-import"><div class="import-modal" role="dialog" aria-modal="true" aria-labelledby="import-title"><button class="modal-close" data-action="close-import" aria-label="关闭">${icon('close', 20)}</button><span class="modal-icon">${icon('upload', 26)}</span><span class="eyebrow">CREATE A QUESTION BANK</span><h2 id="import-title">导入你的题库</h2><p>选择本机的试题文档，拾题会自动整理题目、答案和解析。题库与学习进度保存在本机。</p><div class="upload-zone" id="upload-zone" tabindex="0" role="button" aria-label="选择本机 DOCX 或 PDF 文件"><span class="upload-zone-icon">${icon('file', 27)}</span><strong>${state.importFile ? escapeHtml(state.importFile.name) : '拖放本机文件到这里，或点击选择'}</strong><small>${state.importFile ? `${(state.importFile.size / 1024 / 1024).toFixed(2)} MB · 准备导入` : '支持 .docx、.pdf 文件 · 不超过 20 MB'}</small><input id="file-input" type="file" accept=".docx,.pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/pdf" hidden ${state.importing ? 'disabled' : ''}></div><div class="upload-help">${icon('info', 16)} 文档中的题号、选项、标准答案和解析越规范，识别效果越好。</div><button class="primary-btn import-submit" data-action="import-submit" ${state.importing ? 'disabled' : ''}>${state.importing ? '正在解析，请稍候…' : '导入并创建题库'} ${!state.importing ? icon('arrow', 18) : ''}</button></div></div>`;
}
function render() {
  let content;
  if (state.loading) content = '<div class="loading-page"><div class="loading-spinner"></div><h2>正在整理你的学习空间</h2><p>好题目，很快就绪</p></div>';
  else if (state.view === 'home') content = renderHome();
  else if (state.view === 'exam-setup') content = renderExamSetup();
  else if (state.view === 'random-setup') content = renderRandomSetup();
  else if (state.view === 'results') content = renderResults();
  else content = renderSession();
  app.innerHTML = shell(content);
}

function startSession(mode) {
  if (!state.bank) { toast('请先导入题库。', 'error'); return; }
  const progress = readProgress();
  let questions = state.questions;
  if (mode === 'wrong') questions = questions.filter(q => progress.wrongMap[String(q.id)]);
  if (mode === 'archive') questions = questions.filter(q => progress.wrongArchive[String(q.id)]);
  if (mode === 'bookmarks') questions = questions.filter(q => progress.bookmarks.includes(String(q.id)));
  if (!questions.length) { toast(['wrong', 'archive'].includes(mode) ? '目前没有错题，继续保持！' : '目前没有收藏的题目。'); return; }
  state.mode = mode; state.view = mode === 'memorize' ? 'memorize' : mode === 'wrong' ? 'wrong' : mode === 'archive' ? 'archive' : 'practice';
  state.sessionQuestions = questions; state.index = mode === 'practice' ? Math.min(progress.lastIndex, questions.length - 1) : 0;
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
  render();
  refreshSession(true);
}
function updateSelection(key) {
  const q = currentQuestion();
  if (!q || state.mode === 'memorize' || state.revealed[q.id]) return;
  const selected = state.responses[q.id] || [];
  state.responses[q.id] = q.kind === 'multiple' ? (selected.includes(key) ? selected.filter(x => x !== key) : [...selected, key]) : [key];
  if (!state.attempted.includes(String(q.id))) state.attempted.push(String(q.id));
  // Keep option nodes mounted while selecting. Replacing the entire session
  // here repaints untouched options and loses the clicked button's focus.
  const buttons = document.querySelectorAll('.session-page .option[data-key]');
  if (!buttons.length) { refreshSession(); return; }
  const current = state.responses[q.id];
  buttons.forEach(button => {
    const chosen = current.includes(button.dataset.key);
    if (button.classList.contains('selected') !== chosen) button.classList.toggle('selected', chosen);
    if (button.getAttribute('aria-pressed') !== String(chosen)) button.setAttribute('aria-pressed', String(chosen));
  });
  const number = document.querySelector('.session-page .number-btn.current');
  if (number) {
    const status = questionStatus(q);
    ['answered', 'right', 'wrong'].forEach(name => number.classList.toggle(name, status === name));
  }
}
function submitAnswer() {
  const q = currentQuestion();
  if (!q || state.revealed[q.id] || !isSessionView()) return;
  const selected = state.responses[q.id] || [];
  if (!selected.length) { toast('请先选择答案。', 'error'); return; }
  if (!state.attempted.includes(String(q.id))) state.attempted.push(String(q.id));
  const correct = sameAnswers(selected, answerOf(q));
  const p = readProgress();
  const wrongResult = recordStudyAnswer(p, q, selected, correct);
  state.revealed[q.id] = { correct, wrongResult };
  if (state.mode === 'practice') p.lastIndex = state.index;
  saveProgress(p);
  refreshSession();
}
function retryQuestion() {
  const q = currentQuestion(); if (!q || state.mode === 'exam' || state.mode === 'memorize') return;
  delete state.responses[q.id];
  delete state.revealed[q.id];
  refreshSession();
}
function moveQuestion(delta) {
  const next = state.index + delta;
  if (next < 0 || next >= state.sessionQuestions.length) return;
  jumpQuestion(next);
}
function jumpQuestion(index) {
  if (!isSessionView() || index < 0 || index >= state.sessionQuestions.length) return;
  state.index = index;
  const id = String(currentQuestion().id);
  if (!state.visited.includes(id)) state.visited.push(id);
  if (state.mode === 'practice') { const p = readProgress(); p.lastIndex = index; saveProgress(p); }
  refreshSession(true);
}
function validateExamForm() {
  const form = document.getElementById('exam-form');
  if (!form || !form.reportValidity()) return null;
  const fd = new FormData(form);
  const s = Object.fromEntries(['singleCount', 'singleScore', 'multipleCount', 'multipleScore', 'judgmentCount', 'judgmentScore'].map(k => [k, Number(fd.get(k))]));
  s.shuffleOptions = fd.get('shuffleOptions') === 'on';
  const singleAvailable = state.questions.filter(q => q.kind === 'single').length;
  const multipleAvailable = state.questions.filter(q => q.kind === 'multiple').length;
  const judgmentAvailable = state.questions.filter(q => q.kind === 'judgment').length;
  if (!Number.isInteger(s.singleCount) || !Number.isInteger(s.multipleCount) || s.singleCount < 0 || s.multipleCount < 0 || s.singleCount > singleAvailable || s.multipleCount > multipleAvailable || !Number.isInteger(s.judgmentCount) || s.judgmentCount < 0 || s.judgmentCount > judgmentAvailable) { toast('题量超出题库范围，请调整后再试。', 'error'); return null; }
  if (s.singleCount + s.multipleCount + s.judgmentCount === 0) { toast('至少选择一道题。', 'error'); return null; }
  if (![s.singleScore, s.multipleScore, s.judgmentScore].every(n => Number.isFinite(n) && n >= 0 && n <= 1000 && Number.isInteger(n * 2))) { toast('每题分值须为 0～1000，且为 0.5 的倍数。', 'error'); return null; }
  return s;
}
function startExam() {
  const s = validateExamForm(); if (!s) return;
  state.examSettings = s;
  state.examDraft = null;
  const singles = randShuffle(state.questions.filter(q => q.kind === 'single')).slice(0, s.singleCount);
  const multiples = randShuffle(state.questions.filter(q => q.kind === 'multiple')).slice(0, s.multipleCount);
  const judgments = randShuffle(state.questions.filter(q => q.kind === 'judgment')).slice(0, s.judgmentCount);
  state.sessionQuestions = prepareSessionQuestions([...singles, ...multiples, ...judgments], s.shuffleOptions);
  state.mode = 'exam'; state.view = 'exam';
  state.index = 0; state.responses = {}; state.revealed = {};
  resetSessionState();
  render();
  refreshSession(true);
}
function startRandom() {
  const form = document.getElementById('random-form');
  if (!form || !form.reportValidity()) return;
  const values = new FormData(form);
  const singleCount = Number(values.get('singleCount'));
  const multipleCount = Number(values.get('multipleCount'));
  const judgmentCount = Number(values.get('judgmentCount'));
  const shuffleOptions = values.get('shuffleOptions') === 'on';
  const singlePool = state.questions.filter(q => q.kind === 'single');
  const multiplePool = state.questions.filter(q => q.kind === 'multiple');
  const judgmentPool = state.questions.filter(q => q.kind === 'judgment');
  if (!Number.isInteger(singleCount) || !Number.isInteger(multipleCount) || singleCount < 0 || multipleCount < 0 || singleCount > singlePool.length || multipleCount > multiplePool.length || !Number.isInteger(judgmentCount) || judgmentCount < 0 || judgmentCount > judgmentPool.length) {
    toast('题量超出题库范围，请调整后再试。', 'error'); return;
  }
  if (singleCount + multipleCount + judgmentCount === 0) { toast('至少选择一道题。', 'error'); return; }
  state.randomSettings = { singleCount, multipleCount, judgmentCount, shuffleOptions };
  state.randomDraft = null;
  state.sessionQuestions = prepareSessionQuestions([
    ...randShuffle(singlePool).slice(0, singleCount),
    ...randShuffle(multiplePool).slice(0, multipleCount),
    ...randShuffle(judgmentPool).slice(0, judgmentCount),
  ], shuffleOptions);
  state.mode = 'random'; state.view = 'random'; state.index = 0;
  state.responses = {}; state.revealed = {};
  resetSessionState();
  render();
  refreshSession(true);
}
let dialogFocus = null;
let dialogScroll = 0;
const appearanceOptions = [
  { value: 'system', title: '跟随系统', description: '随手机设置自动切换', glyph: 'system' },
  { value: 'light', title: '日间模式', description: '明亮清爽，适合白天阅读', glyph: 'sun' },
  { value: 'dark', title: '夜间模式', description: '柔和深色，适合夜间练习', glyph: 'moon' },
];
function confirmationContent({ glyph, message, description = '', confirmLabel, cancelLabel, danger = false }) {
  return `<div class="ui-dialog-icon ${danger ? 'danger-icon' : ''}" aria-hidden="true">${icon(glyph, 28)}</div><p class="ui-dialog-title" id="app-dialog-title">${escapeHtml(message)}</p>${description ? `<p class="ui-dialog-description" id="app-dialog-description">${description}</p>` : ''}<div class="ui-dialog-actions"><button class="light-btn" data-action="cancel-dialog">${cancelLabel}</button><button class="primary-btn ${danger ? 'danger-btn' : ''}" data-action="confirm-dialog">${confirmLabel}</button></div>`;
}
function renderAppDialog() {
  const dialog = state.dialog;
  if (!dialog) return;
  let content;
  if (dialog.type === 'appearance') {
    const preference = window.ShitiTheme.getPreference();
    content = `<header class="ui-dialog-heading"><div class="ui-dialog-icon" aria-hidden="true">${icon('moon', 28)}</div><h2 class="ui-dialog-title" id="app-dialog-title">外观设置</h2><p class="ui-dialog-description" id="app-dialog-description">选择适合你的阅读方式</p></header><div class="appearance-options" role="group" aria-label="外观模式">${appearanceOptions.map(option => `<button class="appearance-option" data-action="set-appearance" data-theme="${option.value}" aria-pressed="${preference === option.value}"><span class="appearance-option-icon" aria-hidden="true">${icon(option.glyph, 22)}</span><span class="appearance-option-copy"><strong>${option.title}</strong><small>${option.description}</small></span><span class="appearance-option-check" aria-hidden="true">${preference === option.value ? icon('check', 16) : ''}</span></button>`).join('')}</div><div class="ui-dialog-actions single-action"><button class="primary-btn" data-action="cancel-dialog">完成</button></div>`;
  } else if (dialog.type === 'import-guide') {
    content = `<div class="ui-dialog-icon">${icon('file', 28)}</div><h2 class="ui-dialog-title" id="app-dialog-title">导入前，请检查文件内容</h2><p class="ui-dialog-description" id="app-dialog-description">规范的题目、选项和答案，才能被准确识别。</p><p class="import-copy-hint">下方格式要求和示例可长按选择、复制，粘贴到其他 AI 软件，让其按要求整理题库文件。</p><div class="import-copy-content"><ul class="import-requirements"><li><strong>文件大小：</strong>文件不超过 20 MB；大型文档请拆分导入。</li><li><strong>DOCX：</strong>使用可编辑的文字，不支持旧版 .doc 或只有试题图片的文档。</li><li><strong>PDF：</strong>需含可选中的文字。扫描件、图片 PDF 请先转换为含文字的文件；本应用不识别图片中的文字。</li><li><strong>题目格式：</strong>题号用“1.”或“1、”，选项用“A.”“B.”分行排列；每题都需有“答案：”，可附“解析：”。多选答案写成“ACD”。</li><li><strong>判断题：</strong>使用“判断题”章节或“【判断题】”标记，答案写“正确 / 错误”“对 / 错”或“√ / ×”；可省略正确、错误选项。</li><li><strong>排版建议：</strong>单栏、逐题连续排列，避免复杂表格、多栏混排和题目间插图。缺少答案或格式不完整的题会跳过，导入后请核对题量与答案。</li></ul><p class="import-example-heading">排版示例 <span>可在框内上下滑动查看</span></p><div class="import-format-example" tabindex="0" role="region" aria-label="单选、多选、判断题排版示例"><p>1. 【单选题】1 + 1 等于几？<br>A. 1<br>B. 2<br>答案：B<br>解析：1 + 1 = 2。</p><p>2. 【多选题】以下哪些数是偶数？<br>A. 2<br>B. 3<br>C. 4<br>答案：AC<br>解析：2 和 4 是偶数。</p><p>3. 【判断题】2 + 2 = 4。<br>答案：正确<br>解析：两个 2 相加等于 4。</p></div></div><div class="ui-dialog-actions"><button class="light-btn" data-action="cancel-dialog">取消</button><button class="primary-btn" data-action="confirm-dialog">我已了解</button></div>`;
  } else if (dialog.type === 'rename-bank') {
    content = `<div class="ui-dialog-icon" aria-hidden="true">${icon('edit', 28)}</div><h2 class="ui-dialog-title" id="app-dialog-title">重命名题库</h2><p class="ui-dialog-description" id="app-dialog-description">为题库设置一个好记的名称</p><form id="rename-bank-form" novalidate><label class="dialog-field"><span>题库名称</span><input id="bank-name-input" name="title" maxlength="100" required autocomplete="off" value="${escapeHtml(dialog.bankTitle)}" aria-describedby="bank-name-error"></label><p class="dialog-field-error" id="bank-name-error" role="alert"></p><div class="ui-dialog-actions"><button class="light-btn" type="button" data-action="cancel-dialog">取消</button><button class="primary-btn" type="submit">保存名称</button></div></form>`;
  } else if (dialog.type === 'delete-bank') {
    content = confirmationContent({ glyph: 'trash', message: '删除这个题库？', description: `<span class="dialog-bank-name">「${escapeHtml(dialog.bankTitle)}」</span>题目与学习记录将一起删除，删除后无法恢复。`, confirmLabel: '删除题库', cancelLabel: '取消', danger: true });
  } else {
    content = confirmationContent({ glyph: 'exam', message: dialog.unanswered ? `还有 ${dialog.unanswered} 题未作答` : '是否结束答题？', confirmLabel: '结束答题', cancelLabel: '继续答题' });
  }
  dialogRoot.innerHTML = `<div class="ui-backdrop"><section class="ui-dialog ${dialog.type === 'appearance' ? 'appearance-dialog' : ''}" role="dialog" aria-modal="true" aria-labelledby="app-dialog-title" ${dialog.type !== 'finish' ? 'aria-describedby="app-dialog-description"' : ''}>${content}</section></div>`;
}
function openAppDialog(dialog) {
  if (state.dialog || state.deletingBankId) return;
  state.dialog = dialog;
  state.backPressAt = 0;
  cancelBankLongPress();
  swipeStart = null;
  dialogFocus = document.activeElement;
  dialogScroll = window.scrollY || 0;
  renderAppDialog();
  document.documentElement.classList.add('ui-dialog-open');
  const firstFocus = dialog.type === 'appearance' ? '[aria-pressed="true"]' : dialog.type === 'rename-bank' ? '#bank-name-input' : '[data-action="cancel-dialog"]';
  dialogRoot.querySelector(firstFocus).focus({ preventScroll: true });
  app.inert = true;
  app.setAttribute('aria-hidden', 'true');
}
function closeAppDialog() {
  if (!state.dialog) return;
  state.dialog = null;
  state.backPressAt = 0;
  dialogRoot.innerHTML = '';
  document.documentElement.classList.remove('ui-dialog-open');
  app.inert = false;
  app.removeAttribute('aria-hidden');
  if (dialogFocus?.isConnected) dialogFocus.focus({ preventScroll: true });
  scrollTo({ top: dialogScroll, behavior: 'instant' });
  dialogFocus = null;
}
window.ShitiDialogs = {
  dismiss() {
    if (!state.dialog) return false;
    closeAppDialog();
    return true;
  },
};
window.ShitiNavigation = {
  back() {
    if (state.dialog) { closeAppDialog(); return true; }
    if (state.importOpen) {
      state.backPressAt = 0;
      if (!state.importing) closeImport();
      return true;
    }
    if (state.sideOpen) { state.backPressAt = 0; closeSideMenu(); return true; }
    if (state.loading || state.deletingBankId) { state.backPressAt = 0; return true; }
    if (state.view !== 'home') { returnHome(); return true; }
    const now = Date.now();
    if (state.backPressAt && now - state.backPressAt <= 2000) {
      state.backPressAt = 0;
      return false;
    }
    state.backPressAt = now;
    toast('再按一次返回键退出拾题');
    return true;
  },
};
function finishSession(confirmed = false, forceConfirmation = false) {
  if (!isSessionView() || !state.sessionQuestions.length) return;
  const exam = state.mode === 'exam';
  const memorize = state.mode === 'memorize';
  // History stays visible during sequential practice, but only attempts made
  // in this session belong to its result.
  const responses = Object.fromEntries(Object.entries(state.responses).filter(([id]) => state.attempted.includes(id)));
  const unanswered = state.sessionQuestions.filter(q => !(responses[q.id] || []).length).length;
  if (!confirmed && (forceConfirmation || (!memorize && unanswered))) {
    openAppDialog({ type: 'finish', unanswered: memorize ? 0 : unanswered });
    return;
  }
  closeAppDialog();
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
  if (!memorize) saveProgress(p);
  state.suspendedSession = false;
  state.suspendedAt = 0;
  state.backPressAt = 0;
  state.examResult = result; state.reviewIndex = 0; state.view = 'results';
  render(); scrollTo({ top: 0, behavior: 'instant' });
}

function updatePreview() {
  const form = document.getElementById('exam-form'); if (!form) return;
  const fd = new FormData(form);
  state.examDraft = {};
  for (const key of ['singleCount', 'multipleCount', 'judgmentCount', 'singleScore', 'multipleScore', 'judgmentScore']) state.examDraft[key] = fd.get(key) === '' ? '' : Number(fd.get(key)) || 0;
  state.examDraft.shuffleOptions = fd.get('shuffleOptions') === 'on';
  const sc = Number(fd.get('singleCount')) || 0, ss = Number(fd.get('singleScore')) || 0;
  const mc = Number(fd.get('multipleCount')) || 0, ms = Number(fd.get('multipleScore')) || 0;
  const jc = Number(fd.get('judgmentCount')) || 0, js = Number(fd.get('judgmentScore')) || 0;
  document.getElementById('preview-count').innerHTML = `${sc + mc + jc}<small> 道</small>`;
  document.getElementById('preview-score').innerHTML = `${sc * ss + mc * ms + jc * js}<small> 分</small>`;
  document.getElementById('preview-composition').textContent = `单选 ${sc} · 多选 ${mc} · 判断 ${jc}`;
}
function updateRandomPreview() {
  const form = document.getElementById('random-form'); if (!form) return;
  const values = new FormData(form);
  state.randomDraft = {};
  for (const key of ['singleCount', 'multipleCount', 'judgmentCount']) state.randomDraft[key] = values.get(key) === '' ? '' : Number(values.get(key)) || 0;
  state.randomDraft.shuffleOptions = values.get('shuffleOptions') === 'on';
  const singleCount = Number(values.get('singleCount')) || 0;
  const multipleCount = Number(values.get('multipleCount')) || 0;
  const judgmentCount = Number(values.get('judgmentCount')) || 0;
  document.getElementById('random-preview-count').innerHTML = `${singleCount + multipleCount + judgmentCount}<small> 道</small>`;
  document.getElementById('random-preview-composition').textContent = `单选 ${singleCount} · 多选 ${multipleCount} · 判断 ${judgmentCount}`;
}
function toggleBookmark() {
  const q = currentQuestion(); if (!q) return;
  const p = readProgress(), id = String(q.id);
  p.bookmarks = p.bookmarks.includes(id) ? p.bookmarks.filter(x => x !== id) : [...p.bookmarks, id];
  saveProgress(p); refreshSession(); toast(p.bookmarks.includes(id) ? '已加入收藏' : '已取消收藏');
}
async function selectBank(id) {
  state.backPressAt = 0;
  try { state.loading = true; render(); await loadBank(id); }
  catch (err) { toast(err.message, 'error'); }
  finally { state.loading = false; render(); }
}
function deleteCurrentBank() {
  if (!state.bank || state.deletingBankId) return;
  openAppDialog({ type: 'delete-bank', bankId: state.bank.id, bankTitle: state.bank.title });
}
function openRenameBank(bankId, trigger) {
  if (state.dialog || state.deletingBankId || state.loading || state.importOpen) return;
  const bank = state.banks.find(item => String(item.id) === String(bankId));
  if (!bank) return;
  trigger?.focus({ preventScroll: true });
  openAppDialog({ type: 'rename-bank', bankId: bank.id, bankTitle: bank.title, saving: false });
}
async function saveBankName() {
  const dialog = state.dialog;
  if (dialog?.type !== 'rename-bank' || dialog.saving) return;
  const input = document.getElementById('bank-name-input');
  const error = document.getElementById('bank-name-error');
  const title = input.value.trim();
  const invalid = !title ? '请输入题库名称。' : title.length > 100 ? '题库名称最多 100 个字符。' : '';
  if (invalid) {
    error.textContent = invalid;
    input.setAttribute('aria-invalid', 'true');
    input.focus({ preventScroll: true });
    return;
  }
  error.textContent = '';
  input.removeAttribute('aria-invalid');
  dialog.saving = true;
  const controls = dialogRoot.querySelectorAll('button, input');
  controls.forEach(control => { control.disabled = true; });
  try {
    const renamed = await window.StudyStorage.renameBank(dialog.bankId, title);
    state.banks = state.banks.map(bank => String(bank.id) === String(dialog.bankId) ? { ...bank, title: renamed.title } : bank);
    if (String(state.bank?.id) === String(dialog.bankId)) state.bank = { ...state.bank, title: renamed.title };
    // Patch labels only: renaming must not replace an active question or form.
    document.querySelectorAll('[data-bank-title]').forEach(label => {
      if (String(label.dataset.bankTitle) === String(dialog.bankId)) label.textContent = renamed.title;
    });
    document.querySelectorAll('[data-action="select-bank"]').forEach(button => {
      if (String(button.dataset.id) === String(dialog.bankId)) button.setAttribute('aria-label', `${renamed.title}，长按重命名`);
    });
    if (state.dialog === dialog) closeAppDialog();
    toast('题库名称已更新。');
  } catch (err) {
    if (state.dialog === dialog) error.textContent = err.message;
    else toast(err.message, 'error');
  } finally {
    dialog.saving = false;
    controls.forEach(control => { control.disabled = false; });
  }
}
async function deleteBank(bankId) {
  if (state.deletingBankId) return;
  state.deletingBankId = bankId;
  bankLoadSequence++;
  try {
    await progressWrite.catch(() => {});
    await window.StudyStorage.deleteBank(bankId);
    pendingProgress.delete(bankId);
    state.banks = await window.StudyStorage.listBanks();
    if (String(state.bank?.id) === String(bankId)) {
      state.bank = null; state.questions = []; state.progress = normalizeProgress(null);
      state.sessionQuestions = []; state.responses = {}; state.revealed = {}; state.examResult = null;
      state.suspendedSession = false; state.suspendedAt = 0; state.backPressAt = 0;
      state.view = 'home'; state.sideOpen = false;
      if (state.banks.length) await loadBank(state.banks[0].id);
    }
    render(); toast('题库已删除。');
  } catch (err) { toast(err.message, 'error'); }
  finally { state.deletingBankId = null; }
}
async function doImport() {
  if (!state.importFile) { toast('请先选择 DOCX 或 PDF 文件。', 'error'); return; }
  if (state.importing) return;
  const file = state.importFile;
  state.importing = true; render();
  try {
    const parsed = await window.QuestionImporter.parseDocument(file);
    if (!parsed.questions?.length) throw new Error('没有识别到题目，请检查文档格式。');
    const bank = await window.StudyStorage.saveBank({ title: parsed.title || file.name.replace(/\.(docx|pdf)$/i, ''), source_name: file.name, questions: parsed.questions });
    state.banks = await window.StudyStorage.listBanks();
    state.importOpen = false; state.importFile = null;
    await loadBank(bank.id);
    toast(`成功导入 ${bank.question_count} 道题目。`);
    if (parsed.warnings?.length) toast(parsed.warnings[0]);
  } catch (err) { toast(err.message, 'error'); }
  finally { state.importing = false; render(); }
}
function setImportFile(file) {
  if (!file || state.importing) return;
  if (!/\.(docx|pdf)$/i.test(file.name)) { toast('请选择 DOCX 或 PDF 文件。', 'error'); return; }
  state.importFile = file; render();
}

// Only the import instructions permit text export. Form fields stay editable,
// and normal study pages keep their selection/copy restrictions.
function isEditableTextTarget(target) {
  return !!target?.closest?.('input, textarea, [contenteditable="true"]');
}
function importCopyRegion(target) {
  const element = target?.nodeType === 3 ? target.parentElement : target;
  return state.dialog?.type === 'import-guide' ? element?.closest?.('.import-copy-content') : null;
}
function canCopyImportSelection() {
  const selection = window.getSelection?.();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return false;
  // Copy events may target the focused button or document on Android WebView.
  // Check the selected content itself, including every range, not that target.
  for (let i = 0; i < selection.rangeCount; i++) {
    if (!importCopyRegion(selection.getRangeAt(i).commonAncestorContainer)) return false;
  }
  return true;
}
document.addEventListener('selectstart', event => {
  if (!isEditableTextTarget(event.target) && !importCopyRegion(event.target)) event.preventDefault();
});
document.addEventListener('contextmenu', event => {
  if (!isEditableTextTarget(event.target) && !importCopyRegion(event.target)) event.preventDefault();
});
document.addEventListener('copy', event => {
  if (!canCopyImportSelection()) event.preventDefault();
});
document.addEventListener('cut', event => event.preventDefault());

let bankLongPress = null;
let suppressedBankClick = null;
function cancelBankLongPress() {
  if (bankLongPress) clearTimeout(bankLongPress.timer);
  bankLongPress = null;
}
app.addEventListener('pointerdown', event => {
  // A fresh gesture is a deliberate tap, never the click from the previous hold.
  suppressedBankClick = null;
  cancelBankLongPress();
  const button = event.target.closest('[data-action="select-bank"]');
  if (!button || event.button !== 0 || event.isPrimary === false || state.dialog || state.importOpen || state.loading || state.deletingBankId) return;
  const press = { id: event.pointerId, x: event.clientX, y: event.clientY };
  press.timer = setTimeout(() => {
    if (bankLongPress !== press) return;
    suppressedBankClick = { id: button.dataset.id };
    openRenameBank(button.dataset.id, button);
  }, 550);
  bankLongPress = press;
});
document.addEventListener('pointermove', event => {
  if (bankLongPress?.id !== event.pointerId) return;
  if (Math.hypot(event.clientX - bankLongPress.x, event.clientY - bankLongPress.y) > 12) cancelBankLongPress();
}, { passive: true });
document.addEventListener('pointerup', cancelBankLongPress);
document.addEventListener('pointercancel', cancelBankLongPress);
document.addEventListener('scroll', cancelBankLongPress, { capture: true, passive: true });
app.addEventListener('contextmenu', event => {
  const button = event.target.closest('[data-action="select-bank"]');
  if (!button) return;
  event.preventDefault();
  cancelBankLongPress();
  suppressedBankClick = { id: button.dataset.id };
  openRenameBank(button.dataset.id, button);
});
app.addEventListener('keydown', event => {
  const button = event.target.closest('[data-action="select-bank"]');
  if (button && (event.key === 'F2' || (event.shiftKey && event.key === 'F10'))) {
    event.preventDefault();
    openRenameBank(button.dataset.id, button);
  }
});
app.addEventListener('click', async event => {
  const target = event.target.closest('[data-action]'); if (!target) return;
  const action = target.dataset.action;
  if (action === 'select-bank' && suppressedBankClick?.id === target.dataset.id) {
    suppressedBankClick = null;
    if (event.detail !== 0) { event.preventDefault(); return; }
  }
  if (state.dialog || state.deletingBankId || state.loading) return;
  if (state.importOpen && !['close-import', 'import-submit'].includes(action)) return;
  if (action === 'close-import' && event.target.closest('.import-modal') && target.classList.contains('modal-backdrop')) return;
  if (action === 'nav') {
    const view = target.dataset.view;
    state.sideOpen = false;
    if (view === 'home') returnHome();
    else if (view === 'practice') startSession('practice');
    else if (view === 'random-setup') openSetup('random-setup');
    else if (view === 'memorize') startSession('memorize');
    else if (view === 'archive') startSession('archive');
    else openSetup('exam-setup');
    return;
  }
  if (action === 'select-bank') return selectBank(target.dataset.id);
  if (action === 'delete-bank') return deleteCurrentBank();
  if (action === 'open-appearance') { openAppDialog({ type: 'appearance' }); return; }
  if (action === 'toggle-side') { const top = window.scrollY || 0; state.sideOpen = !state.sideOpen; state.backPressAt = 0; render(); scrollTo({ top, behavior: 'instant' }); return; }
  if (action === 'open-import') { openAppDialog({ type: 'import-guide' }); return; }
  if (action === 'close-import') { closeImport(); return; }
  if (action === 'import-submit') return doImport();
  if (action === 'start-practice') return startSession('practice');
  if (action === 'open-random-setup') { openSetup('random-setup'); return; }
  if (action === 'start-random') return startRandom();
  if (action === 'start-memorize') return startSession('memorize');
  if (action === 'start-wrong') return startSession('wrong');
  if (action === 'start-archive') return startSession('archive');
  if (action === 'start-bookmarks') return startSession('bookmarks');
  if (action === 'open-exam-setup') { openSetup('exam-setup'); return; }
  if (action === 'go-home') { returnHome(); return; }
  if (action === 'resume-session') { resumeSession(); return; }
  if (action === 'choose-option') return updateSelection(target.dataset.key);
  if (action === 'submit-answer') return submitAnswer();
  if (action === 'retry-question') return retryQuestion();
  if (action === 'prev-question') return moveQuestion(-1);
  if (action === 'next-question') return moveQuestion(1);
  if (action === 'toggle-question-map') { state.questionMapOpen = !state.questionMapOpen; refreshSession(); return; }
  if (action === 'jump-question') return jumpQuestion(asInt(target.dataset.index));
  if (action === 'toggle-bookmark') return toggleBookmark();
  if (action === 'start-exam') return startExam();
  if (action === 'finish-session') return finishSession();
  if (action === 'review-question') { state.reviewIndex = asInt(target.dataset.index); render(); document.querySelector('.review-heading')?.scrollIntoView({ behavior: 'smooth' }); return; }
  if (action === 'prev-review' || action === 'next-review') { state.reviewIndex += action === 'next-review' ? 1 : -1; render(); document.querySelector('.review-heading')?.scrollIntoView({ behavior: 'smooth' }); }
});
app.addEventListener('input', event => {
  if (event.target.closest('#exam-form')) updatePreview();
  if (event.target.closest('#random-form')) updateRandomPreview();
});
app.addEventListener('change', event => {
  if (event.target.id === 'file-input') setImportFile(event.target.files[0]);
  if (event.target.closest('#exam-form')) updatePreview();
  if (event.target.closest('#random-form')) updateRandomPreview();
});
dialogRoot.addEventListener('click', async event => {
  const target = event.target.closest('[data-action]');
  const action = target?.dataset.action;
  if (!state.dialog) return;
  if (action === 'set-appearance' && state.dialog.type === 'appearance') {
    const theme = target.dataset.theme;
    if (!appearanceOptions.some(option => option.value === theme)) return;
    window.ShitiTheme.setPreference(theme);
    renderAppDialog();
    dialogRoot.querySelector(`[data-theme="${theme}"]`).focus({ preventScroll: true });
  } else if (action === 'confirm-dialog') {
    const dialog = state.dialog;
    closeAppDialog();
    if (dialog.type === 'finish') finishSession(true);
    else if (dialog.type === 'delete-bank') await deleteBank(dialog.bankId);
    else if (dialog.type === 'import-guide') {
      const top = window.scrollY || 0;
      state.importOpen = true; state.importFile = null; state.backPressAt = 0;
      render(); scrollTo({ top, behavior: 'instant' });
      document.querySelector('#upload-zone')?.focus({ preventScroll: true });
    }
  } else if (action === 'cancel-dialog' || event.target.classList.contains('ui-backdrop')) closeAppDialog();
});
dialogRoot.addEventListener('submit', event => {
  if (event.target.id !== 'rename-bank-form') return;
  event.preventDefault();
  saveBankName();
});
dialogRoot.addEventListener('input', event => {
  if (event.target.id !== 'bank-name-input') return;
  event.target.removeAttribute('aria-invalid');
  document.getElementById('bank-name-error').textContent = '';
});
app.addEventListener('click', event => { if (!state.importing && event.target.closest('#upload-zone') && event.target.id !== 'file-input') document.getElementById('file-input')?.click(); });
app.addEventListener('keydown', event => { if (!state.importing && event.target.id === 'upload-zone' && ['Enter', ' '].includes(event.key)) { event.preventDefault(); document.getElementById('file-input')?.click(); } });
app.addEventListener('dragover', event => { if (event.target.closest('#upload-zone')) { event.preventDefault(); event.target.closest('#upload-zone').classList.add('dragging'); } });
app.addEventListener('dragleave', event => { if (event.target.closest('#upload-zone')) event.target.closest('#upload-zone').classList.remove('dragging'); });
app.addEventListener('drop', event => { const zone = event.target.closest('#upload-zone'); if (zone) { event.preventDefault(); zone.classList.remove('dragging'); setImportFile(event.dataTransfer.files[0]); } });
document.addEventListener('keydown', event => {
  if (state.dialog) {
    if (event.key === 'Escape') { event.preventDefault(); closeAppDialog(); }
    if (event.key === 'Tab') {
      const controls = dialogRoot.querySelectorAll('button:not(:disabled), input:not(:disabled), [tabindex="0"]');
      const first = controls[0], last = controls[controls.length - 1];
      if (!first) event.preventDefault();
      else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
    return;
  }
  if (event.key === 'Escape' && state.importOpen) {
    closeImport(); return;
  }
  if (state.deletingBankId || state.importOpen || !isSessionView()) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(event.target?.tagName || '') || event.target?.isContentEditable) return;
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault();
    moveQuestion(event.key === 'ArrowRight' ? 1 : -1);
  }
});

let swipeStart = null;
app.addEventListener('touchstart', event => {
  if (state.dialog || state.deletingBankId || state.importOpen || !isSessionView() || !event.target.closest('.session-page') || event.touches.length !== 1) {
    swipeStart = null; return;
  }
  const touch = event.touches[0];
  swipeStart = { x: touch.clientX, y: touch.clientY, at: Date.now() };
}, { passive: true });
app.addEventListener('touchend', event => {
  if (state.dialog || state.deletingBankId || !swipeStart || !event.changedTouches.length) return;
  const touch = event.changedTouches[0];
  const dx = touch.clientX - swipeStart.x;
  const dy = touch.clientY - swipeStart.y;
  const elapsed = Date.now() - swipeStart.at;
  swipeStart = null;
  if (elapsed > 1200 || Math.abs(dx) < 65 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
  // Only continuing toward the next question can finish the round.
  // A rightward swipe still returns to the previous question at the end.
  if (dx < 0 && state.index === state.sessionQuestions.length - 1) {
    finishSession(false, true);
    return;
  }
  moveQuestion(dx < 0 ? 1 : -1);
}, { passive: true });
app.addEventListener('touchcancel', () => { swipeStart = null; }, { passive: true });

boot();
