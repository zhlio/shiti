// Atomic IndexedDB backup restore: node tests/backup-storage-browser.cjs.
// Uses a fresh browser profile and a fictional bank; no test questions ship in the app.
const assert = require('node:assert/strict');
const JSZip = require('../static/vendor/jszip.min.js');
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
  const {browser,profile,socket}=await launchBrowser();
  const {send,evaluate}=client(socket);
  try {
    await send('Page.enable');
    await send('Page.addScriptToEvaluateOnNewDocument',{source:"localStorage.setItem('shiti:builtin-test-75-v1:installed','1');"});
    await send('Page.navigate',{url:pageUrl});
    await waitFor(()=>evaluate('!!window.StudyStorage && !state.loading'),'app ready');
    const fixture={id:'atomic-existing',title:'原有题库',questions:[{id:'atomic-q1',kind:'single',stem:'请选择甲。',options:[{key:'A',text:'甲'},{key:'B',text:'乙'}],answer:['A'],explanation:'虚构测试。'}]};
    const before=await evaluate(`(async()=>{
      const bank=await StudyStorage.saveBank(${JSON.stringify(fixture)});
      await StudyStorage.saveProgress(bank.id,{answers:{'atomic-q1':{selected:['B'],correct:false}},bookmarks:['atomic-q1']});
      await StudyStorage.saveBank({...bank,id:'unrelated',title:'无关题库'});
      return await StudyStorage.exportData();
    })()`);
    assert.equal(await evaluate("localStorage.getItem('shuati-local-v1:snapshot')"),null,'Use real IndexedDB');
    const imported=JSON.parse(JSON.stringify(before.find(entry=>entry.bank.id==='atomic-existing')));
    imported.bank.title='备份题库';imported.progress.bookmarks=[];
    const added={bank:{...imported.bank,id:'atomic-added',title:'新增备份库'},progress:{answers:{},bookmarks:[]}};
    const entries=[imported,added];
    const error=await evaluate(`(async()=>{
      const original=IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put=function(value){
        if(this.name==='progress' && value.bankId==='atomic-added')throw new DOMException('injected failure','DataError');
        return original.call(this,value);
      };
      try {await StudyStorage.restoreData(${JSON.stringify(entries)},{overwrite:true});return null;}
      catch(error){return error.message;}
      finally {IDBObjectStore.prototype.put=original;}
    })()`);
    assert.match(error,/injected failure/);
    assert.deepEqual(await evaluate('StudyStorage.exportData()'),before,'Failure after earlier puts rolls back all banks and progress');
    const skipped=await evaluate(`StudyStorage.restoreData(${JSON.stringify(entries)})`);
    assert.deepEqual(skipped,{added:1,updated:0,skipped:1});
    const retained=await evaluate(`StudyStorage.getBank('atomic-existing')`);
    assert.equal(retained.title,'原有题库');
    assert.deepEqual(await evaluate(`StudyStorage.getProgress('atomic-existing')`),before.find(entry=>entry.bank.id==='atomic-existing').progress);
    const replaced=await evaluate(`StudyStorage.restoreData(${JSON.stringify([imported])},{overwrite:true})`);
    assert.deepEqual(replaced,{added:0,updated:1,skipped:0});
    assert.equal((await evaluate(`StudyStorage.getBank('atomic-existing')`)).title,'备份题库');
    assert.deepEqual(await evaluate(`StudyStorage.getProgress('atomic-existing')`),imported.progress);
    assert.equal((await evaluate(`StudyStorage.getBank('unrelated')`)).title,'无关题库');
    await send('Page.reload');
    await waitFor(()=>evaluate('!!window.StudyStorage && !state.loading'),'restored app after reload');
    assert.equal((await evaluate(`StudyStorage.getBank('atomic-added')`)).title,'新增备份库');
    assert.deepEqual(await evaluate(`StudyStorage.getProgress('atomic-existing')`),imported.progress);
    const noProgress={bank:imported.bank,progress:null};
    await evaluate(`StudyStorage.restoreData(${JSON.stringify([noProgress])},{overwrite:true})`);
    assert.equal(await evaluate(`StudyStorage.getProgress('atomic-existing')`),null);
    assert.ok(await evaluate(`StudyStorage.getBank('unrelated')`));
    const zip=new JSZip();
    const lines=['1. 【单选题】选择甲。','A. 甲','B. 乙','答案：A','2. 【多选题】选择甲乙。','A. 甲','B. 乙','C. 丙','答案：AB','3. 【判断题】甲是甲。','答案：正确'];
    zip.file('word/document.xml','<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+lines.map(line=>'<w:p><w:r><w:t>'+line+'</w:t></w:r></w:p>').join('')+'</w:body></w:document>');
    const docx=await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'});
    const roundTrip=await evaluate(`(async()=>{
      const bytes=Uint8Array.from(atob(${JSON.stringify(docx.toString('base64'))}),c=>c.charCodeAt(0));
      const parsed=await QuestionImporter.parseDocument(new File([bytes],'实际解析.docx'));
      const imported=await repository.importBank(parsed,'实际解析.docx');
      const builtin=await StudyStorage.saveBank(window.ShitiBuiltinBank);
      const exported=await StudyStorage.exportData();
      const restored=ShitiBackup.parse(ShitiBackup.stringify(exported,{appearance:'dark',activeBankId:imported.id}));
      return {imported:imported.questions,importedRestored:restored.banks.find(entry=>entry.bank.id===imported.id).bank.questions,
        builtin:builtin.questions,builtinRestored:restored.banks.find(entry=>entry.bank.id===builtin.id).bank.questions};
    })()`);
    assert.deepEqual(roundTrip.importedRestored,roundTrip.imported);
    assert.equal(roundTrip.imported.length,3);
    assert.deepEqual(roundTrip.builtinRestored,roundTrip.builtin);
    assert.equal(roundTrip.builtin.length,75);
    console.log('backup IndexedDB: consistent export, atomic rollback, conflict policy, restart and actual DOCX/built-in round trips OK');
  } finally {socket.close();await closeBrowser(browser,profile);}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
