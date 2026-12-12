// Real layout check: SHITI_CHROME_BIN=/path/to/chrome-headless-shell node tests/layout.cjs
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

const fictionalBank = {
  id: 'layout-fiction', title: '虚构布局题库', source_name: 'layout-test',
  questions: [
    { kind: 'single', stem: '一加一等于几？', options: [{ key: 'A', text: '一' }, { key: 'B', text: '二' }], answer: ['B'], explanation: '二。' },
    { kind: 'single', stem: '阅读这道较长的虚构题：'.repeat(24), options: [{ key: 'A', text: '选择甲'.repeat(16) }, { key: 'B', text: '选择乙'.repeat(16) }], answer: ['A'], explanation: '这是用于布局验证的长解析。'.repeat(12) },
    { kind: 'single', stem: '下一道短题？', options: [{ key: 'A', text: '甲' }, { key: 'B', text: '乙' }], answer: ['A'], explanation: '甲。' },
    { kind: 'multiple', stem: '哪些字母在选项里？', options: [{ key: 'A', text: 'A' }, { key: 'B', text: 'B' }, { key: 'C', text: 'C' }], answer: ['A', 'C'], explanation: 'A 和 C。' },
  ],
};

const layoutExpression = `(() => {
  const column = document.querySelector('.question-column');
  const button = document.querySelector('.overview-return-btn');
  const style = button && getComputedStyle(button);
  const rect = button && button.getBoundingClientRect();
  return {
    columnTop: column ? column.getBoundingClientRect().top : null,
    scrollY: window.scrollY,
    overflow: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth,
    button: button ? {
      height: rect.height, left: rect.left, right: rect.right,
      color: style.color, background: style.backgroundColor, border: style.borderColor,
      radius: style.borderRadius, font: style.fontSize, weight: style.fontWeight,
    } : null,
  };
})()`;

// Exercise the real click handlers and DOM, including engines missing the
// optional structuredClone API. Run with: node tests/layout.cjs --submission
async function checkSubmissions(evaluate, send) {
  const finalSwipe = process.argv.includes('--final-swipe');
  const failures = [];
  await evaluate(`window.submissionErrors = [];
    window.addEventListener('error', event => window.submissionErrors.push(event.message));
    window.addEventListener('unhandledrejection', event => window.submissionErrors.push(String(event.reason)));
    window.nativeCloneForTest = window.structuredClone;`);
  for (const legacy of [false, true]) {
    await evaluate(`window.structuredClone = ${legacy ? 'undefined' : 'window.nativeCloneForTest'}`);
    for (const mode of ['random', 'practice', 'exam']) {
      await evaluate(`(async () => {
        await repository.whenIdle();
        await StudyStorage.saveProgress('layout-fiction', {
          answers: {}, bookmarks: [], wrongMap: {}, lastIndex: 0, exams: [],
        });
        await loadBank('layout-fiction');
        window.submissionErrors = [];
      })()`);
      if (mode === 'practice') {
        await evaluate(`document.querySelector('[data-action=start-practice]').click()`);
      } else {
        await evaluate(`document.querySelector('[data-action=open-${mode}-setup]').click()`);
        await evaluate(`document.querySelector('[name=singleCount]').value = 2;
          document.querySelector('[name=multipleCount]').value = 1;
          document.querySelector('[data-action=start-${mode}]').click();`);
      }
      if (finalSwipe) {
        await evaluate(`while (state.index < state.sessionQuestions.length - 1) {
          document.querySelector('[data-action=next-question]').click();
        }
        for (const key of currentQuestion().answer) {
          document.querySelector('[data-action=choose-option][data-key="' + key + '"]').click();
        }
        if (state.mode !== 'exam') document.querySelector('[data-action=submit-answer]').click();`);
        const finalQuestionId = await evaluate('currentQuestion().id');
        const before = await evaluate('JSON.stringify(state.responses)');
        const swipeToFinish = async (forward = true) => {
          await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: forward ? 250 : 110, y: 180 }] });
          await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: forward ? 110 : 250, y: 182 }] });
          await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        };
        const lastIndex = await evaluate('state.index');
        await swipeToFinish(false);
        assert.equal(await evaluate('state.index'), lastIndex - 1, `${mode}: reverse swipe goes to previous`);
        assert.equal(await evaluate('state.dialog'), null, `${mode}: reverse swipe must not finish`);
        assert.equal(await evaluate('JSON.stringify(state.responses)'), before);
        await swipeToFinish();
        assert.equal(await evaluate('state.index'), lastIndex);
        assert.equal(await evaluate('state.dialog'), null, `${mode}: arriving on last question must not finish`);
        await swipeToFinish();
        assert.equal(await evaluate('state.dialog?.type'), 'finish', `${mode}: final swipe should confirm`);
        await evaluate(`document.querySelector('[data-action=cancel-dialog]').click()`);
        assert.equal(await evaluate('JSON.stringify(state.responses)'), before, `${mode}: cancel retains answers`);
        await swipeToFinish();
        await evaluate(`document.querySelector('[data-action=confirm-dialog]').click()`);
        assert.equal(await evaluate('state.view'), 'results', `${mode}: confirm shows results`);
        const saved = await evaluate(`(async () => { await repository.whenIdle();
          return !!(await StudyStorage.getProgress('layout-fiction'))?.answers[${JSON.stringify(finalQuestionId)}]; })()`);
        assert.equal(saved, true, `${mode}: final answer is saved`);
        console.log(`final swipe ${legacy ? 'legacy' : 'current'} ${mode}: confirmation, cancel, result and save OK`);
        continue;
      }
      await evaluate(`document.querySelector('[data-action=choose-option][data-key="' + currentQuestion().answer[0] + '"]').click()`);
      if (mode === 'exam') {
        await evaluate(`document.querySelector('[data-action=finish-session]').click();
          document.querySelector('[data-action=confirm-dialog]')?.click();`);
      } else {
        await evaluate(`document.querySelector('[data-action=submit-answer]').click()`);
      }
      const result = await evaluate(`(async () => {
        await repository.whenIdle();
        return {
          cloneAvailable: typeof window.structuredClone === 'function',
          visible: ${mode === 'exam' ? "state.view === 'results' && !!document.querySelector('.results-page')" : "!!document.querySelector('.answer-panel')"},
          recorded: !!(await StudyStorage.getProgress('layout-fiction'))?.answers[state.sessionQuestions[0].id],
          errors: [...window.submissionErrors],
        };
      })()`);
      if (!result.visible && mode === 'random') {
        result.visibleAfterSwitch = await evaluate(`document.querySelector('[data-action=next-question]').click();
          document.querySelector('[data-action=prev-question]').click();
          !!document.querySelector('.answer-panel');`);
      }
      const label = `${legacy ? 'without structuredClone' : 'current engine'} ${mode}`;
      if (!result.visible || !result.recorded || result.errors.length) failures.push({ label, ...result });
      else console.log(`submission ${label}: immediate result and saved progress OK`);
    }
  }
  assert.deepEqual(failures, [], 'submission must show the result and save progress without switching questions');
}

async function checkWrongLibrary(evaluate, send) {
  for (const theme of ['light', 'dark']) {
    await evaluate(`(async () => {
      await repository.whenIdle();
      ShitiTheme.setPreference('${theme}');
      const bank = await StudyStorage.getBank('layout-fiction');
      const [first, second] = bank.questions;
      await StudyStorage.saveProgress(bank.id, { answers: {}, bookmarks: [], lastIndex: 0, exams: [],
        wrongMap: { [first.id]: { streak: 0 }, [second.id]: { streak: 0 } } });
      await loadBank(bank.id);
    })()`);
    const firstId = await evaluate('state.questions[0].id');
    const originalQuestions = await evaluate('JSON.stringify(state.questions)');
    const homeEntry = '.mode-card[data-action=start-archive]';
    const menuEntry = '.nav-item[data-view=archive]';
    const oldEntry = '.quick-card [data-action=start-wrong]';
    assert.match(await evaluate(`document.querySelector('${homeEntry}').textContent`), /错题库.*2 道错题/);
    for (const [index, selector] of [homeEntry, menuEntry, oldEntry].entries()) {
      if (index === 1) await evaluate(`document.querySelector('[data-action=toggle-side]').click()`);
      await evaluate(`document.querySelector('${selector}').click()`);
      assert.equal(await evaluate('state.mode'), index === 2 ? 'wrong' : 'archive');
      assert.equal(await evaluate('state.sessionQuestions.length'), 2);
      assert.equal(await evaluate('state.sideOpen'), false);
      for (let attempt = 0; attempt < (index === 1 ? 1 : 3); attempt++) {
        if (attempt) await evaluate(`document.querySelector('[data-action=retry-question]').click()`);
        await evaluate(`document.querySelector('[data-action=choose-option][data-key=B]').click();
          document.querySelector('[data-action=submit-answer]').click();`);
      }
      assert.equal(await evaluate(`state.progress.wrongMap[${JSON.stringify(firstId)}]?.streak ?? null`), index === 2 ? null : 0,
        'archive practice must not advance or clear the retry streak');
      assert.equal(await evaluate(`document.querySelector('[data-wrong-count]').textContent`), '2');
      if (index < 2) {
        assert.equal(await evaluate('study.stats().practiced'), 0, 'archive attempts must not alter normal practice totals');
        assert.doesNotMatch(await evaluate(`document.querySelector('.question-card').textContent`), /错题连对|自动移出/);
      }
      await evaluate('ShitiNavigation.back()');
    }
    assert.match(await evaluate(`document.querySelector('${homeEntry}').textContent`), /永久收录 2 道错题/);
    assert.match(await evaluate(`document.querySelector('${homeEntry}').textContent`), /累计 4 次/);
    assert.equal(await evaluate('study.archiveStats().attempts'), 4);
    assert.equal(await evaluate('study.archiveStats().practiced'), 1);
    assert.equal(await evaluate('study.archiveStats().accuracy'), 100);
    assert.match(await evaluate(`document.querySelector('${oldEntry}').textContent`), /1 题/);
    assert.equal(await evaluate('study.stats().practiced'), 1, 'only retry practice contributes to normal learning totals');
    assert.equal(await evaluate('study.stats().correct'), 1);
    assert.equal(await evaluate('state.progress.exams.length'), 0);
    assert.equal(await evaluate('JSON.stringify(state.questions)'), originalQuestions);
    await evaluate(`(async () => { await repository.whenIdle(); await loadBank('layout-fiction'); })()`);
    assert.equal(await evaluate(`state.progress.wrongMap[${JSON.stringify(firstId)}] ?? null`), null, 'retry removal persists');
    assert.equal(await evaluate('Object.keys(state.progress.wrongArchive).length'), 2, 'archive persists after retry removal and reload');
    assert.equal(await evaluate('study.archiveStats().attempts'), 4);
    await evaluate(`document.querySelector('${homeEntry}').scrollIntoView({block: 'center'})`);
    const bounds = await evaluate(`(() => {
      const box = document.querySelector('${homeEntry}').getBoundingClientRect();
      return { left: box.left, right: box.right, height: box.height, overflow: document.documentElement.scrollWidth - innerWidth };
    })()`);
    assert.ok(bounds.left >= 0 && bounds.right <= 320 && bounds.height >= 44 && bounds.overflow <= 1);
    const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync('/tmp/shiti-wrong-library-' + theme + '.png', Buffer.from(screenshot.data, 'base64'));
    console.log(`wrong library 320px ${theme}: permanent archive, isolated practice totals, retry removal and migration OK`);
  }
}

async function checkCopyGuard(evaluate, send) {
  await evaluate('(async () => { state.banks = await StudyStorage.listBanks(); render(); })()');
  const checkText = async selector => {
    const result = await evaluate(`(() => {
      const target = document.querySelector(${JSON.stringify(selector)});
      const event = type => { const e = new Event(type, {bubbles:true,cancelable:true}); target.dispatchEvent(e); return e.defaultPrevented; };
      return { selection: getComputedStyle(target).userSelect, selectBlocked:event('selectstart'),
        menuBlocked:event('contextmenu'), copyBlocked:event('copy'), cutBlocked:event('cut') };
    })()`);
    assert.deepEqual(result, {selection:'none',selectBlocked:true,menuBlocked:true,copyBlocked:true,cutBlocked:true}, selector);
  };
  for (const theme of ['light', 'dark']) {
    await evaluate(`ShitiTheme.setPreference('${theme}'); returnHome();`);
    await checkText('.welcome h1');
    await checkText('.sidebar-label');
    for (const mode of ['random', 'exam']) {
      await evaluate(`document.querySelector('[data-action=open-${mode}-setup]').click()`);
      await checkText('.setup-heading h1');
      await evaluate(`document.querySelector('[name=singleCount]').focus()`);
      const inputPolicy = await evaluate(`(() => {
        const field=document.querySelector('[name=singleCount]');
        const event=type=>{const e=new Event(type,{bubbles:true,cancelable:true});field.dispatchEvent(e);return e.defaultPrevented;};
        return {selection:getComputedStyle(field).userSelect,paste:event('paste'),copy:event('copy'),cut:event('cut')};
      })()`);
      assert.deepEqual(inputPolicy,{selection:'text',paste:false,copy:true,cut:true});
      await evaluate('returnHome()');
    }
    await evaluate(`document.querySelector('[data-action=start-memorize]').click()`);
    await checkText('.question-title h2');
    await checkText('.option-text');
    await checkText('.analysis-text');
    const beforeGuide = await evaluate('({index:state.index,answers:JSON.stringify(state.responses),scroll:scrollY})');
    await evaluate(`document.querySelector('[data-action=open-import]').click()`);
    assert.match(await evaluate(`document.querySelector('.import-copy-hint').textContent`), /长按.*复制.*其他 AI 软件/);
    await checkText('.ui-dialog-title');
    for (const selector of ['.import-requirements li', '.import-requirements strong', '.import-format-example p', '.import-copy-content']) {
      const policy = await evaluate(`(() => {
        const el=document.querySelector(${JSON.stringify(selector)});
        const event=type=>{const e=new Event(type,{bubbles:true,cancelable:true});el.dispatchEvent(e);return e.defaultPrevented;};
        const selectBlocked=event('selectstart'),menuBlocked=event('contextmenu');
        const range=document.createRange();range.selectNodeContents(el);
        const selection=window.getSelection();selection.removeAllRanges();selection.addRange(range);
        let copyBlocked=null;
        document.addEventListener('copy',e=>{copyBlocked=e.defaultPrevented;},{once:true});
        const copied=document.execCommand('copy');
        const result={selection:getComputedStyle(el).userSelect,selectBlocked,menuBlocked,
          copied,copyBlocked,cutBlocked:event('cut'),selected:selection.toString()};
        selection.removeAllRanges();return result;
      })()`);
      assert.deepEqual({...policy,selected:undefined},{selection:'text',selectBlocked:false,menuBlocked:false,
        copied:true,copyBlocked:false,cutBlocked:true,selected:undefined},selector);
      assert.ok(policy.selected.length>0,'allowed text can actually be selected');
      if(selector==='.import-copy-content') for(const text of ['DOCX','PDF','【单选题】','【多选题】','【判断题】']) assert.ok(policy.selected.includes(text));
    }
    // Android can dispatch copy on the focused control, rather than the selection.
    const focusedCopy=await evaluate(`(() => {
      const selection=window.getSelection(),range=document.createRange();
      const button=document.querySelector('[data-action=cancel-dialog]');button.focus({preventScroll:true});
      range.selectNodeContents(document.querySelector('.import-format-example'));
      selection.removeAllRanges();selection.addRange(range);
      const allowed=new Event('copy',{bubbles:true,cancelable:true});button.dispatchEvent(allowed);
      range.selectNodeContents(document.querySelector('.ui-dialog'));
      selection.removeAllRanges();selection.addRange(range);
      const outside=new Event('copy',{bubbles:true,cancelable:true});document.dispatchEvent(outside);
      selection.removeAllRanges();
      return {allowed:!allowed.defaultPrevented,outsideBlocked:outside.defaultPrevented};
    })()`);
    assert.deepEqual(focusedCopy,{allowed:true,outsideBlocked:true});
    for(const height of [900,640]) {
      await send('Emulation.setDeviceMetricsOverride',{width:320,height,deviceScaleFactor:1,mobile:true});
      const fit=await evaluate(`(() => {
        const example=document.querySelector('.import-format-example');
        example.scrollIntoView({block:'center'});example.scrollTop=example.scrollHeight;
        const box=example.getBoundingClientRect();
        const last=example.lastElementChild.getBoundingClientRect();
        const button=document.querySelector('[data-action=confirm-dialog]');button.scrollIntoView({block:'nearest'});
        const b=button.getBoundingClientRect();
        return {overflow:document.documentElement.scrollWidth-innerWidth,
          exampleHeight:box.height,scrollable:example.scrollHeight>example.clientHeight,
          judgmentVisible:last.top>=box.top&&last.bottom<=box.bottom,
          buttonVisible:b.top>=0&&b.bottom<=innerHeight};
      })()`);
      assert.ok(fit.overflow<=1&&fit.exampleHeight<=192&&fit.scrollable&&fit.judgmentVisible&&fit.buttonVisible,
        `copyable import guide 320x${height} ${theme}: scroll box and continue button remain usable`);
      const screenshot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
      fs.writeFileSync(`/tmp/shiti-copy-guide-${theme}-${height}.png`,Buffer.from(screenshot.data,'base64'));
    }
    await send('Emulation.setDeviceMetricsOverride',{width:320,height:900,deviceScaleFactor:1,mobile:true});
    await evaluate('ShitiNavigation.back()');
    assert.equal(await evaluate('state.dialog'),null);
    assert.deepEqual(await evaluate('({index:state.index,answers:JSON.stringify(state.responses),scroll:scrollY})'),beforeGuide);
    await checkText('.question-title h2');
    await evaluate(`document.querySelector('[data-action=open-appearance]').click()`);
    await checkText('.ui-dialog-title');
    await evaluate(`document.querySelector('[data-action=cancel-dialog]').click(); returnHome();
      document.querySelector('[data-action=toggle-side]').click();`);
    // Let the overview's pending scroll event settle before beginning a hold;
    // scrolling intentionally cancels long-press gestures in the app.
    await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    await evaluate(`document.querySelector('[data-action=select-bank]').dispatchEvent(new PointerEvent('pointerdown',
        {bubbles:true,button:0,pointerId:77,isPrimary:true,clientX:100,clientY:100}));`);
    await waitFor(()=>evaluate("state.dialog?.type === 'rename-bank'"),'long press rename');
    await evaluate(`(() => { const input=document.querySelector('#bank-name-input');input.focus();input.setSelectionRange(0,input.value.length); })()`);
    await send('Input.insertText',{text:'编辑粘贴仍可用'});
    assert.equal(await evaluate("document.querySelector('#bank-name-input').value"),'编辑粘贴仍可用');
    await evaluate(`document.querySelector('#rename-bank-form').requestSubmit()`);
    await waitFor(()=>evaluate("!state.dialog && state.bank.title === '编辑粘贴仍可用'"),'rename saved');
    await evaluate('returnHome()');
    console.log(`copy guard 320px ${theme}: import instructions selectable/copyable, remaining pages blocked; small-screen scroll, form edit/paste and long-press rename OK`);
  }
}

async function checkJudgment(evaluate, send) {
  const expected = JSON.parse(fs.readFileSync(path.join(root, 'tests/fixtures/builtin-test-75.json'), 'utf8'));
  const counts = await evaluate(`({total:state.questions.length,single:state.bank.single_count,multiple:state.bank.multiple_count,judgment:state.bank.judgment_count})`);
  assert.deepEqual(counts,{total:75,single:45,multiple:15,judgment:15});
  assert.deepEqual(await evaluate('state.questions.map(q=>q.kind)'),expected.questions.map(q=>q.kind));
  const docx = fs.readFileSync('/tmp/shiti-test-75.docx').toString('base64');
  const imported = await evaluate(`(async()=>{
    const bytes=Uint8Array.from(atob(${JSON.stringify(docx)}), c=>c.charCodeAt(0));
    return await QuestionImporter.parseDocument(new File([bytes],'test.docx'));
  })()`);
  assert.equal(imported.questions.length,75);
  assert.equal(imported.warnings.length,0);
  for (let i=0;i<75;i++) {
    assert.equal(imported.questions[i].kind,expected.questions[i].kind);
    assert.equal(imported.questions[i].stem,expected.questions[i].stem);
    assert.deepEqual(imported.questions[i].answer,expected.questions[i].answer);
  }
  console.log('built-in bank and DOCX import: 45 single + 15 multiple + 15 judgment, all answers OK');
  for (const theme of ['light','dark']) {
    await evaluate(`ShitiTheme.setPreference('${theme}');window.structuredClone=undefined;returnHome()`);
    for (const mode of ['random','exam']) {
      await evaluate(`document.querySelector('[data-action=open-${mode}-setup]').click()`);
      const order=await evaluate(`[...document.querySelectorAll('.setup-group h3')].map(x=>x.textContent)`);
      assert.deepEqual(order,['单选题','多选题','判断题']);
      await evaluate(`(() => {
        for(const [key,value] of Object.entries({singleCount:1,multipleCount:1,judgmentCount:2,judgmentScore:4})) {
          const field=document.querySelector('[name='+key+']');
          if(field){field.value=value;field.dispatchEvent(new Event('input',{bubbles:true}));}
        }
        document.querySelector('[name=shuffleOptions]').checked=true;
      })()`);
      const layout=await evaluate(`({overflow:document.documentElement.scrollWidth-innerWidth,
        count:document.querySelector('#${mode==='exam'?'preview-count':'random-preview-count'}').textContent})`);
      assert.ok(layout.overflow<=1);
      assert.match(layout.count,/4/);
      if(mode==='exam') assert.match(await evaluate("document.querySelector('#preview-score').textContent"),/13/);
      await evaluate(`document.querySelector('[name=judgmentCount]').scrollIntoView({block:'center'})`);
      const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
      fs.writeFileSync('/tmp/shiti-judgment-'+mode+'-'+theme+'.png',Buffer.from(shot.data,'base64'));
      await evaluate(`document.querySelector('[data-action=start-${mode}]').click()`);
      assert.deepEqual(await evaluate('state.sessionQuestions.map(q=>q.kind)'),['single','multiple','judgment','judgment']);
      assert.deepEqual(await evaluate('state.sessionQuestions[2].options.map(o=>o.text)'),['正确','错误']);
      for(let i=0;i<4;i++) {
        await evaluate(`for(const key of currentQuestion().answer) document.querySelector('[data-action=choose-option][data-key='+key+']').click();`);
        if(mode!=='exam') await evaluate("document.querySelector('[data-action=submit-answer]').click()");
        if(i<3) await evaluate("document.querySelector('[data-action=next-question]').click()");
      }
      await evaluate("document.querySelector('[data-action=finish-session]').click()");
      assert.equal(await evaluate('state.view'),'results');
      assert.equal(await evaluate('state.examResult.score'),mode==='exam'?13:4);
      await evaluate(`document.querySelector('[data-action=review-question][data-index="2"]').click()`);
      assert.match(await evaluate("document.querySelector('.answer-row strong').textContent"),/^(正确|错误)$/);
      await evaluate('returnHome()');
    }
    // The format guide must be usable on a narrow screen and preserve a pending answer.
    await evaluate(`startSession('practice');jumpQuestion(60);retryQuestion();updateSelection('A');scrollTo(0,90);`);
    const snapshot=await evaluate('({answers:JSON.stringify(state.responses),index:state.index,scroll:scrollY})');
    await evaluate(`document.querySelector('[data-action=open-import]').click()`);
    assert.equal(await evaluate('state.dialog.type'),'import-guide');
    assert.equal(await evaluate('state.importOpen'),false);
    const guide=await evaluate(`({text:document.querySelector('.ui-dialog').textContent,
      left:document.querySelector('.ui-dialog').getBoundingClientRect().left,
      right:document.querySelector('.ui-dialog').getBoundingClientRect().right})`);
    for(const text of ['DOCX','PDF','扫描件','答案：','判断题','跳过']) assert.ok(guide.text.includes(text));
    assert.ok(guide.left>=0&&guide.right<=320);
    await evaluate(`document.querySelector('.import-format-example').scrollIntoView({block:'center'})`);
    const example = await evaluate(`(() => {
      const el=document.querySelector('.import-format-example'),rect=el.getBoundingClientRect();
      const parsed=QuestionImporter.parseText(el.innerText);
      return {kinds:parsed.questions.map(q=>q.kind),answers:parsed.questions.map(q=>q.answer),warnings:parsed.warnings,
        height:rect.height,scrollHeight:el.scrollHeight,clientHeight:el.clientHeight,x:rect.left+rect.width/2,y:rect.top+rect.height/2};
    })()`);
    assert.deepEqual(example.kinds,['single','multiple','judgment'],'displayed examples must actually import as the intended types');
    assert.deepEqual(example.answers,[['B'],['A','C'],['A']]);
    assert.deepEqual(example.warnings,[]);
    assert.ok(example.height<=192&&example.scrollHeight>example.clientHeight,'examples have a bounded scroll box');
    await send('Input.dispatchMouseEvent',{type:'mouseWheel',x:example.x,y:example.y,deltaX:0,deltaY:600});
    await waitFor(()=>evaluate('document.querySelector(".import-format-example").scrollTop>0'),'scrolling examples');
    assert.ok(await evaluate(`(() => {
      const box=document.querySelector('.import-format-example').getBoundingClientRect();
      const last=document.querySelector('.import-format-example p:last-child').getBoundingClientRect();
      return last.top>=box.top&&last.bottom<=box.bottom;
    })()`),'judgment example is reachable inside the box');
    const guideShot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    fs.writeFileSync('/tmp/shiti-import-guide-'+theme+'.png',Buffer.from(guideShot.data,'base64'));
    await evaluate('ShitiNavigation.back()');
    assert.equal(await evaluate('state.dialog'),null);
    assert.deepEqual(await evaluate('({answers:JSON.stringify(state.responses),index:state.index,scroll:scrollY})'),snapshot);
    await evaluate(`document.querySelector('[data-action=open-import]').click();document.querySelector('[data-action=confirm-dialog]').click()`);
    assert.equal(await evaluate('state.importOpen'),true);
    await evaluate('ShitiNavigation.back()');
    assert.equal(await evaluate('JSON.stringify(state.responses)'),snapshot.answers);
    console.log(`judgment + import guide 320px ${theme}: groups, scoring, Chinese answers, scrollable valid examples, dialog cancel/back and resume OK`);
  }
  await evaluate(`(async()=>{await repository.whenIdle();await StudyStorage.renameBank('builtin-test-75-v1','保留我改过的名称');await boot();})()`);
  assert.equal(await evaluate('state.bank.title'),'保留我改过的名称');
  assert.equal(await evaluate('state.banks.length'),1);
  await evaluate(`(async()=>{await deleteBank('builtin-test-75-v1');await boot();})()`);
  assert.equal(await evaluate('state.banks.length'),0,'deleted built-in bank must not be restored');
  console.log('built-in bootstrap: no duplicates, preserves edited bank, respects deletion');
}

async function checkGroupedAnswerCard(evaluate, send) {
  // Interleaved input catches accidental use of a type-local number as a global index.
  const bank = { id: 'grouped-map', title: '虚构分组答题卡测试', questions:
    ['judgment', 'single', 'multiple', 'single', 'judgment', 'multiple', 'single'].map((kind, index) => ({
      kind, stem: `分组测试第 ${index + 1} 题`,
      options: kind === 'judgment' ? [{key:'A',text:'正确'},{key:'B',text:'错误'}]
        : [{key:'A',text:'甲'},{key:'B',text:'乙'},{key:'C',text:'丙'}],
      answer: kind === 'multiple' ? ['A','B'] : ['A'], explanation: '虚构测试解析。',
    })) };
  await evaluate(`StudyStorage.saveBank(${JSON.stringify(bank)})`);
  const labels = ['单选题', '多选题', '判断题'];
  const kinds = ['single', 'multiple', 'judgment'];
  for (const theme of ['light', 'dark']) {
    await evaluate(`ShitiTheme.setPreference('${theme}')`);
    for (const mode of ['practice', 'memorize', 'random', 'exam', 'wrong', 'archive', 'bookmarks']) {
      await evaluate(`(async () => {
        await repository.whenIdle();
        const bank = await StudyStorage.getBank('grouped-map');
        await StudyStorage.saveProgress(bank.id, {answers:{},exams:[],lastIndex:0,
          bookmarks:bank.questions.map(q=>q.id),
          wrongMap:Object.fromEntries(bank.questions.map(q=>[q.id,{streak:0}]))});
        await loadBank(bank.id);
      })()`);
      const generated = ['random','exam'].includes(mode);
      if (generated) {
        await evaluate(`document.querySelector('[data-action=open-${mode}-setup]').click();
          for (const kind of ['single','multiple','judgment']) {
            document.querySelector('[name='+kind+'Count]').value=2;
            const score=document.querySelector('[name='+kind+'Score]'); if(score) score.value=2;
          }
          document.querySelector('[name=shuffleOptions]').checked=true;
          document.querySelector('[data-action=start-${mode}]').click();`);
      } else {
        await evaluate(`document.querySelector('[data-action=start-${mode}]').click()`);
      }
      assert.equal(await evaluate('!!document.querySelector(".question-type-group")'), false, 'card starts collapsed');
      await evaluate(`document.querySelector('[data-action=toggle-question-map]').click()`);
      const expectedIndices = generated ? [[0,1],[2,3],[4,5]] : [[1,3,6],[2,5],[0,4]];
      const groups = await evaluate(`Array.from(document.querySelectorAll('.question-type-group'),group=>({
        title:group.querySelector('h4').textContent,
        numbers:Array.from(group.querySelectorAll('.number-btn'),button=>Number(button.textContent)),
        indices:Array.from(group.querySelectorAll('.number-btn'),button=>Number(button.dataset.index))
      }))`);
      assert.deepEqual(groups, labels.map((title,i)=>({title,indices:expectedIndices[i],numbers:expectedIndices[i].map((_,n)=>n+1)})));
      const snapshot = await evaluate('JSON.stringify(state.sessionQuestions)');
      for (let group = 0; group < kinds.length; group++) {
        const count = expectedIndices[group].length;
        const index = expectedIndices[group][count-1];
        await evaluate(`document.querySelector('[data-question-kind=${kinds[group]}] .number-btn:last-child').click()`);
        const actual = await evaluate(`({
          index:state.index,kind:currentQuestion().kind,
          counter:document.querySelector('.session-counter>span').textContent,
          heading:document.querySelector('.question-nav-head .eyebrow').textContent,
          position:document.querySelector('.question-nav-head>strong').textContent,
          ordinal:document.querySelector('.question-ordinal').textContent,
          current:Array.from(document.querySelectorAll('.number-btn[aria-current=true]'),b=>Number(b.dataset.index)),
          top:document.querySelector('.question-column').getBoundingClientRect().top,
          overflow:document.documentElement.scrollWidth-innerWidth
        })`);
        assert.deepEqual({index:actual.index,kind:actual.kind,counter:actual.counter,heading:actual.heading,
          position:actual.position,ordinal:actual.ordinal,current:actual.current},
          {index,kind:kinds[group],counter:`${labels[group]} · 第 ${count} / ${count} 题`,heading:labels[group],
            position:`${count} / ${count}`,ordinal:`0${count}.`,current:[index]});
        assert.ok(Math.abs(actual.top)<=3 && actual.overflow<=1, `${theme} ${mode}: question stays at top and fits`);
        if (mode !== 'memorize') {
          await evaluate(`for (const key of currentQuestion().answer) document.querySelector('[data-action=choose-option][data-key="'+key+'"]').click();
            if(state.mode!=='exam') document.querySelector('[data-action=submit-answer]').click();`);
          assert.equal(await evaluate(`document.querySelector('.number-btn.current').classList.contains('${mode==='exam'?'answered':'right'}')`),true);
        }
      }
      // Changing groups, collapsing the card and resuming must retain every answer.
      const answers = await evaluate('JSON.stringify(state.responses)');
      await evaluate(`document.querySelector('[data-question-kind=single] .number-btn').click();
        document.querySelector('[data-action=toggle-question-map]').click();`);
      assert.equal(await evaluate('!!document.querySelector(".question-type-group")'), false);
      await evaluate(`ShitiNavigation.back();document.querySelector('[data-action=resume-session]').click();
        document.querySelector('[data-action=toggle-question-map]').click();`);
      assert.equal(await evaluate('JSON.stringify(state.responses)'), answers);
      assert.equal(await evaluate('JSON.stringify(state.sessionQuestions)'),snapshot,'grouping must preserve round order and shuffled answers');
      if(generated) {
        await evaluate(`document.querySelector('[data-action=next-question]').click();
          document.querySelector('[data-action=next-question]').click();`);
        assert.equal(await evaluate(`document.querySelector('.session-counter>span').textContent`),'多选题 · 第 1 / 2 题');
        assert.equal(await evaluate('state.dialog'),null,'moving between types never finishes the round');
      }
      await evaluate(`document.querySelector('[data-action=finish-session]').click();
        document.querySelector('[data-action=confirm-dialog]')?.click();`);
      assert.equal(await evaluate('state.view'),'results');
      assert.equal(await evaluate('state.examResult.questions.length'),generated?6:7);
      assert.equal(await evaluate('state.examResult.total'),mode==='exam'?12:generated?6:7,'results still cover the whole round');
    }
    // Check real 75-question layout and the first multi-select question's 1 / 15 count.
    await evaluate(`(async()=>{await StudyStorage.saveBank(window.ShitiBuiltinBank);await loadBank(window.ShitiBuiltinBank.id);})()`);
    await evaluate(`document.querySelector('[data-action=start-practice]').click();
      document.querySelector('[data-action=toggle-question-map]').click();
      document.querySelector('[data-question-kind=multiple] .number-btn').click();`);
    assert.equal(await evaluate(`document.querySelector('.session-counter>span').textContent`),'多选题 · 第 1 / 15 题');
    const bounds=await evaluate(`Array.from(document.querySelectorAll('.question-type-group .number-btn'),b=>{
      const r=b.getBoundingClientRect();return {left:r.left,right:r.right,height:r.height};})`);
    assert.equal(bounds.length,75);
    assert.ok(bounds.every(r=>r.left>=0&&r.right<=320&&r.height>=44));
    await evaluate(`document.querySelector('.session-map').scrollIntoView({block:'start'})`);
    const screenshot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    fs.writeFileSync('/tmp/shiti-grouped-card-'+theme+'.png',Buffer.from(screenshot.data,'base64'));
    console.log(`grouped card 320px ${theme}: 7 modes, per-type numbering/counts, real jumps, saved answers, complete-round results and 75-question layout OK`);
  }
  // A round containing only one type must not show empty sections for the others.
  await evaluate(`ShitiNavigation.back();document.querySelector('[data-action=open-random-setup]').click();
    document.querySelector('[name=singleCount]').value=0;document.querySelector('[name=multipleCount]').value=0;
    document.querySelector('[name=judgmentCount]').value=2;document.querySelector('[data-action=start-random]').click();
    document.querySelector('[data-action=toggle-question-map]').click();`);
  assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('.question-type-group h4'),h=>h.textContent)`),['判断题']);
  assert.equal(await evaluate(`document.querySelector('.session-counter>span').textContent`),'判断题 · 第 1 / 2 题');
}

async function checkAnswerFeedbackColors(evaluate, send) {
  const bank = {id:'feedback-colors',title:'虚构反馈配色测试',questions:[
    {kind:'single',stem:'一加一等于几？',options:[{key:'A',text:'二'},{key:'B',text:'三'}],answer:['A'],explanation:'一加一等于二。'},
    {kind:'multiple',stem:'哪些数是偶数？',options:[{key:'A',text:'二'},{key:'B',text:'四'},{key:'C',text:'五'}],answer:['A','B'],explanation:'二和四是偶数。'},
    {kind:'judgment',stem:'一加一等于二。',options:[{key:'A',text:'正确'},{key:'B',text:'错误'}],answer:['A'],explanation:'这句话正确。'},
  ]};
  await evaluate(`StudyStorage.saveBank(${JSON.stringify(bank)})`);
  const accents = {
    dark: {right:'rgb(142, 225, 187)',wrong:'rgb(242, 178, 162)',memory:'rgb(196, 202, 255)'},
    light: {right:'rgb(41, 141, 101)',wrong:'rgb(212, 126, 84)',memory:'rgb(105, 115, 222)'},
  };
  for(const theme of ['dark','light']) {
    await evaluate(`ShitiTheme.setPreference('${theme}')`);
    for(const mode of ['archive','practice','random','wrong','bookmarks','exam','memorize']) {
      for(const correct of mode==='memorize'?[true]:[true,false]) {
        await evaluate(`(async()=>{
          await repository.whenIdle();
          const bank=await StudyStorage.getBank('feedback-colors');
          await StudyStorage.saveProgress(bank.id,{answers:{},exams:[],lastIndex:0,
            bookmarks:bank.questions.map(q=>q.id),
            wrongMap:Object.fromEntries(bank.questions.map(q=>[q.id,{streak:0}]))});
          await loadBank(bank.id);
        })()`);
        if(['random','exam'].includes(mode)) {
          await evaluate(`document.querySelector('[data-action=open-${mode}-setup]').click();
            for(const kind of ['single','multiple','judgment']) document.querySelector('[name='+kind+'Count]').value=1;
            document.querySelector('[name=shuffleOptions]').checked=true;
            document.querySelector('[data-action=start-${mode}]').click();`);
        } else await evaluate(`document.querySelector('[data-action=start-${mode}]').click()`);
        const answerCurrent = async () => evaluate(`(() => {
          const q=currentQuestion();
          const keys=${correct} ? q.answer : [q.options.find(o=>!q.answer.includes(o.key)).key];
          for(const key of keys) document.querySelector('[data-action=choose-option][data-key="'+key+'"]').click();
          if(state.mode!=='exam') document.querySelector('[data-action=submit-answer]').click();
        })()`);
        if(mode==='exam') {
          for(let i=0;i<3;i++) {
            await answerCurrent();
            if(i<2) await evaluate(`document.querySelector('[data-action=next-question]').click()`);
          }
          await evaluate(`document.querySelector('[data-action=finish-session]').click()`);
          assert.equal(await evaluate('state.view'),'results');
        }
        for(let i=0;i<3;i++) {
          if(!['exam','memorize'].includes(mode)) await answerCurrent();
          const palette=await evaluate(`(() => {
            const panel=document.querySelector('.answer-panel');
            const style=selector=>getComputedStyle(panel.querySelector(selector));
            return {heading:style('.answer-heading').color,icon:style('.answer-icon').backgroundColor,
              notes:Array.from(panel.querySelectorAll('.streak-note'),el=>({
                text:el.textContent,color:getComputedStyle(el).color,background:getComputedStyle(el).backgroundColor})),
              overflow:document.documentElement.scrollWidth-innerWidth};
          })()`);
          const expected=accents[theme][mode==='memorize'?'memory':correct?'right':'wrong'];
          assert.equal(palette.heading,expected,`${theme} ${mode} answer heading`);
          assert.ok(palette.overflow<=1);
          if(mode!=='memorize') assert.ok(palette.notes.length>0,`${mode}: exercise the real feedback note`);
          for(const note of palette.notes) {
            assert.equal(note.color,expected,`${theme} ${mode} ${correct?'correct':'wrong'}: ${note.text}`);
            assert.equal(note.background,palette.icon,`${theme} ${mode}: feedback note should share the result tint`);
          }
          if(i===0&&['archive','wrong','memorize'].includes(mode)) {
            await evaluate(`document.querySelector('.answer-panel').scrollIntoView({block:'center'})`);
            const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
            fs.writeFileSync(`/tmp/shiti-feedback-${theme}-${mode}-${correct?'correct':'wrong'}.png`,Buffer.from(shot.data,'base64'));
          }
          if(i<2) await evaluate(`document.querySelector('[data-action=${mode==='exam'?'next-review':'next-question'}]').click()`);
        }
      }
    }
    console.log(`answer feedback 320px ${theme}: 7 modes, 3 question types, correct/wrong notes and exam review share their result palette`);
  }
}

async function run() {
  const { browser, profile, socket } = await launchBrowser();
  const { send, evaluate } = client(socket);
  try {
    await send('Page.enable');
    await send('Runtime.enable');
    if (!process.argv.includes('--judgment')) await send('Page.addScriptToEvaluateOnNewDocument', { source: "localStorage.setItem('shiti:builtin-test-75-v1:installed', '1');" });
    await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 900, deviceScaleFactor: 1, mobile: true });
    await send('Page.navigate', { url: pageUrl });
    if (process.argv.includes('--judgment')) {
      await waitFor(() => evaluate('!state.loading && !!document.querySelector(".home-page")'), 'built-in bank');
      await checkJudgment(evaluate, send);
      return;
    }
    await waitFor(() => evaluate('!!window.StudyStorage && !!window.ShitiTheme && !!document.querySelector(".empty-home")'), 'empty app');
    await evaluate(`(async () => {
      const bank = await StudyStorage.saveBank(${JSON.stringify(fictionalBank)});
      await StudyStorage.saveProgress(bank.id, {
        answers: {}, bookmarks: [bank.questions[0].id, bank.questions[1].id],
        wrongMap: { [bank.questions[0].id]: { streak: 0 }, [bank.questions[1].id]: { streak: 0 } },
        lastIndex: 0, exams: [],
      });
      await loadBank(bank.id);
      return [state.questions.length, state.banks.length, state.bank.id];
    })()`);

    if (process.argv.includes('--feedback-colors')) {
      await checkAnswerFeedbackColors(evaluate, send);
      return;
    }

    if (process.argv.includes('--answer-map')) {
      await checkGroupedAnswerCard(evaluate, send);
      return;
    }

    if (process.argv.includes('--copy-guard')) {
      await checkCopyGuard(evaluate, send);
      return;
    }

    if (process.argv.includes('--wrong-library')) {
      await checkWrongLibrary(evaluate, send);
      return;
    }

    if (process.argv.includes('--submission')) {
      await checkSubmissions(evaluate, send);
      return;
    }

    const combinations = [
      { width: 320, height: 900, theme: 'light' },
      { width: 320, height: 900, theme: 'dark' },
      { width: 390, height: 844, theme: 'light' },
      { width: 390, height: 844, theme: 'dark' },
    ];
    for (const { width, height, theme } of combinations) {
      const label = `${width}x${height} ${theme}`;
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
      await evaluate(`(async () => {
        window.ShitiTheme.setPreference(${JSON.stringify(theme)});
        await repository.whenIdle();
        const bank = await StudyStorage.getBank('layout-fiction');
        await StudyStorage.saveProgress(bank.id, {
          answers: {}, bookmarks: [bank.questions[0].id, bank.questions[1].id],
          wrongMap: { [bank.questions[0].id]: { streak: 0 }, [bank.questions[1].id]: { streak: 0 } },
          lastIndex: 0, exams: [],
        });
        await loadBank('layout-fiction');
        state.randomSettings.shuffleOptions = false;
        state.examSettings.shuffleOptions = false;
      })()`);

      let maxColumnOffset = 0;
      const check = async (name, { requireButton = false, requireColumn = false } = {}) => {
        const measured = await evaluate(layoutExpression);
        assert.ok(measured.overflow <= 1, `${label} ${name}: horizontal overflow ${measured.overflow}px`);
        if (requireColumn) assert.ok(measured.columnTop !== null && Math.abs(measured.columnTop) <= 3,
          `${label} ${name}: question top ${measured.columnTop}px (scroll ${measured.scrollY})`);
        if (requireColumn) maxColumnOffset = Math.max(maxColumnOffset, Math.abs(measured.columnTop));
        if (requireButton) {
          assert.ok(measured.button, `${label} ${name}: missing return button`);
          assert.ok(measured.button.height >= 44, `${label} ${name}: return button below 44px`);
          assert.ok(measured.button.left >= -1 && measured.button.right <= width + 1,
            `${label} ${name}: return button outside viewport`);
        }
        return measured;
      };

      const styles = [];
      await evaluate('document.querySelector("[data-action=open-random-setup]").click()');
      styles.push((await check('random setup', { requireButton: true })).button);
      await evaluate('document.querySelector(".overview-return-btn").click()');
      await evaluate('document.querySelector("[data-action=open-exam-setup]").click()');
      styles.push((await check('exam setup', { requireButton: true })).button);
      await evaluate('document.querySelector(".overview-return-btn").click()');

      await evaluate('document.querySelector("[data-action=start-memorize]").click()');
      styles.push((await check('memorize entry', { requireButton: true, requireColumn: true })).button);
      await evaluate('document.querySelector("[data-action=next-question]").click()');
      await check('memorize next long question', { requireColumn: true });
      await evaluate('document.querySelector(".overview-return-btn").click()');
      await evaluate('document.querySelector("[data-action=resume-session]").click()');
      await check('memorize resume', { requireColumn: true });
      await evaluate('document.querySelector(".overview-return-btn").click()');

      // Set up practice from the visible home action. A selected answer must
      // survive a dialog, a return to overview and a resume.
      await evaluate('document.querySelector("[data-action=start-practice]").click()');
      await check('practice entry short question', { requireColumn: true });
      if ((width === 320 && theme === 'light') || (width === 390 && theme === 'dark')) {
        const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
        fs.writeFileSync(`/tmp/shiti-question-${width}-${theme}.png`, Buffer.from(screenshot.data, 'base64'));
      }
      await evaluate('document.querySelector("[data-action=next-question]").click()');
      await check('practice next long question', { requireColumn: true });
      await evaluate('document.querySelector("[data-action=prev-question]").click()');
      await check('practice previous short question', { requireColumn: true });
      const before = await evaluate(`(() => {
        window.scrollTo(0, 90);
        return window.scrollY;
      })()`);
      assert.ok(before > 0, `${label}: test page could not scroll`);
      await evaluate('document.querySelector("[data-action=choose-option][data-key=B]").click()');
      const afterSelection = await evaluate('({ scroll: window.scrollY, selected: document.querySelector(".option.selected")?.dataset.key, answer: state.responses[state.sessionQuestions[state.index].id] })');
      assert.ok(Math.abs(afterSelection.scroll - before) <= 2, `${label}: selecting changed scroll`);
      assert.equal(afterSelection.selected, 'B');
      assert.deepEqual(afterSelection.answer, ['B']);
      await evaluate('document.querySelector("[data-action=open-appearance]").click()');
      await evaluate('document.querySelector("[data-action=cancel-dialog]").click()');
      const afterDialog = await evaluate('({ scroll: window.scrollY, answer: state.responses[state.sessionQuestions[state.index].id] })');
      assert.ok(Math.abs(afterDialog.scroll - before) <= 2, `${label}: dialog changed scroll`);
      assert.deepEqual(afterDialog.answer, ['B']);
      await evaluate('window.ShitiNavigation.back()');
      await evaluate('document.querySelector("[data-action=resume-session]").click()');
      await check('practice resume', { requireColumn: true });
      const resumedAnswer = await evaluate('state.responses[state.sessionQuestions[state.index].id]');
      assert.deepEqual(resumedAnswer, ['B']);
      await evaluate('document.querySelector("[data-action=finish-session]").click()');
      await evaluate('document.querySelector("[data-action=confirm-dialog]").click()');
      styles.push((await check('results', { requireButton: true })).button);
      const uniform = styles.map(style => [style.color, style.background, style.border, style.radius, style.font, style.weight].join('|'));
      assert.equal(new Set(uniform).size, 1, `${label}: return button styles differ across pages`);
      if ((width === 320 && theme === 'light') || (width === 390 && theme === 'dark')) {
        const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
        fs.writeFileSync(`/tmp/shiti-layout-${width}-${theme}.png`, Buffer.from(screenshot.data, 'base64'));
      }

      await evaluate('document.querySelector(".overview-return-btn").click()');
      for (const [mode, action] of [['wrong', 'start-wrong'], ['bookmarks', 'start-bookmarks']]) {
        await evaluate(`document.querySelector('[data-action=${action}]').click()`);
        await check(`${mode} entry short question`, { requireColumn: true });
        await evaluate('document.querySelector("[data-action=next-question]").click()');
        await check(`${mode} next long question`, { requireColumn: true });
        await evaluate('window.ShitiNavigation.back()');
        await evaluate('document.querySelector("[data-action=resume-session]").click()');
        await check(`${mode} resume`, { requireColumn: true });
        await evaluate('window.ShitiNavigation.back()');
      }

      for (const [mode, setup, start] of [
        ['random', 'open-random-setup', 'start-random'],
        ['exam', 'open-exam-setup', 'start-exam'],
      ]) {
        await evaluate(`document.querySelector('[data-action=${setup}]').click()`);
        const switchBefore = await evaluate(`(() => {
          const input = document.querySelector('[name=shuffleOptions]');
          const label = input.closest('label');
          const rect = label.getBoundingClientRect();
          return { checked: input.checked, label: label.textContent,
            height: rect.height, left: rect.left, right: rect.right,
            background: getComputedStyle(document.querySelector('.setting-switch')).backgroundColor };
        })()`);
        assert.equal(switchBefore.checked, false, `${label} ${mode}: shuffle should default off`);
        assert.match(switchBefore.label, /选项乱序/);
        assert.ok(switchBefore.height >= 44 && switchBefore.left >= 0 && switchBefore.right <= width,
          `${label} ${mode}: shuffle control must fit and be tappable`);
        await evaluate(`document.querySelector('.shuffle-setting').click()`);
        const switchAfter = await waitFor(async () => {
          const measured = await evaluate(`({ checked: document.querySelector('[name=shuffleOptions]').checked,
            background: getComputedStyle(document.querySelector('.setting-switch')).backgroundColor })`);
          return measured.checked && measured.background !== switchBefore.background ? measured : null;
        }, `${label} ${mode} switch enabled appearance`);
        assert.equal(switchAfter.checked, true, `${label} ${mode}: label tap enables shuffle`);
        assert.notEqual(switchAfter.background, switchBefore.background,
          `${label} ${mode}: enabled switch must be visibly different`);
        await check(`${mode} shuffle setup`, { requireButton: true });
        if (width === 320) {
          await evaluate(`document.querySelector('.shuffle-setting').scrollIntoView({block: 'center'})`);
          const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
          fs.writeFileSync(`/tmp/shiti-shuffle-${mode}-${theme}.png`, Buffer.from(screenshot.data, 'base64'));
        }
        await evaluate(`(() => {
          document.querySelector('[name=singleCount]').value = 2;
          document.querySelector('[name=multipleCount]').value = 0;
          document.querySelector('[data-action=${start}]').click();
        })()`);
        await check(`${mode} entry`, { requireColumn: true });
        const roundOptions = await evaluate('state.sessionQuestions.map(q => q.options)');
        assert.ok(roundOptions.every(options => options.every(option => option.sourceKey)),
          `${label} ${mode}: enabled switch should reach the session`);
        await evaluate('document.querySelector("[data-action=next-question]").click()');
        await check(`${mode} next question`, { requireColumn: true });
        await evaluate('window.ShitiNavigation.back()');
        await evaluate('document.querySelector("[data-action=resume-session]").click()');
        await check(`${mode} resume`, { requireColumn: true });
        assert.deepEqual(await evaluate('state.sessionQuestions.map(q => q.options)'), roundOptions,
          `${label} ${mode}: navigation and resume must keep the option order`);
        await evaluate('window.ShitiNavigation.back()');
      }
      console.log(`layout ${label}: OK; maximum question top offset ${maxColumnOffset}px`);
    }
  } finally {
    socket.close();
    await closeBrowser(browser, profile);
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
