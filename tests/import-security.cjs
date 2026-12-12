// Real DOCX/PDF extraction and hostile-input regression with fictional documents.
const assert = require('node:assert/strict');
const { closeBrowser } = require('./browser-process.cjs');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const http = require('node:http');
const JSZip = require('../static/vendor/jszip.min.js');

const root = path.resolve(__dirname, '..');
const browserPath = process.env.SHITI_CHROME_BIN || '/tmp/shiti-chrome/chrome-headless-shell-linux64/chrome-headless-shell';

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


function fictionalPdf() {
  const columns = [
    ['1. Two plus two?', 'A. 3', 'B. 4', 'Answer: B', 'Explanation: Addition.'],
    ['2. Numbers below 3?', 'A. 1', 'B. 2', 'C. 4', 'Answer: AB'],
  ];
  const operations = [];
  columns.forEach((lines, column) => lines.forEach((line, index) => {
    const literal=line.replace(/[\\()]/g,'\\$&');
    operations.push(`BT /F1 12 Tf ${40+column*300} ${750-index*20} Td (${literal}) Tj ET`);
  }));
  const content=operations.join('\n');
  const objects=[
    '<< /Type /Catalog /Pages 2 0 R /OpenAction 6 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
    '<< /S /JavaScript /JS (globalThis.shitiPdfCanary=1) >>',
  ];
  let pdf='%PDF-1.4\n';
  const offsets=[0];
  for(let i=0;i<objects.length;i++) { offsets.push(Buffer.byteLength(pdf)); pdf+=`${i+1} 0 obj\n${objects[i]}\nendobj\n`; }
  const xref=Buffer.byteLength(pdf);
  pdf+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`;
  for(const offset of offsets.slice(1)) pdf+=`${String(offset).padStart(10,'0')} 00000 n \n`;
  pdf+=`trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf);
}

function xmlDocument(lines) {
  const escape=value=>value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  return '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+
    lines.map(line=>'<w:p><w:r><w:t>'+escape(line)+'</w:t></w:r></w:p>').join('')+'</w:body></w:document>';
}
async function zipDocument(xml) {
  const zip=new JSZip(); zip.file('word/document.xml',xml);
  return zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'});
}

(async()=>{
  // HTTP mirrors the APK's same-origin asset loading and exercises real workers.
  const requests = [];
  const failOnce = new Set(['/static/vendor/pdf.min.js']);
  const countRequests = pathname => requests.filter(value=>value===pathname).length;
  const server=http.createServer((request,response)=>{
    const requested=decodeURIComponent(new URL(request.url,'http://localhost').pathname);
    requests.push(requested);
    if(failOnce.delete(requested)) { response.writeHead(503);response.end();return; }
    const target=path.resolve(root,'.'+requested);
    if(!target.startsWith(path.join(root,'static')+path.sep)||!fs.existsSync(target)||!fs.statSync(target).isFile()) {
      response.writeHead(404);response.end();return;
    }
    const mime=target.endsWith('.js')?'text/javascript':target.endsWith('.css')?'text/css':target.endsWith('.html')?'text/html':'application/octet-stream';
    response.writeHead(200,{'Content-Type':mime});fs.createReadStream(target).pipe(response);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let runtime;
  try {
    runtime=await launchBrowser();
    const {send,evaluate}=client(runtime.socket);
    await send('Page.enable');
    await send('Page.navigate',{url:`http://127.0.0.1:${server.address().port}/static/index.html`});
    await waitFor(()=>evaluate('Boolean(window.QuestionImporter)'), 'importer script');
    assert.equal(countRequests('/static/vendor/jszip.min.js'),0);
    assert.equal(countRequests('/static/vendor/pdf.min.js'),0);
    assert.equal(await evaluate('Boolean(window.JSZip || window.pdfjsLib)'),false);
    await evaluate(`(() => {
      const NativeWorker = window.Worker;
      window.shitiWorkerMessages = 0;
      window.Worker = function (...args) {
        const worker = new NativeWorker(...args);
        worker.addEventListener('message', () => { window.shitiWorkerMessages++; });
        return worker;
      };
      window.Worker.prototype = NativeWorker.prototype;
    })()`);
    const importBytes=async(bytes,name)=>evaluate(`(async()=>{
      const bytes=Uint8Array.from(atob(${JSON.stringify(bytes.toString('base64'))}), c=>c.charCodeAt(0));
      try{return {bank:await QuestionImporter.parseDocument(new File([bytes],${JSON.stringify(name)}))};}
      catch(error){return {error:error.message};}
    })()`);
    const docx=await zipDocument(xmlDocument([
      '1. 【单选题】选择乙。','A. 甲','B. 乙','答案：B',
      '2. 【多选题】选择甲和乙。','A. 甲','B. 乙','C. 丙','答案：AB',
      '3. 【判断题】甲是甲。','答案：正确',
      '4. 【单选题】<script>globalThis.shitiDocxCanary=1</script> 是纯文本。','A. 甲','B. 乙','答案：A',
    ]));
    const [imported, parallel]=await Promise.all([importBytes(docx,'audit.docx'),importBytes(docx,'parallel.docx')]);
    assert.deepEqual(parallel.bank.questions,imported.bank.questions,'Concurrent first imports share a single parser load');
    assert.equal(countRequests('/static/vendor/jszip.min.js'),1);
    assert.equal(countRequests('/static/vendor/pdf.min.js'),0);
    assert.ok(imported.bank,imported.error);
    assert.deepEqual(imported.bank.questions.map(q=>q.kind),['single','multiple','judgment','single']);
    assert.deepEqual(imported.bank.questions.map(q=>q.answer),[['B'],['A','B'],['A'],['A']]);
    assert.match(imported.bank.questions[3].stem,/<script>/);
    assert.equal(await evaluate('Boolean(window.shitiDocxCanary)'),false);
    // UTF-8 Chinese and emoji must survive boundaries between decompressed blocks.
    const largeStems=Array.from({length:300},(_,index)=>'跨块中文🙂'.repeat(18)+index);
    const chunkedDocx=await zipDocument(xmlDocument(largeStems.flatMap((stem,index)=>[
      `${index+1}. 【判断题】${stem}`, `答案：${index%2?'错误':'正确'}`,
    ])));
    const chunked=await importBytes(chunkedDocx,'utf8-blocks.docx');
    assert.ok(chunked.bank,chunked.error);
    assert.deepEqual(chunked.bank.questions.map(q=>q.stem),largeStems);
    assert.deepEqual(chunked.bank.questions.map(q=>q.answer[0]),largeStems.map((_,index)=>index%2?'B':'A'));
    const failedLoad=await importBytes(fictionalPdf(),'first-load-fails.pdf');
    assert.match(failedLoad.error,/解析组件加载失败.*重试/);
    const pdf=await importBytes(fictionalPdf(),'audit.pdf');
    assert.equal(countRequests('/static/vendor/pdf.min.js'),2,'Failed parser load can be retried');
    assert.ok(pdf.bank,pdf.error);
    assert.deepEqual(pdf.bank.questions.map(q=>q.answer),[['B'],['A','B']]);
    assert.equal(await evaluate('Boolean(window.shitiPdfCanary)'),false);
    assert.ok(await evaluate('window.shitiWorkerMessages > 0'),'PDF extraction ran in a communicating worker');
    console.log('real DOCX/PDF: mixed types, two-column text, answers and script inertness OK');

    const invalid=await importBytes(Buffer.from('not a pdf'),'broken.pdf');
    assert.match(invalid.error,/PDF 文件无法读取/);
    const dtd=await zipDocument('<!DOCTYPE x [<!ENTITY x "expanded">]>'+xmlDocument(['&x;']));
    assert.match((await importBytes(dtd,'entities.docx')).error,/不受支持的 XML 实体/);
    const bomb=await zipDocument(xmlDocument(['X'.repeat(16*1024*1024)]));
    assert.ok(bomb.length<100000,'Small compressed file expands beyond allowed document size');
    assert.match((await importBytes(bomb,'expanded.docx')).error,/解压后超过 16 MB/);
    // Underreport the declared size: the streaming output check must still stop it.
    const forged=Buffer.from(bomb);
    const central=forged.indexOf(Buffer.from([0x50,0x4b,0x01,0x02]));
    assert.ok(central>=0);
    forged.writeUInt32LE(1024,central+24);
    assert.match((await importBytes(forged,'underreported.docx')).error,/解压后超过 16 MB/);
    await evaluate(`new Promise((resolve,reject)=>{
      const script=document.createElement('script');script.src='vendor/pdf.worker.min.js';
      script.onload=resolve;script.onerror=()=>reject(new Error('fallback script failed'));document.head.appendChild(script);
    })`);
    const fallback=await importBytes(fictionalPdf(),'fallback.pdf');
    assert.deepEqual(fallback.bank.questions.map(q=>q.answer),[['B'],['A','B']]);
    const recovered=await importBytes(docx,'after-failure.docx');
    assert.equal(recovered.bank.questions.length,4,'An import remains usable after rejected documents');
    assert.equal(countRequests('/static/vendor/jszip.min.js'),1,'Repeated DOCX imports reuse JSZip');
    assert.equal(countRequests('/static/vendor/pdf.min.js'),2,'Repeated PDF imports reuse the successful load');
    console.log('real malformed PDF, XML entities, compressed/forged-size DOCX, lazy-load/retry, worker fallback and UTF-8 block checks OK');
  } finally {
    if(runtime) {runtime.socket.close();await closeBrowser(runtime.browser, runtime.profile);}
    await new Promise(resolve=>server.close(resolve));
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
