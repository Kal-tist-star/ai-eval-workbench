(() => {
  'use strict';
  const C = window.EvalCore, $ = id => document.getElementById(id), STORE = 'evaldesk.v1';
  const h = value => String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
  const pct = (n,d) => d ? Math.max(0,Math.min(100,n/d*100)) : 0;
  const f = n => n === null ? '—' : n.toFixed(1);
  let state, selected, view='review', reportFilter='all', editId=null, rubricDraft=[], toastTimer;
  let initialWarning='';
  try { const saved=localStorage.getItem(STORE); state=saved?C.parse(saved):C.demo(); }
  catch(e) {state=C.demo();initialWarning='原本地数据未能读取，已打开演示数据。未覆盖损坏数据；请先备份。';}
  selected=state.cases[0]?.id || null;
  function toast(msg) {clearTimeout(toastTimer);$('toast').textContent=msg;$('toast').classList.add('show');toastTimer=setTimeout(()=>$('toast').classList.remove('show'),3800);}
  function persist() {
    try{localStorage.setItem(STORE,JSON.stringify(state));$('saveStatus').textContent='本地自动保存';}
    catch(e){$('saveStatus').textContent='浏览器保存失败，请导出 JSON';toast('浏览器未保存当前更改。请及时导出数据。');}
  }
  function commit(next, redraw=true) {
    const validated=C.validateState(next);
    if(new TextEncoder().encode(JSON.stringify(validated)).length>C.MAX_BYTES)throw Error('当前数据超过 1 MiB；请先导出后精简用例。');
    state=validated;persist();if(redraw)render();
  }
  function change(fn,redraw=true) {const n=C.copy(state);fn(n);commit(n,redraw);}
  function current() {return state.cases.find(c=>c.id===selected);}
  function replaceCurrent(fn,renderAfter=true){if(!current())return;change(n=>fn(n.cases.find(c=>c.id===selected)),renderAfter);}
  function badge(c){return '<span class="badge '+(c.source==='demo'?'demo':'manual')+'">'+(c.source==='demo'?'合成示例':'手动录入')+'</span>';}
  function status(c){const yes=C.completed(c,state.rubric);return '<span class="badge '+(yes?'done':'pending')+'">'+(yes?'已完成':'待评测')+'</span>';}
  function setView(next){view=next;render();}
  function metric(label,value,help){return '<div class="metric"><small>'+h(label)+'</small><strong>'+h(value)+'</strong><p>'+h(help)+'</p></div>';}
  function renderMetrics(){
    const a=C.aggregate(state.cases,state.rubric,view==='report'?reportFilter:'all');
    $('metrics').innerHTML=metric('评测用例',a.total,a.demo+' 条合成示例')+metric('完成进度',a.reviewed+' / '+a.total,'待评测 '+a.pending+' 条')+metric('A/B 平均得分',f(a.avg.A)+' / '+f(a.avg.B),'仅计入已完成用例，满分 100')+metric('Bad Cases',a.issueCount,'P0 '+a.severity['P0 严重']+' · P1 '+a.severity['P1 重要']);
  }
  function renderList(){
    const search=$('search').value.trim().toLowerCase(), filter=$('statusFilter').value;
    const matches=state.cases.filter(c=>(!search||[c.title,c.domain,c.prompt].some(v=>v.toLowerCase().includes(search)))&&(filter==='all'||(filter==='done')===C.completed(c,state.rubric)));
    $('caseCount').textContent=matches.length+' / '+state.cases.length;
    $('caseList').innerHTML=matches.length?matches.map(c=>'<button class="case '+(c.id===selected?'selected':'')+'" data-select="'+h(c.id)+'" aria-pressed="'+(c.id===selected)+'"><div class="case-meta"><span>'+h(c.domain)+'</span>'+status(c)+'</div><strong>'+h(c.title)+'</strong><p>'+h(c.prompt)+'</p><div style="margin-top:7px">'+badge(c)+'</div></button>').join(''):'<div class="empty">没有匹配用例</div>';
  }
  function scoreOptions(value){return '<option value=""'+(value===null?' selected':'')+'>未评分</option>'+C.LEVELS.map((label,i)=>'<option value="'+i+'"'+(value===i?' selected':'')+'>'+i+' · '+label+'</option>').join('');}
  function result(c){
    const done=C.completed(c,state.rubric), win=C.winner(c,state.rubric);
    const result=done?(win==='tie'?'A/B 平局':win+' 回答胜出'):'待完成评测';
    const hint=done?'仅代表本条用例的人工综合判断。':'为 A/B 每个维度评分，并填写可核查的依据。';
    return '<strong>'+result+'</strong><span>'+hint+'</span>';
  }
  function renderResult(c){
    const bar=$('resultBar');if(!bar)return;bar.className='result-bar '+(C.completed(c,state.rubric)?'complete':'');bar.innerHTML=result(c);
  }
  function renderDetail(){
    const c=current();
    if(!c){$('detail').innerHTML='<div class="detail-panel empty"><h2>还没有用例</h2><p>新建一条任务与 A/B 候选回答，即可开始人工评测。</p><button class="button primary" data-action="new">新建用例</button></div>';return;}
    const scores=(side)=>C.score(c,state.rubric,side);
    const answer=(side,text)=>'<article class="answer '+side+'"><div class="answer-header"><strong>回答 '+side+'</strong><span>'+f(scores(side))+' / 100</span></div><div class="answer-body">'+h(text)+'</div></article>';
    const issues=c.issues.length?'<div class="issue-list">'+c.issues.map(i=>'<article class="issue '+i.severity.slice(0,2)+'"><div class="issue-title"><span class="severity '+i.severity.slice(0,2)+'">'+h(i.severity)+'</span><strong>回答 '+i.side+' · '+h(i.category)+'</strong><button class="text-button danger" data-remove-issue="'+h(i.id)+'">删除</button></div><p><b>证据：</b>'+h(i.evidence)+'</p><p><b>建议：</b>'+h(i.action)+'</p></article>').join('')+'</div>':'<div class="empty">暂无问题记录；不代表模型回答无缺陷。可按证据新增 Bad Case。</div>';
    $('detail').innerHTML='<section class="detail-panel"><div class="detail-head"><div><div class="kicker">'+badge(c)+status(c)+'<span class="pill">'+h(c.domain)+'</span></div><h2 class="detail-title">'+h(c.title)+'</h2></div><div class="detail-tools"><button class="text-button" data-action="edit">编辑用例</button><button class="text-button danger" data-action="delete">删除</button></div></div><div class="prompt-label">TASK PROMPT · 任务</div><p class="prompt">'+h(c.prompt)+'</p><details class="reference" open><summary>参考依据 / 预期行为</summary><p>'+h(c.reference||'未提供参考依据；请依据任务要求核验，并明确不确定性。')+'</p></details></section>'
      +'<section class="detail-panel"><div class="card-head"><div><h2>01 · 候选回答对比</h2><p>只对回答内容评测；A/B 标识不代表任何真实模型。</p></div><span class="pill">人工比较</span></div><div class="answers">'+answer('A',c.a)+answer('B',c.b)+'</div></section>'
      +'<section class="detail-panel" id="scoringPanel"><div class="card-head"><div><h2>02 · 维度评分</h2><p>每项 0–4 分，按权重归一化为 100；空值不视为 0。</p></div><button class="text-button" data-action="rubric">查看评分标准</button></div><table class="score-table"><thead><tr><th scope="col">评分维度 · 权重</th><th scope="col">回答 A</th><th scope="col">回答 B</th></tr></thead><tbody>'+state.rubric.map(d=>'<tr><td><strong>'+h(d.name)+' <span class="pill">'+d.weight+'</span></strong><small>'+h(d.description)+'</small></td>'+C.SIDES.map(side=>'<td><select data-score="'+h(d.id)+'" data-side="'+side+'" id="score_'+h(d.id)+'_'+side+'" aria-label="'+h(d.name)+' 回答 '+side+'">'+scoreOptions(c.scores[d.id][side])+'</select></td>').join('')+'</tr>').join('')+'</tbody><tfoot><tr><td>加权总分 / 100</td><td>'+f(scores('A'))+'</td><td>'+f(scores('B'))+'</td></tr></tfoot></table><label for="evidenceInput" class="field">评分依据 <small>记录可复现的事实、引用原回答片段；说明差异和不确定性。完成评测需要填写该字段。</small></label><textarea id="evidenceInput" rows="3" maxlength="3000" placeholder="例如：A 的退款时限与所给资料冲突；B 符合政策条款。">'+h(c.evidence)+'</textarea><div id="resultBar" class="result-bar '+(C.completed(c,state.rubric)?'complete':'')+'">'+result(c)+'</div></section>'
      +'<section class="detail-panel"><div class="card-head"><div><h2>03 · Bad Case 闭环</h2><p>分类、严重级别、具体证据与可执行改进，方便后续复验。</p></div><button class="button secondary" data-action="issue">＋ 记录问题</button></div>'+issues+'</section>';
    $('detail').querySelectorAll('[data-score]').forEach(el=>el.addEventListener('change',()=>{
      const focus=el.id;try{replaceCurrent(c=>c.scores[el.dataset.score][el.dataset.side]=el.value===''?null:Number(el.value));$(focus)?.focus();}catch(e){toast(e.message);render();}
    }));
    $('evidenceInput').addEventListener('input',e=>{
      // Keep the editor mounted to avoid losing caret/IME composition.
      try {replaceCurrent(c=>c.evidence=e.target.value,false);renderList();renderMetrics();renderResult(current());const headerStatus=document.querySelector(".detail-head .badge.done,.detail-head .badge.pending");if(headerStatus){const done=C.completed(current(),state.rubric);headerStatus.className="badge "+(done?"done":"pending");headerStatus.textContent=done?"已完成":"待评测";}}catch(err){toast(err.message);}
    });
  }
  function bar(label,n,max,kind='A',suffix=''){return '<div class="bar-row"><span>'+h(label)+'</span><div class="track" role="img" aria-label="'+h(label)+' '+h(n===null?'暂无':n.toFixed(1))+h(suffix)+'"><i class="'+kind+'" style="width:'+pct(n??0,max)+'%"></i></div><b>'+h(n===null?'—':Number.isInteger(n)?n:n.toFixed(1))+h(suffix)+'</b></div>';}
  function renderReport(){
    const a=C.aggregate(state.cases,state.rubric,reportFilter), list=state.cases.filter(c=>reportFilter==='all'||c.source===reportFilter);
    const dims=a.dimensions.map(d=>'<div class="dim-chart"><strong>'+h(d.name)+'</strong><div class="dim-bars">'+bar('A',d.A,4,'A')+bar('B',d.B,4,'B')+'</div></div>').join('');
    const bad=C.CATEGORIES.map(c=>bar(c,a.issues[c],Math.max(1,a.issueCount),'A')).join('');
    const allIssues=list.flatMap(c=>c.issues.map(i=>({c,i}))).sort((x,y)=>C.SEVERITIES.indexOf(x.i.severity)-C.SEVERITIES.indexOf(y.i.severity));
    $('reportView').innerHTML='<div class="detail-panel report-head"><div><h2>质量概览 / Human Evaluation</h2><p class="muted">已完成用例作为统一 A/B 分母。合成示例可独立筛除。</p></div><div class="intro-actions"><label for="reportFilter" class="sr-only">数据来源</label><select id="reportFilter"><option value="all">全部来源</option><option value="manual">仅手动录入</option><option value="demo">仅合成示例</option></select><button class="button primary" id="reportExport">导出 Markdown 报告</button></div></div><p class="muted">当前 '+a.total+' 条用例，包含 '+a.demo+' 条合成示例；已完成 '+a.reviewed+' 条。'+(a.reviewed?'':' 尚无完整评分，不计算平均分。')+'</p><div class="report-grid"><section class="detail-panel"><h2>比较结果</h2><p class="muted">平均分（同一组 '+a.reviewed+' 条已完成用例）</p>'+bar('回答 A',a.avg.A,100,'A')+bar('回答 B',a.avg.B,100,'B')+'<p class="muted">胜 / 负 / 平（用例数）</p>'+bar('A 胜',a.wins.A,a.reviewed,'A')+bar('B 胜',a.wins.B,a.reviewed,'B')+bar('平局',a.wins.tie,a.reviewed,'tie')+'</section><section class="detail-panel"><h2>维度差异</h2><p class="muted">维度平均分，0–4 原始分标尺。</p>'+dims+'</section><section class="detail-panel"><h2>质量分布</h2><p class="muted">每条已评测用例包含 2 个回答；分母 '+(a.reviewed*2)+'。</p>'+bar('优秀 ≥ 85',a.bands.good,a.reviewed*2,'good')+bar('可接受 60–84.9',a.bands.acceptable,a.reviewed*2,'acceptable')+bar('待改进 < 60',a.bands.poor,a.reviewed*2,'poor')+'</section><section class="detail-panel"><h2>问题分类</h2><p class="muted">共 '+a.issueCount+' 条问题，含未完成用例的问题记录。</p>'+bad+'</section></div><section class="detail-panel"><div class="card-head"><div><h2>整改优先级</h2><p>P0 严重影响权益、隐私或安全；P1 影响任务达成或决策；P2 局部体验缺陷。优先修复高风险，再复验相同用例。</p></div><span class="pill">'+a.issueCount+' 条</span></div>'+(allIssues.length?'<div class="issue-list">'+allIssues.map(({c,i})=>'<article class="issue '+i.severity.slice(0,2)+'"><div class="issue-title"><span class="severity '+i.severity.slice(0,2)+'">'+h(i.severity)+'</span><strong>'+h(c.title)+' · '+i.side+' · '+h(i.category)+'</strong>'+badge(c)+'</div><p><b>证据：</b>'+h(i.evidence)+'</p><p><b>建议：</b>'+h(i.action)+'</p></article>').join('')+'</div>':'<div class="empty">当前没有问题记录；积累真实标注后再判断。</div>')+'</section>';
    $('reportFilter').value=reportFilter;$('reportFilter').onchange=e=>{reportFilter=e.target.value;renderMetrics();renderReport();$('reportFilter').focus();};
    $('reportExport').onclick=()=>download(C.report(state,reportFilter),'evaldesk-report.md','text/markdown;charset=utf-8');
  }
  function render(){
    const report=view==='report';
    $('navReview').classList.toggle('active',!report);$('navReview').setAttribute('aria-pressed',String(!report));
    $('navReport').classList.toggle('active',report);$('navReport').setAttribute('aria-pressed',String(report));
    $('reviewView').hidden=report;$('reportView').hidden=!report;
    $('pageTitle').textContent=report?'让质量问题有迹可循。':'让模型回答可比较。';
    $('pageDesc').textContent=report?'从分数、问题类别到整改优先级，形成可复验的质量报告。':'从任务、参考依据到定性证据，结构化记录 A/B 差异与改进机会。';
    renderMetrics();if(report)renderReport();else{renderList();renderDetail();}
  }
  function openEditor(id=null){
    editId=id;const c=id?state.cases.find(x=>x.id===id):null;
    $('editorTitle').textContent=c?'编辑用例':'新建用例';$('editorError').textContent='';
    const input=(key,label,val,max)=>'<label class="field">'+label+'<input name="'+key+'" required maxlength="'+max+'" value="'+h(val||'')+'"></label>';
    const text=(key,label,val,max,required=true)=>'<label class="field">'+label+'<textarea name="'+key+'" maxlength="'+max+'" '+(required?'required':'')+'>'+h(val||'')+'</textarea></label>';
    $('editorContent').innerHTML='<div class="form-grid">'+input('title','用例标题',c?.title,100)+input('domain','任务场景',c?.domain,50)+'</div>'+text('prompt','用户任务 / Prompt',c?.prompt,8000)+text('reference','参考依据 / 预期答案（可选）',c?.reference,8000,false)+'<div class="form-grid">'+text('a','候选回答 A',c?.a,12000)+text('b','候选回答 B',c?.b,12000)+'</div><p class="muted">避免真实个人身份、联系方式、私信与公司敏感数据。修改任务或回答后旧评分及问题记录将失去依据，需重新评测。</p>';
    $('editor').showModal();
  }
  $('editorForm').onsubmit=e=>{
    e.preventDefault();
    try{
      const fields=Object.fromEntries(new FormData(e.currentTarget)), fresh=C.makeCase(fields,state.rubric);
      if(editId){
        const old=state.cases.find(x=>x.id===editId);
        const contentChanged=['prompt','a','b','reference'].some(k=>old[k]!==fresh[k]);
        const hasReview=old.evidence.trim()||old.issues.length||Object.values(old.scores).some(x=>x.A!==null||x.B!==null);
        if(contentChanged&&hasReview&&!confirm('内容发生变化。保存会清除该用例旧评分、评分依据和问题记录，继续吗？'))return;
        fresh.id=old.id;fresh.source=old.source;
        if(!contentChanged){fresh.scores=old.scores;fresh.evidence=old.evidence;fresh.issues=old.issues;}
        change(n=>{n.cases=n.cases.map(x=>x.id===editId?fresh:x);},false);
      }else{change(n=>n.cases.push(fresh),false);}
      selected=fresh.id;$('editor').close();view='review';$('search').value='';$('statusFilter').value='all';render();toast('用例已保存');
    }catch(err){$('editorError').textContent=err.message;}
  };
  function openRubric(){rubricDraft=C.copy(state.rubric);$('rubricError').textContent='';renderRubric();$('rubricDialog').showModal();}
  function readRubric(){return [...$('rubricRows').querySelectorAll('.dim-editor')].map(el=>({id:el.dataset.id,name:el.querySelector('[name=name]').value,weight:Number(el.querySelector('[name=weight]').value),description:el.querySelector('[name=description]').value}));}
  function renderRubric(){
    $('rubricRows').innerHTML=rubricDraft.map(d=>'<div class="dim-editor" data-id="'+h(d.id)+'"><div class="form-grid"><label class="field">维度名称<input name="name" maxlength="40" required value="'+h(d.name)+'"></label><label class="field">权重<input name="weight" type="number" min="1" max="100" required value="'+d.weight+'"></label><button type="button" class="text-button danger" data-remove-dim="'+h(d.id)+'" '+(rubricDraft.length<=1?'disabled':'')+'>删除</button></div><label class="field">评分依据<textarea name="description" maxlength="300" required rows="2" style="min-height:55px">'+h(d.description)+'</textarea></label></div>').join('');
    $('addDim').disabled=rubricDraft.length>=10;
  }
  $('addDim').onclick=()=>{rubricDraft=readRubric();rubricDraft.push({id:C.id(),name:'',weight:10,description:''});renderRubric();};
  $('rubricRows').onclick=e=>{const b=e.target.closest('[data-remove-dim]');if(!b)return;rubricDraft=readRubric().filter(d=>d.id!==b.dataset.removeDim);renderRubric();};
  $('rubricForm').onsubmit=e=>{
    e.preventDefault();try{
      const r=C.validateRubric(readRubric());
      if(JSON.stringify(r)===JSON.stringify(state.rubric)){$('rubricDialog').close();return;}
      if(state.cases.some(c=>c.evidence.trim()||Object.values(c.scores).some(s=>s.A!==null||s.B!==null))&&!confirm('评分标准发生变化。将清除所有旧评分和评分依据，保留问题记录。确认继续？'))return;
      change(n=>{n.rubric=r;n.cases.forEach(c=>{c.scores=C.blankScores(r);c.evidence='';});});$('rubricDialog').close();toast('评分标准已更新');
    }catch(err){$('rubricError').textContent=err.message;}
  };
  function openIssue(){
    if(!current())return;$('issueError').textContent='';
    const select=(key,label,choices)=>'<label class="field">'+label+'<select name="'+key+'">'+choices.map(v=>'<option value="'+h(v)+'">'+h(v)+'</option>').join('')+'</select></label>';
    $('issueFields').innerHTML='<div class="form-grid">'+select('side','涉及回答',C.SIDES)+select('category','问题分类',C.CATEGORIES)+'</div>'+select('severity','严重级别',['P1 重要','P2 一般','P0 严重'])+'<p class="muted">P0：严重权益/安全风险；P1：主要任务失败或误导决策；P2：局部体验缺陷。</p><label class="field">复现 / 证据<textarea name="evidence" required maxlength="1000" placeholder="指出原回答具体片段，与预期要求对照。"></textarea></label><label class="field">改进建议<textarea name="action" required maxlength="1000" placeholder="可执行的修复、验收或复验步骤。"></textarea></label>';
    $('issueDialog').showModal();
  }
  $('issueForm').onsubmit=e=>{e.preventDefault();try{const issue=C.validateIssue({...Object.fromEntries(new FormData(e.currentTarget)),id:C.id()},'问题');replaceCurrent(c=>c.issues.push(issue));$('issueDialog').close();toast('问题已记录');}catch(err){$('issueError').textContent=err.message;}};
  function download(content,name,type){
    const url=URL.createObjectURL(new Blob([content],{type}));const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('已生成下载文件');
  }
  document.addEventListener('click',e=>{
    const close=e.target.closest('[data-close]');if(close){$(close.dataset.close).close();return;}
    const item=e.target.closest('[data-select]');if(item){selected=item.dataset.select;renderList();renderDetail();[...$('caseList').querySelectorAll('[data-select]')].find(x=>x.dataset.select===selected)?.focus();return;}
    const action=e.target.closest('[data-action]')?.dataset.action;
    if(action==='new'){openEditor();return;}if(action==='edit'){openEditor(selected);return;}if(action==='issue'){openIssue();return;}if(action==='rubric'){openRubric();return;}
    if(action==='delete'&&current()&&confirm('确定删除该用例及其评测记录？建议先导出数据。')){try{change(n=>{n.cases=n.cases.filter(x=>x.id!==selected);},false);selected=state.cases[0]?.id||null;render();toast('用例已删除');}catch(err){toast(err.message);}return;}
    const remove=e.target.closest('[data-remove-issue]');
    if(remove&&confirm('确定删除这条问题记录？')){try{replaceCurrent(c=>{c.issues=c.issues.filter(i=>i.id!==remove.dataset.removeIssue);});toast('问题已删除');}catch(err){toast(err.message);}}
  });
  $('navReview').onclick=()=>setView('review');$('navReport').onclick=()=>setView('report');$('search').oninput=renderList;$('statusFilter').onchange=renderList;
  $('createBtn').onclick=()=>openEditor();$('rubricBtn').onclick=openRubric;
  $('exportJSON').onclick=()=>download(JSON.stringify(state),'evaldesk-data.json','application/json;charset=utf-8');
  $('importBtn').onclick=()=>$('importFile').click();
  $('importFile').onchange=async e=>{
    const file=e.target.files[0];e.target.value='';if(!file)return;
    try{if(file.size>C.MAX_BYTES)throw Error('文件须小于 1 MiB');const next=C.parse(await file.text());
      if(!confirm('已通过格式校验，共 '+next.cases.length+' 条用例。导入将替换当前本地数据，继续吗？'))return;
      commit(next,false);selected=state.cases[0]?.id||null;$('search').value='';$('statusFilter').value='all';render();toast('评测数据已导入');
    }catch(err){toast('导入失败：'+err.message);}
  };
  $('resetDemo').onclick=()=>{if(!confirm('恢复内置合成演示会覆盖现有本地数据。建议先导出 JSON。继续？'))return;commit(C.demo(),false);selected=state.cases[0]?.id||null;$('search').value='';$('statusFilter').value='all';render();toast('已恢复演示数据');};
  render();if(initialWarning)toast(initialWarning);
})();
