// Run the Android URI policy on the JVM and exercise the page CSP in Chromium.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { spawn, execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'shiti-security-'));
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const servers = [];
let browser, socket;

function verifyDocumentPolicy() {
  const harness = path.join(temp, 'DocumentPolicyTest.java');
  fs.writeFileSync(harness, `package com.shiti.app;
public final class DocumentPolicyTest {
  private static void check(boolean value, String label) {
    if (!value) throw new AssertionError(label);
  }
  public static void main(String[] args) {
    String document = "content://com.android.providers.downloads.documents/document/42";
    check(DocumentSelectionPolicy.isAllowed(document, 10001, 10002, true), "granted system document");
    check(DocumentSelectionPolicy.isAllowed("content://org.example.cloud_provider/document/a%20b.docx", 10003, 10002, true), "granted third-party document");
    check(DocumentSelectionPolicy.isAllowed("content://org.example.cloud/document/数学.pdf", 10003, 10002, true), "Unicode document name");
    check(DocumentSelectionPolicy.isAllowed("content://10@org.example.cloud/document/12", 10003, 10002, true), "granted work-profile document");
    check("org.example.cloud".equals(DocumentSelectionPolicy.providerAuthority("content://10@org.example.cloud/document/12")), "work-profile provider resolution");
    check(!DocumentSelectionPolicy.isAllowed(document, 10001, 10002, false), "missing read grant");
    check(!DocumentSelectionPolicy.isAllowed(document, 10002, 10002, true), "app-owned provider");
    check(!DocumentSelectionPolicy.isAllowed(document, -1, 10002, true), "unknown provider");
    String[] rejected = { null, "", "file:///data/data/com.shiti.app/shared_prefs/appearance.xml", "https://example.com/private.pdf", "data:application/pdf;base64,AA==", "content:/document/1", "content://authority", "content://user@authority/document/1", "content://%61uthority/document/1", "content://authority/document/%xx" };
    for (String uri : rejected) check(!DocumentSelectionPolicy.isAllowed(uri, 10001, 10002, true), "unsafe URI: " + uri);
    System.out.println("Android document policy: 19 access cases passed");
  }
}`);
  const androidJar = process.env.ANDROID_JAR || '/usr/lib/android-sdk/platforms/android-23/android.jar';
  execFileSync('javac', ['-source', '8', '-target', '8', '-Xlint:-options', '-classpath', androidJar, '-d', temp,
    path.join(root, 'android/src/com/shiti/app/MainActivity.java'), harness], { stdio: 'pipe' });
  process.stdout.write(execFileSync('java', ['-cp', temp, 'com.shiti.app.DocumentPolicyTest'], { encoding: 'utf8' }));
}

async function serve(handler) {
  const server = http.createServer(handler);
  servers.push(server);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return server;
}
async function waitFor(check, label) {
  const until = Date.now() + 15000;
  let last;
  while (Date.now() < until) {
    try { const value = await check(); if (value) return value; } catch (error) { last = error; }
    await delay(80);
  }
  throw new Error(`Timed out: ${label}; ${last || ''}`);
}

async function verifyCsp() {
  let externalRequests = 0;
  const external = await serve((req, res) => { externalRequests++; res.end('window.externalScriptExecuted=true;'); });
  external.on('upgrade', (req, connection) => { externalRequests++; connection.destroy(); });
  const externalUrl = `http://127.0.0.1:${external.address().port}`;
  const probe = `(() => {
    window.securityProbe = { violations: [], evalBlocked: false };
    const result = window.securityProbe;
    document.addEventListener('securitypolicyviolation', e => result.violations.push(e.effectiveDirective));
    try { new Function('window.evalExecuted=true')(); } catch { result.evalBlocked=true; }
    const inline = document.createElement('script'); inline.textContent='window.inlineExecuted=true'; document.body.append(inline);
    const remote = document.createElement('script'); remote.src=${JSON.stringify(externalUrl + '/script.js')}; document.body.append(remote);
    const button = document.createElement('button'); button.setAttribute('onclick', 'window.handlerExecuted=true'); document.body.append(button); button.click();
    const frame = document.createElement('iframe'); frame.src=${JSON.stringify(externalUrl + '/frame')}; document.body.append(frame);
    fetch(${JSON.stringify(externalUrl + '/fetch')}).catch(() => {});
    try { new WebSocket(${JSON.stringify(externalUrl.replace('http:', 'ws:') + '/socket')}).onerror = () => {}; } catch {}
    const form=document.createElement('form'); form.action=${JSON.stringify(externalUrl + '/submit')}; document.body.append(form); form.submit();
    const worker=new Worker('vendor/pdf.worker.min.js');
    worker.onmessage = event => { if(event.data && event.data.action==='ready') { result.workerReady=true; worker.terminate(); } };
    worker.onerror = () => { result.workerFailed=true; };
  })();`;
  const appServer = await serve((req, res) => {
    const name = new URL(req.url, 'http://localhost').pathname;
    if (name === '/static/security-probe.js') { res.setHeader('Content-Type', 'application/javascript'); res.end(probe); return; }
    const target = path.resolve(root, '.' + name);
    if (!target.startsWith(root + path.sep + 'static' + path.sep) || !fs.existsSync(target) || !fs.statSync(target).isFile()) { res.writeHead(404); res.end(); return; }
    const types = { '.html':'text/html', '.js':'application/javascript', '.css':'text/css', '.bcmap':'application/octet-stream' };
    res.setHeader('Content-Type', types[path.extname(target)] || 'application/octet-stream');
    fs.createReadStream(target).pipe(res);
  });
  const executable = process.env.SHITI_CHROME_BIN || '/tmp/shiti-chrome/chrome-headless-shell-linux64/chrome-headless-shell';
  const profile = path.join(temp, 'browser');
  browser = spawn(executable, ['--no-sandbox', '--disable-gpu', '--disable-background-networking', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  let errors = ''; browser.stderr.on('data', data => { errors += String(data); });
  const port = await waitFor(() => {
    if (browser.exitCode !== null) throw new Error(errors);
    const file = path.join(profile, 'DevToolsActivePort');
    return fs.existsSync(file) && Number(fs.readFileSync(file, 'utf8').split('\n')[0]);
  }, 'browser');
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  socket = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once:true }); socket.addEventListener('error', reject, { once:true }); });
  let nextId = 0; const pending = new Map();
  socket.addEventListener('message', event => {
    const msg = JSON.parse(event.data), entry = pending.get(msg.id); if (!entry) return;
    pending.delete(msg.id); clearTimeout(entry.timer);
    if (msg.error) entry.reject(new Error(msg.error.message)); else entry.resolve(msg.result);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextId;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('CDP timeout: ' + method)); }, 15000);
    pending.set(id, { resolve, reject, timer }); socket.send(JSON.stringify({id, method, params}));
  });
  const evaluate = async expression => {
    const result = await send('Runtime.evaluate', { expression, awaitPromise:true, returnByValue:true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  };
  await send('Page.enable');
  await send('Page.navigate', { url: `http://127.0.0.1:${appServer.address().port}/static/index.html` });
  await waitFor(() => evaluate('Boolean(window.ShitiTheme && window.QuestionImporter && document.querySelector(".sidebar"))'), 'app scripts under CSP');
  await evaluate(`(() => {const script=document.createElement('script');script.src='security-probe.js';document.body.append(script);})()`);
  await waitFor(() => evaluate('Boolean(window.securityProbe && window.securityProbe.workerReady && window.securityProbe.violations.length >= 6)'), 'security probes and local PDF worker');
  const result = await evaluate('({ ...window.securityProbe, inline:!!window.inlineExecuted, handler:!!window.handlerExecuted, external:!!window.externalScriptExecuted, evaluated:!!window.evalExecuted, app:!!document.querySelector(".sidebar") })');
  assert.equal(result.evalBlocked, true, 'dynamic compilation is blocked');
  assert.equal(result.inline, false, 'injected inline script is blocked');
  assert.equal(result.handler, false, 'inline event handlers are blocked');
  assert.equal(result.external, false, 'external script is blocked');
  assert.equal(result.evaluated, false);
  assert.equal(result.app, true, 'form injection cannot navigate away');
  assert.equal(result.workerReady, true, 'local PDF worker remains functional');
  for (const directive of ['script-src-elem', 'script-src-attr', 'connect-src', 'frame-src', 'form-action']) assert.ok(result.violations.includes(directive), directive);
  await delay(100);
  assert.equal(externalRequests, 0, 'no HTTP or WebSocket traffic reaches the external destination');
  console.log('CSP: app and PDF worker load; inline/eval/external scripts, HTTP, WebSocket, frames and forms blocked');
  await send('Emulation.setDeviceMetricsOverride', {width:320, height:700, deviceScaleFactor:1, mobile:true});
  await evaluate(`(async () => {
    const token='https://example.test/'+ 'abcdefghij'.repeat(35);
    await StudyStorage.saveBank({id:'long-content-audit',title:token,questions:[{
      kind:'single',stem:token,options:[{key:'A',text:token},{key:'B',text:'short'}],
      answer:['A'],explanation:token
    }]});
    await loadBank('long-content-audit'); startSession('practice'); updateSelection('A'); submitAnswer();
  })()`);
  for (const theme of ['light','dark']) {
    await evaluate(`window.ShitiTheme.setPreference('${theme}')`);
    const layout = await evaluate(`(() => {
      const card=document.querySelector('.question-card').getBoundingClientRect();
      return { viewport:innerWidth, width:document.documentElement.scrollWidth,
        outliers:[...document.querySelectorAll('.question-title h2,.option-text,.analysis-text')]
          .filter(node=>node.getBoundingClientRect().right>card.right+1 || node.scrollWidth>node.clientWidth+1)
          .map(node=>node.className || node.tagName) };
    })()`);
    assert.ok(layout.width <= 321 && !layout.outliers.length, 'long content at 320px '+theme+': '+JSON.stringify(layout));
  }
  for (const view of ['random-setup','exam-setup']) {
    for (const theme of ['light','dark']) {
      await evaluate(`state.view='${view}';render();window.ShitiTheme.setPreference('${theme}');`);
      const layout = await evaluate(`({width:document.documentElement.scrollWidth,title:document.querySelector('.setup-form-head p').getBoundingClientRect().right,card:document.querySelector('.setup-form').getBoundingClientRect().right})`);
      assert.ok(layout.width <= 321 && layout.title <= layout.card, 'long bank name at 320px '+view+' '+theme+': '+JSON.stringify(layout));
    }
  }
  console.log('Long imported text: questions/options/analysis and setup bank names fit at 320px in both themes');
  await send('Emulation.setDeviceMetricsOverride', {width:700,height:320,deviceScaleFactor:1,mobile:true});
  await evaluate(`document.querySelector('[data-action="open-import"]').click();document.querySelector('[data-action="confirm-dialog"]').click();`);
  for (const theme of ['light','dark']) {
    await evaluate(`window.ShitiTheme.setPreference('${theme}');document.querySelector('.import-modal').scrollTop=0;`);
    const top = await evaluate(`(() => {
      const dialog=document.querySelector('.import-modal').getBoundingClientRect();
      const close=document.querySelector('.modal-close').getBoundingClientRect();
      return {top:dialog.top,bottom:dialog.bottom,closeTop:close.top,closeBottom:close.bottom};
    })()`);
    assert.ok(top.top>=0 && top.bottom<=320 && top.closeTop>=0 && top.closeBottom<=320, 'landscape import close button '+theme+': '+JSON.stringify(top));
    await evaluate(`document.querySelector('.import-submit').scrollIntoView({block:'nearest'});`);
    const bottom = await evaluate(`(() => {const button=document.querySelector('.import-submit').getBoundingClientRect();return {top:button.top,bottom:button.bottom};})()`);
    assert.ok(bottom.top>=0 && bottom.bottom<=320, 'landscape import action reachable '+theme);
  }
  console.log('Landscape import: close and submit remain reachable at 700x320 in both themes');


}

(async () => {
  try { verifyDocumentPolicy(); await verifyCsp(); }
  finally {
    if (socket) socket.close();
    if (browser && browser.exitCode === null) {
      const exited = new Promise(resolve => browser.once('exit', resolve)); browser.kill(); await exited;
    }
    await Promise.all(servers.map(server => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); })));
    fs.rmSync(temp, { recursive:true, force:true });
  }
})().catch(error => { console.error(error); process.exitCode=1; });
