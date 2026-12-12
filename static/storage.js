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
let databasePromise;

function isSecurityError(error) {
  return error?.name === "SecurityError";
}

function readLocal(key) {
  try {
    const raw = globalThis.localStorage.getItem(key);
    const entries = raw ? JSON.parse(raw) : {};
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
    globalThis.localStorage.setItem(key, JSON.stringify(value));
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

window.StudyStorage = {
  listBanks,
  saveBank,
  getBank,
  renameBank,
  deleteBank,
  getProgress,
  saveProgress,
};
}
