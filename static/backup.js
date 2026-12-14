/** Portable local backups. Treat every imported JSON field as untrusted data. */
(function (root) {
'use strict';
const MAX_BYTES = 50 * 1024 * 1024;
const MAX_BANKS = 1000;
const MAX_QUESTIONS = 500000;
const forbidden = new Set([...Object.getOwnPropertyNames(Object.prototype), 'prototype']);
const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
const fail = message => { throw new Error(`备份格式不正确：${message}`); };
function object(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${label}须为对象`);
  return value;
}
function fields(value, allowed, label) {
  object(value, label);
  for (const key of Object.keys(value)) if (!allowed.includes(key)) fail(`${label}包含不支持的字段 ${key}`);
}
function text(value, label, limit = 2000000, empty = false) {
  if (typeof value !== 'string' || value.length > limit || (!empty && !value.trim())) fail(`${label}文字无效或过长`);
  return value;
}
function id(value, label) {
  text(value, label, 256);
  if (forbidden.has(value) || /[\u0000-\u001f\u007f]/.test(value)) fail(`${label}包含非法标识`);
  return value;
}
function integer(value, label, max = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < 0 || value > max) fail(`${label}须为有效非负整数`);
  return value;
}
function boolean(value, label) { if (typeof value !== 'boolean') fail(`${label}须为布尔值`); return value; }
function timestamp(value, label) { return integer(value, label, 8640000000000000); }
function array(value, label, max) { if (!Array.isArray(value) || value.length > max) fail(`${label}数量无效`); return value; }
function utf8Length(value) {
  let length = 0;
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code < 128) length++;
    else if (code < 2048) length += 2;
    else if (code >= 0xd800 && code <= 0xdbff && index + 1 < value.length &&
        value.charCodeAt(index + 1) >= 0xdc00 && value.charCodeAt(index + 1) <= 0xdfff) { length += 4; index++; }
    else length += 3;
    if (length > MAX_BYTES) break;
  }
  return length;
}
function inspectTree(value) {
  // Walk depth-first without retaining a work item for every element of a
  // hostile wide array before its size can be rejected.
  const pending = [{ value, depth: 0, keys: null, index: 0 }];
  let count = 0;
  while (pending.length) {
    const item = pending[pending.length - 1];
    if (!item.keys) {
      if (++count > 8000000 || item.depth > 32) fail('内容嵌套或字段数量过多');
      if (!item.value || typeof item.value !== 'object') { pending.pop(); continue; }
      if (Array.isArray(item.value) && item.value.length > MAX_QUESTIONS) fail('列表数量过多');
      item.keys = Object.keys(item.value);
      if (item.keys.length > MAX_QUESTIONS) fail('对象字段数量过多');
    }
    if (item.index >= item.keys.length) { pending.pop(); continue; }
    const key = item.keys[item.index++];
    if (forbidden.has(key)) fail('包含不允许的对象字段');
    pending.push({ value: item.value[key], depth: item.depth + 1, keys: null, index: 0 });
  }
}
function keys(value, allowed, label, allowEmpty = false) {
  array(value, label, 8);
  if ((!allowEmpty && !value.length) || new Set(value).size !== value.length || value.some(key => typeof key !== 'string' || !allowed.has(key))) fail(`${label}选项不存在或重复`);
  return value.slice();
}
function question(value) {
  fields(value, ['id','number','kind','stem','options','answer','explanation'], '题目');
  const kind = value.kind;
  if (!['single','multiple','judgment'].includes(kind)) fail('题型无法识别');
  const options = array(value.options, '选项', 8).map(option => {
    fields(option, ['key','text'], '选项');
    if (typeof option.key !== 'string' || !/^[A-H]$/.test(option.key)) fail('选项字母无效');
    return { key: option.key, text: text(option.text, '选项内容') };
  });
  const allowed = new Set(options.map(option => option.key));
  if (options.length < 2 || allowed.size !== options.length) fail('选项缺少或重复');
  const answer = keys(value.answer, allowed, '正确答案');
  if (kind !== 'multiple' && answer.length !== 1) fail('单选或判断题只能有一个答案');
  if (kind === 'judgment' && (options.length !== 2 || options[0].key !== 'A' || options[0].text !== '正确' || options[1].key !== 'B' || options[1].text !== '错误')) fail('判断题选项须为正确、错误');
  return { id:id(value.id, '题目 ID'), number:integer(value.number, '题号', 1000000), kind,
    stem:text(value.stem, '题干'), options, answer, explanation:text(value.explanation ?? '', '解析', 2000000, true) };
}
function answerRecord(value, q) {
  fields(value, ['selected','correct','at'], '答题记录');
  const selected = keys(value.selected, new Set(q.options.map(option=>option.key)), '作答');
  if (q.kind !== 'multiple' && selected.length !== 1) fail('单选或判断题的作答数量无效');
  const correct = boolean(value.correct, '作答结果');
  if (correct !== (selected.slice().sort().join('') === q.answer.slice().sort().join(''))) fail('作答结果与答案不一致');
  const record = { selected, correct };
  if (own(value, 'at')) record.at = timestamp(value.at, '作答时间');
  return record;
}
function progress(value, bank) {
  if (value == null) return null;
  fields(value, ['answers','bookmarks','lastIndex','exams','wrongMap','wrongArchive','session','checkpointRevision'], '学习记录');
  const byId = new Map(bank.questions.map(q=>[q.id,q]));
  const dictionary = (source, label, convert) => {
    const result = {};
    object(source, label);
    for (const [key, entry] of Object.entries(source)) {
      id(key, label+' ID');
      if (!byId.has(key)) fail(`${label}关联了不存在的题目`);
      result[key] = convert(entry, byId.get(key));
    }
    return result;
  };
  const answers = dictionary(value.answers ?? {}, '答题记录', answerRecord);
  const wrongMap = dictionary(value.wrongMap ?? {}, '错题重练', entry => {
    fields(entry, ['streak','addedAt'], '错题重练');
    const normalized = { streak:integer(entry.streak, '连对次数', 2) };
    if (own(entry,'addedAt')) normalized.addedAt = timestamp(entry.addedAt, '错题时间');
    return normalized;
  });
  const wrongArchive = dictionary(value.wrongArchive ?? {}, '永久错题库', (entry,q) => {
    fields(entry, ['addedAt','attempts','correctAttempts','lastAnswer'], '永久错题记录');
    const attempts = integer(entry.attempts ?? 0, '错题练习次数');
    const normalized = { attempts, correctAttempts:integer(entry.correctAttempts ?? 0, '错题正确次数', attempts) };
    if (own(entry,'addedAt')) normalized.addedAt = timestamp(entry.addedAt, '错题时间');
    if (own(entry,'lastAnswer')) normalized.lastAnswer = answerRecord(entry.lastAnswer,q);
    return normalized;
  });
  // Older app records may predate the permanent archive or the retry map.
  if (!own(value,'wrongMap')) for (const [key,answer] of Object.entries(answers)) if (!answer.correct) wrongMap[key]={streak:0};
  if (!own(value,'wrongArchive')) for (const key of new Set([...Object.keys(wrongMap),...Object.keys(answers).filter(key=>!answers[key].correct)])) wrongArchive[key]={attempts:0,correctAttempts:0};
  const bookmarks = array(value.bookmarks ?? [], '收藏', bank.questions.length).map(key=>id(key,'收藏 ID'));
  if (new Set(bookmarks).size !== bookmarks.length || bookmarks.some(key=>!byId.has(key))) fail('收藏包含重复或不存在的题目');
  const exams = array(value.exams ?? [], '考试记录', 1000).map(exam => {
    fields(exam, ['score','total','correct','count','at','completedAt'], '考试记录');
    const count=integer(exam.count ?? bank.questions.length,'考试题量',bank.questions.length);
    const total=exam.total ?? count;
    if (!Number.isFinite(total) || total<0 || total>count*1000 || !Number.isInteger(total*2)) fail('考试总分无效');
    if (!Number.isFinite(exam.score) || exam.score<0 || exam.score>total || !Number.isInteger(exam.score*2)) fail('考试得分无效');
    const normalized={score:exam.score,total,correct:integer(exam.correct ?? 0,'考试答对数量',count),count};
    if (own(exam,'at')) normalized.at=timestamp(exam.at,'考试时间');
    else if (own(exam,'completedAt')) {
      const at=Date.parse(text(exam.completedAt,'考试时间',64));
      if (!Number.isFinite(at) || at<0) fail('考试时间无效');
      normalized.at=at;
    }
    return normalized;
  });
  const normalized={answers,wrongMap,wrongArchive,bookmarks,lastIndex:integer(value.lastIndex ?? 0,'当前位置',bank.questions.length-1),exams};
  if (own(value,'checkpointRevision')) normalized.checkpointRevision=integer(value.checkpointRevision,'保存版本');
  if (value.session != null) {
    if (!root.ShitiStudy?.normalizeSession) fail('缺少会话校验组件');
    normalized.session=root.ShitiStudy.normalizeSession(value.session,bank);
    if (!normalized.session) fail('续答状态无效');
    if (normalized.session.mode==='archive' && normalized.session.questionIds.some(key=>!own(wrongArchive,key))) fail('错题续答状态与错题库不一致');
  }
  return normalized;
}
function normalize(value) {
  inspectTree(value);
  fields(value, ['format','version','createdAt','banks','preferences'], '备份');
  if (value.format !== 'shiti-backup') fail('不是拾题备份文件');
  if (value.version !== 1) fail('不支持此备份版本，请更新应用');
  const createdAt = text(value.createdAt,'备份时间',64);
  if (!Number.isFinite(Date.parse(createdAt))) fail('备份时间无效');
  const seen = new Set();
  let total = 0;
  const banks = array(value.banks,'题库',MAX_BANKS).map(entry => {
    fields(entry,['bank','progress'],'题库条目');
    const bank=entry.bank;
    fields(bank,['id','title','source_name','created_at','question_count','single_count','multiple_count','judgment_count','questions'],'题库');
    const bankId=id(bank.id,'题库 ID');
    if (seen.has(bankId)) fail('题库 ID 重复');
    seen.add(bankId);
    const questions=array(bank.questions,'题目',MAX_QUESTIONS).map(question);
    total+=questions.length;
    if (!questions.length || total>MAX_QUESTIONS || new Set(questions.map(q=>q.id)).size!==questions.length) fail('题目数量过多、为空或 ID 重复');
    const created=text(bank.created_at,'题库创建时间',64);
    if (!Number.isFinite(Date.parse(created))) fail('题库创建时间无效');
    const counts={question_count:questions.length,single_count:0,multiple_count:0,judgment_count:0};
    for (const q of questions) counts[q.kind+'_count']++;
    for (const [key,count] of Object.entries(counts)) if (own(bank,key) && bank[key]!==count) fail('题型数量与题目内容不一致');
    const normalizedBank={id:bankId,title:text(bank.title,'题库名称',512),source_name:text(bank.source_name ?? '本地备份','来源名称',512),created_at:created,...counts,questions};
    const normalizedProgress = progress(entry.progress, normalizedBank);
    // Revisions order this device's recovery journal; they are not portable
    // learning data and must never be imported into another device's clock.
    if (normalizedProgress) delete normalizedProgress.checkpointRevision;
    return {bank:normalizedBank,progress:normalizedProgress};
  });
  const preferences=value.preferences ?? {};
  fields(preferences,['appearance','activeBankId'],'偏好');
  const appearance=preferences.appearance ?? 'system';
  if (!['system','light','dark'].includes(appearance)) fail('外观偏好无效');
  const activeBankId=preferences.activeBankId ?? null;
  if (activeBankId!==null && (!seen.has(id(activeBankId,'当前题库 ID')))) fail('当前题库不在备份中');
  return {format:'shiti-backup',version:1,createdAt,banks,preferences:{appearance,activeBankId}};
}
function parse(serialized) {
  if (typeof serialized!=='string') fail('文件内容须为文字');
  if (serialized.length>MAX_BYTES || utf8Length(serialized)>MAX_BYTES) throw new Error('备份文件超过 50 MB，请减少题库后重新备份。');
  let value;
  try {value=JSON.parse(serialized);} catch {fail('JSON 内容无法读取');}
  return normalize(value);
}
function stringify(entries, preferences = {}) {
  const ids=new Set(entries.map(entry=>entry.bank.id));
  const value={format:'shiti-backup',version:1,createdAt:new Date().toISOString(),banks:entries,
    preferences:{appearance:preferences.appearance ?? 'system',activeBankId:ids.has(preferences.activeBankId)?preferences.activeBankId:null}};
  // Pass exports through the same boundary so unsupported/corrupt records are
  // reported before the user replaces a previously usable backup file.
  const serialized=JSON.stringify(value);
  return JSON.stringify(parse(serialized));
}
root.ShitiBackup={stringify,parse,MAX_BYTES,normalizeProgress(value,bank) { inspectTree(value); return progress(value,bank); }};
})(typeof window!=='undefined'?window:globalThis);
