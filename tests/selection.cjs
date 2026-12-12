// Real layout check: SHITI_CHROME_BIN=/path/to/chrome-headless-shell node tests/layout.cjs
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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'shiti-layout-'));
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


// The options in this fixture are fictional and never packaged with the app.
const question = {kind:'multiple', stem:'请选择甲、乙、丙。', options:
  ['甲','乙','丙','丁','戊'].map((text,index)=>({key:String.fromCharCode(65+index),text})),
  answer:['A','B','C'], explanation:'甲、乙、丙是本题正确选项。'};
const bank = {id:'selection-fiction', title:'选择状态回归测试', questions:[question,
  {...question, kind:'single', stem:'请选择乙。', answer:['B']}]};

async function run() {
  const {browser,profile,socket} = await launchBrowser();
  const {send,evaluate} = client(socket);
  try {
    await send('Page.enable');
    await send('Runtime.enable');
    if (!process.argv.includes('--judgment')) await send('Page.addScriptToEvaluateOnNewDocument', { source: "localStorage.setItem('shiti:builtin-test-75-v1:installed', '1');" });
    await send('Emulation.setDeviceMetricsOverride',{width:320,height:900,deviceScaleFactor:1,mobile:true});
    await send('Page.navigate',{url:pageUrl});
    await waitFor(()=>evaluate('!!window.StudyStorage && !state.loading'),'app boot');
    await evaluate(`(async()=>{await StudyStorage.saveBank(${JSON.stringify(bank)});await loadBank('selection-fiction');})()`);
    for (const theme of ['light','dark']) {
      for (const mode of ['practice','random','exam']) {
        await evaluate(`(async()=>{
          await progressWrite;
          await StudyStorage.saveProgress('selection-fiction',{answers:{},wrongMap:{},bookmarks:[],lastIndex:0,exams:[]});
          await loadBank('selection-fiction');
          ShitiTheme.setPreference('${theme}');
          window.structuredClone = undefined;
        })()`);
        if (mode==='practice') await evaluate(`document.querySelector('[data-action=start-practice]').click()`);
        else {
          await evaluate(`document.querySelector('[data-action=open-${mode}-setup]').click()`);
          await evaluate(`document.querySelector('[name=singleCount]').value=0;
            document.querySelector('[name=multipleCount]').value=1;
            document.querySelector('[name=shuffleOptions]').checked=true;
            document.querySelector('[data-action=start-${mode}]').click();`);
        }
        const initial = await evaluate(`(() => {
          document.querySelector('[data-action=toggle-question-map]').click();
          window.selectionSession = document.querySelector('.session-page');
          window.selectionOptions = [...document.querySelectorAll('.option')];
          window.optionE = document.querySelector('.option[data-key=E]');
          window.optionEMutations = [];
          window.optionObserver = new MutationObserver(changes => window.optionEMutations.push(...changes));
          window.optionObserver.observe(window.optionE,{subtree:true,childList:true,attributes:true});
          scrollTo(0,100);
          return {scroll:scrollY, background:getComputedStyle(window.optionE).backgroundColor,
            height:window.optionE.getBoundingClientRect().height};
        })()`);
        for (const key of ['A','B','C']) {
          await evaluate(`(() => {const button=document.querySelector('.option[data-key=${key}]');button.focus({preventScroll:true});button.click();})()`);
          const measured=await evaluate(`({sameSession:window.selectionSession===document.querySelector('.session-page'),
            sameOptions:window.selectionOptions.every((option,index)=>option===document.querySelectorAll('.option')[index]),
            selected:[...document.querySelectorAll('.option.selected')].map(option=>option.dataset.key),
            focus:document.activeElement.dataset.key,scroll:scrollY,
            sameE:window.optionE===document.querySelector('.option[data-key=E]'),
            eMutations:window.optionEMutations.length,
            background:getComputedStyle(document.querySelector('.option[data-key=E]')).backgroundColor,
            mapAnswered:document.querySelector('.number-btn.current').classList.contains('answered')})`);
          assert.equal(measured.sameE,true,`${theme} ${mode}: selecting ${key} must keep option E mounted`);
          assert.equal(measured.sameSession,true,`${theme} ${mode}: selecting should not replace the session`);
          assert.equal(measured.sameOptions,true,`${theme} ${mode}: option nodes must stay mounted`);
          assert.equal(measured.focus,key,`${theme} ${mode}: selected option keeps focus`);
          assert.ok(Math.abs(measured.scroll-initial.scroll)<2,`${theme} ${mode}: selecting moved the viewport`);
          assert.equal(measured.background,initial.background,`${theme} ${mode}: E changed appearance`);
          assert.equal(measured.eMutations,0,`${theme} ${mode}: untouched E must not be rewritten`);
          assert.deepEqual(measured.selected,['A','B','C'].slice(0,key.charCodeAt(0)-64));
          assert.equal(measured.mapAnswered,true);
        }
        await evaluate(`document.querySelector('.option[data-key=B]').click()`);
        assert.deepEqual(await evaluate(`[...document.querySelectorAll('.option.selected')].map(option=>option.dataset.key)`),['A','C']);
        await evaluate(`document.querySelector('.option[data-key=B]').click()`);
        assert.deepEqual(await evaluate(`[...document.querySelectorAll('.option.selected')].map(option=>option.dataset.key)`),['A','B','C']);
        // Match the visible content, including when option shuffling is on.
        await evaluate(`(() => {
          window.optionObserver.disconnect();
          for(const button of document.querySelectorAll('.option.selected')) button.click();
          window.chosenQuestionId=currentQuestion().id;
          for(const key of currentQuestion().answer) document.querySelector('.option[data-key="'+key+'"]').click();
          if(state.mode==='exam') document.querySelector('[data-action=finish-session]').click();
          else document.querySelector('[data-action=submit-answer]').click();
        })()`);
        assert.equal(await evaluate(`state.mode==='exam'?state.view==='results':!!document.querySelector('.answer-panel.right-panel')`),true);
        const saved=await evaluate(`(async()=>{await progressWrite;return (await StudyStorage.getProgress('selection-fiction')).answers[window.chosenQuestionId];})()`);
        assert.equal(saved.correct,true);
        assert.deepEqual(saved.selected.sort(),['A','B','C']);
        console.log(`selection ${theme} ${mode}: stable option E, focus/scroll, toggle, map and grading OK`);
      }
    }
  } finally { socket.close(); browser.kill(); fs.rmSync(profile,{recursive:true,force:true}); }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
