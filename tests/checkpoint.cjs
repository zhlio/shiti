// Repository recovery contracts; synchronous journal simulates the native/file bridge.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const context=vm.createContext({});
for(const file of ['study-model.js','backup.js','study-repository.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../static',file),'utf8'),context,{filename:file});
}
const clone=value=>JSON.parse(JSON.stringify(value));
const same=(actual,expected,message)=>assert.deepEqual(clone(actual),clone(expected),message);
const bank={id:'bank-a',title:'虚构恢复测试',source_name:'fixture',created_at:'2026-01-01T00:00:00.000Z',question_count:1,single_count:1,multiple_count:0,judgment_count:0,
 questions:[{id:'q1',number:1,kind:'single',stem:'虚构问题',options:[{key:'A',text:'甲'},{key:'B',text:'乙'}],answer:['B'],explanation:'虚构解析'}]};
const original={answers:{q1:{selected:['A'],correct:false,at:123}},wrongMap:{q1:{streak:0,addedAt:123}},
 wrongArchive:{q1:{attempts:0,correctAttempts:0,addedAt:123}},bookmarks:['q1'],exams:[],lastIndex:0,session:null,checkpointRevision:100};
function fixture(){
 const banks=new Map([[bank.id,clone(bank)]]),progress=new Map([[bank.id,clone(original)]]),journals=new Map(),events=[];
 let failWrite=false,failRemove=false,gate=null;
 const storage={
  async getBank(id){return clone(banks.get(id)||null);},async getProgress(id){return clone(progress.get(id)||null);},
  async saveProgress(id,data){events.push(['write',id,clone(data)]);if(gate)await gate;if(failWrite)throw new Error('write failed');progress.set(id,clone(data));},
  async deleteBank(id){banks.delete(id);progress.delete(id);},async listBanks(){return [...banks.values()].map(({questions,...meta})=>meta);},
  async restoreData(entries,options){for(const entry of entries){if(options.overwrite||!banks.has(entry.bank.id)){banks.set(entry.bank.id,clone(entry.bank));progress.set(entry.bank.id,clone(entry.progress));}}return {restored:entries.length};},
 };
 const checkpoint={write(id,text){journals.set(id,text);},read(id){return journals.get(id)||null;},remove(id){if(failRemove)throw new Error('cleanup failed');journals.delete(id);}};
 const preferences={getItem(){return null;},setItem(){}};
 const fresh=()=>context.ShitiRepository.create(storage,preferences,checkpoint,context.ShitiBackup.normalizeProgress);
 return {banks,progress,journals,events,storage,fresh,repo:fresh(),setFailWrite(value){failWrite=value;},setFailRemove(value){failRemove=value;},setGate(value){gate=value;}};
}
const journal=(progress,id=bank.id)=>JSON.stringify({version:1,bankId:id,progress});
async function run(){
 const f=fixture();let release;f.setGate(new Promise(resolve=>{release=resolve;}));
 const input=clone(original);input.answers.q1={selected:['B'],correct:true,at:456};delete input.wrongMap.q1;
 const saving=f.repo.saveProgress(bank.id,input);
 const synchronous=JSON.parse(f.journals.get(bank.id));
 assert.equal(synchronous.progress.answers.q1.correct,true,'checkpoint exists before asynchronous saving starts');
 input.answers.q1.selected.push('A');
 same(synchronous.progress.answers.q1.selected,['B']);
 same(f.progress.get(bank.id),original,'database still holds the older record');
 release();await saving;assert.equal(f.journals.has(bank.id),false);
 assert.ok(f.progress.get(bank.id).checkpointRevision>original.checkpointRevision);
 // Revision ordering prevents a cleanup failure from restoring an obsolete draft.
 for(const revision of [1,100]){
  const stale=fixture();stale.journals.set(bank.id,journal({...clone(original),bookmarks:[],checkpointRevision:revision}));
  const loaded=await stale.repo.loadBank(bank.id);
  same(loaded.progress,original);assert.equal(stale.events.length,0);
 }
 const recovered=fixture();const newer={...clone(original),bookmarks:[],checkpointRevision:200};
 const validatedNewer=clone(newer);delete validatedNewer.session; // A null session canonicalizes to an absent field.
 recovered.journals.set(bank.id,journal(newer));
 same((await recovered.fresh().loadBank(bank.id)).progress,validatedNewer);
 same(recovered.progress.get(bank.id),validatedNewer);
 assert.equal(recovered.journals.has(bank.id),false);
 const unavailable=fixture();unavailable.setFailWrite(true);unavailable.journals.set(bank.id,journal(newer));
 const recoveryRepo=unavailable.fresh();const retained=await recoveryRepo.loadBank(bank.id);
 same(retained.progress,validatedNewer);assert.match(retained.warning,/恢复/);assert.ok(unavailable.journals.has(bank.id));
 unavailable.setFailWrite(false);await recoveryRepo.flushProgress();same(unavailable.progress.get(bank.id),validatedNewer);
 // Malformed syntax, routing, schema and session must not replace known-good learning records.
 const corruptions=[
  '{bad-json', JSON.stringify({version:2,bankId:bank.id,progress:newer}), journal(newer,'wrong-bank'),
  journal({...newer,checkpointRevision:-1}),journal({...newer,checkpointRevision:'200'}),
  journal({...newer,answers:'broken'}),journal({...newer,wrongMap:[]}),
  journal({...newer,wrongArchive:{q1:{attempts:'oops',correctAttempts:0}}}),
  journal({...newer,session:{version:999}}),
 ];
 for(const raw of corruptions){
  const invalid=fixture();invalid.journals.set(bank.id,raw);
  const result=await invalid.fresh().loadBank(bank.id);
  same(result.progress,original,'invalid journal must use the valid stored record');
  assert.ok(result.warning,'journal corruption must be visible');
  same(invalid.progress.get(bank.id),original,'invalid journal must not be persisted over valid records');
 }
 // Completed rounds and restored backups must not revive an older session journal.
 const sessionState=context.ShitiStudy.createState(),sessionModel=context.ShitiStudy.create(sessionState);
 sessionModel.applyBank(clone(bank),clone(original));sessionModel.startSession('practice');
 const unfinished=sessionModel.sessionSnapshot();
 const completed=fixture();completed.progress.set(bank.id,{...clone(original),session:null,checkpointRevision:300});
 completed.journals.set(bank.id,journal({...newer,session:unfinished}));
 assert.equal((await completed.repo.loadBank(bank.id)).progress.session,null);
 const restored=fixture();restored.journals.set(bank.id,journal({...newer,checkpointRevision:999999}));
 const backupProgress={...clone(original),bookmarks:[],checkpointRevision:10};
 await restored.repo.restoreData([{bank:clone(bank),progress:backupProgress}],{overwrite:true});
 const portableProgress=clone(backupProgress);delete portableProgress.checkpointRevision;
 same((await restored.fresh().loadBank(bank.id)).progress,portableProgress);
 const skipped=fixture();skipped.journals.set(bank.id,journal(newer));
 await skipped.repo.restoreData([{bank:clone(bank),progress:backupProgress}],{overwrite:false});
 same((await skipped.fresh().loadBank(bank.id)).progress,validatedNewer,'skipped conflicts preserve current-bank checkpoints');
 const deleted=fixture();deleted.setFailRemove(true);deleted.journals.set(bank.id,journal(newer));
 await deleted.repo.deleteBank(bank.id);
 await assert.rejects(deleted.fresh().loadBank(bank.id),/不存在|删除/);
 assert.equal(deleted.progress.has(bank.id),false);
 assert.equal(deleted.events.length,0,'leftover deleted-bank journals cannot write orphan progress');
 console.log('checkpoints: synchronous drafts, snapshot isolation, revisions, corrupt journals, retry, restore and deletion isolation OK');
}
run().catch(error=>{console.error(error);process.exitCode=1;});
