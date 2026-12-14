/** Read-only page templates. Rendering never changes study state or writes storage. */
(function (root) {
'use strict';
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
function answerLabel(question, selected) {
  return selected.map(key => question.kind === 'judgment' ? ({ A: '正确', B: '错误' })[key] || key : key).join('、');
}
const fmtDate = value => { const d = new Date(value); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' }); };
const appearanceOptions = [
  { value: 'system', title: '跟随系统', description: '随手机设置自动切换', glyph: 'system' },
  { value: 'light', title: '日间模式', description: '明亮清爽，适合白天阅读', glyph: 'sun' },
  { value: 'dark', title: '夜间模式', description: '柔和深色，适合夜间练习', glyph: 'moon' },
];

function create(state, study, helpers, theme) {
  const { asInt, answerOf, sameAnswers, questionTypes, questionType } = helpers;
  const { readProgress, stats, archiveStats, currentQuestion, isSessionView, sessionTypePosition, questionStatus } = study;
function shell(content) {
  const bank = state.bank;
  const currentView = state.view === 'results'
    ? ({ random: 'random-setup', exam: 'exam-setup', memorize: 'memorize', archive: 'archive' })[state.examResult?.mode] || 'practice'
    : ({ random: 'random-setup', exam: 'exam-setup', wrong: 'practice' })[state.view] || state.view;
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
        ${nav.map(([view, glyph, label]) => `<button class="nav-item ${currentView === view ? 'active' : ''}" data-action="nav" data-view="${view}">${icon(glyph, 19)}<span>${label}</span>${view === 'practice' && total ? `<small>${total}</small>` : view === 'archive' ? `<small data-wrong-count>${Object.keys(readProgress().wrongArchive).length}</small>` : ''}</button>`).join('')}
      </nav>
      <div class="sidebar-label bank-label"><span>我的题库</span><small>长按重命名</small></div>
      <div class="bank-list">${state.banks.map(b => `<button class="bank-item ${String(bank?.id) === String(b.id) ? 'active' : ''}" data-action="select-bank" data-id="${escapeHtml(b.id)}" aria-label="${escapeHtml(b.title)}，长按重命名"><span class="bank-item-icon">${icon('file', 17)}</span><span class="bank-item-text" data-bank-title="${escapeHtml(b.id)}">${escapeHtml(b.title)}</span>${String(bank?.id) === String(b.id) ? '<span class="bank-active-dot"></span>' : ''}</button>`).join('')}</div>
      <button class="sidebar-add" data-action="open-import">${icon('upload', 18)}<span>导入新题库</span></button>
      ${bank ? `<button class="sidebar-delete" data-action="delete-bank">${icon('trash', 15)} 删除当前题库</button>` : ''}
      <button class="sidebar-add backup-trigger" data-action="open-backup">${icon('file', 18)}<span>本地备份</span></button>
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
  const attempted = new Set(state.attempted);
  const answered = state.sessionQuestions.filter(q => attempted.has(String(q.id)) && (state.responses[q.id] || []).length).length;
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

function renderQuestionCard(q, context = 'practice', position, responses = state.responses, revealed = state.revealed[q?.id]) {
  if (!q) return '';
  const selected = responses[q.id] || [];
  const shown = context === 'memorize' || context === 'review' || (context !== 'exam' && !!revealed);
  const correct = answerOf(q);
  const right = shown && sameAnswers(selected, correct);
  const p = readProgress();
  const bookmarked = p.bookmarks.includes(String(q.id));
  const inArchive = state.mode === 'archive';
  const wrongEntry = inArchive ? null : p.wrongMap[String(q.id)];
  const wrongResult = revealed?.wrongResult;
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
const PAGE_SIZE = 60;
let groupedSource = null, groupedQuestions = null;
function sessionGroups() {
  if (groupedSource === state.sessionQuestions) return groupedQuestions;
  const groups = { single: [], multiple: [], judgment: [] };
  state.sessionQuestions.forEach((question, index) => groups[questionType(question).kind].push({ question, index }));
  groupedSource = state.sessionQuestions; groupedQuestions = groups;
  return groups;
}
function pagination(total, current, requested) {
  const pages = Math.ceil(total / PAGE_SIZE);
  const page = Math.max(0, Math.min(pages - 1, Number.isInteger(requested) ? requested : Math.floor(current / PAGE_SIZE)));
  return { page, pages, start: page * PAGE_SIZE, end: Math.min(total, (page + 1) * PAGE_SIZE) };
}
function renderPageControls(total, range, kind) {
  if (total <= PAGE_SIZE) return '';
  const action = kind ? 'map-page' : 'review-page';
  const attribute = kind ? `data-kind="${kind}"` : '';
  const label = kind ? questionTypes.find(type => type.kind === kind).label : '回顾';
  return `<div class="question-page-controls"><div class="question-page-row"><button type="button" class="light-btn" data-action="${action}" ${attribute} data-page="${range.page - 1}" ${range.page === 0 ? 'disabled' : ''} aria-label="${label}上一页">上一页</button><span>${range.start + 1}–${range.end} / ${total}</span><button type="button" class="light-btn" data-action="${action}" ${attribute} data-page="${range.page + 1}" ${range.page + 1 === range.pages ? 'disabled' : ''} aria-label="${label}下一页">下一页</button></div><form class="question-jump-form" ${kind ? `data-jump-kind="${kind}"` : 'data-review-jump'}><label><span>跳到${label}第</span><input name="questionNumber" type="number" inputmode="numeric" min="1" max="${total}" required aria-label="${label}跳转题号"><span>题</span></label><button class="light-btn" type="submit">跳转</button></form></div>`;
}
function renderQuestionNav(progress = sessionTypePosition()) {
  const grouped = sessionGroups();
  const groups = questionTypes.map(type => {
    const questions = grouped[type.kind];
    if (!questions.length) return '';
    const current = Math.max(0, questions.findIndex(item => item.index === state.index));
    const range = pagination(questions.length, current, state.questionPages?.[type.kind]);
    return `<section class="question-type-group" data-question-kind="${type.kind}" aria-labelledby="map-heading-${type.kind}"><h4 id="map-heading-${type.kind}">${type.label}</h4><div class="number-grid">${questions.slice(range.start, range.end).map(({ question, index }, localIndex) => `<button class="number-btn ${index === state.index ? 'current' : ''} ${questionStatus(question)}" data-action="jump-question" data-index="${index}" aria-label="${type.label}第 ${range.start + localIndex + 1} 题" aria-current="${index === state.index ? 'true' : 'false'}">${range.start + localIndex + 1}</button>`).join('')}</div>${renderPageControls(questions.length, range, type.kind)}</section>`;
  }).join('');
  return `<div class="question-nav-card"><div class="question-nav-head"><div><span class="eyebrow">${progress.label}</span><h3>答题卡</h3></div><strong>${progress.position}<span> / ${progress.total}</span></strong></div>${groups}<div class="nav-legend"><span><i class="legend-current"></i> 当前</span><span><i class="legend-done"></i> ${state.mode === 'exam' ? '已作答' : '已完成'}</span><span><i class="legend-pending"></i> 未作答</span></div></div>`;
}
function renderReviewNavigation() {
  const r = state.examResult;
  if (!r) return '';
  const range = pagination(r.questions.length, state.reviewIndex, state.reviewPage);
  const visited = new Set(r.visited);
  return `<div class="review-pagination"><div class="review-numbers">${r.questions.slice(range.start, range.end).map((item, localIndex) => {
    const index = range.start + localIndex;
    const selected = r.responses[item.id] || [];
    const status = r.mode === 'memorize' ? visited.has(String(item.id)) ? 'right' : 'empty' : selected.length ? sameAnswers(selected, answerOf(item)) ? 'right' : 'wrong' : 'empty';
    return `<button class="review-number ${index === state.reviewIndex ? 'active' : ''} ${status}" data-action="review-question" data-index="${index}" aria-label="查看第 ${index + 1} 题">${index + 1}</button>`;
  }).join('')}</div>${renderPageControls(r.questions.length, range)}</div>`;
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
  const right = selected.length > 0 && sameAnswers(selected, answerOf(q));
  const revealed = { correct: right, wrongResult: r.wrongResults?.[q.id] || null };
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
    ${renderReviewNavigation()}
    <div class="review-status ${memorize || right ? 'review-right' : 'review-wrong'}">${icon(memorize || right ? 'check' : 'close', 18)} 第 ${state.reviewIndex + 1} 题 · ${status}</div>
    ${renderQuestionCard(q, memorize ? 'memorize' : 'review', state.reviewIndex + 1, r.responses, revealed)}
    <div class="review-bottom"><button class="light-btn" data-action="prev-review" ${state.reviewIndex === 0 ? 'disabled' : ''}>${icon('back', 17)} 上一题</button><button class="primary-btn" data-action="next-review" ${state.reviewIndex === r.questions.length - 1 ? 'disabled' : ''}>下一题 ${icon('arrow', 17)}</button></div>
  </div>`;
}

function importModal() {
  return `<div class="modal-backdrop" data-action="close-import"><div class="import-modal" role="dialog" aria-modal="true" aria-labelledby="import-title"><button class="modal-close" data-action="close-import" aria-label="关闭">${icon('close', 20)}</button><span class="modal-icon">${icon('upload', 26)}</span><span class="eyebrow">CREATE A QUESTION BANK</span><h2 id="import-title">导入你的题库</h2><p>选择本机的试题文档，拾题会自动整理题目、答案和解析。题库与学习进度保存在本机。</p><div class="upload-zone" id="upload-zone" tabindex="0" role="button" aria-label="选择本机 DOCX 或 PDF 文件"><span class="upload-zone-icon">${icon('file', 27)}</span><strong>${state.importFile ? escapeHtml(state.importFile.name) : '拖放本机文件到这里，或点击选择'}</strong><small>${state.importFile ? `${(state.importFile.size / 1024 / 1024).toFixed(2)} MB · 准备导入` : '支持 .docx、.pdf 文件 · 不超过 20 MB'}</small><input id="file-input" type="file" accept=".docx,.pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/pdf" hidden ${state.importing ? 'disabled' : ''}></div><div class="upload-help">${icon('info', 16)} 文档中的题号、选项、标准答案和解析越规范，识别效果越好。</div><button class="primary-btn import-submit" data-action="import-submit" ${state.importing ? 'disabled' : ''}>${state.importing ? '正在解析，请稍候…' : '导入并创建题库'} ${!state.importing ? icon('arrow', 18) : ''}</button></div></div>`;
}
function renderPage() {
  let content;
  if (state.loading) content = '<div class="loading-page"><div class="loading-spinner"></div><h2>正在整理你的学习空间</h2><p>好题目，很快就绪</p></div>';
  else if (state.view === 'home') content = renderHome();
  else if (state.view === 'exam-setup') content = renderExamSetup();
  else if (state.view === 'random-setup') content = renderRandomSetup();
  else if (state.view === 'results') content = renderResults();
  else content = renderSession();
  return shell(content);
}

function confirmationContent({ glyph, message, description = '', confirmLabel, cancelLabel, danger = false }) {
  return `<div class="ui-dialog-icon ${danger ? 'danger-icon' : ''}" aria-hidden="true">${icon(glyph, 28)}</div><p class="ui-dialog-title" id="app-dialog-title">${escapeHtml(message)}</p>${description ? `<p class="ui-dialog-description" id="app-dialog-description">${description}</p>` : ''}<div class="ui-dialog-actions"><button class="light-btn" data-action="cancel-dialog">${cancelLabel}</button><button class="primary-btn ${danger ? 'danger-btn' : ''}" data-action="confirm-dialog">${confirmLabel}</button></div>`;
}
function renderDialog() {
  const dialog = state.dialog;
  if (!dialog) return '';
  let content;
  if (dialog.type === 'appearance') {
    const preference = theme.getPreference();
    content = `<header class="ui-dialog-heading"><div class="ui-dialog-icon" aria-hidden="true">${icon('moon', 28)}</div><h2 class="ui-dialog-title" id="app-dialog-title">外观设置</h2><p class="ui-dialog-description" id="app-dialog-description">选择适合你的阅读方式</p></header><div class="appearance-options" role="group" aria-label="外观模式">${appearanceOptions.map(option => `<button class="appearance-option" data-action="set-appearance" data-theme="${option.value}" aria-pressed="${preference === option.value}"><span class="appearance-option-icon" aria-hidden="true">${icon(option.glyph, 22)}</span><span class="appearance-option-copy"><strong>${option.title}</strong><small>${option.description}</small></span><span class="appearance-option-check" aria-hidden="true">${preference === option.value ? icon('check', 16) : ''}</span></button>`).join('')}</div><div class="ui-dialog-actions single-action"><button class="primary-btn" data-action="cancel-dialog">完成</button></div>`;
  } else if (dialog.type === 'backup') {
    content = `<div class="ui-dialog-icon">${icon('file', 28)}</div><h2 class="ui-dialog-title" id="app-dialog-title">本地备份</h2><p class="ui-dialog-description" id="app-dialog-description">把题库、学习记录和未完成的答题保存为备份文件，换机或重装后可恢复。</p><div class="backup-actions"><button class="primary-btn" data-action="export-backup" ${dialog.busy ? 'disabled' : ''}>${icon('upload', 18)} 导出备份</button><button class="light-btn" data-action="choose-backup" ${dialog.busy ? 'disabled' : ''}>${icon('file', 18)} 选择备份文件</button><input id="backup-file-input" type="file" accept=".json,application/json" hidden ${dialog.busy ? 'disabled' : ''}></div><p class="ui-dialog-description">仅支持拾题导出的 JSON 备份，文件不超过 50 MB。请选择你自己的备份文件。</p><p class="backup-status" role="status">${escapeHtml(dialog.status)}</p><p class="dialog-field-error" role="alert">${escapeHtml(dialog.error)}</p><div class="ui-dialog-actions single-action"><button class="light-btn" data-action="cancel-dialog" ${dialog.busy ? 'disabled' : ''}>关闭</button></div>`;
  } else if (dialog.type === 'backup-restore') {
    content = `<div class="ui-dialog-icon">${icon('file', 28)}</div><h2 class="ui-dialog-title" id="app-dialog-title">恢复本地备份</h2><p class="ui-dialog-description" id="app-dialog-description">${escapeHtml(dialog.fileName)}</p><div class="backup-summary"><strong>${dialog.bankCount} 个题库 · ${dialog.questionCount} 道题</strong><span>其中 ${dialog.duplicates} 个题库已在本机存在</span></div><label class="backup-overwrite"><input type="checkbox" id="backup-overwrite" ${dialog.overwrite ? 'checked' : ''} ${dialog.busy ? 'disabled' : ''}><span><strong>替换重复题库及其学习记录</strong><small>默认保留本机的重复题库。勾选后，用备份中的题目、作答和续答记录替换它们，其他题库保留。</small></span></label><p class="ui-dialog-description">外观设置也会从备份恢复。</p><p class="backup-status" role="status">${escapeHtml(dialog.status)}</p><p class="dialog-field-error" role="alert">${escapeHtml(dialog.error)}</p><div class="ui-dialog-actions"><button class="light-btn" data-action="backup-home" ${dialog.busy ? 'disabled' : ''}>返回</button><button class="primary-btn" data-action="restore-backup" ${dialog.busy ? 'disabled' : ''}>恢复备份</button></div>`;
  } else if (dialog.type === 'import-guide') {
    content = `<div class="ui-dialog-icon">${icon('file', 28)}</div><h2 class="ui-dialog-title" id="app-dialog-title">导入前，请检查文件内容</h2><p class="ui-dialog-description" id="app-dialog-description">规范的题目、选项和答案，才能被准确识别。</p><p class="import-copy-hint">下方格式要求和示例可长按选择、复制，粘贴到其他 AI 软件，让其按要求整理题库文件。</p><div class="import-copy-content"><ul class="import-requirements"><li><strong>文件大小：</strong>文件不超过 20 MB；大型文档请拆分导入。</li><li><strong>DOCX：</strong>使用可编辑的文字，不支持旧版 .doc 或只有试题图片的文档。</li><li><strong>PDF：</strong>需含可选中的文字。扫描件、图片 PDF 请先转换为含文字的文件；本应用不识别图片中的文字。</li><li><strong>题目格式：</strong>题号用“1.”或“1、”，选项用“A.”“B.”分行排列；每题都需有“答案：”，可附“解析：”。多选答案写成“ACD”。</li><li><strong>判断题：</strong>使用“判断题”章节或“【判断题】”标记，答案写“正确 / 错误”“对 / 错”或“√ / ×”；可省略正确、错误选项。</li><li><strong>排版建议：</strong>单栏、逐题连续排列，避免复杂表格、多栏混排和题目间插图。缺少答案或格式不完整的题会跳过，导入后请核对题量与答案。</li></ul><p class="import-example-heading">排版示例 <span>可在框内上下滑动查看</span></p><div class="import-format-example" tabindex="0" role="region" aria-label="单选、多选、判断题排版示例"><p>1. 【单选题】1 + 1 等于几？<br>A. 1<br>B. 2<br>答案：B<br>解析：1 + 1 = 2。</p><p>2. 【多选题】以下哪些数是偶数？<br>A. 2<br>B. 3<br>C. 4<br>答案：AC<br>解析：2 和 4 是偶数。</p><p>3. 【判断题】2 + 2 = 4。<br>答案：正确<br>解析：两个 2 相加等于 4。</p></div></div><div class="ui-dialog-actions"><button class="light-btn" data-action="cancel-dialog">取消</button><button class="primary-btn" data-action="confirm-dialog">我已了解</button></div>`;
  } else if (dialog.type === 'rename-bank') {
    content = `<div class="ui-dialog-icon" aria-hidden="true">${icon('edit', 28)}</div><h2 class="ui-dialog-title" id="app-dialog-title">重命名题库</h2><p class="ui-dialog-description" id="app-dialog-description">为题库设置一个好记的名称</p><form id="rename-bank-form" novalidate><label class="dialog-field"><span>题库名称</span><input id="bank-name-input" name="title" maxlength="100" required autocomplete="off" value="${escapeHtml(dialog.bankTitle)}" aria-describedby="bank-name-error"></label><p class="dialog-field-error" id="bank-name-error" role="alert"></p><div class="ui-dialog-actions"><button class="light-btn" type="button" data-action="cancel-dialog">取消</button><button class="primary-btn" type="submit">保存名称</button></div></form>`;
  } else if (dialog.type === 'delete-bank') {
    content = confirmationContent({ glyph: 'trash', message: '删除这个题库？', description: `<span class="dialog-bank-name">「${escapeHtml(dialog.bankTitle)}」</span>题目与学习记录将一起删除，删除后无法恢复。`, confirmLabel: '删除题库', cancelLabel: '取消', danger: true });
  } else {
    content = confirmationContent({ glyph: 'exam', message: dialog.unanswered ? `还有 ${dialog.unanswered} 题未作答` : '是否结束答题？', confirmLabel: '结束答题', cancelLabel: '继续答题' });
  }
  return `<div class="ui-backdrop"><section class="ui-dialog ${dialog.type === 'appearance' ? 'appearance-dialog' : ''}" role="dialog" aria-modal="true" aria-labelledby="app-dialog-title" ${dialog.type !== 'finish' ? 'aria-describedby="app-dialog-description"' : ''}>${content}</section></div>`;
}

return { renderPage, renderSession, renderDialog, renderQuestionCard, renderResults, renderQuestionNav, renderReviewNavigation };
}
function renderToastContent(message, tone) {
  return `${icon(tone === 'error' ? 'close' : 'check', 17)}<span>${escapeHtml(message)}</span>`;
}
root.ShitiViews = { create, appearanceOptions, renderToastContent };
})(typeof window !== 'undefined' ? window : globalThis);
