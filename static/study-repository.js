/** Local persistence: ordered writes, synchronous recovery checkpoints and backup transactions. */
(function (root) {
'use strict';
function create(storage, preferences, checkpoint = null, validateProgress = null) {
  if (checkpoint && typeof validateProgress !== 'function') throw new Error('续答恢复需要学习记录校验组件。');
  let progressWrite = Promise.resolve(), revision = 0, restoring = false;
  const pendingProgress = new Map();
  const unavailableBanks = new Set();
  const rebaseBlocked = new Set();
  const rebaseLimit = Math.floor(Number.MAX_SAFE_INTEGER / 2);
  const revisionOf = progress => Number.isSafeInteger(progress?.checkpointRevision) && progress.checkpointRevision >= 0
    ? progress.checkpointRevision : 0;
  function observeRevision(progress) {
    const value = revisionOf(progress);
    if (value < rebaseLimit) revision = Math.max(revision, value);
  }
  function nextRevision(after = 0) {
    const value = Math.max(Date.now(), revision + 1, after + 1);
    if (!Number.isSafeInteger(value) || value >= Number.MAX_SAFE_INTEGER) throw new Error('保存版本异常，请重新打开题库后再试。');
    return value;
  }
  const readPreference = key => { try { return preferences.getItem(key); } catch { return null; } };
  const writePreference = (key, value) => { try { preferences.setItem(key, value); } catch { /* IndexedDB remains authoritative. */ } };
  function removeCheckpoint(id) { if (checkpoint) checkpoint.remove(String(id)); }
  async function writeSnapshot(id, snapshot) {
    await storage.saveProgress(id, snapshot);
    if (pendingProgress.get(id) === snapshot) {
      pendingProgress.delete(id);
      // A failed cleanup is safe: recovery compares revisions before using it.
      try { removeCheckpoint(id); } catch { /* Retry cleanup on the next load. */ }
    }
  }
  function saveProgress(id, progress) {
    if (restoring || unavailableBanks.has(id) || rebaseBlocked.has(id)) return Promise.reject(new Error('题库正在恢复或已删除，无法保存进度。'));
    const snapshot = JSON.parse(JSON.stringify(progress));
    if (revisionOf(snapshot) >= rebaseLimit) return Promise.reject(new Error('保存版本异常，请重新打开题库后再试。'));
    try { revision = nextRevision(revisionOf(snapshot)); }
    catch (error) { return Promise.reject(error); }
    snapshot.checkpointRevision = revision;
    let checkpointError;
    try {
      if (checkpoint) checkpoint.write(String(id), JSON.stringify({ version: 1, bankId: String(id), progress: snapshot }));
    } catch (error) { checkpointError = error; }
    pendingProgress.set(id, snapshot);
    progressWrite = progressWrite.catch(() => {}).then(() => writeSnapshot(id, snapshot));
    return progressWrite.then(() => {
      if (checkpointError) throw new Error('即时续答记录写入失败，请稍后重试。', { cause: checkpointError });
    });
  }
  async function flushProgress() {
    await progressWrite.catch(() => {});
    if (!pendingProgress.size) return;
    progressWrite = progressWrite.catch(() => {}).then(async () => {
      for (const [id, snapshot] of [...pendingProgress]) await writeSnapshot(id, snapshot);
    });
    await progressWrite;
  }
  async function recoverProgress(id, saved, bank) {
    let recovered, warning;
    if (checkpoint) {
      let raw;
      try { raw = checkpoint.read(String(id)); }
      catch (error) {
        rebaseBlocked.add(id);
        throw new Error('续答记录暂时无法读取，请重新打开题库后再试。', { cause: error });
      }
      try {
        if (raw) {
          const journal = JSON.parse(raw);
          if (journal.version !== 1 || journal.bankId !== String(id) || !journal.progress ||
              !revisionOf(journal.progress)) throw new Error('Invalid checkpoint');
          recovered = validateProgress(journal.progress, bank);
        }
      } catch {
        warning = '上次续答记录无法读取，已载入可用的学习记录。';
      }
    }
    const latest = revisionOf(recovered) > revisionOf(saved) ? recovered : saved;
    if (revisionOf(latest) >= rebaseLimit) {
      rebaseBlocked.add(id);
      progressWrite = progressWrite.catch(() => {}).then(async () => {
        // First retain the authoritative record at its original revision. A
        // crash at any step can then retry without reviving an older answer.
        await storage.saveProgress(id, latest);
        removeCheckpoint(id);
        const rebased = { ...latest, checkpointRevision: nextRevision() };
        await storage.saveProgress(id, rebased);
        revision = Math.max(revision, rebased.checkpointRevision);
        rebaseBlocked.delete(id);
        return { progress: rebased, warning };
      });
      return progressWrite;
    }
    observeRevision(saved);
    observeRevision(recovered);
    rebaseBlocked.delete(id);
    if (latest === recovered && recovered) {
      pendingProgress.set(id, recovered);
      progressWrite = progressWrite.catch(() => {}).then(() => writeSnapshot(id, recovered));
      // The checkpoint is durable even when IndexedDB is temporarily unavailable.
      try { await progressWrite; } catch { return { progress: recovered, warning: '已恢复本轮答题，学习记录稍后重试保存。' }; }
      return { progress: recovered };
    }
    if (recovered) {
      try { removeCheckpoint(id); } catch { /* A stale checkpoint cannot replace newer progress. */ }
    }
    return { progress: saved, warning };
  }
  async function loadBank(id) {
    await flushProgress();
    const bank = await storage.getBank(id);
    if (!bank) throw new Error('题库不存在或已被删除。');
    const recovered = await recoverProgress(id, await storage.getProgress(id), bank);
    return { bank, ...recovered };
  }
  function deleteBank(id) {
    if (restoring || unavailableBanks.has(id)) return Promise.reject(new Error('题库正在恢复或已删除。'));
    unavailableBanks.add(id);
    progressWrite = progressWrite.catch(() => {}).then(async () => {
      try {
        await storage.deleteBank(id);
        pendingProgress.delete(id);
        // A leftover checkpoint cannot recreate a missing bank.
        try { removeCheckpoint(id); } catch { /* The deleted bank remains inaccessible. */ }
      } catch (error) {
        unavailableBanks.delete(id);
        throw error;
      }
    });
    return progressWrite;
  }
  async function installBuiltinBank(bank) {
    if (!bank) return;
    const key = `shiti:${bank.id}:installed`;
    if (readPreference(key) === '1') return;
    if (!await storage.getBank(bank.id)) await storage.saveBank(bank);
    writePreference(key, '1');
  }
  async function importBank(parsed, fileName) {
    if (!parsed.questions?.length) throw new Error('没有识别到题目，请检查文档格式。');
    return storage.saveBank({ title: parsed.title || fileName.replace(/\.(docx|pdf)$/i, ''),
      source_name: fileName, questions: parsed.questions });
  }
  async function exportData() {
    await flushProgress();
    const entries = await storage.exportData();
    for (const entry of entries) entry.progress = (await recoverProgress(entry.bank.id, entry.progress, entry.bank)).progress;
    await flushProgress();
    return entries;
  }
  async function restoreData(entries, options = {}) {
    if (restoring) throw new Error('正在恢复备份，请稍候。');
    restoring = true;
    try {
      await flushProgress();
      const existing = new Set((await storage.listBanks()).map(bank => bank.id));
      const targets = entries.filter(entry => options.overwrite || !existing.has(entry.bank.id));
      // Recover unloaded banks too: a failed restore must retain their last
      // synchronous answer even if the previous process never reached IndexedDB.
      for (const entry of targets) {
        if (!existing.has(entry.bank.id)) continue;
        const bank = await storage.getBank(entry.bank.id);
        if (bank) await recoverProgress(bank.id, await storage.getProgress(bank.id), bank);
      }
      await flushProgress();
      // Old checkpoints must not undo a restored bank after a process restart.
      for (const entry of targets) removeCheckpoint(entry.bank.id);
      const portableEntries = entries.map(entry => {
        if (entry.progress == null) return entry;
        const { checkpointRevision: _revision, ...progress } = entry.progress;
        return { bank: entry.bank, progress };
      });
      progressWrite = progressWrite.catch(() => {}).then(() => storage.restoreData(portableEntries, options));
      const result = await progressWrite;
      for (const entry of targets) { unavailableBanks.delete(entry.bank.id); rebaseBlocked.delete(entry.bank.id); }
      return result;
    } finally { restoring = false; }
  }
  return { saveProgress, flushProgress, loadBank, deleteBank, installBuiltinBank, importBank, exportData, restoreData,
    whenIdle: () => progressWrite,
    listBanks: () => storage.listBanks(),
    renameBank: (id, title) => storage.renameBank(id, title),
    activeBankId: () => readPreference('zhixu:bank'),
    rememberBank: id => writePreference('zhixu:bank', String(id)) };
}
root.ShitiRepository = { create };
})(typeof window !== 'undefined' ? window : globalThis);
