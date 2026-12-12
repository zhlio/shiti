/** UI controller: connect events, the study model, read-only views and local repository. */
const app = document.getElementById('app');
const toastRoot = document.getElementById('toast-root');
const dialogRoot = document.getElementById('dialog-root');
const state = window.ShitiStudy.createState();
const study = window.ShitiStudy.create(state);
const repository = window.ShitiRepository.create(window.StudyStorage, {
  getItem: key => localStorage.getItem(key), setItem: (key, value) => localStorage.setItem(key, value),
});
const views = window.ShitiViews.create(state, study, window.ShitiStudy, window.ShitiTheme);
const { asInt } = window.ShitiStudy;
const { currentQuestion, isSessionView, questionStatus, readProgress } = study;
const { appearanceOptions } = window.ShitiViews;

function saveProgress(progress) {
  state.progress = progress;
  repository.saveProgress(state.bank.id, progress).catch(error => toast(`保存进度失败：${error.message}`, 'error'));
  const count = Object.keys(progress.wrongArchive).length;
  document.querySelectorAll('[data-wrong-count]').forEach(element => { element.textContent = count; });
}
function toast(message, tone = 'info') {
  message = String(message);
  if (message.includes('不支持本地题库存储')) message = '当前应用环境无法使用本地题库存储，请更新拾题后重试。';
  const el = document.createElement('div');
  el.className = `toast toast-${tone}`;
  el.innerHTML = window.ShitiViews.renderToastContent(message, tone);
  toastRoot.appendChild(el);
  setTimeout(() => { el.classList.add('toast-out'); setTimeout(() => el.remove(), 250); }, 3500);
}

let bankLoadSequence = 0;
async function loadBank(id) {
  const request = ++bankLoadSequence;
  try {
    const loaded = await repository.loadBank(id);
    if (request !== bankLoadSequence) return false;
    const needsMigration = study.applyBank(loaded.bank, loaded.progress);
    if (needsMigration) saveProgress(state.progress);
    repository.rememberBank(id);
    render();
    return true;
  } catch (error) {
    if (request === bankLoadSequence) throw error;
    return false;
  }
}
async function boot() {
  render();
  try {
    try { await repository.installBuiltinBank(window.ShitiBuiltinBank); }
    catch (err) { toast(`内置题库载入失败：${err.message}`, 'error'); }
    state.banks = await repository.listBanks();
    const saved = repository.activeBankId();
    const active = state.banks.find(b => String(b.id) === saved) || state.banks[0];
    if (active) await loadBank(active.id);
  } catch (err) { toast(err.message, 'error'); }
  state.loading = false;
  render();
}

function refreshSession(showQuestionStart = false) {
  const scrollTop = window.scrollY || 0;
  const session = document.querySelector('.session-page');
  if (session && isSessionView()) session.outerHTML = views.renderSession();
  else render();
  if (showQuestionStart) {
    document.querySelector('.session-page .question-column')?.scrollIntoView({ block: 'start', behavior: 'instant' });
  } else {
    scrollTo({ top: scrollTop, behavior: 'instant' });
  }
}

function render() { app.innerHTML = views.renderPage(); }
function showSession() {
  render();
  document.querySelector('.session-page .question-column')?.scrollIntoView({ block: 'start', behavior: 'instant' });
}
function returnHome() {
  study.leaveSession('home');
  render(); scrollTo({ top: 0, behavior: 'instant' });
}
function openSetup(view) {
  study.leaveSession(view);
  render(); scrollTo({ top: 0, behavior: 'instant' });
}
function resumeSession() { if (study.resumeSession()) showSession(); }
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
let importTriggerIndex = -1;
function closeImport() {
  if (!state.importOpen || state.importing) return false;
  const scrollTop = window.scrollY || 0;
  state.importOpen = false;
  state.importFile = null;
  render();
  document.querySelectorAll('[data-action="open-import"]')[importTriggerIndex]?.focus({ preventScroll: true });
  importTriggerIndex = -1;
  scrollTo({ top: scrollTop, behavior: 'instant' });
  return true;
}


function startSession(mode) {
  const error = study.startSession(mode);
  if (error) { toast(error.message, error.tone); return; }
  showSession();
}
function updateSelection(key) {
  if (!study.selectAnswer(key)) return;
  const q = currentQuestion();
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
  try {
    if (!study.submitAnswer()) return;
    saveProgress(state.progress);
    refreshSession();
  } catch (error) { toast(error.message, 'error'); }
}
function retryQuestion() { if (study.retryQuestion()) refreshSession(); }
function moveQuestion(delta) { jumpQuestion(state.index + delta); }
function jumpQuestion(index) {
  if (!study.jumpQuestion(index)) return;
  if (state.mode === 'practice') saveProgress(state.progress);
  refreshSession(true);
}
function startPaper(mode) {
  const form = document.getElementById(mode + '-form');
  if (!form || !form.reportValidity()) return;
  const data = new FormData(form);
  const keys = ['singleCount', 'multipleCount', 'judgmentCount'];
  if (mode === 'exam') keys.push('singleScore', 'multipleScore', 'judgmentScore');
  const settings = Object.fromEntries(keys.map(key => [key, Number(data.get(key))]));
  settings.shuffleOptions = data.get('shuffleOptions') === 'on';
  try {
    if (mode === 'exam') study.startExam(settings); else study.startRandom(settings);
    showSession();
  } catch (error) { toast(error.message, 'error'); }
}
function startExam() { startPaper('exam'); }
function startRandom() { startPaper('random'); }
let dialogFocus = null;
let dialogScroll = 0;
function renderAppDialog() { dialogRoot.innerHTML = views.renderDialog(); }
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
  const memorize = state.mode === 'memorize';
  const unanswered = study.unansweredCount();
  if (!confirmed && (forceConfirmation || (!memorize && unanswered))) {
    openAppDialog({ type: 'finish', unanswered: memorize ? 0 : unanswered });
    return;
  }
  closeAppDialog();
  const result = study.finishSession();
  if (result.mode !== 'memorize') saveProgress(state.progress);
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
  const added = study.toggleBookmark(); if (added === null) return;
  saveProgress(state.progress); refreshSession(); toast(added ? '已加入收藏' : '已取消收藏');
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
    const renamed = await repository.renameBank(dialog.bankId, title);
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
    await repository.deleteBank(bankId);
    const wasActive = String(state.bank?.id) === String(bankId);
    state.banks = state.banks.filter(bank => String(bank.id) !== String(bankId));
    if (wasActive) study.clearBank();
    // Deletion is already committed. A failed list refresh must not leave the
    // removed bank playable or permit new progress writes against its ID.
    render();
    try {
      state.banks = await repository.listBanks();
      if (wasActive && state.banks.length) await loadBank(state.banks[0].id);
      render(); toast('题库已删除。');
    } catch (err) { render(); toast(`题库已删除，刷新列表失败：${err.message}`, 'error'); }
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
    const bank = await repository.importBank(parsed, file.name);
    state.banks = await repository.listBanks();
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
  if (action === 'open-import') {
    importTriggerIndex = Array.from(document.querySelectorAll('[data-action="open-import"]')).indexOf(target);
    openAppDialog({ type: 'import-guide' }); return;
  }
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
