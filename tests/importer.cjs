// DOCX and PDF extraction both feed this parser; fixtures are fictional.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const context = { console };
context.window = context;
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(root, 'static/importer.js'), 'utf8'), context);
const parse = (text, name = '混合题型.docx') => JSON.parse(JSON.stringify(context.QuestionImporter.parseText(text, name)));
const mixed = `虚构混合题库
一、单选题
1. 一个正确选项。
A. 甲 B. 乙
答案：B
二、多选题
1. 两个正确选项。
A. 甲 B. 乙 C. 丙
答案：AB
三、判断题
1. 甲是甲。
答案：正确
解析：同一个字。
2. 甲是乙。
答案：错误
3. 甲是甲。
答案：对
4. 甲是乙。
答案：错
5. 甲是甲。
答案：√
6. 甲是乙。
答案：×
7. 甲是甲。
答案：true
8. 甲是乙。
答案：false
9. 甲是甲。
答案：A
10. 甲是乙。
答案：B`;
for (const name of ['混合题型.docx', '混合题型.pdf']) {
  const bank = parse(mixed, name);
  assert.equal(bank.questions.length, 12);
  assert.deepEqual(bank.questions.map(q => q.kind), ['single', 'multiple', ...Array(10).fill('judgment')]);
  assert.deepEqual(bank.questions.slice(2).map(q => q.answer[0]), ['A','B','A','B','A','B','A','B','A','B']);
  assert.deepEqual(bank.questions.slice(2).map(q => q.number), [1,2,3,4,5,6,7,8,9,10]);
  for (const q of bank.questions.slice(2)) assert.deepEqual(q.options, [{key:'A',text:'正确'},{key:'B',text:'错误'}]);
  assert.equal(bank.questions[2].explanation, '同一个字。');
  assert.equal(bank.warnings.length, 0);
}
const tagged = parse(`1. 【判断题】甲是甲。
A. 错误 B. 正确
答案：B
2. (判断题)甲是乙。
A. 错 B. 对
答案：A
3. 甲是甲。
题型：判断题
答案：正确
4. 判断题：甲是乙。
答案：false
5. 请判断哪个单选选项更符合题意。
A. 正确 B. 错误
答案：A`);
assert.deepEqual(tagged.questions.map(q => q.kind), ['judgment','judgment','judgment','judgment','single']);
assert.deepEqual(tagged.questions.map(q => q.answer[0]), ['A','B','A','B','A']);
assert.equal(tagged.questions[0].stem, '甲是甲。');
assert.equal(tagged.questions[1].stem, '甲是乙。');
for (const header of ['题型：判断题', '【判断题】', '(判断题)']) {
  const bank = parse(`${header}\n1. 甲是甲。\n答案：对`, '判断题头.pdf');
  assert.equal(bank.title, '判断题头');
  assert.equal(bank.questions[0].kind, 'judgment');
}
const bad = parse(`判断题
1. 无效答案。
A. 正确 B. 错误
答案：也许
2. 无效选项。
A. 苹果 B. 西瓜
答案：A
3. 不明确的答案。
答案：true false
4. 不明确的选项答案。
答案：AB
5. 无效字母。
答案：C
6. 有效判断题。
答案：正确
7. 有效判断题。
A. false B. true
答案：A`);
assert.equal(bad.questions.length, 2);
assert.deepEqual(bad.questions.map(q => q.number), [6,7]);
assert.deepEqual(bad.questions.map(q => q.answer[0]), ['A','B']);
assert.match(bad.warnings.join(' '), /5.*判断题.*跳过/);
assert.throws(() => parse('判断题\n1. 没有有效答案。\n答案：也许'), /没有识别出/);
const missing = parse('判断题\n1. 遗漏答案。\nA. 正确 B. 错误\n2. 后续有效题。\n答案：对');
assert.equal(missing.questions.length, 1);
assert.equal(missing.questions[0].number, 2);
assert.match(missing.warnings.join(' '), /1.*判断题.*跳过/);

// Bank summaries gain a count without changing existing IDs or progress.
const values = new Map();
const storeContext = { window: {}, localStorage: { getItem:key=>values.get(key)||null, setItem:(key,value)=>values.set(key,value) } };
vm.createContext(storeContext);
vm.runInContext(fs.readFileSync(path.join(root, 'static/storage.js'), 'utf8'), storeContext);
(async () => {
  const storage = storeContext.window.StudyStorage;
  const bank = parse(mixed);
  bank.id = 'retained-bank';
  bank.questions[0].id = 'retained-question';
  await storage.saveProgress(bank.id, {answers:{'retained-question':{selected:['B'],correct:true}},wrongMap:{'retained-question':{streak:1}}});
  const before = JSON.stringify(await storage.getProgress(bank.id));
  const saved = await storage.saveBank(bank);
  assert.equal(saved.id, bank.id);
  assert.equal(saved.questions[0].id, 'retained-question');
  assert.equal(saved.judgment_count, 10);
  assert.equal(saved.single_count, 1);
  assert.equal(saved.multiple_count, 1);
  assert.equal((await storage.listBanks())[0].judgment_count, 10);
  assert.equal(JSON.stringify(await storage.getProgress(bank.id)), before);
  const renamed = await storage.renameBank(bank.id, '重命名后');
  assert.equal(renamed.judgment_count, 10);
  assert.equal(renamed.questions[0].id, 'retained-question');
  assert.equal(JSON.stringify(await storage.getProgress(bank.id)), before);
  console.log('importer: mixed types, judgment markers/answers, reversed options, invalid input and storage counts OK');
})().catch(error => { console.error(error); process.exitCode = 1; });
