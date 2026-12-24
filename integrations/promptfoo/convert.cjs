'use strict';

// Local Promptfoo v3 results -> EvalDesk v1 pending human-review cases.
// Original implementation. No automatic human scores and no network calls.
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const Core = require('../../core.js');
const MAX_INPUT_BYTES = 20 * 1024 * 1024;
const OWN = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
function requireValue(condition, message) {
  if (!condition) throw new Error(message);
}
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function canonical(value) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return JSON.stringify(value);
  }
  if (typeof value === 'number') {
    requireValue(Number.isFinite(value), '数值必须有限。');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  requireValue(isRecord(value), '只支持 JSON 数据。');
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
}
function hash(value) {
  return createHash('sha256').update(value).digest('hex');
}
function nonEmptyText(value, where) {
  requireValue(typeof value === 'string' && value.trim(), where + ' 必须是非空字符串。');
  return value;
}
function readRows(document) {
  requireValue(isRecord(document) && isRecord(document.results), '请输入 Promptfoo CLI --output 的 JSON 对象。');
  requireValue(document.results.version === 3 && Array.isArray(document.results.results),
    '仅支持 results.version = 3 和 results.results 数组；旧版或 JSONL 请先转换。');
  requireValue(document.results.results.length > 0, '没有结果行。');
  return document.results.results;
}
function identity(row) {
  requireValue(isRecord(row) && isRecord(row.provider), '结果行缺少 provider 对象。');
  const id = nonEmptyText(row.provider.id, 'provider.id');
  const label = row.provider.label == null ? null : nonEmptyText(row.provider.label, 'provider.label');
  return {id, label};
}
function identityKey(provider) {
  return JSON.stringify([provider.id, provider.label]);
}
function listProviders(document) {
  const all = new Map();
  for (const row of readRows(document)) {
    const provider = identity(row);
    const key = identityKey(provider);
    if (!all.has(key)) all.set(key, {...provider, rows:0});
    all.get(key).rows++;
  }
  return [...all.values()];
}
function selectProvider(all, selector, side) {
  nonEmptyText(selector, '回答 ' + side + ' 的提供者选择');
  const matches = all.filter(p => p.id === selector || p.label === selector);
  requireValue(matches.length === 1,
    '回答 ' + side + ' 的提供者 ' + JSON.stringify(selector) + ' 匹配 ' + matches.length + ' 项；请用 --list 并指定唯一的 id / label。');
  return matches[0];
}
function rowCoordinates(row) {
  requireValue(Number.isSafeInteger(row.testIdx) && row.testIdx >= 0, '结果行 testIdx 无效。');
  const repeatIndex = row.repeatIndex == null ? 0 : row.repeatIndex;
  requireValue(Number.isSafeInteger(repeatIndex) && repeatIndex >= 0, '结果行 repeatIndex 无效。');
  requireValue(isRecord(row.prompt), '结果行 prompt 无效。');
  const raw = nonEmptyText(row.prompt.raw, 'prompt.raw');
  const label = nonEmptyText(row.prompt.label, 'prompt.label');
  requireValue(isRecord(row.vars), '结果行 vars 必须为对象。');
  // promptIdx is not a shared column identity: the evaluator may assign a
  // different column to a different provider. Match prompt content + label.
  const key = canonical([row.testIdx, repeatIndex, label, raw, row.vars]);
  return {key,testIdx:row.testIdx,repeatIndex,raw,label,vars:row.vars};
}
function safeGrade(grade, depth=0) {
  if (grade == null) return null;
  requireValue(isRecord(grade) && depth <= 10, '自动评测明细格式无效或嵌套过深。');
  const pass = grade.pass == null ? null : grade.pass;
  requireValue(pass === null || typeof pass === 'boolean', '自动检查 pass 无效。');
  const score = grade.score == null ? null : grade.score;
  requireValue(score === null || (typeof score === 'number' && Number.isFinite(score)), '自动检查 score 无效。');
  const type = isRecord(grade.assertion) && typeof grade.assertion.type === 'string' ? grade.assertion.type : null;
  const components = grade.componentResults == null ? null : grade.componentResults;
  requireValue(components === null || Array.isArray(components), '自动检查 componentResults 无效。');
  return {type, pass, score, components:components?.map(child=>safeGrade(child,depth+1)) ?? null};
}
function decodeOutput(row, context) {
  const failureReason = row.failureReason == null ? null : row.failureReason;
  requireValue(failureReason === null || [0,1,2].includes(failureReason),
    context + ' failureReason 无效。');
  // Promptfoo 0.128.0 puts assertion-failure reasons into row.error as
  // well; preserve those candidate answers when failureReason=1.
  requireValue(failureReason !== 2 && (failureReason === 1 || !row.error) && !row.response?.error,
    context + ' 出现执行错误；请先在 Promptfoo 中解决，不填造候选回答。');
  requireValue(isRecord(row.response) && OWN(row.response,'output') && row.response.output !== null,
    context + ' 缺少 response.output。');
  let answer = row.response.output;
  if (typeof answer !== 'string') {
    canonical(answer); // reject non-JSON data and non-finite numbers.
    answer = JSON.stringify(answer,null,2);
  }
  nonEmptyText(answer,context + ' 候选回答');
  requireValue(typeof row.success === 'boolean', context + ' success 无效。');
  requireValue(failureReason !== 1 || row.success === false, context + ' 断言失败标识与 success 冲突。');
  const score = row.score == null ? null : row.score;
  requireValue(score === null || (typeof score === 'number' && Number.isFinite(score)),
    context + ' score 无效。');
  return {answer,auto:{success:row.success,score,failureReason,
    grading:safeGrade(row.gradingResult)}};
}
function convert(document, {a,b,source,inputHash=null,rubric=Core.DEFAULT_RUBRIC}) {
  requireValue(source === 'demo' || source === 'external',
    '必须声明 --source demo（合成）或 external（外部导入，仍需人工核验）。');
  const rows = readRows(document);
  const providers = listProviders(document);
  const left = selectProvider(providers,a,'A');
  const right = selectProvider(providers,b,'B');
  const keyA = identityKey(left), keyB = identityKey(right);
  requireValue(keyA !== keyB,'A/B 必须是不同的提供者配置。');
  const normalizedRubric = Core.validateRubric(rubric);
  const groups = new Map();
  for (const row of rows) {
    const k = identityKey(identity(row));
    if (k !== keyA && k !== keyB) continue;
    const side = k === keyA ? 'A' : 'B';
    const coord = rowCoordinates(row);
    if (!groups.has(coord.key)) groups.set(coord.key,{coord,A:null,B:null});
    const group = groups.get(coord.key);
    requireValue(group[side] === null,
      '用例 ' + coord.testIdx + ' / 重复轮次 ' + coord.repeatIndex + ' 出现重复 ' + side + ' 结果，无法安全配对。');
    const decoded = decodeOutput(row,'用例 ' + coord.testIdx + ' / ' + side);
    const title = row.testCase?.description ?? row.description ?? null;
    requireValue(title == null || typeof title === 'string', '用例描述必须是文本。');
    group[side] = {...decoded,title};
  }
  requireValue(groups.size > 0 && groups.size <= 100,
    '应有 1–100 个待人工评测用例；请在 Promptfoo 先筛选结果。');
  const cases = [], records = [];
  const evalId = typeof document.evalId === 'string' ? document.evalId : null;
  const ordered = [...groups.values()].sort((x,y) =>
    x.coord.testIdx - y.coord.testIdx || x.coord.repeatIndex - y.coord.repeatIndex ||
    (x.coord.key < y.coord.key ? -1 : x.coord.key > y.coord.key ? 1 : 0));
  for (const group of ordered) {
    const {coord,A,B} = group;
    requireValue(A && B,'未找到完整 A/B 配对：用例 ' + coord.testIdx +
      ' / 重复轮次 ' + coord.repeatIndex + '。请检查两侧提示词、变量和重复次数，禁止补造。');
    requireValue(A.title === B.title,
      '用例 ' + coord.testIdx + ' 的描述不一致，禁止混配。');
    const id = 'pf_' + hash(canonical([evalId,keyA,keyB,coord.key])).slice(0,32);
    const title = (A.title?.trim() || 'Promptfoo 用例 ' + (coord.testIdx + 1)) +
      (coord.repeatIndex ? '（重复 '+(coord.repeatIndex+1)+'）' : '');
    const ref = typeof coord.vars.reference === 'string' ? coord.vars.reference : '';
    const domain = typeof coord.vars.domain === 'string' && coord.vars.domain.trim() ?
      coord.vars.domain : 'Promptfoo 导入';
    const disclaimer = source === 'demo' ?
      '合成固定文本；不是模型实测。' : '外部导入；来源真实性由导入者核实。';
    cases.push({id,source:source==='demo'?'demo':'manual',title,domain,prompt:coord.raw,
      a:A.answer,b:B.answer,
      reference:(ref?ref+'\n\n':'')+'【Promptfoo 导入】'+disclaimer+
        ' 自动检查结果与提供者映射另存 provenance；人工评分不得直接复制自动分数。',
      scores:Core.blankScores(normalizedRubric),evidence:'',issues:[]});
    records.push({caseId:id,testIdx:coord.testIdx,repeatIndex:coord.repeatIndex,
      promptLabel:coord.label,promptSha256:hash(coord.raw),varsSha256:hash(canonical(coord.vars)),
      A:A.auto,B:B.auto});
  }
  const state = Core.validateState({version:Core.VERSION,rubric:normalizedRubric,cases});
  Core.parse(JSON.stringify(state,null,2)+'\n'); // includes actual EvalDesk byte limit.
  return {
    state,
    provenance:{
      format:'evaldesk-promptfoo-provenance-v1',
      inputSha256:inputHash,
      sourceDeclaration:source,
      sourceVerification:source==='demo'?'synthetic; not a model run':'not independently verified',
      evalId,
      promptfooVersion:typeof document.metadata?.promptfooVersion==='string'?document.metadata.promptfooVersion:null,
      timestamp:typeof document.results.timestamp==='string'?document.results.timestamp:null,
      evaluationResultRows:rows.length,
      selectedRows:records.length * 2,
      ignoredOtherProviderRows:rows.length - records.length * 2,
      providerA:{id:left.id,label:left.label},
      providerB:{id:right.id,label:right.label},
      note:'Automatic results are separate from human scores. Reasons, assertion values, raw configuration and traces are intentionally omitted.',
      records
    }
  };
}
function parseInput(filename) {
  const stat = fs.statSync(filename);
  requireValue(stat.isFile() && stat.size<=MAX_INPUT_BYTES,'输入须为不超过 20 MiB 的普通文件。');
  const raw = fs.readFileSync(filename);
  requireValue(raw.length<=MAX_INPUT_BYTES,'输入超过 20 MiB。');
  let document;
  try { document=JSON.parse(raw.toString('utf8')); }
  catch { throw new Error('输入不是有效 JSON。'); }
  return {document,inputHash:hash(raw)};
}
function argsFor(argv) {
  const result={};
  const values=new Set(['--input','--a','--b','--source','--output','--provenance']);
  for(let i=0;i<argv.length;i++){
    const token=argv[i];
    requireValue(!OWN(result,token),'重复参数：'+token);
    if(token==='--list'||token==='--help'){result[token]=true;continue;}
    requireValue(values.has(token)&&i+1<argv.length&&!argv[i+1].startsWith('--'),'无效参数：'+token);
    result[token]=argv[++i];
  }
  return result;
}
function writeNewOutputs(input, output, report, result) {
  requireValue(new Set([input,output,report].map(x=>path.resolve(x))).size===3,
    '输入、评测 JSON 和 provenance 必须是不同的文件。');
  requireValue(!fs.existsSync(output)&&!fs.existsSync(report),
    '输出文件已存在；为防覆盖，请更换文件名。');
  const created=[];
  try {
    fs.writeFileSync(output,JSON.stringify(result.state,null,2)+'\n',{flag:'wx'});created.push(output);
    fs.writeFileSync(report,JSON.stringify(result.provenance,null,2)+'\n',{flag:'wx'});created.push(report);
  } catch(err) {
    // Roll back only files created by this invocation. Never replace existing data.
    for(const file of created){try{fs.unlinkSync(file);}catch{}}
    throw err;
  }
}
function main(argv) {
  const args=argsFor(argv);
  if(args['--help']){
    console.log('node convert.cjs --input results.json --list\n' +
      'node convert.cjs --input results.json --a ProviderA --b ProviderB --source demo|external --output cases.json --provenance details.json');
    return;
  }
  for (const arg of ['--input']) requireValue(args[arg],'缺少 '+arg);
  const {document,inputHash}=parseInput(args['--input']);
  if(args['--list']){
    requireValue(Object.keys(args).length===2,'--list 只接受 --input。');
    console.log(JSON.stringify(listProviders(document),null,2));return;
  }
  for(const arg of ['--a','--b','--source','--output','--provenance']) requireValue(args[arg],'缺少 '+arg);
  const result=convert(document,{a:args['--a'],b:args['--b'],source:args['--source'],inputHash});
  writeNewOutputs(args['--input'],args['--output'],args['--provenance'],result);
  console.log('已生成 '+result.state.cases.length+' 条未评分用例；自动检查另存：'+args['--provenance']);
}
if(require.main===module){
  try{main(process.argv.slice(2));}catch(error){
    console.error('转换失败：'+error.message);process.exitCode=1;
  }
}
module.exports={convert,listProviders,parseInput,writeNewOutputs};
