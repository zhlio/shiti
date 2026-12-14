/** UI controller: connect events, the study model, read-only views and local repository. */
const app = document.getElementById('app');
const toastRoot = document.getElementById('toast-root');
const dialogRoot = document.getElementById('dialog-root');
const state = window.ShitiStudy.createState();
state.questionPages = {};
state.reviewPage = null;
const study = window.ShitiStudy.create(state);
const checkpoint = {
  write(id, text) {
    if (window.ShitiFiles?.writeCheckpoint) {
      if (!window.ShitiFiles.writeCheckpoint(id, text)) throw new Error('本机续答记录写入失败。');
    } else localStorage.setItem('shiti:checkpoint:' + id, text);
  },
  read(id) {
    const value = window.ShitiFiles?.readCheckpoint ? window.ShitiFiles.readCheckpoint(id) : localStorage.getItem('shiti:checkpoint:' + id);
    if (value === '!shiti-checkpoint-read-error') throw new Error('本机续答记录暂时无法读取。');
    return value;
  },
  remove(id) {
    if (window.ShitiFiles?.removeCheckpoint) {
      if (!window.ShitiFiles.removeCheckpoint(id)) throw new Error('本机续答记录清理失败。');
    } else localStorage.setItem('shiti:checkpoint:' + id, '');
  },
};
const repository = window.ShitiRepository.create(window.StudyStorage, {
  getItem: key => localStorage.getItem(key), setItem: (key, value) => localStorage.setItem(key, value),
}, checkpoint, window.ShitiBackup.normalizeProgress);
const views = window.ShitiViews.create(state, study, window.ShitiStudy, window.ShitiTheme);
const { asInt } = window.ShitiStudy;
const { currentQuestion, isSessionView, questionStatus, readProgress } = study;
const { appearanceOptions } = window.ShitiViews;

function saveProgress(progress = state.progress) {
  if (!state.bank || backupBusy) return;
  const snapshot = { ...progress, session: study.sessionSnapshot() };
  repository.saveProgress(state.bank.id, snapshot).catch(error => toast(`保存进度失败：${error.message}`, 'error'));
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
    state.questionPages = {}; state.reviewPage = null;
    const restored = loaded.progress?.session ? study.restoreSession(loaded.progress.session) : false;
    if (loaded.warning) toast(loaded.warning, 'error');
    if (loaded.progress?.session && !restored) toast('上次练习与题库不匹配，已保留学习记录，请重新开始。');
    if (needsMigration || (loaded.progress?.session && !restored)) saveProgress(state.progress);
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
  saveProgress();
  render(); scrollTo({ top: 0, behavior: 'instant' });
}
function openSetup(view) {
  study.leaveSession(view);
  saveProgress();
  render(); scrollTo({ top: 0, behavior: 'instant' });
}
function resumeSession() { if (study.resumeSession()) { saveProgress(); showSession(); } }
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
  state.questionPages = {}; state.reviewPage = null;
  const error = study.startSession(mode);
  if (error) { toast(error.message, error.tone); return; }
  saveProgress();
  showSession();
}
function updateSelection(key) {
  if (!study.selectAnswer(key)) return;
  saveProgress();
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
function retryQuestion() { if (study.retryQuestion()) { saveProgress(); refreshSession(); } }
function moveQuestion(delta) { jumpQuestion(state.index + delta); }
function jumpQuestion(index) {
  if (!study.jumpQuestion(index)) return;
  delete state.questionPages[currentQuestion().kind];
  saveProgress();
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
    state.questionPages = {}; state.reviewPage = null;
    saveProgress();
    showSession();
  } catch (error) { toast(error.message, 'error'); }
}
function startExam() { startPaper('exam'); }
function startRandom() { startPaper('random'); }
let backupPreview = null, backupBusy = false;
function updateBackupDialog(values) {
  if (!state.dialog || !['backup', 'backup-restore'].includes(state.dialog.type)) return;
  Object.assign(state.dialog, values);
  renderAppDialog();
  if (!state.dialog.busy) dialogRoot.querySelector('[data-action="cancel-dialog"], [data-action="backup-home"]')?.focus({ preventScroll: true });
}
async function exportBackup() {
  saveProgress();
  backupBusy = true;
  updateBackupDialog({ busy: true, status: '正在准备备份…', error: '' });
  try {
    const entries = await repository.exportData();
    const text = window.ShitiBackup.stringify(entries, {
      appearance: window.ShitiTheme.getPreference(), activeBankId: state.bank?.id || null,
    });
    const name = 'shiti-backup-' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19) + '.json';
    if (window.ShitiFiles?.exportBackup) {
      if (!window.ShitiFiles.exportBackup(text, name)) throw new Error('已有文件操作进行中，请稍后再试。');
      updateBackupDialog({ status: '请选择备份文件的保存位置。' });
    } else {
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url; link.download = name; document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      window.ShitiBackupUI.exportFinished('saved', '备份文件已导出。');
    }
  } catch (error) {
    backupBusy = false;
    updateBackupDialog({ busy: false, status: '', error: error.message });
  }
}
window.ShitiBackupUI = {
  exportFinished(status, message) {
    backupBusy = false;
    updateBackupDialog({ busy: false, status: status === 'saved' ? '备份文件已保存。' : status === 'cancelled' ? '已取消保存。' : '',
      error: status === 'error' ? String(message || '保存备份失败，请重试。') : '' });
  },
};
async function readBackupFile(file) {
  if (!file || state.dialog?.type !== 'backup' || backupBusy) return;
  if (!/\.json$/i.test(file.name)) { updateBackupDialog({ error: '请选择拾题导出的 JSON 备份文件。' }); return; }
  if (file.size > window.ShitiBackup.MAX_BYTES) { updateBackupDialog({ error: '备份文件不能超过 50 MB。' }); return; }
  saveProgress();
  backupBusy = true;
  updateBackupDialog({ busy: true, status: '正在检查备份内容…', error: '' });
  try {
    const text = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('读取备份文件失败，请重新选择。'));
      reader.readAsText(file, 'UTF-8');
    });
    const parsed = await window.ShitiBackup.parse(text);
    const current = new Set(state.banks.map(bank => bank.id));
    backupPreview = parsed;
    state.dialog = { type: 'backup-restore', fileName: file.name, bankCount: parsed.banks.length,
      questionCount: parsed.banks.reduce((sum, entry) => sum + entry.bank.questions.length, 0),
      duplicates: parsed.banks.filter(entry => current.has(entry.bank.id)).length, busy: false };
    renderAppDialog();
    dialogRoot.querySelector('[data-action="backup-home"]')?.focus({ preventScroll: true });
  } catch (error) { updateBackupDialog({ busy: false, status: '', error: error.message }); }
  finally { backupBusy = false; }
}
async function restoreBackup() {
  if (!backupPreview || backupBusy) return;
  const payload = backupPreview;
  const overwrite = !!document.getElementById('backup-overwrite')?.checked;
  state.dialog.overwrite = overwrite;
  saveProgress();
  backupBusy = true;
  updateBackupDialog({ busy: true, error: '', status: '正在恢复备份，请稍候…' });
  let committed = false;
  try {
    const result = await repository.restoreData(payload.banks, { overwrite });
    committed = true;
    // Once replacement is committed, no stale in-memory answer may overwrite it.
    if (overwrite && payload.banks.some(entry => entry.bank.id === state.bank?.id)) study.clearBank();
    backupPreview = null;
    state.banks = await repository.listBanks();
    const current = state.banks.find(bank => bank.id === state.bank?.id);
    const preferred = state.banks.find(bank => bank.id === payload.preferences?.activeBankId);
    const active = current || preferred || state.banks[0];
    if (active) {
      if (!await loadBank(active.id)) throw new Error('题库读取已中断。');
    } else { study.clearBank(); render(); }
    if (payload.preferences?.appearance) window.ShitiTheme.setPreference(payload.preferences.appearance);
    // Loading can replace both the page and its controls. Keep the lock until
    // it finishes so a new answer cannot be replaced by the restored snapshot.
    state.dialog.busy = false; backupBusy = false;
    closeAppDialog();
    saveProgress();
    toast(`恢复完成：新增 ${result.added} 个，替换 ${result.updated} 个，保留 ${result.skipped} 个重复题库。`);
  } catch (error) {
    if (committed) {
      study.clearBank();
      backupPreview = null;
      state.dialog = { type: 'backup' };
      render();
    }
    backupBusy = false;
    updateBackupDialog({ busy: false, status: '', error: committed
      ? '备份已恢复，读取题库失败，请重新打开拾题。' : error.message });
  }
}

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
  if (!state.dialog || state.dialog.busy) return;
  state.dialog = null;
  backupPreview = null;
  state.backPressAt = 0;
  dialogRoot.innerHTML = '';
  document.documentElement.classList.remove('ui-dialog-open');
  app.inert = false;
  app.removeAttribute('aria-hidden');
  const visible = element => {
    if (!element?.isConnected) return false;
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && rect.right > 0 && rect.left < innerWidth;
  };
  const focusTarget = visible(dialogFocus) ? dialogFocus
    : [...app.querySelectorAll('.mobile-menu, .topbar-upload')].find(visible);
  focusTarget?.focus({ preventScroll: true });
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
  study.finishSession();
  saveProgress();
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
  saveProgress();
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
  if (action === 'open-backup') { openAppDialog({ type: 'backup' }); return; }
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
  if (action === 'toggle-question-map') { state.questionMapOpen = !state.questionMapOpen; saveProgress(); refreshSession(); return; }
  if (action === 'map-page') {
    state.questionPages[target.dataset.kind] = asInt(target.dataset.page);
    const map = document.getElementById('session-question-map');
    if (map) {
      const top = window.scrollY || 0;
      map.innerHTML = views.renderQuestionNav();
      const candidates = Array.from(map.querySelectorAll('[data-action=map-page]')).filter(button => button.dataset.kind === target.dataset.kind && !button.disabled);
      (candidates.find(button => button.textContent === target.textContent) || candidates[0])?.focus({ preventScroll: true });
      scrollTo({ top, behavior: 'instant' });
    }
    return;
  }
  if (action === 'review-page') {
    state.reviewPage = asInt(target.dataset.page);
    const panel = document.querySelector('.review-pagination');
    if (panel) {
      const top = window.scrollY || 0;
      panel.outerHTML = views.renderReviewNavigation();
      const candidates = Array.from(document.querySelectorAll('[data-action=review-page]')).filter(button => !button.disabled);
      (candidates.find(button => button.textContent === target.textContent) || candidates[0])?.focus({ preventScroll: true });
      scrollTo({ top, behavior: 'instant' });
    }
    return;
  }
  if (action === 'jump-question') return jumpQuestion(asInt(target.dataset.index));
  if (action === 'toggle-bookmark') return toggleBookmark();
  if (action === 'start-exam') return startExam();
  if (action === 'finish-session') return finishSession();
  if (action === 'review-question') { state.reviewIndex = asInt(target.dataset.index); state.reviewPage = null; render(); document.querySelector('.review-heading')?.scrollIntoView({ behavior: 'smooth' }); return; }
  if (action === 'prev-review' || action === 'next-review') { state.reviewIndex += action === 'next-review' ? 1 : -1; state.reviewPage = null; render(); document.querySelector('.review-heading')?.scrollIntoView({ behavior: 'smooth' }); }
});
app.addEventListener('submit', event => {
  const form = event.target;
  if (!form.matches?.('[data-jump-kind], [data-review-jump]')) return;
  event.preventDefault();
  if (!form.reportValidity()) return;
  const number = Number(new FormData(form).get('questionNumber'));
  if (!Number.isInteger(number) || number < 1) return;
  if (form.hasAttribute('data-review-jump')) {
    if (!state.examResult || number > state.examResult.questions.length) return;
    state.reviewIndex = number - 1; state.reviewPage = null; render();
    document.querySelector('.review-heading')?.scrollIntoView({ block: 'start', behavior: 'instant' });
  } else {
    const kind = form.dataset.jumpKind;
    let count = 0;
    const index = state.sessionQuestions.findIndex(question => question.kind === kind && ++count === number);
    if (index >= 0) jumpQuestion(index);
  }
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
  if (state.dialog.busy) return;
  if (action === 'export-backup') { await exportBackup(); return; }
  if (action === 'choose-backup') { document.getElementById('backup-file-input')?.click(); return; }
  if (action === 'restore-backup') { await restoreBackup(); return; }
  if (action === 'backup-home') { backupPreview = null; state.dialog = { type: 'backup' }; renderAppDialog(); dialogRoot.querySelector('[data-action=cancel-dialog]')?.focus({ preventScroll: true }); return; }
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
dialogRoot.addEventListener('change', event => {
  if (event.target.id === 'backup-file-input') readBackupFile(event.target.files[0]);
  if (event.target.id === 'backup-overwrite' && state.dialog) state.dialog.overwrite = event.target.checked;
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

// Checkpoint each user change above; lifecycle events are an extra flush, not
// the only chance to save before Android terminates the process.
document.addEventListener('visibilitychange', () => { if (document.hidden) saveProgress(); });
window.addEventListener?.('pagehide', () => saveProgress());
boot();
