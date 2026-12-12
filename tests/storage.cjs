const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../static/storage.js'), 'utf8');
const values = new Map();
let nextId = 0;

function openStorage() {
  // No IndexedDB: exercise the browser fallback and simulate reopening the app
  // with the same persistent localStorage contents.
  const context = {
    window: {},
    crypto: { randomUUID: () => `bank-${++nextId}` },
    localStorage: {
      getItem: key => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
    },
  };
  context.globalThis = context;
  vm.runInNewContext(source, context, { filename: 'static/storage.js' });
  return context.window.StudyStorage;
}

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

async function run() {
  let storage = openStorage();
  const first = await storage.saveBank({
    title: '旧题库', source_name: 'first.docx',
    questions: [{ number: 7, kind: 'single', stem: '测试题', options: [
      { key: 'A', text: '甲' }, { key: 'B', text: '乙' },
    ], answer: ['B'], explanation: '解析' }],
  });
  const second = await storage.saveBank({
    title: '其他题库', source_name: 'second.pdf',
    questions: [{ kind: 'multiple', stem: '另一个题', options: [
      { key: 'A', text: '甲' }, { key: 'B', text: '乙' },
    ], answer: ['A', 'B'], explanation: '另一段解析' }],
  });
  const firstBefore = plain(first);
  const secondBefore = plain(second);
  const progress = {
    answers: { [first.questions[0].id]: { correct: false, selected: ['A'] } },
    wrongMap: { [first.questions[0].id]: { streak: 1, addedAt: 123 } },
    bookmarks: [first.questions[0].id],
    exams: [{ score: 12, completedAt: '2026-12-09T00:00:00Z' }],
    lastIndex: 4,
  };
  await storage.saveProgress(first.id, progress);
  const progressBefore = values.get('shuati-local-v1:progress');

  const renamed = await storage.renameBank(first.id, '  新题库  ');
  assert.equal(renamed.title, '新题库');
  assert.deepEqual(plain({ ...renamed, title: firstBefore.title }), firstBefore);
  assert.equal(values.get('shuati-local-v1:progress'), progressBefore);
  assert.deepEqual(plain(await storage.getBank(second.id)), secondBefore);
  assert.equal((await storage.listBanks()).find(bank => bank.id === first.id).title, '新题库');

  storage = openStorage();
  assert.equal((await storage.getBank(first.id)).title, '新题库');
  assert.deepEqual(plain((await storage.getBank(first.id)).questions), firstBefore.questions);
  assert.deepEqual(plain(await storage.getProgress(first.id)), progress);
  assert.deepEqual(plain(await storage.getBank(second.id)), secondBefore);

  await assert.rejects(storage.renameBank(first.id, '   '), /不能为空/);
  await assert.rejects(storage.renameBank(first.id, '题'.repeat(101)), /100/);
  await assert.rejects(storage.renameBank('missing-bank', '新名称'), /不存在/);
  assert.equal((await storage.getBank(first.id)).title, '新题库');
  assert.equal((await storage.listBanks()).length, 2);
  assert.equal((await storage.renameBank(first.id, '题'.repeat(100))).title.length, 100);
  // Storage IDs must not resolve inherited properties or invoke prototype setters.
  assert.equal(await storage.getBank('__proto__'), null);
  assert.equal(await storage.getBank('constructor'), null);
  for (const id of ['__proto__', 'constructor', 'toString']) {
    const reserved = await storage.saveBank({ ...firstBefore, id, title: '保留字测试' });
    await storage.saveProgress(id, { answers: { one: { correct: false } } });
    storage = openStorage();
    assert.equal((await storage.getBank(id)).id, id);
    assert.ok((await storage.listBanks()).some(bank => bank.id === id));
    await storage.renameBank(id, '重命名保留字测试');
    assert.deepEqual(plain(await storage.getProgress(id)), { answers: { one: { correct: false } } });
    await storage.deleteBank(id);
    assert.equal(await storage.getBank(id), null);
    assert.equal(await storage.getProgress(id), null);
  }
  await storage.deleteBank(first.id);
  assert.equal(await storage.getBank(first.id), null);
  assert.equal(await storage.getProgress(first.id), null);
  assert.deepEqual(plain(await storage.getBank(second.id)), secondBefore,
    'deleting one bank preserves another bank and its questions');
  console.log('storage fallback rename: OK (IndexedDB path not exercised)');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
