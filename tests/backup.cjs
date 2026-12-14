// Untrusted backups and atomic localStorage restore; fixtures never ship in APK assets.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const ctx={console};ctx.window=ctx;vm.createContext(ctx);
for(const name of ['study-model.js','backup.js']) vm.runInContext(fs.readFileSync(path.join(root,'static',name),'utf8'),ctx);
const plain=value=>JSON.parse(JSON.stringify(value));
const bank={id:'backup-bank',title:'虚构备份库',source_name:'fiction.docx',created_at:'2026-12-01T00:00:00.000Z',
 question_count:3,single_count:1,multiple_count:1,judgment_count:1,
 questions:[
  {id:'q1',number:1,kind:'single',stem:'选甲。',options:[{key:'A',text:'甲'},{key:'B',text:'乙'}],answer:['A'],explanation:'虚构解析。'},
  {id:'q2',number:2,kind:'multiple',stem:'选甲乙。',options:[{key:'A',text:'甲'},{key:'B',text:'乙'},{key:'C',text:'丙'}],answer:['A','B'],explanation:''},
  {id:'q3',number:3,kind:'judgment',stem:'甲是甲。',options:[{key:'A',text:'正确'},{key:'B',text:'错误'}],answer:['A'],explanation:''},
 ]};
const progress={answers:{q1:{selected:['B'],correct:false,at:123}},wrongMap:{q1:{streak:1,addedAt:122}},
 wrongArchive:{q1:{addedAt:122,attempts:2,correctAttempts:1,lastAnswer:{selected:['A'],correct:true,at:124}}},
 bookmarks:['q2'],lastIndex:1,exams:[{score:2,total:3,correct:2,count:3,at:125}],checkpointRevision:126};
const base={format:'shiti-backup',version:1,createdAt:'2026-12-12T00:00:00.000Z',banks:[{bank,progress}],preferences:{appearance:'dark',activeBankId:bank.id}};
const parse=value=>plain(ctx.ShitiBackup.parse(JSON.stringify(value)));
assert.deepEqual(plain(ctx.ShitiBackup.normalizeProgress(progress,bank)),progress);
const good=parse(base);
const portableBase=plain(base); delete portableBase.banks[0].progress.checkpointRevision;
assert.deepEqual(good,portableBase);
assert.equal(progress.checkpointRevision,126,'export cannot mutate live local revision');
const serialized=ctx.ShitiBackup.stringify(base.banks,base.preferences);
const builtin=JSON.parse(fs.readFileSync(path.join(root,'tests/fixtures/builtin-test-75.json'),'utf8'));
builtin.created_at='2026-12-01T00:00:00.000Z';
const builtinRoundTrip=ctx.ShitiBackup.parse(ctx.ShitiBackup.stringify([{bank:builtin,progress:null}],{}));
assert.deepEqual(plain(builtinRoundTrip.banks[0].bank.questions),builtin.questions);
assert.deepEqual(parse(JSON.parse(serialized)).banks,portableBase.banks);
const detached=ctx.ShitiBackup.parse(serialized);detached.banks[0].bank.questions[0].stem='改过';
assert.equal(bank.questions[0].stem,'选甲。');
assert.equal(JSON.parse(ctx.ShitiBackup.stringify([], {appearance:'system',activeBankId:'missing'})).preferences.activeBankId,null);
const invalid=[
 value=>value.version=2,
 value=>value.format='other',
 value=>value.preferences.activeBankId='unknown',
 value=>value.preferences.appearance='blue',
 value=>value.banks.push(plain(value.banks[0])),
 value=>value.banks[0].bank.questions[1].id='q1',
 value=>value.banks[0].bank.questions[0].options[1].key='A',
 value=>value.banks[0].bank.questions[0].options[1].text='',
 value=>value.banks[0].bank.questions[0].answer=['C'],
 value=>value.banks[0].bank.questions[0].answer=['A','B'],
 value=>value.banks[0].bank.questions[0].kind='essay',
 value=>value.banks[0].bank.questions[2].options[0].text='yes',
 value=>value.banks[0].bank.single_count=9,
 value=>value.banks[0].progress.answers.q1.correct=true,
 value=>value.banks[0].progress.answers.unknown={selected:['A'],correct:true},
 value=>value.banks[0].progress.bookmarks=['q1','q1'],
 value=>value.banks[0].progress.lastIndex=3,
 value=>value.banks[0].progress.wrongMap.q1.streak=3,
 value=>value.banks[0].progress.wrongArchive.q1.correctAttempts=3,
 value=>value.banks[0].progress.exams[0].score=4,
 value=>value.banks[0].progress.checkpointRevision=-1,
 value=>value.banks[0].progress.session={version:1},
 value=>value.banks=Array(1001).fill(value.banks[0]),
];
for(const mutate of invalid){const value=plain(base);mutate(value);assert.throws(()=>parse(value),/备份|会话|续答/);}
for(const key of ['__proto__','prototype','constructor','toString','valueOf']) {
 const value=JSON.stringify(base).replace('"answers":{',`"answers":{"${key}":{"polluted":true},`);
 assert.throws(()=>ctx.ShitiBackup.parse(value),/不允许/);
}
assert.equal({}.polluted,undefined);
assert.throws(()=>ctx.ShitiBackup.parse(' '.repeat(ctx.ShitiBackup.MAX_BYTES+1)),/50 MB/);
assert.throws(()=>ctx.ShitiBackup.parse('中'.repeat(Math.floor(ctx.ShitiBackup.MAX_BYTES/3)+1)),/50 MB/);
assert.throws(()=>ctx.ShitiBackup.parse('{bad json'),/JSON/);
// Current model snapshots are validated, not copied blindly from a backup.
const state=ctx.ShitiStudy.createState(),model=ctx.ShitiStudy.create(state);
model.applyBank(plain(bank),plain(progress));
model.startRandom({singleCount:1,multipleCount:1,judgmentCount:1,shuffleOptions:true});
model.selectAnswer('A');
const session=model.sessionSnapshot();
const sessionBackup=plain(base);sessionBackup.banks[0].progress.session=plain(session);
assert.deepEqual(parse(sessionBackup).banks[0].progress.session,plain(session));
sessionBackup.banks[0].bank.questions[0].stem='篡改题目';
assert.throws(()=>parse(sessionBackup),/会话|题库|续答/);
const archiveState=ctx.ShitiStudy.createState(),archive=ctx.ShitiStudy.create(archiveState);
archive.applyBank(plain(bank),plain(progress));archive.startSession('archive');
const missingArchive=plain(base);missingArchive.banks[0].progress.session=plain(archive.sessionSnapshot());missingArchive.banks[0].progress.wrongArchive={};
assert.throws(()=>parse(missingArchive),/错题续答/);

const values=new Map();let failWrites=false;
function openStorage() {
 const context={window:{},localStorage:{getItem:key=>values.get(key)??null,
  setItem(key,value){if(failWrites&&key.endsWith(':snapshot')){const error=new Error('quota');error.name='QuotaExceededError';throw error;}values.set(key,value);},
  removeItem:key=>values.delete(key)}};
 vm.runInNewContext(fs.readFileSync(path.join(root,'static/storage.js'),'utf8'),context);
 return context.window.StudyStorage;
}
(async()=>{
 let storage=openStorage();await storage.saveBank(bank);await storage.saveProgress(bank.id,progress);
 const sibling={...plain(bank),id:'sibling',title:'本机其他库'};await storage.saveBank(sibling);
 const remote=plain(base.banks);remote[0].bank.title='备份名称';remote[0].progress.bookmarks=['q1'];
 const added={bank:{...plain(bank),id:'new-bank',title:'新增库'},progress:plain(progress)};
 const before=JSON.stringify(await storage.exportData());
 failWrites=true;await assert.rejects(storage.restoreData([...remote,added],{overwrite:true}),/空间不足/);
 assert.equal(JSON.stringify(await storage.exportData()),before,'Failed first snapshot commit leaves both old keys unchanged');
 failWrites=false;
 assert.deepEqual(plain(await storage.restoreData([...remote,added])),{added:1,updated:0,skipped:1});
 assert.equal((await storage.getBank(bank.id)).title,bank.title);
 assert.deepEqual(plain(await storage.getProgress(bank.id)),progress);
 storage=openStorage();assert.equal((await storage.getBank('new-bank')).title,'新增库','Atomic snapshot survives reopening');
 assert.deepEqual(plain(await storage.restoreData(remote,{overwrite:true})),{added:0,updated:1,skipped:0});
 assert.equal((await storage.getBank(bank.id)).title,'备份名称');assert.deepEqual(plain((await storage.getProgress(bank.id)).bookmarks),['q1']);
 assert.equal((await storage.getBank('sibling')).title,'本机其他库');
 const committed=JSON.stringify(await storage.exportData());failWrites=true;
 await assert.rejects(storage.restoreData([{bank:{...plain(bank),id:'later'},progress:null}]),/空间不足/);
 assert.equal(JSON.stringify(await storage.exportData()),committed,'Failed subsequent snapshot commit is also atomic');failWrites=false;
 await storage.renameBank('new-bank','快照后的改名');await storage.saveProgress('new-bank',{answers:{}});
 assert.equal((await openStorage().getBank('new-bank')).title,'快照后的改名');
 assert.deepEqual(plain(await openStorage().getProgress('new-bank')),{answers:{}});
 await storage.restoreData([{bank:plain(bank),progress:null}],{overwrite:true});assert.equal(await storage.getProgress(bank.id),null,'Explicit overwrite without progress clears only that bank history');
 await assert.rejects(storage.restoreData([added,added]),/ID/);
 console.log('backup: strict format/IDs/answers/progress/session/size; fallback conflict policy, atomic failure and restart OK');
})().catch(error=>{console.error(error);process.exitCode=1;});
