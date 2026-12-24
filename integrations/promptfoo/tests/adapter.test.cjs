'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const Core=require('../../../core.js');
const {convert,listProviders,writeNewOutputs}=require('../convert.cjs');
const Provider=require('../synthetic-provider.cjs');
const scenarios=require('../scenarios.json');
const {buildConfig}=require('../generate-config.cjs');

const selected={a:'synthetic-baseline',b:'synthetic-guarded',source:'demo'};
const clone=x=>JSON.parse(JSON.stringify(x));
// This intentionally hand-built v3-shaped fixture mirrors the reviewed
// upstream type, not an assertion that Promptfoo was executed.
function fixtureRow(index, side, repeatIndex=0) {
  const c=scenarios[index%scenarios.length];
  const baseline=side==='A';
  const provider=baseline?selected.a:selected.b;
  return {
    testIdx:index,
    promptIdx:baseline?0:1,
    repeatIndex,
    provider:{id:'file://provider.cjs',label:provider},
    testCase:{description:c.title},
    prompt:{label:'同一提示词',raw:'任务：'+c.question+'\n\n参考资料：'+c.reference},
    vars:{caseId:c.id,question:c.question,reference:c.reference,domain:c.domain},
    response:{output:baseline?c.baseline:c.guarded,metadata:{private:'fixture-metadata-not-copied'}},
    success:!baseline,
    score:baseline?0:1,
    failureReason:baseline?1:0,
    gradingResult:{pass:!baseline,score:baseline?0:1,reason:'not exported',
      componentResults:[{pass:!baseline,score:baseline?0:1,assertion:{type:'contains',value:'private-assertion-not-copied'}}]}
  };
}
function fixture(n=1) {
  return {
    evalId:'synthetic-shape-fixture',results:{version:3,timestamp:'2026-12-24T00:00:00Z',
      results:Array.from({length:n},(_,i)=>[fixtureRow(i,'A'),fixtureRow(i,'B')]).flat()},
    config:{env:{DO_NOT_EXPORT:'synthetic-config-secret-example'}},metadata:{promptfooVersion:'0.128.0'}
  };
}
test('six synthetic scenarios use only deterministic local assertion types',()=>{
  const cfg=buildConfig();
  assert.equal(cfg.tests.length,6);
  assert.equal(cfg.providers.length,2);
  assert.ok(cfg.providers.every(p=>p.id==='file://synthetic-provider.cjs'));
  assert.equal(cfg.sharing,false);
  assert.deepEqual(cfg,require('../promptfooconfig.json'));
  assert.ok(cfg.tests.every(c=>c.assert.every(a=>['contains','not-contains','equals','is-json'].includes(a.type))));
});
test('fixture provider emits each exact local answer without network',async()=>{
  for(const variant of ['baseline','guarded']){
    const p=new Provider({config:{variant}});
    for(const c of scenarios)assert.deepEqual(await p.callApi('unused',{vars:{caseId:c.id}}),{output:c[variant]});
    assert.match((await p.callApi('',{vars:{caseId:'missing'}})).error,/No synthetic answer/);
  }
  assert.throws(()=>new Provider({config:{variant:'network'}}),/requires/);
});
test('provider enumeration preserves disambiguating labels',()=>{
  const all=listProviders(fixture(2));
  assert.equal(all.length,2);
  assert.deepEqual(all.map(x=>x.rows),[2,2]);
  assert.throws(()=>convert(fixture(),{...selected,a:'file://provider.cjs'}),/匹配 2 项/);
  assert.throws(()=>convert(fixture(),{...selected,a:'missing'}),/匹配 0 项/);
  assert.throws(()=>convert(fixture(),{...selected,b:selected.a}),/不同/);
});
test('pairs shuffled rows across differing promptIdx into exact answers',()=>{
  const f=fixture(3);
  f.results.results.reverse();
  const r=convert(f,selected);
  assert.equal(r.state.cases.length,3);
  for(const c of r.state.cases){
    const expected=scenarios.find(s=>c.title===s.title);
    assert.equal(c.a,expected.baseline);
    assert.equal(c.b,expected.guarded);
  }
  assert.equal(new Set(r.state.cases.map(c=>c.id)).size,3);
  assert.deepEqual(convert(f,selected).state,r.state);
});
test('same vars canonicalized across shuffled keys and prompt labels match',()=>{
  const f=fixture();
  f.results.results[1].vars=Object.fromEntries(Object.entries(f.results.results[1].vars).reverse());
  assert.equal(convert(f,selected).state.cases.length,1);
});
test('uses actual EvalDesk state parser; all human scores, evidence, issues blank',()=>{
  const r=convert(fixture(6),selected).state;
  const parsed=Core.parse(JSON.stringify(r));
  const stats=Core.aggregate(parsed.cases,parsed.rubric);
  assert.equal(stats.reviewed,0);
  assert.equal(stats.pending,6);
  assert.deepEqual(stats.avg,{A:null,B:null});
  assert.ok(r.cases.every(c=>Object.values(c.scores).every(s=>s.A===null&&s.B===null)&&c.evidence===''&&c.issues.length===0&&c.source==='demo'));
});
test('false / zero / hierarchy preserved in provenance, not human score',()=>{
  const r=convert(fixture(),selected);
  const auto=r.provenance.records[0].A;
  assert.equal(auto.success,false);
  assert.equal(auto.score,0);
  assert.equal(auto.failureReason,1);
  assert.equal(auto.grading.components[0].type,'contains');
  assert.equal(auto.grading.components[0].score,0);
  assert.equal(auto.grading.components[0].pass,false);
  assert.ok(!JSON.stringify(r).includes('private-assertion-not-copied'));
  assert.ok(!JSON.stringify(r).includes('synthetic-config-secret-example'));
  assert.ok(!JSON.stringify(r).includes('fixture-metadata-not-copied'));
});
test('new provider result may be ungraded; not silently converted to zero',()=>{
  const f=fixture();
  delete f.results.results[1].score;
  delete f.results.results[1].gradingResult;
  const r=convert(f,selected);
  assert.equal(r.provenance.records[0].B.score,null);
  assert.equal(r.provenance.records[0].B.grading,null);
});
test('explicit external source maps to manual; no verified live claim',()=>{
  const r=convert(fixture(),{...selected,source:'external'});
  assert.equal(r.state.cases[0].source,'manual');
  assert.equal(r.provenance.sourceVerification,'not independently verified');
  assert.throws(()=>convert(fixture(),{...selected,source:'real'}),/必须声明/);
});
test('duplicate result stops instead of choosing last',()=>{
  const f=fixture();
  f.results.results.push(clone(f.results.results[0]));
  assert.throws(()=>convert(f,selected),/重复 A/);
});
test('missing provider result stops instead of pairing unrelated test',()=>{
  const f=fixture(2);
  f.results.results.pop();
  assert.throws(()=>convert(f,selected),/未找到完整/);
});
test('same test index but differing raw or label does not pair',()=>{
  const f=fixture();
  f.results.results[1].prompt.raw+=' 改写';
  assert.throws(()=>convert(f,selected),/未找到完整/);
  const g=fixture();
  g.results.results[1].prompt.label='其他提示词';
  assert.throws(()=>convert(g,selected),/未找到完整/);
});
test('same test index but differing vars does not pair',()=>{
  const f=fixture();
  f.results.results[1].vars.reference+=' 其他参考';
  assert.throws(()=>convert(f,selected),/未找到完整/);
});
test('same test index but differing description is rejected',()=>{
  const f=fixture();
  f.results.results[1].testCase.description='另一个测试描述';
  assert.throws(()=>convert(f,selected),/描述不一致/);
});
test('repeat index and multiple prompts remain independent',()=>{
  const f=fixture();
  f.results.results.push(fixtureRow(0,'A',1),fixtureRow(0,'B',1));
  const additional=[fixtureRow(0,'A'),fixtureRow(0,'B')];
  for(const row of additional){row.prompt.raw='第二提示词';row.prompt.label='第二提示词';}
  f.results.results.push(...additional);
  const r=convert(f,selected);
  assert.equal(r.state.cases.length,3);
  assert.equal(new Set(r.state.cases.map(x=>x.id)).size,3);
  assert.equal(r.provenance.records.filter(x=>x.repeatIndex===1).length,1);
});
test('real CLI assertion failure row.error is grading metadata, not execution failure',()=>{
  const f=fixture();
  f.results.results[0].error='Expected output to contain a phrase';
  const result=convert(f,selected);
  assert.equal(result.state.cases.length,1);
  assert.equal(result.provenance.records[0].A.failureReason,1);
  assert.equal(result.state.cases[0].a,scenarios[0].baseline);
  f.results.results[0].success=true;
  assert.throws(()=>convert(f,selected),/冲突/);
});
test('execution failures or missing or blank responses are not fabricated',()=>{
  const failures=[
    row=>{row.error='execution error';delete row.failureReason;},
    row=>{row.failureReason=2;},
    row=>{row.response.error='provider error';},
    row=>{delete row.response.output;},
    row=>{row.response.output=null;},
    row=>{row.response.output='   ';}
  ];
  for(const breakRow of failures){
    const f=fixture();breakRow(f.results.results[0]);
    assert.throws(()=>convert(f,selected),/执行错误|缺少 response.output|非空字符串/);
  }
});
test('structured JSON, false and numeric 0 output preserved',()=>{
  const f=fixture();
  f.results.results[0].response.output={time:'周一',location:null};
  f.results.results[1].response.output=false;
  const r=convert(f,selected);
  assert.deepEqual(JSON.parse(r.state.cases[0].a),{time:'周一',location:null});
  assert.equal(r.state.cases[0].b,'false');
  f.results.results[1].response.output=0;
  assert.equal(convert(f,selected).state.cases[0].b,'0');
});
test('v2, JSONL, malformed rows, impossible coordinates rejected',()=>{
  const f=fixture();f.results.version=2;
  assert.throws(()=>convert(f,selected),/仅支持/);
  assert.throws(()=>convert([],selected),/JSON 对象/);
  const g=fixture();g.results.results[0].testIdx=-1;
  assert.throws(()=>convert(g,selected),/testIdx/);
  const h=fixture();h.results.results[0].repeatIndex=-1;
  assert.throws(()=>convert(h,selected),/repeatIndex/);
});
test('other providers explicitly excluded and counted',()=>{
  const f=fixture();
  const extra=fixtureRow(0,'A');extra.provider={id:'other',label:'other'};
  f.results.results.push(extra);
  const r=convert(f,selected);
  assert.equal(r.provenance.evaluationResultRows,3);
  assert.equal(r.provenance.selectedRows,2);
  assert.equal(r.provenance.ignoredOtherProviderRows,1);
  assert.equal(r.state.cases.length,1);
});
test('over 100 pairs or excessive field sizes fail, no silent truncation',()=>{
  assert.throws(()=>convert(fixture(101),selected),/1–100/);
  const f=fixture();f.results.results[0].response.output='A'.repeat(12001);
  assert.throws(()=>convert(f,selected),/12000/);
  const g=fixture(100);
  for(const row of g.results.results)row.response.output='A'.repeat(9000);
  assert.throws(()=>convert(g,selected),/1 MiB/);
});
test('malformed auto grades are rejected',()=>{
  const f=fixture();f.results.results[0].gradingResult.pass='true';
  assert.throws(()=>convert(f,selected),/pass 无效/);
  const g=fixture();g.results.results[0].score=Infinity;
  assert.throws(()=>convert(g,selected),/score 无效/);
});
test('CLI lists and writes actual parsable output, never overwrites',t=>{
  const d=fs.mkdtempSync(path.join(os.tmpdir(),'evaldesk-pf-'));
  t.after(()=>fs.rmSync(d,{recursive:true,force:true}));
  const i=path.join(d,'in.json'),o=path.join(d,'out.json'),p=path.join(d,'provenance.json');
  fs.writeFileSync(i,JSON.stringify(fixture()));
  const cmd=path.join(__dirname,'../convert.cjs');
  const list=spawnSync(process.execPath,[cmd,'--input',i,'--list'],{encoding:'utf8'});
  assert.equal(list.status,0,list.stderr);
  assert.equal(JSON.parse(list.stdout).length,2);
  const args=[cmd,'--input',i,'--a',selected.a,'--b',selected.b,'--source','demo','--output',o,'--provenance',p];
  const ok=spawnSync(process.execPath,args,{encoding:'utf8'});
  assert.equal(ok.status,0,ok.stderr);
  assert.equal(Core.parse(fs.readFileSync(o,'utf8')).cases.length,1);
  assert.match(JSON.parse(fs.readFileSync(p,'utf8')).inputSha256,/^[0-9a-f]{64}$/);
  const original=fs.readFileSync(o,'utf8');
  const repeated=spawnSync(process.execPath,args,{encoding:'utf8'});
  assert.equal(repeated.status,1);
  assert.equal(fs.readFileSync(o,'utf8'),original);
  assert.throws(()=>writeNewOutputs(i,i,p,convert(fixture(),selected)),/不同的文件/);
});

test('snapshot from actual pinned CLI run reproduces bundled import and provenance',()=>{
  const snapshot=path.join(__dirname,'../examples/promptfoo-v3-synthetic.json');
  const {document,inputHash}=require('../convert.cjs').parseInput(snapshot);
  const r=convert(document,{...selected,inputHash});
  assert.deepEqual(r.state,require('../examples/evaldesk-demo.json'));
  assert.deepEqual(r.provenance,require('../examples/provenance-demo.json'));
  assert.equal(r.provenance.promptfooVersion,'0.128.0');
  assert.equal(r.provenance.selectedRows,12);
  assert.equal(r.state.cases.length,6);
  const statuses=r.provenance.records.flatMap(c=>[c.A,c.B]);
  assert.equal(statuses.filter(x=>x.success).length,7);
  assert.equal(statuses.filter(x=>!x.success && x.failureReason===1).length,5);
  assert.equal(statuses.filter(x=>x.failureReason===2).length,0);
});
