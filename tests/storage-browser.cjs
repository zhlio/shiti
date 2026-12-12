// Real IndexedDB regression: node tests/storage-browser.cjs (SHITI_CHROME_BIN optional).
// Uses a fresh browser profile and a fictional bank; no test questions ship in the app.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '..');
const browserPath = process.env.SHITI_CHROME_BIN || '/tmp/shiti-chrome/chrome-headless-shell-linux64/chrome-headless-shell';
const pageUrl = pathToFileURL(path.join(root, 'static/index.html')).href;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function waitFor(check, label, timeout = 10000) {
  const until = Date.now() + timeout;
  let lastError;
  while (Date.now() < until) {
    try {
      const result = await check();
      if (result) return result;
    } catch (error) { lastError = error; }
    await delay(80);
  }
  throw new Error(`Timed out waiting for ${label}${lastError ? `: ${lastError.message}` : ''}`);
}

async function launchBrowser() {
  if (!fs.existsSync(browserPath)) {
    throw new Error(`Chromium binary not found: ${browserPath}. Set SHITI_CHROME_BIN.`);
  }
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'shiti-storage-'));
  let stderr = '';
  const browser = spawn(browserPath, [
    '--no-sandbox', '--disable-gpu', '--disable-background-networking',
    '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  browser.stderr.on('data', chunk => { stderr += chunk.toString().slice(0, 2000); });
  try {
    const portFile = path.join(profile, 'DevToolsActivePort');
    const port = await waitFor(() => {
      if (browser.exitCode !== null) throw new Error(`Chromium exited ${browser.exitCode}: ${stderr}`);
      if (!fs.existsSync(portFile)) return null;
      return Number(fs.readFileSync(portFile, 'utf8').split('\n')[0]);
    }, 'Chrome DevTools port');
    const target = await waitFor(async () => {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      return (await response.json()).find(item => item.type === 'page' && item.webSocketDebuggerUrl);
    }, 'Chrome page target');
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true });
      socket.addEventListener('error', reject, { once: true });
    });
    return { browser, profile, socket };
  } catch (error) {
    browser.kill();
    fs.rmSync(profile, { recursive: true, force: true });
    throw error;
  }
}

function client(socket) {
  let nextId = 0;
  const pending = new Map();
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (!message.id || !pending.has(message.id)) return;
    const { resolve, reject, timer } = pending.get(message.id);
    clearTimeout(timer);
    pending.delete(message.id);
    if (message.error) reject(new Error(`${message.error.message} (${message.error.code})`));
    else resolve(message.result);
  });
  function send(method, params = {}) {
    const id = ++nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP ${method} timed out`)); }, 15000);
      pending.set(id, { resolve, reject, timer });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evaluate(expression) {
    const response = await send('Runtime.evaluate', {
      expression, awaitPromise: true, returnByValue: true, userGesture: true,
    });
    if (response.exceptionDetails) {
      const detail = response.exceptionDetails.exception?.description || response.exceptionDetails.text;
      throw new Error(`Browser evaluation failed: ${detail}`);
    }
    return response.result.value;
  }
  return { send, evaluate };
}


async function run() {
  const { browser, profile, socket } = await launchBrowser();
  const { send, evaluate } = client(socket);
  try {
    await send('Page.enable');
    await send('Page.addScriptToEvaluateOnNewDocument', { source: "localStorage.setItem('shiti:builtin-test-75-v1:installed', '1');" });
    await send('Page.navigate', { url: pageUrl });
    await waitFor(() => evaluate('!!window.StudyStorage && !state.loading'), 'app ready');
    const fixture = { id: 'storage-idb', title: '虚构存储检查', questions: [
      { id: 'stable-question', kind: 'single', stem: '请选择甲。', options: [
        { key: 'A', text: '甲' }, { key: 'B', text: '乙' }], answer: ['A'], explanation: '虚构测试。' },
    ] };
    const before = await evaluate(`(async () => {
      const bank = await StudyStorage.saveBank(${JSON.stringify(fixture)});
      await StudyStorage.saveBank({...${JSON.stringify(fixture)}, id: 'untouched', title: '另一个题库'});
      const progress = { answers: {'stable-question': {selected:['B'], correct:false}},
        wrongMap: {'stable-question':{streak:2}}, wrongArchive: {'stable-question':{attempts:4,correctAttempts:3}},
        bookmarks:['stable-question'], exams:[{score:2,total:3}], lastIndex:0 };
      await StudyStorage.saveProgress(bank.id, progress);
      progress.answers['stable-question'].correct = true;
      progress.bookmarks.length = 0;
      return { bank, progress: await StudyStorage.getProgress(bank.id),
        fallback: localStorage.getItem('shuati-local-v1:banks') };
    })()`);
    assert.equal(before.fallback, null, 'must exercise IndexedDB, not localStorage fallback');
    assert.equal(before.progress.answers['stable-question'].correct, false, 'saved progress is an independent snapshot');
    assert.deepEqual(before.progress.bookmarks, ['stable-question']);
    const renamed = await evaluate(`(async () => {
      const bank = await StudyStorage.renameBank('storage-idb', '重命名后');
      return {bank, progress:await StudyStorage.getProgress('storage-idb')};
    })()`);
    assert.equal(renamed.bank.title, '重命名后');
    assert.deepEqual(renamed.bank.questions, before.bank.questions);
    assert.deepEqual(renamed.progress, before.progress);
    // Abort an actual IndexedDB transaction and verify the old saved value survives.
    const aborted = await evaluate(`(async () => {
      const nativePut = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function(value) {
        const result = nativePut.call(this, value);
        if (this.name === 'progress') this.transaction.abort();
        return result;
      };
      let rejected = false;
      try { await StudyStorage.saveProgress('storage-idb', {answers:{}, bookmarks:[]}); }
      catch (error) { rejected = true; }
      finally { IDBObjectStore.prototype.put = nativePut; }
      return {rejected, progress:await StudyStorage.getProgress('storage-idb')};
    })()`);
    assert.equal(aborted.rejected, true);
    assert.deepEqual(aborted.progress, before.progress, 'aborted writes must not partially replace learning records');
    await send('Page.reload');
    await waitFor(() => evaluate('!state.loading && !!state.bank'), 'saved bank after reload');
    assert.deepEqual(await evaluate("StudyStorage.getProgress('storage-idb')"), before.progress);
    const deleted = await evaluate(`(async () => {
      await loadBank('storage-idb'); startSession('practice'); retryQuestion(); updateSelection('A'); submitAnswer();
      await deleteBank('storage-idb'); await progressWrite;
      return { bank:await StudyStorage.getBank('storage-idb'), progress:await StudyStorage.getProgress('storage-idb'),
        untouched:await StudyStorage.getBank('untouched'), current:state.bank.id };
    })()`);
    assert.equal(deleted.bank, null);
    assert.equal(deleted.progress, null, 'queued answer writes cannot recreate deleted records');
    assert.equal(deleted.untouched.id, 'untouched');
    assert.equal(deleted.current, 'untouched');
    await send('Page.reload');
    await waitFor(() => evaluate('!state.loading && state.bank?.id === "untouched"'), 'remaining bank after reload');
    assert.equal(await evaluate("StudyStorage.getProgress('storage-idb')"), null);
    console.log('IndexedDB: snapshot isolation, rename IDs/records, aborted transaction rollback, restart persistence, queued-save deletion isolation OK');
  } finally {
    socket.close();
    const exited = new Promise(resolve => browser.once('exit', resolve));
    browser.kill();
    await Promise.race([exited, delay(3000)]);
    fs.rmSync(profile, { recursive:true, force:true });
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
