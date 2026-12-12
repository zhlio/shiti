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


// Every menu action must remain reachable when phone height is limited.
async function run() {
  const { browser, profile, socket } = await launchBrowser();
  const { send, evaluate } = client(socket);
  try {
    await send('Page.enable');
    await send('Runtime.enable');
    if (!process.argv.includes('--judgment')) await send('Page.addScriptToEvaluateOnNewDocument', { source: "localStorage.setItem('shiti:builtin-test-75-v1:installed', '1');" });
    await send('Page.navigate', { url: pageUrl });
    await waitFor(() => evaluate('!!window.StudyStorage && !!document.querySelector(".empty-home")'), 'empty app');
    await evaluate(`(async () => {
      for (let i = 0; i < 12; i++) await StudyStorage.saveBank({
        id: 'menu-' + i, title: '虚构菜单题库 ' + i,
        questions: [{ kind: 'single', stem: '菜单测试？', options: [{key:'A',text:'甲'}, {key:'B',text:'乙'}], answer:['B'] }]
      });
      await boot();
    })()`);
    for (const theme of ['light', 'dark']) {
      for (const [width, height, drawer] of [[844,390,true], [667,375,true], [568,320,true], [320,700,true], [1024,768,false]]) {
        const label = `${width}x${height} ${theme}`;
        await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
        await evaluate(`window.ShitiTheme.setPreference('${theme}'); state.sideOpen = false; render(); window.scrollTo(0,0)`);
        const menuVisible = await evaluate(`getComputedStyle(document.querySelector('.mobile-menu')).display !== 'none'`);
        assert.equal(menuVisible, drawer, `${label}: compact screens need a menu button`);
        if (drawer) {
          await evaluate(`document.querySelector('.mobile-menu').click()`);
          await waitFor(() => evaluate(`Math.abs(document.querySelector('.sidebar').getBoundingClientRect().left) < 1`), `${label} open sidebar`);
        }
        const actions = await evaluate(`Array.from(document.querySelectorAll('.sidebar button')).map((button, index) => ({index, name:button.textContent.trim()}))`);
        const bankListHeight = await evaluate(`document.querySelector('.bank-list').getBoundingClientRect().height`);
        assert.ok(bankListHeight >= 44, `${label}: bank list must not collapse`);
        for (const action of actions) {
          const measured = await evaluate(`(() => {
            const button = document.querySelectorAll('.sidebar button')[${action.index}];
            button.scrollIntoView({block:'nearest', inline:'nearest', behavior:'instant'});
            const rect = button.getBoundingClientRect();
            const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
            const hit = document.elementFromPoint(x, y);
            return {top:rect.top, bottom:rect.bottom, height:rect.height, hit:!!hit && (hit === button || button.contains(hit)), pageScroll:window.scrollY};
          })()`);
          assert.ok(measured.top >= -1 && measured.bottom <= height + 1 && measured.hit,
            `${label}: unreachable menu action ${action.name}: ${JSON.stringify(measured)}`);
          assert.ok(measured.height >= 42, `${label}: action compressed ${action.name}`);
          assert.equal(measured.pageScroll, 0, `${label}: menu scrolling moved the page`);
        }
        const sidebarScroll = await evaluate(`document.querySelector('.sidebar').scrollTop`);
        if (height <= 390) assert.ok(sidebarScroll > 0, `${label}: sidebar must scroll to bottom actions`);
        // Tapping the last bank after scrolling must remain functional.
        const expectedBank = await evaluate(`(() => {
          const bank = Array.from(document.querySelectorAll('.bank-item')).at(-1);
          bank.scrollIntoView({block:'nearest', behavior:'instant'});
          const id=bank.dataset.id; bank.click(); return id;
        })()`);
        await waitFor(() => evaluate(`state.bank.id === ${JSON.stringify(expectedBank)} && !state.loading`), `${label} select bank`);
        if (drawer) {
          await evaluate(`document.querySelector('.mobile-menu').click()`);
          assert.equal(await evaluate('window.ShitiNavigation.back(); state.sideOpen'), false, `${label}: Android back closes menu`);
          await evaluate(`document.querySelector('.mobile-menu').click(); document.querySelector('.side-scrim').click()`);
          assert.equal(await evaluate('state.sideOpen'), false, `${label}: backdrop closes menu`);
        }
        console.log(`menu ${label}: all ${actions.length} actions reachable, bank selection and close OK`);
      }
    }
  } finally {
    socket.close(); browser.kill(); fs.rmSync(profile, { recursive:true, force:true });
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
