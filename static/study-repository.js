/** Local persistence boundary: snapshots, ordered writes, retries and bank operations. */
(function (root) {
'use strict';
function create(storage, preferences) {
  let progressWrite = Promise.resolve();
  const pendingProgress = new Map();
  const unavailableBanks = new Set();
  const readPreference = key => { try { return preferences.getItem(key); } catch { return null; } };
  const writePreference = (key, value) => { try { preferences.setItem(key, value); } catch { /* IndexedDB remains authoritative. */ } };
  async function writeSnapshot(id, snapshot) {
    await storage.saveProgress(id, snapshot);
    if (pendingProgress.get(id) === snapshot) pendingProgress.delete(id);
  }
  function saveProgress(id, progress) {
    if (unavailableBanks.has(id)) return Promise.reject(new Error('题库已删除或正在删除，无法保存进度。'));
    const snapshot = JSON.parse(JSON.stringify(progress));
    pendingProgress.set(id, snapshot);
    progressWrite = progressWrite.catch(() => {}).then(() => writeSnapshot(id, snapshot));
    return progressWrite;
  }
  async function flushProgress() {
    await progressWrite.catch(() => {});
    if (!pendingProgress.size) return;
    progressWrite = progressWrite.catch(() => {}).then(async () => {
      for (const [id, snapshot] of [...pendingProgress]) await writeSnapshot(id, snapshot);
    });
    await progressWrite;
  }
  async function loadBank(id) {
    await flushProgress();
    const bank = await storage.getBank(id);
    if (!bank) throw new Error('题库不存在或已被删除。');
    return { bank, progress: await storage.getProgress(id) };
  }
  function deleteBank(id) {
    if (unavailableBanks.has(id)) return Promise.reject(new Error('题库已删除或正在删除。'));
    // Block late UI writes immediately, then delete after all older writes.
    unavailableBanks.add(id);
    progressWrite = progressWrite.catch(() => {}).then(async () => {
      try {
        await storage.deleteBank(id);
        pendingProgress.delete(id);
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
  return { saveProgress, flushProgress, loadBank, deleteBank, installBuiltinBank, importBank,
    whenIdle: () => progressWrite,
    listBanks: () => storage.listBanks(),
    renameBank: (id, title) => storage.renameBank(id, title),
    activeBankId: () => readPreference('zhixu:bank'),
    rememberBank: id => writePreference('zhixu:bank', String(id)) };
}
root.ShitiRepository = { create };
})(typeof window !== 'undefined' ? window : globalThis);
