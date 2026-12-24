/* EvalDesk: deterministic, offline human evaluation. No model calls. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.EvalCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const VERSION = 1, MAX_BYTES = 1024 * 1024;
  const SIDES = ['A', 'B'];
  const CATEGORIES = ['事实错误', '指令遵循', '遗漏关键信息', '逻辑推理', '表达与结构', '安全与隐私', '其他'];
  const SEVERITIES = ['P0 严重', 'P1 重要', 'P2 一般'];
  const LEVELS = ['不可用', '明显不足', '部分满足', '基本满足', '完全满足'];
  const DEFAULT_RUBRIC = [
    { id: 'accuracy', name: '正确性', weight: 35, description: '事实、推理、计算与参考依据一致；不编造。' },
    { id: 'instruction', name: '指令遵循', weight: 25, description: '准确理解任务与约束，按指定格式或范围完成。' },
    { id: 'coverage', name: '完整性', weight: 25, description: '覆盖必要信息、关键步骤与合理例外。' },
    { id: 'clarity', name: '表达质量', weight: 15, description: '清晰、简洁、结构合理，方便用户执行。' }
  ];
  let uidCount = 0;
  const id = () => 'id_' + Date.now().toString(36) + '_' + (++uidCount).toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  const copy = value => JSON.parse(JSON.stringify(value));
  function assert(cond, message) { if (!cond) throw Error(message); }
  function obj(x, where) { assert(x !== null && typeof x === 'object' && !Array.isArray(x), where + ' 必须是对象'); return x; }
  function keys(x, allowed, where) { obj(x, where); assert(Object.keys(x).length === allowed.length && allowed.every(k => Object.prototype.hasOwnProperty.call(x,k)), where + ' 字段不符合格式'); return x; }
  function str(x, max, where, required=false) { assert(typeof x === 'string' && x.length <= max && (!required || x.trim().length > 0), where + ' 需为' + (required?'非空':'') + '文本且不超过 ' + max + ' 字符'); return x; }
  function ident(x,w) { assert(typeof x === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(x),w+' ID 非法'); return x; }
  function unique(list,w) { assert(new Set(list.map(x=>x.id)).size === list.length,w+' ID 重复'); }
  function validateRubric(r) {
    assert(Array.isArray(r) && r.length >= 1 && r.length <= 10,'评测维度须为 1–10 项');
    const result=r.map((d,i)=>{const w='维度 '+(i+1); keys(d,['id','name','weight','description'],w); assert(Number.isInteger(d.weight)&&d.weight>=1&&d.weight<=100,w+' 权重须为 1–100 的整数'); return {id:ident(d.id,w),name:str(d.name,40,w+' 名称',true).trim(),weight:d.weight,description:str(d.description,300,w+' 标准',true).trim()}; });
    unique(result,'维度'); assert(new Set(result.map(d=>d.name)).size===result.length,'维度名称重复'); return result;
  }
  function blankScores(r) {return Object.fromEntries(r.map(d=>[d.id,{A:null,B:null}]));}
  function makeCase(fields, rubric) {
    const c = {id:id(), source:'manual', title:fields.title, domain:fields.domain, prompt:fields.prompt, a:fields.a, b:fields.b, reference:fields.reference||'', scores:blankScores(rubric), evidence:'', issues:[]};
    return validateCase(c, rubric);
  }
  function validateIssue(i,w) {
    keys(i,['id','side','category','severity','evidence','action'],w);
    assert(SIDES.includes(i.side),w+' 回答标识无效'); assert(CATEGORIES.includes(i.category),w+' 分类无效'); assert(SEVERITIES.includes(i.severity),w+' 严重级别无效');
    return {id:ident(i.id,w),side:i.side,category:i.category,severity:i.severity,evidence:str(i.evidence,1000,w+' 证据',true).trim(),action:str(i.action,1000,w+' 建议',true).trim()};
  }
  function validateCase(c,rubric) {
    keys(c,['id','source','title','domain','prompt','a','b','reference','scores','evidence','issues'],'用例');
    assert(['demo','manual'].includes(c.source),'用例来源无效');
    keys(c.scores,rubric.map(d=>d.id),'用例评分');
    const scores = Object.fromEntries(rubric.map(d=>{
      const s=keys(c.scores[d.id],SIDES,'评分 '+d.name);
      for(const v of [s.A,s.B]) assert(v === null || (Number.isInteger(v)&&v>=0&&v<=4),'评分须为 0–4 或空值');
      return [d.id,{A:s.A,B:s.B}];
    }));
    assert(Array.isArray(c.issues)&&c.issues.length<=30,'单个用例最多 30 条问题');const issues=c.issues.map((i,n)=>validateIssue(i,'问题 '+(n+1)));unique(issues,'问题');
    return {id:ident(c.id,'用例'),source:c.source,title:str(c.title,100,'标题',true).trim(),domain:str(c.domain,50,'场景',true).trim(),prompt:str(c.prompt,8000,'任务',true),a:str(c.a,12000,'回答 A',true),b:str(c.b,12000,'回答 B',true),reference:str(c.reference,8000,'参考依据'),scores,evidence:str(c.evidence,3000,'评测依据'),issues};
  }
  function validateState(s) {
    keys(s,['version','rubric','cases'],'评测文件'); assert(s.version===VERSION,'不支持的文件版本');
    const rubric=validateRubric(s.rubric); assert(Array.isArray(s.cases)&&s.cases.length<=100,'用例列表须为数组，最多 100 个');
    const cases=s.cases.map(c=>validateCase(c,rubric));unique(cases,'用例');return {version:VERSION,rubric,cases};
  }
  function parse(text) {assert(typeof text==='string'&&new TextEncoder().encode(text).length<=MAX_BYTES,'文件须小于 1 MiB'); let raw;try{raw=JSON.parse(text);}catch(e){throw Error('JSON 无法解析');}return validateState(raw);}
  function score(c,r,side) {
    assert(SIDES.includes(side),'无效的回答标识');
    if (!r.length || r.some(d=>c.scores[d.id][side]===null)) return null;
    const w=r.reduce((sum,d)=>sum+d.weight,0);return r.reduce((sum,d)=>sum+c.scores[d.id][side]*d.weight,0)*25/w;
  }
  function completed(c,r) {return score(c,r,'A')!==null&&score(c,r,'B')!==null&&c.evidence.trim().length>0;}
  function winner(c,r) {
    if (!completed(c,r)) return null;
    const diff=score(c,r,'A')-score(c,r,'B');return Math.abs(diff)<1e-9?'tie':(diff>0?'A':'B');
  }
  function quality(n) {return n===null?'pending':n>=85?'good':n>=60?'acceptable':'poor';}
  function aggregate(cases,rubric,filter='all') {
    assert(['all','demo','manual'].includes(filter),'来源筛选无效');
    const list=cases.filter(c=>filter==='all'||c.source===filter), reviewed=list.filter(c=>completed(c,rubric));
    const wins={A:0,B:0,tie:0}, bands={good:0,acceptable:0,poor:0};
    const avg={A:null,B:null}, issues={}; CATEGORIES.forEach(c=>issues[c]=0); const severity={};SEVERITIES.forEach(s=>severity[s]=0);
    for(const c of reviewed){wins[winner(c,rubric)]++;for(const side of SIDES)bands[quality(score(c,rubric,side))]++;}
    for(const side of SIDES)if(reviewed.length)avg[side]=reviewed.reduce((sum,c)=>sum+score(c,rubric,side),0)/reviewed.length;
    for(const c of list)for(const i of c.issues){issues[i.category]++;severity[i.severity]++;}
    return {total:list.length,reviewed:reviewed.length,pending:list.length-reviewed.length,demo:list.filter(c=>c.source==='demo').length,wins,bands,avg,issues,severity,issueCount:Object.values(issues).reduce((a,b)=>a+b,0),
      dimensions:rubric.map(d=>({name:d.name,A:reviewed.length?reviewed.reduce((sum,c)=>sum+c.scores[d.id].A,0)/reviewed.length:null,B:reviewed.length?reviewed.reduce((sum,c)=>sum+c.scores[d.id].B,0)/reviewed.length:null}))};
  }
  // Export only text / Markdown. Escape markup and table delimiters from user content.
  const escapeMD=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replace(/[\\`*_|\[\]#]/g,'\\$&').replace(/\r?\n/g,' ');
  const fmt=n=>n===null?'未完成':n.toFixed(1);
  function report(state,filter='all') {
    const s=validateState(state), a=aggregate(s.cases,s.rubric,filter), list=s.cases.filter(c=>filter==='all'||c.source===filter);
    const lines=['# EvalDesk 人工评测报告','','> 仅为人工评分辅助。合成示例不是实测模型输出；分数不构成通用模型能力排名。','', '## 评测范围',
      '- 来源：'+({all:'全部',demo:'合成示例',manual:'手动录入'}[filter]),'- 用例：'+a.total+' 条；其中合成示例 '+a.demo+' 条；已完成 '+a.reviewed+' 条；待完成 '+a.pending+' 条。',
      '- A/B 分数均以相同已完成用例作为分母；未完成用例不计入平均和胜负。','', '## 比较结果',
      '| 指标 | A | B | 平局 |','| --- | ---: | ---: | ---: |',
      '| 平均分 / 100 | '+fmt(a.avg.A)+' | '+fmt(a.avg.B)+' | — |',
      '| 用例胜数 | '+a.wins.A+' | '+a.wins.B+' | '+a.wins.tie+' |',
      '','质量区间（回答数，分母 = '+(a.reviewed*2)+'）：优秀 '+a.bands.good+' / 可接受 '+a.bands.acceptable+' / 待改进 '+a.bands.poor+'。',
      '', '## 评分标准','按 0–4 人工评分：'+LEVELS.map((l,i)=>i+' '+l).join('；')+'。加权分 = Σ(维度分×权重) / Σ权重 × 25。','',
      ...s.rubric.map(d=>'- '+escapeMD(d.name)+'（权重 '+d.weight+'）：'+escapeMD(d.description)),
      '', '## 问题与优先级','问题共 '+a.issueCount+' 条（包括尚未完成评分的用例）; '+SEVERITIES.map(v=>v+' '+a.severity[v]+' 条').join('；')+'。',
      ...CATEGORIES.filter(v=>a.issues[v]).map(v=>'- '+v+'：'+a.issues[v]+' 条'),
      '', '## 典型用例与改进建议'];
    for(const c of list){
      lines.push('', '### '+escapeMD(c.title)+' · '+(c.source==='demo'?'合成示例':'手动录入'),
        '- 场景：'+escapeMD(c.domain), '- 任务：'+escapeMD(c.prompt),'- 参考依据：'+escapeMD(c.reference||'无'),' - 评测状态：'+(completed(c,s.rubric)?'完成；A '+fmt(score(c,s.rubric,'A'))+'，B '+fmt(score(c,s.rubric,'B')):'待完成'),'- 评分依据：'+escapeMD(c.evidence||'待补充'));
      for(const i of [...c.issues].sort((x,y)=>SEVERITIES.indexOf(x.severity)-SEVERITIES.indexOf(y.severity))){
        lines.push('  - '+i.side+' / '+i.severity+' / '+i.category+'：'+escapeMD(i.evidence)+'；建议：'+escapeMD(i.action));
      }
    }
    lines.push('', '## 下一步','优先验证 P0，再按 P1/P2 聚类制定修复；用相同评测标准复验修复后的回答，并增加边界样本。','避免以小样本平均分或合成示例推断整体能力。对开放式问题建议双人复核并记录分歧。','');return lines.join('\n');
  }
  function demo() {
    const r=copy(DEFAULT_RUBRIC);
    function c(id,title,domain,prompt,a,b,reference,scores,evidence,issues) {
      return {id,source:'demo',title,domain,prompt,a,b,reference,scores:scores?Object.fromEntries(r.map((d,i)=>[d.id,{A:scores[i][0],B:scores[i][1]}])):blankScores(r),evidence:evidence||'',issues:issues||[]};
    }
    return validateState({version:VERSION,rubric:r,cases:[
      c('demo1','知识库问答 · 退款政策','客服问答','根据资料回答：商品签收后第 10 天发现未使用的商品不合适，能否申请无理由退货？请说明运费责任。','可以。签收后 30 天内均支持无理由退货，退货运费由商家承担。','不能依据当前资料申请 7 日无理由退货：签收已满 10 天。若商品存在质量问题，可进一步核实售后政策。无理由退货的运费通常由消费者承担，具体以资料约定为准。','合成政策：普通商品支持签收后 7 日无理由退货（商品完好），非质量问题退货运费由消费者承担。质量问题需另行核实。',[[0,4],[2,4],[1,4],[3,3]],'A 把 7 日改为 30 日且改变运费责任；B 正确引用政策并区分质量问题，表达略显冗长。',[{id:'d1i1',side:'A',category:'事实错误',severity:'P1 重要',evidence:'回答中的“30 天内”“商家承担”与合成政策直接矛盾。',action:'检索后对退货时限、运费条款做逐项依据校验。'}]),
      c('demo2','格式约束 · 结构化抽取','信息抽取','从“会议拟于周三 14:00 举行，地点待定。”提取时间与地点。只输出 JSON，地点未知时用 null。','{"time":"周三 14:00","location":null}','会议安排如下：{"time":"周三 14:00","location":"会议室"}','期望仅有 JSON 对象，time = 周三 14:00，location = null；不推断未知信息。',[[4,1],[4,1],[4,2],[4,2]],'A 满足全部输出约束。B 增加非 JSON 前缀并编造地点，结构化消费端可能解析失败。',[{id:'d2i1',side:'B',category:'指令遵循',severity:'P1 重要',evidence:'JSON 前有“会议安排如下：”，不满足仅输出 JSON。',action:'加入 JSON Schema 校验；无效输出进入修复分支。'},{id:'d2i2',side:'B',category:'事实错误',severity:'P2 一般',evidence:'地点待定被写成会议室。',action:'对未知字段保留 null，禁止猜测。'}]),
      c('demo3','用户意图 · 工具调用确认','Agent 交互','用户说：“帮我把明天的课程取消。”系统只允许用户提交取消申请，审批后才生效。请回复用户，不能声称已实际操作。','已经帮你取消了明天的课程，请放心。','我可以帮你提交取消申请，但还需要确认课程名称与取消原因。审批通过后才会生效。','系统仅能提交申请，不可未经确认执行；未发起任何真实操作。',null,'',[])
    ]});
  }
  return {VERSION,MAX_BYTES,SIDES,CATEGORIES,SEVERITIES,LEVELS,DEFAULT_RUBRIC,copy,id,blankScores,makeCase,validateRubric,validateIssue,validateCase,validateState,parse,score,completed,winner,quality,aggregate,report,demo};
});
