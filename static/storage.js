/**
 * 手机本地题库与学习记录：优先使用 IndexedDB，必要时回退到 localStorage。
 * 保存、重命名和删除均在本机完成；重命名保留题目 ID 和关联学习记录。
 */

// Android WebView 使用本实现；若宿主已提供 StudyStorage，则保留宿主实现。
if (!window.StudyStorage) {

const DATABASE_NAME = "shuati-local-v1";
const DATABASE_VERSION = 1;
const LOCAL_BANKS_KEY = `${DATABASE_NAME}:banks`;
const LOCAL_PROGRESS_KEY = `${DATABASE_NAME}:progress`;
const LOCAL_SNAPSHOT_KEY = `${DATABASE_NAME}:snapshot`;
let databasePromise;

function isSecurityError(error) {
  return error?.name === "SecurityError";
}

function readLocal(key) {
  try {
    const snapshot = globalThis.localStorage.getItem(LOCAL_SNAPSHOT_KEY);
    const raw = snapshot || globalThis.localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : {};
    const entries = snapshot ? parsed[key === LOCAL_BANKS_KEY ? "banks" : "progress"] : parsed;
    if (!entries || typeof entries !== "object" || Array.isArray(entries)) {
      throw new Error("本地题库数据格式不正确。");
    }
    // IDs are data, including names such as __proto__ and constructor.
    return Object.assign(Object.create(null), entries);
  } catch (error) {
    throw new Error(isSecurityError(error)
      ? "浏览器禁止此页面使用本地存储，请检查浏览器的文件访问设置。"
      : "读取本地题库失败，请检查浏览器存储设置。", { cause: error });
  }
}

function writeLocal(key, value) {
  try {
    const raw = globalThis.localStorage.getItem(LOCAL_SNAPSHOT_KEY);
    if (raw) {
      const snapshot = JSON.parse(raw);
      snapshot[key === LOCAL_BANKS_KEY ? "banks" : "progress"] = value;
      globalThis.localStorage.setItem(LOCAL_SNAPSHOT_KEY, JSON.stringify(snapshot));
    } else globalThis.localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    throw new Error(error?.name === "QuotaExceededError"
      ? "浏览器本地存储空间不足，请删除不需要的题库后重试。"
      : "保存题库失败，请检查浏览器的本地存储设置。", { cause: error });
  }
}

function openDatabase() {
  if (!globalThis.indexedDB) {
    return Promise.resolve(null);
  }
  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("banks")) {
          db.createObjectStore("banks", { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains("progress")) {
          db.createObjectStore("progress", { keyPath: "bankId" });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("无法打开本地题库。"));
      request.onblocked = () => reject(new Error("题库正在其他标签页中使用，请关闭其他标签页后重试。"));
    }).catch((error) => {
      databasePromise = undefined;
      if (isSecurityError(error)) return null;
      throw error;
    });
  }
  return databasePromise;
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error || new Error("保存题库失败。"));
    transaction.onerror = () => reject(transaction.error || new Error("保存题库失败。"));
  });
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("读取题库失败。"));
  });
}

function bankSummary(bank) {
  const { questions: _questions, ...summary } = bank;
  return summary;
}

/** Return bank metadata, newest first. */
async function listBanks() {
  const db = await openDatabase();
  if (!db) {
    return Object.values(readLocal(LOCAL_BANKS_KEY))
      .map(bankSummary)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("banks", "readonly");
    const summaries = [];
    // Keep only each bank's metadata instead of materializing every question
    // from every bank in a single getAll result on mobile devices.
    const request = transaction.objectStore("banks").openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      summaries.push(bankSummary(cursor.value));
      cursor.continue();
    };
    transaction.oncomplete = () => resolve(summaries.sort((a, b) => b.created_at.localeCompare(a.created_at)));
    transaction.onabort = () => reject(transaction.error || new Error("读取题库失败。"));
    transaction.onerror = () => reject(transaction.error || new Error("读取题库失败。"));
  });
}

/** Save a parsed bank and return its complete stored value. */
async function saveBank(bank) {
  if (!bank || !Array.isArray(bank.questions) || bank.questions.length === 0) {
    throw new Error("题库中没有可保存的题目。");
  }
  const id = bank.id || globalThis.crypto?.randomUUID?.() ||
    `bank-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  let singleCount = 0, multipleCount = 0, judgmentCount = 0;
  const questions = bank.questions.map((question, index) => {
    if (question.kind === "single") singleCount++;
    else if (question.kind === "multiple") multipleCount++;
    else if (question.kind === "judgment") judgmentCount++;
    return { ...question, id: question.id ?? `${id}:${index + 1}`, number: question.number ?? index + 1 };
  });
  const stored = {
    ...bank,
    id,
    title: bank.title?.trim() || "未命名题库",
    source_name: bank.source_name || "本地导入",
    created_at: bank.created_at || new Date().toISOString(),
    question_count: questions.length,
    single_count: singleCount,
    multiple_count: multipleCount,
    judgment_count: judgmentCount,
    questions,
  };
  const db = await openDatabase();
  if (!db) {
    const banks = readLocal(LOCAL_BANKS_KEY);
    banks[id] = stored;
    writeLocal(LOCAL_BANKS_KEY, banks);
    return stored;
  }
  const transaction = db.transaction("banks", "readwrite");
  const done = transactionDone(transaction);
  transaction.objectStore("banks").put(stored);
  await done;
  return stored;
}

/** Return a bank and all of its questions, or null if it was deleted. */
async function getBank(id) {
  const db = await openDatabase();
  if (!db) return readLocal(LOCAL_BANKS_KEY)[id] || null;
  const transaction = db.transaction("banks", "readonly");
  return (await requestResult(transaction.objectStore("banks").get(id))) || null;
}

/** Change only a stored bank's title; questions and progress keep their IDs. */
async function renameBank(id, title) {
  const normalized = typeof title === "string" ? title.trim() : "";
  if (!normalized) throw new Error("题库名称不能为空。");
  if (normalized.length > 100) throw new Error("题库名称不能超过 100 个字符。");
  if (typeof id !== "string" || !id) throw new Error("题库不存在。");

  const db = await openDatabase();
  if (!db) {
    const banks = readLocal(LOCAL_BANKS_KEY);
    if (!Object.prototype.hasOwnProperty.call(banks, id)) throw new Error("题库不存在。");
    const updated = { ...banks[id], title: normalized };
    banks[id] = updated;
    writeLocal(LOCAL_BANKS_KEY, banks);
    return updated;
  }

  return new Promise((resolve, reject) => {
    const transaction = db.transaction("banks", "readwrite");
    const store = transaction.objectStore("banks");
    let updated;
    let missing = false;
    transaction.oncomplete = () => resolve(updated);
    transaction.onabort = () => reject(missing
      ? new Error("题库不存在。")
      : transaction.error || new Error("重命名题库失败。"));
    transaction.onerror = () => reject(transaction.error || new Error("重命名题库失败。"));
    const request = store.get(id);
    request.onsuccess = () => {
      if (!request.result) {
        missing = true;
        transaction.abort();
        return;
      }
      updated = { ...request.result, title: normalized };
      store.put(updated);
    };
  });
}

/** Remove a bank and its saved practice progress. */
async function deleteBank(id) {
  const db = await openDatabase();
  if (!db) {
    const banks = readLocal(LOCAL_BANKS_KEY);
    const progress = readLocal(LOCAL_PROGRESS_KEY);
    delete banks[id];
    delete progress[id];
    writeLocal(LOCAL_BANKS_KEY, banks);
    writeLocal(LOCAL_PROGRESS_KEY, progress);
    return;
  }
  const transaction = db.transaction(["banks", "progress"], "readwrite");
  const done = transactionDone(transaction);
  transaction.objectStore("banks").delete(id);
  transaction.objectStore("progress").delete(id);
  await done;
}

/** Return the caller's saved progress object, or null. */
async function getProgress(bankId) {
  const db = await openDatabase();
  if (!db) return readLocal(LOCAL_PROGRESS_KEY)[bankId]?.data ?? null;
  const transaction = db.transaction("progress", "readonly");
  const result = await requestResult(transaction.objectStore("progress").get(bankId));
  return result?.data ?? null;
}

/** Persist any structured-clone-safe progress object for this bank. */
async function saveProgress(bankId, progress) {
  const db = await openDatabase();
  if (!db) {
    const allProgress = readLocal(LOCAL_PROGRESS_KEY);
    allProgress[bankId] = { data: progress, updated_at: new Date().toISOString() };
    writeLocal(LOCAL_PROGRESS_KEY, allProgress);
    return progress;
  }
  const transaction = db.transaction("progress", "readwrite");
  const done = transactionDone(transaction);
  transaction.objectStore("progress").put({
    bankId,
    data: progress,
    updated_at: new Date().toISOString(),
  });
  await done;
  return progress;
}

/** Read bank contents and their progress from one consistent transaction. */
async function exportData() {
  const db = await openDatabase();
  if (!db) {
    const banks = readLocal(LOCAL_BANKS_KEY), progress = readLocal(LOCAL_PROGRESS_KEY);
    return Object.values(banks).map(bank => ({ bank, progress: progress[bank.id]?.data ?? null }));
  }
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(["banks", "progress"], "readonly");
    const entries = [];
    const request = transaction.objectStore("banks").openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      const entry = { bank: cursor.value, progress: null };
      entries.push(entry);
      const progress = transaction.objectStore("progress").get(entry.bank.id);
      progress.onsuccess = () => { entry.progress = progress.result?.data ?? null; };
      cursor.continue();
    };
    transaction.oncomplete = () => resolve(entries);
    transaction.onabort = transaction.onerror = () => reject(transaction.error || new Error("读取备份数据失败。"));
  });
}

/** Restore a validated backup without partially replacing banks or progress. */
async function restoreData(entries, options = {}) {
  if (!Array.isArray(entries)) throw new Error("备份题库列表格式不正确。");
  const snapshot = JSON.parse(JSON.stringify(entries));
  const ids = new Set();
  for (const entry of snapshot) {
    if (!entry || !entry.bank || typeof entry.bank.id !== "string" || !entry.bank.id ||
        !Array.isArray(entry.bank.questions) || !entry.bank.questions.length || ids.has(entry.bank.id)) {
      throw new Error("备份题库 ID 或题目格式不正确。");
    }
    ids.add(entry.bank.id);
  }
  const overwrite = options.overwrite === true;
  const result = { added: 0, updated: 0, skipped: 0 };
  const db = await openDatabase();
  if (!db) {
    const banks = readLocal(LOCAL_BANKS_KEY), progress = readLocal(LOCAL_PROGRESS_KEY);
    for (const entry of snapshot) {
      const exists = Object.prototype.hasOwnProperty.call(banks, entry.bank.id);
      if (exists && !overwrite) { result.skipped++; continue; }
      result[exists ? "updated" : "added"]++;
      banks[entry.bank.id] = entry.bank;
      if (entry.progress == null) delete progress[entry.bank.id];
      else progress[entry.bank.id] = { data: entry.progress, updated_at: new Date().toISOString() };
    }
    if (!result.added && !result.updated) return result;
    // localStorage has no multi-key transaction. One atomic value becomes the
    // authoritative pair only after setItem succeeds; older keys remain safe
    // on quota failures or an interrupted import.
    try {
      globalThis.localStorage.setItem(LOCAL_SNAPSHOT_KEY, JSON.stringify({ banks, progress }));
    } catch (error) {
      throw new Error(error?.name === "QuotaExceededError" ? "本地存储空间不足，备份未恢复。" : "备份恢复失败，原有数据未改变。", { cause: error });
    }
    try {
      globalThis.localStorage.removeItem?.(LOCAL_BANKS_KEY);
      globalThis.localStorage.removeItem?.(LOCAL_PROGRESS_KEY);
    } catch { /* The committed snapshot is authoritative; old keys are ignored. */ }
    return result;
  }
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(["banks", "progress"], "readwrite");
    const banks = transaction.objectStore("banks"), progress = transaction.objectStore("progress");
    let failure;
    transaction.oncomplete = () => resolve(result);
    transaction.onabort = transaction.onerror = () => reject(failure || transaction.error || new Error("备份恢复失败，原有数据未改变。"));
    for (const entry of snapshot) {
      const request = banks.get(entry.bank.id);
      request.onsuccess = () => {
        if (request.result && !overwrite) { result.skipped++; return; }
        try {
          result[request.result ? "updated" : "added"]++;
          banks.put(entry.bank);
          if (entry.progress == null) progress.delete(entry.bank.id);
          else progress.put({ bankId: entry.bank.id, data: entry.progress, updated_at: new Date().toISOString() });
        } catch (error) { failure = error; transaction.abort(); }
      };
    }
  });
}

window.StudyStorage = {
  listBanks,
  saveBank,
  getBank,
  renameBank,
  deleteBank,
  getProgress,
  saveProgress,
  exportData,
  restoreData,
};
}
