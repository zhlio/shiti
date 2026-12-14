// Real layout check: SHITI_CHROME_BIN=/path/to/chrome-headless-shell node tests/features-ui.cjs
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


const fixtureQuestion={kind:'multiple',stem:'选择甲乙。',options:[{key:'A',text:'甲'},{key:'B',text:'乙'},{key:'C',text:'丙'}],answer:['A','B'],explanation:'虚构功能测试题。'};

async function fitDialog(evaluate,width,height) {
  const box=await evaluate(`(() => {
    const dialog=document.querySelector('.ui-dialog'), r=dialog.getBoundingClientRect();
    return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:document.documentElement.scrollWidth,
      overflow:dialog.scrollWidth-dialog.clientWidth,close:!!dialog.querySelector('[data-action="cancel-dialog"], [data-action="backup-home"]')};
  })()`);
  assert.ok(box.left>=-1&&box.right<=width+1&&box.top>=-1&&box.bottom<=height+1&&box.width<=width+1&&box.overflow<=1&&box.close,'dialog fits '+JSON.stringify(box));
}
async function openBackup(evaluate) {
  await evaluate(`(() => {
    const button=document.querySelector('[data-action="open-backup"]');
    const trigger=document.querySelector('.sidebar-open [data-action="open-backup"]') || document.querySelector('[data-action="finish-session"]') || document.querySelector('.topbar-upload');
    trigger.focus({preventScroll:true});window.backupFocusAction=trigger.dataset.action;button.click();
  })()`);
  assert.equal(await evaluate('state.dialog?.type'),'backup');
}
async function uploadBackup(evaluate,text) {
  await evaluate(`(() => {
    const transfer=new DataTransfer();transfer.items.add(new File([${JSON.stringify(text)}],'fiction-backup.json',{type:'application/json'}));
    const input=document.getElementById('backup-file-input');input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));
  })()`);
  await waitFor(()=>evaluate(`!backupBusy && (state.dialog?.type==='backup-restore' || !!state.dialog?.error)`),'backup preview');
}
async function checkBackup(evaluate,send,width,height,theme) {
  await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
  const id=`backup-ui-${theme}-${width}`;
  const fixture={id,title:'本机题库 '+id,questions:[fixtureQuestion,{...fixtureQuestion,stem:'第二题。'}]};
  const remote=await evaluate(`(async () => {
    await repository.whenIdle();
    const bank=await StudyStorage.saveBank(${JSON.stringify(fixture)});
    await StudyStorage.saveBank({id:${JSON.stringify(id+'-sibling')},title:'保留其他题库',questions:bank.questions});
    state.banks=await StudyStorage.listBanks();await loadBank(bank.id);ShitiTheme.setPreference('${theme}');startSession('practice');
    document.querySelector('.option[data-key="A"]').click();scrollTo({top:100,behavior:'instant'});
    window.beforeBackupSession=document.querySelector('.session-page');
    window.beforeBackup={index:state.index,responses:JSON.stringify(state.responses),revealed:JSON.stringify(state.revealed),scroll:scrollY};
    const replacement=JSON.parse(JSON.stringify(bank));replacement.title='备份中的题库';replacement.questions[0].stem='从备份恢复的新题干';
    const added=JSON.parse(JSON.stringify(bank));added.id=${JSON.stringify(id+'-added')};added.title='备份新增题库';
    return ShitiBackup.stringify([{bank:replacement,progress:null},{bank:added,progress:null}],{appearance:'${theme}',activeBankId:bank.id});
  })()`);
  await openBackup(evaluate);await fitDialog(evaluate,width,height);
  const originalBanks=await evaluate(`(async()=>JSON.stringify((await StudyStorage.exportData()).map(entry=>entry.bank)))()`);
  await uploadBackup(evaluate,'{"format":"unknown"}');
  assert.equal(await evaluate('state.dialog.type'),'backup');
  assert.ok(await evaluate('state.dialog.error'));
  assert.equal(await evaluate(`(async()=>JSON.stringify((await StudyStorage.exportData()).map(entry=>entry.bank)))()`),originalBanks,'bad file never changes banks');
  for(const status of ['cancelled','error','saved']) {
    const calls=await evaluate('window.nativeExports.length');
    await evaluate(`document.querySelector('[data-action="export-backup"]').click()`);
    await waitFor(()=>evaluate(`window.nativeExports.length===${calls+1}`),'native export request');
    assert.equal(await evaluate('backupBusy && state.dialog.busy'),true);
    const exported=await evaluate(`(() => {const value=JSON.parse(window.nativeExports.at(-1).text);const entry=value.banks.find(item=>item.bank.id===${JSON.stringify(id)});return {format:value.format,name:window.nativeExports.at(-1).name,session:entry.progress.session};})()`);
    assert.equal(exported.format,'shiti-backup');assert.match(exported.name,/\.json$/);
    assert.ok(exported.session,'unfinished session is included in backup');
    await evaluate('ShitiNavigation.back()');assert.equal(await evaluate('state.dialog.type'),'backup','busy export cannot be dismissed');
    await evaluate(`ShitiBackupUI.exportFinished('${status}','保存位置无法写入 <script>window.backupInjected=1</script>')`);
    assert.equal(await evaluate('backupBusy || state.dialog.busy'),false);
    assert.equal(await evaluate('document.querySelector("[data-action=cancel-dialog]").disabled'),false);
    assert.equal(await evaluate('!!window.backupInjected'),false);
    if(status==='error') assert.ok(await evaluate('state.dialog.error'));
    else assert.ok(await evaluate('state.dialog.status'));
  }
  // Cancelling a parsed backup and returning from its preview must not alter the round.
  await uploadBackup(evaluate,remote);assert.equal(await evaluate('state.dialog.type'),'backup-restore');
  await fitDialog(evaluate,width,height);
  assert.equal(await evaluate('document.getElementById("backup-overwrite").checked'),false);
  if(width===320) {const screenshot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync('/tmp/shiti-backup-'+theme+'.png',Buffer.from(screenshot.data,'base64'));}
  await evaluate(`document.querySelector('[data-action="backup-home"]').click()`);
  assert.equal(await evaluate('state.dialog.type'),'backup');
  await evaluate('ShitiNavigation.back()');
  const cancelled=await evaluate(`({closed:!state.dialog,sameSession:window.beforeBackupSession===document.querySelector('.session-page'),
    sameAnswers:window.beforeBackup.responses===JSON.stringify(state.responses),sameRevealed:window.beforeBackup.revealed===JSON.stringify(state.revealed),
    index:state.index,scrollDelta:scrollY-window.beforeBackup.scroll,focused:document.activeElement.dataset.action,
    chosen:[...document.querySelectorAll('.option.selected')].map(item=>item.dataset.key)})`);
  assert.equal(cancelled.closed,true);assert.equal(cancelled.sameSession,true);assert.equal(cancelled.sameAnswers,true);assert.equal(cancelled.sameRevealed,true);
  assert.equal(cancelled.index,0);assert.ok(Math.abs(cancelled.scrollDelta)<2);assert.equal(cancelled.focused,await evaluate('window.backupFocusAction'));assert.deepEqual(cancelled.chosen,['A']);
  await openBackup(evaluate);await uploadBackup(evaluate,remote);await evaluate(`document.querySelector('[data-action="restore-backup"]').click()`);
  await waitFor(()=>evaluate(`!state.dialog && state.bank?.id===${JSON.stringify(id)} && state.view==='home'`),'preserving restore');
  const preserved=await evaluate(`(async()=>({bank:(await StudyStorage.getBank(${JSON.stringify(id)})).title,
    added:(await StudyStorage.getBank(${JSON.stringify(id+'-added')})).title,
    sibling:(await StudyStorage.getBank(${JSON.stringify(id+'-sibling')})).title,
    resumed:state.suspendedSession,responses:JSON.stringify(state.responses)}))()`);
  assert.equal(preserved.bank,fixture.title);assert.equal(preserved.added,'备份新增题库');assert.equal(preserved.sibling,'保留其他题库');
  assert.equal(preserved.resumed,true,'default restore retains local unfinished session');
  assert.equal(preserved.responses,await evaluate('window.beforeBackup.responses'));
  await openBackup(evaluate);await uploadBackup(evaluate,remote);
  await evaluate(`document.getElementById('backup-overwrite').click();document.querySelector('[data-action="restore-backup"]').click()`);
  await waitFor(()=>evaluate(`!state.dialog && state.bank?.title==='备份中的题库'`),'overwrite restore');
  const replaced=await evaluate(`(async()=>({title:state.bank.title,stem:state.questions[0].stem,suspended:state.suspendedSession,
    answers:Object.keys(state.progress.answers).length,sibling:(await StudyStorage.getBank(${JSON.stringify(id+'-sibling')})).title}))()`);
  assert.equal(replaced.stem,'从备份恢复的新题干');assert.equal(replaced.suspended,false);assert.equal(replaced.answers,0);assert.equal(replaced.sibling,'保留其他题库');
  console.log(`backup UI ${width}x${height} ${theme}: export statuses, bad file, cancel/back, keep/replace and unfinished session OK`);
}

async function checkLargeBank(evaluate,send,width,height,theme) {
  await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
  await evaluate(`(async()=>{
    await repository.whenIdle();
    if(!await StudyStorage.getBank('features-large')) {
      const kinds=['single','multiple','judgment'];
      await StudyStorage.saveBank({id:'features-large',title:'一万零二题混合虚构题库',questions:Array.from({length:10002},(_,index)=>{
        const kind=kinds[index%3];return {id:'large-'+index,kind,stem:'虚构题 '+index,
          options:kind==='judgment'?[{key:'A',text:'正确'},{key:'B',text:'错误'}]:[{key:'A',text:'甲'},{key:'B',text:'乙'},{key:'C',text:'丙'}],
          answer:kind==='multiple'?['A','B']:['A'],explanation:'仅用于分页验证。'};
      })});
    }
    state.banks=await StudyStorage.listBanks();await loadBank('features-large');ShitiTheme.setPreference('${theme}');
    startSession('practice');jumpQuestion(0);if(state.revealed[currentQuestion().id])retryQuestion();
    document.querySelector('.option[data-key="A"]').click();document.querySelector('[data-action="toggle-question-map"]').click();
  })()`);
  assert.equal(await evaluate('state.sessionQuestions.length'),10002);
  const count=await evaluate(`({numbers:document.querySelectorAll('.number-btn').length,nodes:document.querySelectorAll('*').length,
    groups:[...document.querySelectorAll('.question-type-group')].map(group=>group.querySelectorAll('.number-btn').length),width:document.documentElement.scrollWidth})`);
  assert.deepEqual(count.groups,[60,60,60]);assert.equal(count.numbers,180);assert.ok(count.nodes<1800,'large bank does not create 10k DOM buttons');assert.ok(count.width<=width+1);
  const before=await evaluate(`(() => {
    window.largeQuestion=document.querySelector('.question-card');window.largeOptions=[...document.querySelectorAll('.option')];
    scrollTo({top:110,behavior:'instant'});
    const page=document.querySelector('[data-action="map-page"][data-kind="single"][data-page="1"]');page.focus({preventScroll:true});
    return {index:state.index,responses:JSON.stringify(state.responses),scroll:scrollY};
  })()`);
  await evaluate(`document.querySelector('[data-action="map-page"][data-kind="single"][data-page="1"]').click()`);
  const paged=await evaluate(`({sameCard:window.largeQuestion===document.querySelector('.question-card'),
    sameOptions:window.largeOptions.every((node,index)=>node===document.querySelectorAll('.option')[index]),index:state.index,
    responses:JSON.stringify(state.responses),scroll:scrollY,focus:document.activeElement.dataset.action,
    first:document.querySelector('[data-question-kind="single"] .number-btn').textContent})`);
  assert.equal(paged.sameCard,true);assert.equal(paged.sameOptions,true);assert.equal(paged.index,before.index);assert.equal(paged.responses,before.responses);
  assert.equal(paged.focus,'map-page');assert.ok(Math.abs(paged.scroll-before.scroll)<2);assert.equal(paged.first,'61');
  await evaluate(`document.querySelector('[data-question-kind="single"] .number-btn').click()`);
  assert.equal(await evaluate('currentQuestion().id'),'large-180','single question 61 maps to original global index 180');
  for(const [kind,number,index] of [['multiple',123,367],['judgment',3334,10001]]) {
    await evaluate(`(() => {const form=document.querySelector('form[data-jump-kind="${kind}"]');form.elements.questionNumber.value='${number}';form.requestSubmit();})()`);
    assert.equal(await evaluate('currentQuestion().id'),'large-'+index,kind+' direct jump maps type-relative numbering');
    assert.equal(await evaluate(`document.querySelector('.number-btn.current').textContent`),String(number));
  }
  await evaluate(`finishSession(true)`);
  assert.equal(await evaluate('state.view'),'results');assert.equal(await evaluate('document.querySelectorAll(".review-number").length'),60);
  const reviewBefore=await evaluate(`(() => {window.largeReview=document.querySelector('.question-card');scrollTo({top:100,behavior:'instant'});const button=document.querySelector('[data-action="review-page"][data-page="1"]');button.focus({preventScroll:true});return {scroll:scrollY,index:state.reviewIndex};})()`);
  await evaluate(`document.querySelector('[data-action="review-page"][data-page="1"]').click()`);
  const review=await evaluate(`({same:window.largeReview===document.querySelector('.question-card'),index:state.reviewIndex,scroll:scrollY,focus:document.activeElement.dataset.action,first:document.querySelector('.review-number').textContent})`);
  assert.equal(review.same,true);assert.equal(review.index,reviewBefore.index);assert.ok(Math.abs(review.scroll-reviewBefore.scroll)<2);assert.equal(review.focus,'review-page');assert.equal(review.first,'61');
  await evaluate(`document.querySelector('.review-number').click()`);assert.equal(await evaluate('state.reviewIndex'),60);
  await evaluate(`(() => {const form=document.querySelector('form[data-review-jump]');form.elements.questionNumber.value='10002';form.requestSubmit();})()`);
  assert.equal(await evaluate('state.reviewIndex'),10001);assert.match(await evaluate('document.querySelector(".question-title h2").textContent'),/10001/);
  assert.equal(await evaluate('document.querySelectorAll(".review-number").length'),42,'last review page has only remaining questions');
  assert.ok(await evaluate('document.querySelectorAll("*").length<1500'));
  // Returning to another bank must invalidate the grouped question cache.
  const cache=await evaluate(`(async()=>{await repository.whenIdle();await StudyStorage.saveBank({id:'features-small',title:'小库',questions:[${JSON.stringify(fixtureQuestion)}]});await loadBank('features-small');startSession('practice');document.querySelector('[data-action="toggle-question-map"]').click();return {count:document.querySelectorAll('.number-btn').length,kind:document.querySelector('.question-type-group').dataset.questionKind};})()`);
  assert.deepEqual(cache,{count:1,kind:'multiple'});
  console.log(`large bank ${width}x${height} ${theme}: 10002 mixed questions, <=180/60 buttons, paging stability, correct jumps and cache invalidation OK`);
}

async function checkRestoreBoundaries(evaluate,send) {
  await send('Emulation.setDeviceMetricsOverride',{width:320,height:900,deviceScaleFactor:1,mobile:true});
  const remote=await evaluate(`(async()=>{
    await repository.whenIdle();
    const bank=await StudyStorage.saveBank({id:'restore-boundary',title:'恢复边界',questions:[${JSON.stringify(fixtureQuestion)}]});
    state.banks=await repository.listBanks();await loadBank(bank.id);startSession('practice');
    document.querySelector('.option[data-key="A"]').click();
    document.querySelector('.mobile-menu').click();
    window.boundaryCard=document.querySelector('.question-card');window.boundaryScroll=scrollY;
    return ShitiBackup.stringify([{bank,progress:null}],{activeBankId:bank.id});
  })()`);
  await openBackup(evaluate);await uploadBackup(evaluate,remote);
  await evaluate(`window.originalRestore=repository.restoreData;repository.restoreData=async()=>{throw new Error('事务失败测试');};document.getElementById('backup-overwrite').click();document.querySelector('[data-action="restore-backup"]').click()`);
  await waitFor(()=>evaluate(`state.dialog?.error==='事务失败测试'`),'pre-commit failure');
  assert.equal(await evaluate('document.getElementById("backup-overwrite").checked'),true);
  await evaluate('repository.restoreData=window.originalRestore;ShitiNavigation.back()');
  const unchanged=await evaluate(`({same:window.boundaryCard===document.querySelector('.question-card'),response:state.responses[currentQuestion().id],focus:document.activeElement.dataset.action,scroll:scrollY})`);
  assert.equal(unchanged.same,true);assert.deepEqual(unchanged.response,['A']);assert.equal(unchanged.focus,'open-backup');
  assert.equal(unchanged.scroll,await evaluate('window.boundaryScroll'));
  // Hold the final read after its snapshot is taken. A premature unlock would
  // allow a new selection which that older snapshot would silently replace.
  await openBackup(evaluate);await uploadBackup(evaluate,remote);
  await evaluate(`window.originalLoad=repository.loadBank;window.loadPaused=false;repository.loadBank=async id=>{const result=await window.originalLoad(id);window.loadPaused=true;await new Promise(resolve=>window.releaseLoad=resolve);return result;};document.querySelector('[data-action="restore-backup"]').click()`);
  await waitFor(()=>evaluate('window.loadPaused'),'final bank read');
  const locked=await evaluate(`(() => {
    document.querySelector('.option[data-key="B"]').click();
    document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));ShitiNavigation.back();
    return {busy:backupBusy&&state.dialog?.busy,inert:app.inert,response:state.responses[currentQuestion().id]};
  })()`);
  assert.equal(locked.busy,true);assert.equal(locked.inert,true);assert.deepEqual(locked.response,['A']);
  await evaluate('window.releaseLoad()');await waitFor(()=>evaluate('!backupBusy&&!state.dialog'),'restore unlock');
  assert.equal(await evaluate('document.activeElement.dataset.action'),'toggle-side','hidden sidebar is not the restored focus target');
  await evaluate('repository.loadBank=window.originalLoad;document.querySelector("[data-action=resume-session]").click()');
  assert.deepEqual(await evaluate('state.responses[currentQuestion().id]'),['A']);
  for(const method of ['listBanks','loadBank']) {
    await openBackup(evaluate);await uploadBackup(evaluate,remote);
    await evaluate(`window.failedMethodOriginal=repository.${method};repository.${method}=async()=>{throw new Error('读取失败测试');};window.restoreCalls=0;repository.restoreData=async(...args)=>{window.restoreCalls++;return window.originalRestore(...args);};document.getElementById('backup-overwrite').click();document.querySelector('[data-action="restore-backup"]').click()`);
    await waitFor(()=>evaluate(`state.dialog?.error?.includes('备份已恢复')&&!backupBusy`),'committed read failure '+method);
    assert.equal(await evaluate('state.bank===null && backupPreview===null && state.dialog.type==="backup"'),true);
    assert.equal(await evaluate('!!document.querySelector("[data-action=restore-backup]")'),false);
    await evaluate(`window.dispatchEvent(new Event('pagehide'));restoreBackup()`);
    assert.equal(await evaluate('window.restoreCalls'),1,'committed restore is not repeated');
    assert.equal(await evaluate(`(async()=> (await StudyStorage.getProgress('restore-boundary'))==null)()`),true,'stale answer is not saved after committed read failure');
    await evaluate(`repository.${method}=window.failedMethodOriginal;repository.restoreData=window.originalRestore;ShitiNavigation.back();`);
    await evaluate(`(async()=>{await loadBank('restore-boundary');startSession('practice');document.querySelector('.option[data-key="A"]').click();})()`);
  }
  const nativeRead=await evaluate(`(async()=>{
    await repository.whenIdle();ShitiFiles.readCheckpoint=()=> '!shiti-checkpoint-read-error';
    let blocked=false;try {await repository.loadBank('restore-boundary');}catch(error){blocked=error.message.includes('无法读取');}
    delete ShitiFiles.readCheckpoint;await repository.loadBank('restore-boundary');return blocked;
  })()`);
  assert.equal(nativeRead,true,'native read errors are distinguished from missing journals');
  console.log('backup boundaries: locked final load, retained draft/DOM/focus on rollback, committed read failure and stale-write prevention OK');
}
async function checkLargeResume(evaluate) {
  const result=await evaluate(`(() => {
    const count=30000,s=ShitiStudy.createState(),m=ShitiStudy.create(s);
    const questions=Array.from({length:count},(_,index)=>({id:'overview-'+index,number:index+1,kind:'single',stem:'虚构题',options:[{key:'A',text:'甲'},{key:'B',text:'乙'}],answer:['A']}));
    m.applyBank({id:'overview-only',title:'大库总览',questions},null);s.loading=false;
    s.sessionQuestions=questions;s.suspendedSession=true;s.mode='practice';
    s.attempted=questions.map(q=>q.id);s.responses=Object.fromEntries(questions.map(q=>[q.id,['A']]));
    s.attempted.includes=()=>{throw new Error('每道题不应再线性扫描已作答列表');};
    const before=performance.now();const html=ShitiViews.create(s,m,ShitiStudy,ShitiTheme).renderPage();
    return {counted:html.includes('本轮已作答 30000 / 30000 题'),elapsed:performance.now()-before};
  })()`);
  assert.equal(result.counted,true);
  console.log('large resume: 30000 answered questions counted with a single membership index; render '+result.elapsed.toFixed(1)+' ms');
}

(async()=>{
  const {browser,profile,socket}=await launchBrowser();const {send,evaluate}=client(socket);
  try {
    await send('Page.enable');await send('Runtime.enable');
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`window.nativeExports=[];window.ShitiFiles={exportBackup(text,name){window.nativeExports.push({text,name});return true;}};`});
    await send('Page.navigate',{url:pageUrl});await waitFor(()=>evaluate('!!window.ShitiBackup && !state.loading'),'app');
    for(const [width,height] of [[320,900],[700,320]])for(const theme of ['light','dark'])await checkBackup(evaluate,send,width,height,theme);
    await checkRestoreBoundaries(evaluate,send);
    await checkLargeResume(evaluate);
    for(const [width,height] of [[320,900],[700,320]])for(const theme of ['light','dark'])await checkLargeBank(evaluate,send,width,height,theme);
  } finally {socket.close();await closeBrowser(browser,profile);}
})().catch(error=>{console.error(error);process.exitCode=1;});
