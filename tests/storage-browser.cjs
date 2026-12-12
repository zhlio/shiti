// Real IndexedDB regression: node tests/storage-browser.cjs (SHITI_CHROME_BIN optional).
// Uses a fresh browser profile and a fictional bank; no test questions ship in the app.
const assert = require('node:assert/strict');
const { closeBrowser } = require('./browser-process.cjs');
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
    '--no-sandbox', '--disable-gpu', '--disable-background-networking', '--enable-precise-memory-info',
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
    await closeBrowser(browser, profile);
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
    const listed = await evaluate('StudyStorage.listBanks()');
    assert.equal(listed.find(bank => bank.id === 'storage-idb').title, '重命名后');
    assert.ok(listed.every(bank => !Object.hasOwn(bank, 'questions')),
      'bank picker receives metadata without question bodies');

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
      await deleteBank('storage-idb'); await repository.whenIdle();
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
    if (process.argv.includes('--benchmark')) {
      await evaluate(`(async () => {
        for (let bank = 0; bank < 12; bank++) {
          await StudyStorage.saveBank({id:'large-' + bank, title:'大题库' + bank,
            created_at:new Date(1700000000000 + bank * 1000).toISOString(),
            questions:Array.from({length:1000}, (_, index) => ({
              kind:index % 3 === 0 ? 'multiple' : index % 3 === 1 ? 'single' : 'judgment',
              stem:'虚构长题干'.repeat(100) + bank + ':' + index,
              options:[{key:'A',text:'甲'},{key:'B',text:'乙'}], answer:['A'],
              explanation:'虚构解析'.repeat(60) + index,
            }))});
        }
      })()`);
      await send('HeapProfiler.collectGarbage');
      const legacy = await evaluate(`(async () => {
        const started = performance.now();
        const db = await new Promise((resolve,reject) => {
          const request = indexedDB.open('shuati-local-v1');
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        try {
          const banks = await new Promise((resolve,reject) => {
            const request = db.transaction('banks').objectStore('banks').getAll();
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
          });
          window.benchmarkLegacySummaries = banks.map(({questions,...metadata}) => metadata)
            .sort((a,b) => b.created_at.localeCompare(a.created_at));
          return {elapsedMs:performance.now()-started, heapBytes:performance.memory.usedJSHeapSize,
            materializedQuestions:banks.reduce((sum,bank) => sum+bank.questions.length,0)};
        } finally {db.close();}
      })()`);
      await send('HeapProfiler.collectGarbage');
      const streamed = await evaluate(`(async () => {
        const prototype = IDBCursorWithValue.prototype;
        const descriptor = Object.getOwnPropertyDescriptor(prototype,'value');
        let maxBankQuestions = 0, peakHeapBytes = performance.memory.usedJSHeapSize;
        Object.defineProperty(prototype,'value',{...descriptor,get() {
          const value = descriptor.get.call(this);
          maxBankQuestions = Math.max(maxBankQuestions,value.questions?.length || 0);
          peakHeapBytes = Math.max(peakHeapBytes,performance.memory.usedJSHeapSize);
          return value;
        }});
        const started = performance.now();
        try {
          const summaries = await StudyStorage.listBanks();
          return {elapsedMs:performance.now()-started,heapBytes:peakHeapBytes,maxBankQuestions,
            summaries, expected:window.benchmarkLegacySummaries};
        } finally {Object.defineProperty(prototype,'value',descriptor);}
      })()`);
      assert.deepEqual(streamed.summaries, streamed.expected,
        'large-library titles, order and type counts must match the previous bulk read');
      const largeSummary = streamed.summaries.find(bank => bank.id === 'large-0');
      assert.deepEqual([largeSummary.single_count, largeSummary.multiple_count, largeSummary.judgment_count], [333,334,333]);
      assert.equal(legacy.materializedQuestions, 12001);
      assert.equal(streamed.maxBankQuestions, 1000);
      const {summaries,expected,...metrics} = streamed;
      console.log(JSON.stringify({largeLibraryBanks:summaries.length, legacyBulkRead:legacy,
        cursorMetadata:metrics, note:'Browser measurements are diagnostic, not timing pass/fail thresholds.'}));
    }

  } finally {
    socket.close();
    await closeBrowser(browser, profile);
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
