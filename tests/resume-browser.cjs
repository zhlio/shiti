// Real reload and renderer-crash recovery: node tests/resume-browser.cjs (SHITI_CHROME_BIN optional).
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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'shiti-resume-'));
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
  let nextId = 0, crashCount = 0;
  const pending = new Map();
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.method === 'Inspector.targetCrashed') {
      crashCount++;
      for (const item of pending.values()) { clearTimeout(item.timer); item.reject(new Error('Renderer crashed')); }
      pending.clear();
    }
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
  return { send, evaluate, crashes: () => crashCount };
}



const questions = [
  {id:'s1',kind:'single',stem:'虚构单选一',options:[{key:'A',text:'甲'},{key:'B',text:'乙'},{key:'C',text:'丙'}],answer:['B'],explanation:'虚构解析'},
  {id:'m1',kind:'multiple',stem:'虚构多选',options:[{key:'A',text:'甲'},{key:'B',text:'乙'},{key:'C',text:'丙'}],answer:['A','C'],explanation:'虚构解析'},
  {id:'j1',kind:'judgment',stem:'虚构判断',options:[{key:'A',text:'正确'},{key:'B',text:'错误'}],answer:['A'],explanation:'虚构解析'},
  {id:'s2',kind:'single',stem:'虚构单选二',options:[{key:'A',text:'甲'},{key:'B',text:'乙'}],answer:['A'],explanation:'虚构解析'},
];
const baseProgress = {answers:{},wrongMap:{s1:{streak:0},m1:{streak:0}},
  wrongArchive:{s1:{attempts:0,correctAttempts:0},m1:{attempts:0,correctAttempts:0}},bookmarks:['s1','m1'],lastIndex:0,exams:[]};
async function run() {
  const {browser,profile,socket}=await launchBrowser();
  const connection=client(socket),{send,evaluate}=connection;
  async function ready(bankId) {
    await waitFor(()=>evaluate(`typeof state !== 'undefined' && !state.loading && ${bankId ? `state.bank?.id === ${JSON.stringify(bankId)}` : 'true'}`),'loaded app');
  }
  async function reload(bankId) {
    const before=await evaluate('window.resumeTestDocument');
    await send('Page.reload');
    await waitFor(()=>evaluate(`window.resumeTestDocument && window.resumeTestDocument !== ${JSON.stringify(before)}`),'new document');
    await ready(bankId);
  }
  async function createBank(id) {
    await evaluate(`(async()=>{
      await StudyStorage.saveBank({id:${JSON.stringify(id)},title:'虚构续答测试',questions:${JSON.stringify(questions)}});
      await StudyStorage.saveProgress(${JSON.stringify(id)},${JSON.stringify(baseProgress)});
      state.banks=await repository.listBanks();
      await loadBank(${JSON.stringify(id)});
    })()`);
  }
  async function begin(mode) {
    await evaluate(`(()=>{
      const mode=${JSON.stringify(mode)};
      if(mode==='random'||mode==='exam') {
        openSetup(mode+'-setup');
        for(const [name,value] of Object.entries({singleCount:2,multipleCount:1,judgmentCount:1,singleScore:2.5,multipleScore:3,judgmentScore:4})) {
          const input=document.querySelector('[name='+name+']');if(input)input.value=value;
        }
        document.querySelector('[name=shuffleOptions]').checked=true;
        if(mode==='exam')startExam();else startRandom();
      } else startSession(mode);
    })()`);
  }
  const capture = `({mode:state.mode,index:state.index,questions:state.sessionQuestions.map(q=>({id:q.id,options:q.options,answer:q.answer})),responses:state.responses,revealed:state.revealed,progress:state.progress})`;
  try {
    await send('Page.enable');await send('Inspector.enable');
    await send('Page.addScriptToEvaluateOnNewDocument',{source:"window.resumeTestDocument=String(Date.now())+Math.random();localStorage.setItem('shiti:builtin-test-75-v1:installed','1');"});
    await send('Page.navigate',{url:pageUrl});await ready();
    for(const mode of ['practice','random','exam','memorize','wrong','archive','bookmarks']) {
      const id='resume-'+mode;await createBank(id);await begin(mode);
      await evaluate(`(()=>{
        if(state.mode!=='memorize'){
          for(const key of study.currentQuestion().answer)updateSelection(key);
          if(state.mode!=='exam')submitAnswer();
        }
        const multiple=state.sessionQuestions.findIndex(q=>q.kind==='multiple');jumpQuestion(multiple);
        if(state.mode!=='memorize')updateSelection(study.currentQuestion().answer[0]);
      })()`);
      await evaluate('repository.whenIdle()');
      const expected=await evaluate(capture);
      await reload(id);
      assert.equal(await evaluate('state.view'),'home');
      assert.equal(await evaluate('!!document.querySelector("[data-action=resume-session]")'),true,mode+' resumes through overview');
      const restored=await evaluate(capture);
      assert.deepEqual(restored,expected,mode+' keeps order/options/answers/reveal/progress');
      await evaluate('document.querySelector("[data-action=resume-session]").click()');
      assert.equal(await evaluate('state.index'),expected.index);
      if(!['exam','memorize'].includes(mode)) {
            await evaluate('jumpQuestion(0);submitAnswer()');
        // Sequential navigation updates lastIndex, but it must not register the first answer again.
        assert.deepEqual(await evaluate('state.progress.answers'),expected.progress.answers);
        assert.deepEqual(await evaluate('state.progress.wrongMap'),expected.progress.wrongMap);
        assert.deepEqual(await evaluate('state.progress.wrongArchive'),expected.progress.wrongArchive);
      }
      await evaluate('finishSession(true);repository.whenIdle()');
      assert.equal(await evaluate('(async()=> (await StudyStorage.getProgress(state.bank.id)).session)()'),null);
      if(mode==='exam')assert.deepEqual(await evaluate('[state.examResult.score,state.examResult.total]'),[2.5,12]);
      await reload(id);
      assert.equal(await evaluate('!!document.querySelector("[data-action=resume-session]")'),false,mode+' completion remains cleared');
      console.log('reload '+mode+': draft/reveal/order/statistics and completion OK');
    }
    // Bank switching persists independent rounds, including a partially chosen multiple answer.
    await createBank('switch-a');await begin('random');
    await evaluate("jumpQuestion(state.sessionQuestions.findIndex(q=>q.kind==='multiple'));updateSelection(study.currentQuestion().answer[0]);repository.whenIdle()");
    const bankA=await evaluate(capture);
    await evaluate(`StudyStorage.saveBank({id:'switch-b',title:'另一虚构题库',questions:${JSON.stringify(questions)}})`);
    await evaluate("selectBank('switch-b')");await begin('memorize');await evaluate('jumpQuestion(2);repository.whenIdle()');
    await evaluate("selectBank('switch-a')");assert.deepEqual(await evaluate(capture),bankA);
    await evaluate("selectBank('switch-b')");assert.equal(await evaluate('state.index'),2);assert.equal(await evaluate('state.mode'),'memorize');
    console.log('switch banks: separate unfinished sessions OK');

    // Keep the browser process and profile, but kill its renderer without a pagehide event.
    // This uses the production synchronous localStorage checkpoint fallback. Android's
    // Java AtomicFile implementation is covered by the separate native tests.
    await createBank('crash-bank');await begin('random');
    await evaluate("jumpQuestion(state.sessionQuestions.findIndex(q=>q.kind==='multiple'));repository.whenIdle()");
    const diskBefore=await evaluate("StudyStorage.getProgress('crash-bank')");
    await evaluate(`(()=>{
      localStorage.removeItem('resume-test-pagehide');
      addEventListener('pagehide',()=>localStorage.setItem('resume-test-pagehide','called'));
      StudyStorage.saveProgress=()=>new Promise(()=>{});
      jumpQuestion(0);
      updateSelection(study.currentQuestion().options.find(option=>!study.currentQuestion().answer.includes(option.key)).key);
      submitAnswer();
      jumpQuestion(state.sessionQuestions.findIndex(q=>q.kind==='multiple'));
      updateSelection(study.currentQuestion().answer[0]);
    })()`);
    const crashExpected=await evaluate(capture);
    assert.deepEqual(await evaluate("StudyStorage.getProgress('crash-bank')"),diskBefore,'IndexedDB still holds the pre-selection session');
    assert.ok(await evaluate("JSON.parse(localStorage.getItem('shiti:checkpoint:crash-bank')).progress.session.responses.m1.length"));
    const crashCount=connection.crashes();
    const crashCommand=send('Page.crash').catch(()=>{});
    await waitFor(()=>connection.crashes()>crashCount,'renderer crash',10000);await crashCommand;
    await send('Page.reload');await ready('crash-bank');
    assert.equal(await evaluate("localStorage.getItem('resume-test-pagehide')"),null,'no pagehide checkpoint was available');
    assert.equal(await evaluate('state.view'),'home');
    assert.equal(await evaluate('!!document.querySelector("[data-action=resume-session]")'),true);
    assert.deepEqual(await evaluate(capture),crashExpected,'the synchronous checkpoint alone recovers the last uncommitted selection');
    await evaluate('resumeSession()');
    assert.equal(await evaluate('document.querySelectorAll(".option.selected").length'),1);
    await evaluate('jumpQuestion(0);submitAnswer()');
    assert.deepEqual(await evaluate('state.progress.wrongMap'),crashExpected.progress.wrongMap,
      'crash recovery must not grade the already submitted wrong answer twice');
    assert.deepEqual(await evaluate('state.progress.wrongArchive'),crashExpected.progress.wrongArchive);
    console.log('renderer crash with blocked IndexedDB: synchronous checkpoint recovers draft without pagehide OK');
  } finally {socket.close();await closeBrowser(browser,profile);}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
