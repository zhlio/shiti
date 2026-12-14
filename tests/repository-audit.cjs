// Cross-review regressions: hostile portable revisions and failed restores with an unopened journal.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const context=vm.createContext({});
for(const file of ['study-model.js','backup.js','study-repository.js']) vm.runInContext(fs.readFileSync(path.join(__dirname,'../static',file),'utf8'),context,{filename:file});
const clone=value=>JSON.parse(JSON.stringify(value));
const bank={id:'unopened-bank',title:'未载入的测试题库',source_name:'audit-fixture',created_at:'2026-12-01T00:00:00.000Z',
 question_count:1,single_count:1,multiple_count:0,judgment_count:0,questions:[
  {id:'audit-q',number:1,kind:'single',stem:'选择甲。',options:[{key:'A',text:'甲'},{key:'B',text:'乙'}],answer:['A'],explanation:'虚构解析。'}]};
const oldProgress={answers:{},wrongMap:{},wrongArchive:{},bookmarks:[],lastIndex:0,exams:[],checkpointRevision:100};
const newerProgress={...clone(oldProgress),answers:{'audit-q':{selected:['A'],correct:true,at:150}},checkpointRevision:200};
function fixture() {
 const banks=new Map([[bank.id,clone(bank)]]), records=new Map([[bank.id,clone(oldProgress)]]),journals=new Map();
 let failRestore=false,failRead=false,failRemove=false,failWriteAt=0,writes=0;
 const storage={
  listBanks:async()=>[...banks.values()].map(({questions,...metadata})=>metadata),
  getBank:async id=>clone(banks.get(id)||null),getProgress:async id=>clone(records.get(id)||null),
  saveProgress:async(id,value)=>{if(++writes===failWriteAt)throw new Error('injected save failure');records.set(id,clone(value));},
  restoreData:async(entries,options={})=>{
    if(failRestore)throw new Error('injected quota failure');
    const result={added:0,updated:0,skipped:0};
    for(const entry of entries){
      const exists=banks.has(entry.bank.id);
      if(exists&&!options.overwrite){result.skipped++;continue;}
      result[exists?'updated':'added']++;
      banks.set(entry.bank.id,clone(entry.bank));records.set(entry.bank.id,clone(entry.progress));
    }
    return result;
  },
 };
 const checkpoint={read:id=>{if(failRead)throw new Error('injected read failure');return journals.get(id)||null;},write:(id,value)=>journals.set(id,value),remove:id=>{if(failRemove)throw new Error('injected cleanup failure');journals.delete(id);}};
 const preferences={getItem(){return null;},setItem(){}};
 const open=()=>context.ShitiRepository.create(storage,preferences,checkpoint,context.ShitiBackup.normalizeProgress);
 return {records,journals,repo:open(),open,setFailRestore(value){failRestore=value;},setFaults(value={}){failRead=!!value.read;failRemove=!!value.remove;failWriteAt=value.write||0;writes=0;}};
}
async function run() {
 // This is an otherwise valid portable backup, not a direct repository injection.
 const hostile={format:'shiti-backup',version:1,createdAt:'2026-12-12T00:00:00.000Z',
   banks:[{bank:clone(bank),progress:{...clone(oldProgress),checkpointRevision:Number.MAX_SAFE_INTEGER}}],
   preferences:{appearance:'system',activeBankId:bank.id}};
 const parsed=context.ShitiBackup.parse(JSON.stringify(hostile));
 assert.equal(Object.prototype.hasOwnProperty.call(parsed.banks[0].progress,'checkpointRevision'),false,
   'Portable backups cannot import a private monotonic checkpoint counter');
 const portable=fixture();
 await portable.repo.restoreData(parsed.banks,{overwrite:true});
 const loaded=await portable.repo.loadBank(bank.id);
 await portable.repo.saveProgress(bank.id,{...clone(loaded.progress),bookmarks:['audit-q']});
 const saved=portable.records.get(bank.id);
 assert.ok(Number.isSafeInteger(saved.checkpointRevision)&&saved.checkpointRevision<Number.MAX_SAFE_INTEGER,
   'A restored portable backup must remain writable with a safe local revision');
 assert.doesNotThrow(()=>context.ShitiBackup.normalizeProgress(saved,bank));
 assert.doesNotThrow(()=>context.ShitiBackup.parse(context.ShitiBackup.stringify([{bank,progress:saved}],{})));
 assert.deepEqual(clone((await portable.open().loadBank(bank.id)).progress.bookmarks),['audit-q']);

 // The current process has not opened this bank: only its previous-process
 // synchronous journal contains the latest answer when restore starts.
 const failure=fixture();
 failure.journals.set(bank.id,JSON.stringify({version:1,bankId:bank.id,progress:clone(newerProgress)}));
 failure.setFailRestore(true);
 await assert.rejects(failure.repo.restoreData([{bank:clone(bank),progress:clone(oldProgress)}],{overwrite:true}),/quota failure/);
 const recovered=await failure.open().loadBank(bank.id);
 assert.deepEqual(clone(recovered.progress.answers),newerProgress.answers,
   'A failed backup transaction must preserve the latest answer from an unopened checkpoint');
 assert.equal(recovered.progress.checkpointRevision,200);

 const max=Number.MAX_SAFE_INTEGER, limit=Math.floor(max/2);
 for(const savedRevision of [limit-1,limit,max-1,max]) {
   const f=fixture();f.records.set(bank.id,{...clone(newerProgress),checkpointRevision:savedRevision});
   const recovered=await f.repo.loadBank(bank.id);
   await f.repo.saveProgress(bank.id,{...recovered.progress,bookmarks:['audit-q']});
   await f.repo.saveProgress('other-bank',clone(oldProgress));
   assert.deepEqual(f.records.get(bank.id).answers,newerProgress.answers);
   assert.ok(Number.isSafeInteger(f.records.get(bank.id).checkpointRevision));
 }
 for(const source of ['database','journal'])for(const fault of [{write:1},{remove:true},{write:2},{read:true}]) {
   const f=fixture();
   const authoritative={...clone(newerProgress),checkpointRevision:max};
   f.records.set(bank.id,source==='database'?authoritative:{...clone(oldProgress),checkpointRevision:max-1});
   f.journals.set(bank.id,JSON.stringify({version:1,bankId:bank.id,progress:source==='journal'?authoritative:{...clone(oldProgress),checkpointRevision:max-1}}));
   f.setFaults(fault);
   await assert.rejects(f.repo.loadBank(bank.id),/failure|无法读取/);
   await assert.rejects(f.repo.saveProgress(bank.id,clone(oldProgress)),/恢复|删除/,'failed recovery blocks stale writes');
   f.setFaults();
   await f.repo.saveProgress('other-bank',clone(oldProgress));
   const reopened=await f.open().loadBank(bank.id);
   assert.deepEqual(clone(reopened.progress.answers),newerProgress.answers,'failure at each migration step preserves the authoritative answer');
   assert.ok(reopened.progress.checkpointRevision<limit);
   const retried=await f.repo.loadBank(bank.id);
   await f.repo.saveProgress(bank.id,{...retried.progress,bookmarks:['audit-q']});
   assert.deepEqual(f.records.get(bank.id).bookmarks,['audit-q']);
 }

 const twoBanks=fixture();
 twoBanks.records.set(bank.id,{...clone(oldProgress),checkpointRevision:limit-1});
 await twoBanks.repo.loadBank(bank.id);
 twoBanks.records.set(bank.id,{...clone(oldProgress),checkpointRevision:max});
 const rebased=await twoBanks.repo.loadBank(bank.id);
 twoBanks.setFaults({write:1});
 const nextAnswer=clone(newerProgress);delete nextAnswer.checkpointRevision;
 await assert.rejects(twoBanks.repo.saveProgress(bank.id,nextAnswer),/failure/);
 assert.ok(JSON.parse(twoBanks.journals.get(bank.id)).progress.checkpointRevision>rebased.progress.checkpointRevision,
   'locally generated rebase revision advances the counter before the next answer');
 twoBanks.setFaults();
 assert.deepEqual(clone((await twoBanks.open().loadBank(bank.id)).progress.answers),newerProgress.answers,
   'a crash after rebasing cannot tie the new journal with the old database revision');
 const unread=fixture();unread.journals.set(bank.id,JSON.stringify({version:1,bankId:bank.id,progress:newerProgress}));
 unread.setFaults({read:true});
 await assert.rejects(unread.repo.loadBank(bank.id),/无法读取/);
 await assert.rejects(unread.repo.saveProgress(bank.id,clone(oldProgress)),/恢复|删除/);
 unread.setFaults();assert.deepEqual(clone((await unread.repo.loadBank(bank.id)).progress.answers),newerProgress.answers);
 console.log('repository audit: portable revisions, local counter rebasing, interrupted recovery, unreadable journals, strict next-answer ordering and failed restores OK');
}
run().catch(error=>{console.error(error);process.exitCode=1;});
