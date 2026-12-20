import {usageNote} from './controls.js';
import {act,B,I,row,h,base,when,shortTime,avatar,prose,label,modelFull,elapsed,empty,checked,bytes,textInput} from './kit.js';
import {fileLine} from './chat.js';

export const tabs=[['activity','活动'],['diff','变更'],['files','产物'],['context','上下文']];
export function panelHead(s) {
 if(s.taskId) return `<header class="panel-head">${B('back','ArrowLeft','全部活动','','back','全部活动')}<span class="grow"></span>${B('refresh-detail','RefreshCw','刷新任务')}${B('close-panel','X','关闭')}</header>`;
 const openAnn=(s.room?.annotations||[]).filter(a=>a.status==='open').length;
 return `<header class="panel-head">${tabs.map(([v,n])=>B('tab','',n,v,s.panel===v?'active':'',v==='diff'&&openAnn?`${n} ${openAnn}`:n)).join('')}<span class="grow"></span>${B('close-panel','X','关闭')}</header>`;
}
export const groups=[
 ['待我处理',['attention','failed','blocked']],['正在进行',['running']],['等待执行',['queued']],['等待额度或已暂停',['quota','paused']],['已完成',['completed']],['已停止或未授权',['cancelled','declined']]
];

const contextNames={goal:'核心目标',decisions:'已确认决定',contracts:'接口约定',modified_files:'关联文件',known_pitfalls:'注意事项',todos:'后续事项'};
const annStatusLabel={open:'待发',sent:'已发',responded:'已回应',resolved:'已解决'};

function taskItem(t) {
 const running=['running','attention'].includes(t.status);
 const time=t.started_at?`<span ${running?'data-timer="'+h(t.started_at)+'"':''}>${elapsed(t.started_at,t.ended_at)}</span>`:'';
 return `<button class="task-item ${h(t.status)}" ${act('task',t.id)}>
   <span class="task-who">${avatar(t.kind,18)}<b class="clip">${h(t.name)}</b><i></i>${time}${I('ChevronRight',13)}</span>
   <strong>${t.number?'<small class="task-number">#'+h(t.number)+'</small> ':''}${h(t.title)}${t.integratedReview||t.canMergeReview&&t.status==='queued'?' <small class="task-number">含核验</small>':''}</strong><span class="task-step">${I(t.status==='running'?'LoaderCircle':t.status==='completed'?'Check':t.status==='failed'?'TriangleAlert':t.status==='attention'?'CircleHelp':'Clock',13,t.status==='running'?'spin':'')}
   <span class="clip">${h(t.step||label(t.status))}</span><small title="最近更新">${shortTime(t.updated_at)}</small></span></button>`;
}

function evidenceCard(run) {
 const ev=run?.evidence;
 if(!ev||!ev.total_tasks)return '';
 const done=!['running','attention'].includes(run.status);
 const icon=ev.verified?'CircleCheck':ev.unverified_items?.length?'TriangleAlert':done?'ListChecks':'LoaderCircle';
 const cls=ev.verified?'ready':ev.unverified_items?.length?'warn':'accent';
 const title=ev.verified?'交付已核验':done?(ev.unverified_items?.length?'存在待核验项':'本轮交付概要'):'协作执行中';
 return `<section class="evidence-card">
   <div class="evidence-head">${I(icon,15,cls+(done?'':' spin'))}<span>${h(title)}</span></div>
   <div class="evidence-metrics">
     <span class="evidence-pill ${ev.completed_tasks===ev.total_tasks?'ok':''}">${I('Check',12)}完成 ${ev.completed_tasks}/${ev.total_tasks}</span>
     ${ev.commands_run?`<span class="evidence-pill ${ev.commands_failed?'warn':'ok'}">${I('Terminal',12)}命令 ${ev.commands_run}${ev.commands_failed?' · 失败 '+ev.commands_failed:''}</span>`:''}
     ${ev.files_touched?.length?`<span class="evidence-pill">${I('FileCode',12)}涉及 ${ev.files_touched.length} 文件</span>`:''}
     ${run.contextFields?.length?`<span class="evidence-pill">${I('BookOpen',12)}已引用状态卡</span>`:''}
   </div>
   ${ev.unverified_items?.length?`<ul class="evidence-list">${ev.unverified_items.slice(0,4).map(x=>`<li>${h(x)}</li>`).join('')}</ul>`:''}
 </section>`;
}

export function activity(s) {
 const run=s.runs.find(r=>r.id===s.runFilter)||s.runs[0];
 const tasks=(s.runFilter==='all'?s.tasks():run?.tasks||[]).filter(v=>!s.personFilter||v.member_id===s.personFilter);
 const watches=s.watches.filter(w=>w.thread_id===s.id&&w.status!=='cancelled');
 const filtered=s.personFilter||s.statusFilter!=='';const legacy=s.thread?.live_run;
 return `<div class="filter-tools"><button ${act('rounds')}>${I('History',14)}<span class="clip">${s.runFilter==='all'?'历史轮次':s.runFilter?'第 '+(s.runs.length-s.runs.indexOf(run))+' 轮':'当前轮次'}</span>${I('ChevronDown',12)}</button>
   <div class="grow"></div>${B('filter','ListFilter','筛选','',filtered?'selected':'',filtered?'已筛选':'筛选',14)}</div>
  ${run?.error?`<div class="notice">${h(run.error)}</div>`:''}
  ${s.runFilter==='all'?'':evidenceCard(run)}
  ${run?.merged?'<p class="hint" style="padding:0 14px">已合并 '+run.merged+' 项重复派单</p>':''}
  ${groups.map(([title,states],i)=>{
    const list=tasks.filter(v=>states.includes(v.status));
    if(!list.length||(s.statusFilter!==''&&s.statusFilter!==String(i)))return '';
    return `<div class="task-group"><h4>${title}<span>${list.length}</span></h4>${list.map(taskItem).join('')}</div>`;
  }).join('')}
  ${s.runFilter==='all'?'':usageNote(run?.accounting,false,run?.tasks)}
  ${!tasks.length||s.statusFilter!==''&&!tasks.some(t=>groups[+s.statusFilter]?.[1].includes(t.status))?empty('ListChecks',filtered?'没有符合筛选条件的活动':'还没有活动',filtered?'换一个成员或状态试试':'发送任务后，可在这里查看进度和补充要求。'):''}
  ${legacy?.active?`<section class="legacy"><h4>旧任务</h4>${h(legacy.task_title)}<p>${h(legacy.detail)}</p></section>`:''}
  <div class="watch-list">${watches.map(w=>row('watch-detail','ScanEye',w.codex_title,w.watch_id,'<small>'+h(label(w.last_codex_state))+'</small>')).join('')}
  ${row('watch-add','Plus','跟踪 Codex 原会话','','','subtle')}</div>`;
}

export function filePanel(s) {
 const files=[...new Set([...s.tasks().flatMap(t=>t.files||[]),...(s.room?.context?.modified_files||[]),...s.messages.flatMap(m=>m.files||[])])];
 const attached=[...new Map(s.messages.flatMap(m=>m.attachments||[]).filter(v=>v?.id).map(v=>[v.id,v])).values()];
 return `<div class="panel-pad"><h4>关联文件 · ${files.length}</h4>${files.length?files.map(f=>fileLine(f)).join(''):empty('FileText','还没有关联文件','成员公开报告的文件会显示在此处。')}
  ${attached.length?'<h4>会话附件</h4>'+attached.map(a=>row('preview','Paperclip',a.name,a.id,'<small>'+bytes(a.bytes)+'</small>')).join(''):''}</div>`;
}

function annCard(a,head='') {
 const stale=head&&a.base_head&&head!==a.base_head;
 const span=a.start_line===a.end_line?'L'+a.start_line:`L${a.start_line}-${a.end_line}`;
 const resolved=a.status==='resolved';
 return `<div class="diff-ann-card ${h(a.status)}">
   <div class="diff-ann-head">
     <strong>${h(span)}</strong>
     <span class="ann-pill ${h(a.status)}">${h(annStatusLabel[a.status]||a.status)}</span>
     ${stale?'<span class="ann-pill stale">基线已变化</span>':''}
     <span class="grow"></span>
     ${B('ann-resolve',resolved?'RotateCcw':'Check',resolved?'重新打开':'标记已解决',a.id,'tiny','',13)}
     ${B('ann-del','Trash2','删除批注',a.id,'tiny','',13)}
   </div>
   <div class="diff-ann-body">${h(a.comment)}</div>
 </div>`;
}

export function diffBlock(text,{annotations=[],file='',draft=null,head='',editable=false}={}) {
 let old=0,next=0;
 const byLine=new Map();
 for(const a of annotations) {
   if(file && a.file!==file) continue;
   const key=`${a.side==='old'?'old':'new'}:${a.end_line}`;
   if(!byLine.has(key))byLine.set(key,[]);
   byLine.get(key).push(a);
 }
 const rawLines=String(text||'').split('\n');
 return `<div class="diff-view">${rawLines.map((line,idx)=>{
   let a='',b='',kind='',side='new',lineNum=0;
   const match=line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)/);
   if(match){old=+match[1];next=+match[2];kind='chunk';}
   else if(/^(?:diff --git |index |--- |\+\+\+ |new file mode|deleted file mode|old mode|new mode|similarity index|rename from|rename to|Binary files)/.test(line))kind='diff-meta-line';
   else if(line.startsWith('@@'))kind='chunk';
   else if(line.startsWith('+')) {kind='added';b=next?next++:'';side='new';lineNum=+b||0;}
   else if(line.startsWith('-')) {kind='removed';a=old?old++:'';side='old';lineNum=+a||0;}
   else if(old&&next) {a=old++;b=next++;side='new';lineNum=+b||0;}
   const canComment=editable&&lineNum>0&&kind!=='chunk'&&kind!=='diff-meta-line';
   const cellKey=`${side}:${lineNum}`;
   const lineAnns=canComment?(byLine.get(cellKey)||[]):[];
   const editing=canComment&&draft&&draft.file===file&&draft.side===side&&draft.line===lineNum;
   const lineHtml=`<div class="diff-line ${kind} ${lineAnns.length?'has-ann':''}">
     ${editable?(canComment?`<button type="button" class="diff-add-btn" ${act('ann-open',`${idx}:${side}:${lineNum}`)} title="在第 ${lineNum} 行添加批注">${I('Plus',12)}</button>`:'<span style="width:20px;flex:none"></span>'):''}
     <small>${a}</small><small>${b}</small><code>${h(line)||' '}</code>
   </div>`;
   if(!lineAnns.length&&!editing)return lineHtml;
   const editorHtml=editing?`<div class="diff-ann-editor">
     <textarea id="ann-text" rows="2" placeholder="输入第 ${lineNum} 行的修改意见…（Ctrl+Enter 保存）">${h(draft.text||'')}</textarea>
     <div class="buttons">${B('ann-cancel','','取消','','outline','取消')}${B('ann-save','Check','保存批注','','primary','保存批注')}</div>
   </div>`:'';
   return lineHtml+`<div class="diff-ann-wrap">${lineAnns.map(x=>annCard(x,head)).join('')}${editorHtml}</div>`;
 }).join('')}</div>`;
}

export function changes(s) {
 const d=s.diff;
 const anns=s.room?.annotations||[];
 const openAnns=anns.filter(a=>a.status==='open');
 const fileAnns=d?.selected_file?anns.filter(a=>a.file===d.selected_file):[];
 const recentEditor=s.tasks().findLast(t=>t.files?.some(f=>f.replace(/\\/g,'/').endsWith(d?.selected_file||'__none__')));
 const defaultTarget=s.reviewTarget||recentEditor?.member_id||s.thread?.lead_id||'';
 const reviewBar=openAnns.length?`<div class="review-bar">
   <div class="split"><b>待发批注 · ${openAnns.length} 条</b><small>${new Set(openAnns.map(a=>a.file)).size} 个文件</small></div>
   <div class="review-bar-row">
     <select id="review-target" class="review-select" aria-label="选择返工成员">
       <option value="">交给主 Agent 统一分工</option>
       ${s.members.map(p=>`<option value="${h(p.id)}" ${p.id===defaultTarget?'selected':''}>${h(p.name)}${p.id===s.thread?.lead_id?'（主）':p.kind==='api'?'（API 顾问）':''}</option>`).join('')}
     </select>
     ${B('review-send','ArrowUp','打包发送批注返工','','primary','发送返工')}
   </div>
   <label class="sync"><input type="checkbox" id="review-sync" checked> 完成后同步由主 Agent 复核</label>
 </div>`:'';
 const wts=s.room?.worktrees||[];
 const activeWt=s.activeWorktree||'';
 const wtBar=wts.length?`<div class="review-bar wt-bar">
   <select id="wt-select" class="review-select" aria-label="切换工作树">
     <option value="" ${!activeWt?'selected':''}>主工作区</option>
     ${wts.map(w=>{const m=s.members.find(p=>p.id===w.memberId);return `<option value="${h(w.id)}" ${w.id===activeWt?'selected':''}>独立工作树 · ${h(m?.name||w.branch)}</option>`;}).join('')}
   </select>
   ${activeWt?`<div class="wt-actions">${B('wt-preview','GitBranch','预检并应用回主工作区',activeWt,'compact','预检并应用')}${B('wt-patch','Copy','复制完整 Patch',activeWt,'compact','复制 Patch',13)}${B('wt-remove','Trash2','清理独立工作树',activeWt,'compact danger','清理',13)}</div>`:''}
 </div>`:'';
 return `<div class="panel-pad"><div class="split"><b>工作区变更</b>${B('reload-diff','RefreshCw','刷新变更')}</div>${wtBar}
 ${d?.head||d?.total_files?`<div class="diff-meta">${d.head?`<span class="head-chip">HEAD ${h(d.head)}</span>`:''}${d.total_files?`<span>共 ${d.total_files} 个变更文件${d.files_truncated?'（展示前 '+d.files.length+' 项）':''}</span>`:''}${openAnns.length?`<span class="accent">${openAnns.length} 条待发批注</span>`:''}</div>`:''}
 ${!d?'<p>读取中…</p>':d.error?'<p>'+h(d.error)+'</p>':d.files?.length?d.files.map(f=>{
   const fc=anns.filter(a=>a.file===f.path&&a.status==='open').length;
   const title=f.old_path?`${f.old_path} → ${f.path}`:f.path;
   return row('diff-file','FileCode',title,f.path,`${fc?`<small class="accent">${fc} 批注</small>`:''}<small class="plus">+${f.added}</small><small class="minus">−${f.removed}</small>`,d.selected_file===f.path?'chosen':'');
 }).join('')+
 `<div class="split"><h4 class="clip" title="${h(d.selected_file)}">${h(d.selected_file)}</h4>${B('attach-diff','Plus','附加完整 Diff 到输入框','','compact','附加 Diff')}</div>
 ${d.truncated?'<p class="hint">当前为长 Diff 预览；点击「附加 Diff」将自动读取完整补丁。悬停代码行左侧 + 可添加行级批注。</p>':'<p class="hint">悬停代码行左侧 + 添加行级批注，打包发给成员修订。</p>'}
 ${diffBlock(d.diff,{annotations:fileAnns,file:d.selected_file,draft:s.annDraft,head:d.head,editable:true})}
 ${reviewBar}`:empty('FileDiff',d.is_git?'暂无未提交变更':d.isolated_from_parent?'自由会话已隔离':'当前项目未使用 Git',d.isolated_from_parent?'无项目归属会话不会读取上层目录 Git 仓库。':'也可以从任务详情查看成员提供的变更。')}</div>`;
}

export const contextKeys=[['goal','目标'],['decisions','已确认的决定'],['contracts','接口约定'],['modified_files','关联文件'],['known_pitfalls','注意事项'],['todos','后续事项']];
export function context(s) {
 const ctx=s.room?.context||{};
 const rules=s.projectRules;
 return `<div class="panel-pad"><div class="split"><b>共享状态卡</b>${B('save-context','Check','保存状态卡','','compact','保存')}</div>
  <p class="hint">每轮协作开始时自动冻结并按需传给本地成员（API 顾问仍须单独确认）。列表每行一项。</p>
  ${contextKeys.map(([k,n])=>`<label class="stack">${n}<textarea data-field="${k}" rows="${k==='goal'?4:3}" placeholder="暂无记录">${h(Array.isArray(ctx[k])?ctx[k].join('\n'):ctx[k])}</textarea></label>`).join('')}
  <div class="rules-box">
    <div class="split"><b>项目规则文件（只读感知）</b>${B('reload-rules','RefreshCw','重新扫描项目规则')}</div>
    ${s.thread?.unassigned?'<p class="hint">无项目归属会话默认不继承外部项目规则。</p>':
      !rules?'<p class="hint">扫描中…</p>':
      rules.length?rules.map((r,i)=>row('preview-rule','BookOpen',r.name,String(i),`<small>${bytes(r.bytes)}</small>`)).join('')+'<p class="hint">由各本地引擎原生加载，不会重复注入或自动外发给 API。</p>':
      '<p class="hint">当前项目根目录未检测到 AGENTS.md / CLAUDE.md。</p>'}
  </div></div>`;
}

export function followItem(f) {
 if(f.linked)return `<div class="fu"><div class="split"><small>${h(label(f.status))}</small>${B('show-run','ArrowRight','查看补充轮次',f.next_run_id,'compact','查看补充轮次')}</div><span>${h(f.text)}</span></div>`;
 const pending=['queued','failed','paused'].includes(f.status);
 return `<div class="fu"><div class="split"><small>${f.status==='queued'?(f.forReview?'待主 Agent 核验时送达':'等待下一轮'):h(label(f.status))}</small>
  <span>${pending?B('fu-edit','Pencil','编辑',f.id,'tiny')+B('fu-withdraw','X','撤回',f.id,'tiny'):''}${pending&&f.status!=='queued'?B('fu-retry','RotateCcw','重新发送',f.id,'tiny'):''}</span></div>
  <span>${h(f.text)}</span>${f.error?'<small class="warn">'+h(f.error)+'</small>':''}</div>`;
}

function question(q,s) {
 if(!q)return '';
 const consent=q.type==='materials';
 const pre=new Set(q.preselected||[]);
 const hasOpts=Array.isArray(q.options)&&q.options.length>0;
 return `<div class="ask" data-request="${h(q.id)}"><strong>${h(q.title)}</strong>
  ${q.detail?'<p>'+h(q.detail)+'</p>':''}${q.impact?'<p class="hint">影响范围：'+h(q.impact)+'</p>':''}${q.command?'<pre>'+h(q.command)+'</pre>':''}
  ${consent?`<p>接收方 ${h(q.service)} · ${h(q.model)}</p><textarea id="answer" rows="4">${h(q.text)}</textarea>
   ${q.wanted?.length?'<p>请求补充 '+q.wanted.map(h).join('、')+'</p>':''}
   <div class="consent-list">${[...q.available,...s.extra].map(a=>`<label><input type="checkbox" name="materials" value="${h(a.id)}" ${pre.has(a.id)?'checked':''}> <span class="clip">${h(a.name)}</span> ${B('preview','Eye','预览材料',a.id,'tiny')}</label>`).join('')}</div>
   <label class="sync" style="margin:6px 0"><input type="checkbox" id="answer-ctx" ${q.includeContext?'checked':''}> 附带该 API 成员最近公开问答历史</label>
   ${B('extra','Paperclip','选择补充材料','','compact','选择补充材料')}
   <p class="hint">只发送上方文字和明确勾选的内容。请检查是否包含敏感信息。</p>`:
   q.type==='question'||q.type==='decision'?`${hasOpts?`<div class="decision-opts">${q.options.map(o=>{const lbl=o.label||o;const desc=o.description||'';return `<button type="button" class="decision-opt" ${act('option',lbl)}><div><b>${h(lbl)}</b>${desc?`<small>${h(desc)}</small>`:''}</div></button>`;}).join('')}</div>`:''}<textarea id="answer" placeholder="输入答复或选择上方方案"></textarea>`:''}
  <div class="buttons">${B('answer','','拒绝','no','outline',consent?'不发送':q.type==='clarify'?'暂不补问':q.type==='dispatch'?'取消分工':'拒绝')}
  ${B('answer','Check','确认','yes','primary',consent?'确认发送':q.type==='dispatch'?'开始分工':q.type==='clarify'?'同意补问':q.type==='question'||q.type==='decision'?'确认回复':'允许本次')}</div></div>`;
}

export function detail(s,t) {
 const conn=s.conn(s.members.find(p=>p.id===t.member_id));
 const model=t.actualModel||t.model;
 const actual=t.actualModel?modelFull({model,effort:t.actualEffort||t.effort},conn):t.model?modelFull(t,conn)+' · 待确认':'未标注模型';
 const items=t.events.filter(e=>e.kind!=='follow');
 return `<div class="detail-wrap">
 <div class="task-person">${avatar(t.kind,28)}<div><b>${h(t.name)}</b><small>${h(actual)}</small></div></div>
 <h3>${h(t.title)}</h3><div class="split status-line"><span class="status-pill ${h(t.status)}">${h(label(t.status))}</span><time ${t.started_at&&!t.ended_at?'data-timer="'+h(t.started_at)+'"':''}>${elapsed(t.started_at,t.ended_at)}</time></div>
 ${question(t.request,s)}
 ${t.usedContext?.fields?.length?`<details class="ctx-used-card" data-key="used-ctx"><summary>已引用共享状态卡 · ${t.usedContext.fields.map(k=>contextNames[k]||k).join(' / ')}</summary><div class="plain">${h(t.contextSnapshot?.text||'已注入本轮冻结快照')}</div></details>`:''}
 ${t.audit?`<div class="ctx-trace">${I('ShieldCheck',13,'ready')}<span>API 外发审计：${t.audit.mode==='confirmed'?'已逐次确认':'纯手写直连'} · 正文 ${t.audit.body_length} 字符 · ${t.audit.attachments?.length||0} 项附件</span></div>`:''}
 <div class="detail-section"><details open data-key="instruction"><summary>任务内容</summary><div class="plain">${h(t.instruction)}</div>
  ${t.constraints?'<p><b>共同约束</b></p><div class="plain">'+h(t.constraints)+'</div>':''}
  ${!t.handoff&&t.dependencies?.length?'<p class="hint">依赖 '+t.dependencies.map(h).join('、')+'</p>':''}
  ${t.sent?.length?'<p class="hint">收到的材料 · '+t.sent.map(f=>h(f.name)).join('、')+'</p>':''}</details></div>
 ${handoffLinks(t)}
 ${items.length?`<div class="detail-section"><h4>执行活动 · ${items.length}</h4><div class="timeline">${items.map(e=>{
   const cls=e.status==='failed'||e.kind==='error'?'err':e.kind==='commandExecution'?'cmd':e.kind==='fileChange'?'edit':'';
   return `<div class="step ${cls}">${I(e.status==='running'?'Clock':e.kind==='error'?'TriangleAlert':e.kind==='commandExecution'?'Terminal':e.kind==='fileChange'?'Pencil':'Check',14)}
   <div class="grow">${e.output?`<details data-key="${h(e.id)}"><summary>${h(e.title)}</summary><pre>${h(e.output)}</pre></details>`:h(e.title)}</div><time>${shortTime(e.at)}</time></div>`;
 }).join('')}</div></div>`:''}
 ${t.files.length?'<div class="detail-section"><h4>关联文件 · '+t.files.length+'</h4>'+t.files.map(f=>fileLine(f)).join('')+'</div>':''}
 ${t.diff?`<div class="detail-section"><details data-key="changes"><summary>任务 Diff</summary>${diffBlock(t.diff)}</details></div>`:''}
 ${t.error?'<div class="notice">'+h(t.error)+'</div>':''}
 ${t.invalidQuestion?'<div class="notice">补问未派发，请核对原任务及成员会话。'+(t.unresolvedQuestion?'<div class="plain">'+h(t.unresolvedQuestion)+'</div>':'')+'</div>':''}
 ${t.clarification?'<div class="detail-section"><h4>主 Agent 补问</h4><div class="plain">'+h(t.clarification.title)+' · '+h(t.clarification.question)+'</div></div>':''}
 ${t.result&&!t.clarification&&!t.invalidQuestion?'<div class="detail-section"><h4>成员回复</h4><div class="prose">'+prose(t.result)+'</div></div>':''}
 ${t.plan?.length?'<div class="detail-section"><h4>分工与执行顺序</h4>'+t.plan.map(v=>v.id?handoffButton(v.review?'含核验':'执行',{...v,name:v.member}):'<p>'+h(v.member)+' · '+h(v.title)+'</p>').join('')+'</div>':''}
 ${t.verification?'<div class="detail-section"><details data-key="verify"><summary>主 Agent 核验</summary><div class="prose">'+prose(t.verification)+'</div></details></div>':''}
 ${t.followups?.length?'<div class="detail-section"><h4>补充要求</h4>'+t.followups.map(followItem).join('')+'</div>':''}
 ${t.usage?.totalTokens?'<p class="hint">'+Number(t.usage.totalTokens).toLocaleString()+' tokens</p>':''}</div>`;
}

function handoffButton(role,t){
 return `<button class="handoff-task" ${act('task',t.id)}><span>${role}${t.number?' #'+h(t.number):''} · ${h(t.name)}${t.status?' · '+h(label(t.status)):''}</span>
  <b class="clip">${h(t.title)}</b>${I('ChevronRight',14)}</button>`;
}
function handoffLinks(t){
 const flow=t.handoff;
 if(!flow)return '';
 const links=[...flow.inputs.map(p=>handoffButton('依赖',p)),...flow.next.map(p=>handoffButton('后续',p)),
   flow.source&&handoffButton('原任务',flow.source),...flow.questions.map(p=>handoffButton('补问',p)),
   flow.review&&handoffButton('核验',flow.review)].filter(Boolean);
 return links.length?'<div class="detail-section"><h4>任务交接</h4>'+links.join('')+'</div>':'';
}
export function detailBottom(s,t) {
 const active=['attention','running'].includes(t.status);
 const queued=t.status==='queued';
 const canSync=t.phase!=='watch'&&t.kind!=='api'&&t.member_id!==s.thread?.lead_id;
 const canHandoff=!s.busy&&['quota','blocked','failed'].includes(t.status)&&s.members.length>1;
 return `<div class="task-box"><textarea id="task-input" placeholder="给 ${h(t.name)} 补充要求…" rows="2"></textarea><div class="split">${t.phase==='watch'?'':B('task-attach','Plus','附加材料')}<label class="sync" title="直达任务可能额外请求主 Agent 核验一次" ${!canSync?'style="display:none"':''}><input type="checkbox" id="sync" ${canSync?'':'disabled'}> 同步给主 Agent</label>${B('task-send','ArrowUp','发送补充','','send')}</div><div id="task-files"></div></div>
 <div class="detail-buttons">${t.resolvedBy?B('show-run','ArrowRight','查看重试结果',t.resolvedBy,'compact','查看重试结果'):active||queued&&t.phase==='work'?B('stop-task','Square','停止任务',t.id,'compact danger',t.driver==='desktop'?'停止跟踪':'停止任务'):!s.busy&&t.status!=='completed'&&t.phase!=='watch'?B('retry','RotateCcw','重试任务',t.id,'compact','重试任务'):''}
 ${t.recoverable&&!s.busy?B('recover-retry','RefreshCw','重置会话并重试',t.id,'compact','重置会话重试'):''}
 ${canHandoff?B('handoff','ArrowRight','整理交接包转交其他成员',t.id,'compact','转交成员'):''}
 ${t.session_id&&t.kind==='codex'?B('open-codex','ExternalLink','打开原会话',t.session_id,'compact','打开原会话'):''}
 ${B('copy-task','Copy','复制任务内容',t.id)}</div>`;
}
