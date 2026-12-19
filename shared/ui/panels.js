import {usageNote} from './controls.js';
import {act,B,I,row,h,base,when,shortTime,avatar,prose,label,modelFull,elapsed,empty,checked,bytes,textInput} from './kit.js';
import {fileLine} from './chat.js';
export const tabs=[['activity','活动'],['diff','变更'],['files','产物'],['context','上下文']];
export function panelHead(s) {
 if(s.taskId) return `<header class="panel-head">${B('back','ArrowLeft','全部活动','','back','全部活动')}<span class="grow"></span>${B('refresh-detail','RefreshCw','刷新任务')}${B('close-panel','X','关闭')}</header>`;
 return `<header class="panel-head">${tabs.map(([v,n])=>B('tab','',n,v,s.panel===v?'active':'',n)).join('')}<span class="grow"></span>${B('close-panel','X','关闭')}</header>`;
}
export const groups=[
 ['待我处理',['attention','failed','blocked']],['正在进行',['running']],['等待执行',['queued']],['等待额度或已暂停',['quota','paused']],['已完成',['completed']],['已停止或未授权',['cancelled','declined']]
];
function taskItem(t) {
 const running=['running','attention'].includes(t.status);
 const time=t.started_at?`<span ${running?'data-timer="'+h(t.started_at)+'"':''}>${elapsed(t.started_at,t.ended_at)}</span>`:'';
 return `<button class="task-item ${h(t.status)}" ${act('task',t.id)}>
   <span class="task-who">${avatar(t.kind,18)}<b class="clip">${h(t.name)}</b><i></i>${time}${I('ChevronRight',13)}</span>
   <strong>${t.number?'<small class="task-number">#'+h(t.number)+'</small> ':''}${h(t.title)}${t.integratedReview||t.canMergeReview&&t.status==='queued'?' <small class="task-number">含核验</small>':''}</strong><span class="task-step">${I(t.status==='running'?'LoaderCircle':t.status==='completed'?'Check':t.status==='failed'?'TriangleAlert':t.status==='attention'?'CircleHelp':'Clock',13,t.status==='running'?'spin':'')}
   <span class="clip">${h(t.step||label(t.status))}</span><small title="最近更新">${shortTime(t.updated_at)}</small></span></button>`;
}
export function activity(s) {
 const run=s.runs.find(r=>r.id===s.runFilter)||s.runs[0];
 const tasks=(s.runFilter==='all'?s.tasks():run?.tasks||[]).filter(v=>!s.personFilter||v.member_id===s.personFilter);
 const watches=s.watches.filter(w=>w.thread_id===s.id&&w.status!=='cancelled');
 const filtered=s.personFilter||s.statusFilter!=='';const legacy=s.thread?.live_run;
 return `<div class="filter-tools"><button ${act('rounds')}>${I('History',14)}<span class="clip">${s.runFilter==='all'?'历史轮次':s.runFilter?'第 '+(s.runs.length-s.runs.indexOf(run))+' 轮':'当前轮次'}</span>${I('ChevronDown',12)}</button>
   <div class="grow"></div>${B('filter','ListFilter','筛选','',filtered?'selected':'',filtered?'已筛选':'筛选',14)}</div>
  ${run?.error?`<div class="notice">${h(run.error)}</div>`:''}
  ${run?.merged?'<p class="hint">已合并 '+run.merged+' 项重复派单</p>':''}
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
export function diffBlock(text) {
 let old=0,next=0;
 return `<div class="diff-view">${text.split('\n').map(line=>{
   let a='',b='',kind='';
   const match=line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)/);
   if(match){old=+match[1];next=+match[2];kind='chunk';}
   else if(line.startsWith('+++ ')||line.startsWith('--- ')||line.startsWith('diff ')||line.startsWith('@@'))kind='chunk';
   else if(line.startsWith('+')) {kind='added';b=next?next++:'';}
   else if(line.startsWith('-')) {kind='removed';a=old?old++:'';}
   else if(old&&next) {a=old++;b=next++;}
   return `<div class="${kind}"><small>${a}</small><small>${b}</small><code>${h(line)||' '}</code></div>`;
 }).join('')}</div>`;
}
export function changes(s) {
 const d=s.diff;
 return `<div class="panel-pad"><div class="split"><b>工作区变更</b>${B('reload-diff','RefreshCw','刷新变更')}</div>
 ${!d?'<p>读取中…</p>':d.error?'<p>'+h(d.error)+'</p>':d.files?.length?d.files.map(f=>row('diff-file','FileCode',f.path,f.path,`<small class="plus">+${f.added}</small><small class="minus">−${f.removed}</small>`,d.selected_file===f.path?'chosen':'')).join('')+
 `<div class="split"><h4 class="clip">${h(d.selected_file)}</h4>${B('attach-diff','Plus','附加此 Diff','','compact','附加 Diff')}</div>${diffBlock(d.diff)}`:empty('FileDiff',d.is_git?'暂无未提交变更':'当前项目未使用 Git','也可以从任务详情查看成员提供的变更。')}</div>`;
}
export const contextKeys=[['goal','目标'],['decisions','已确认的决定'],['contracts','接口约定'],['modified_files','关联文件'],['known_pitfalls','注意事项'],['todos','后续事项']];
export function context(s) {
 const ctx=s.room?.context||{};
 return `<div class="panel-pad"><div class="split"><b>共享状态卡</b>${B('save-context','Check','保存状态卡','','compact','保存')}</div>
  <p class="hint">用于衔接本地 Agent 的工作。列表每行一项。</p>
  ${contextKeys.map(([k,n])=>`<label class="stack">${n}<textarea data-field="${k}" rows="${k==='goal'?4:3}" placeholder="暂无记录">${h(Array.isArray(ctx[k])?ctx[k].join('\n'):ctx[k])}</textarea></label>`).join('')}</div>`;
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
 return `<div class="ask" data-request="${h(q.id)}"><strong>${h(q.title)}</strong>
  ${q.detail?'<p>'+h(q.detail)+'</p>':''}${q.command?'<pre>'+h(q.command)+'</pre>':''}
  ${consent?`<p>接收方 ${h(q.service)} · ${h(q.model)}</p><textarea id="answer" rows="4">${h(q.text)}</textarea>
   ${q.wanted?.length?'<p>请求补充 '+q.wanted.map(h).join('、')+'</p>':''}
   <div class="consent-list">${[...q.available,...s.extra].map(a=>`<label><input type="checkbox" name="materials" value="${h(a.id)}"> <span class="clip">${h(a.name)}</span> ${B('preview','Eye','预览材料',a.id,'tiny')}</label>`).join('')}</div>
   ${B('extra','Paperclip','选择补充材料','','compact','选择补充材料')}
   <p class="hint">只发送上方文字和勾选内容。请检查是否包含敏感信息。</p>`:
   q.type==='question'?`<textarea id="answer" placeholder="输入答复"></textarea>${(q.options||[]).map(o=>B('option','',o.label||o,o.label||o,'chip',o.label||o)).join('')}`:''}
  <div class="buttons">${B('answer','','拒绝','no','outline',consent?'不发送':q.type==='clarify'?'暂不补问':q.type==='dispatch'?'取消分工':'拒绝')}
  ${B('answer','Check','确认','yes','primary',consent?'确认发送':q.type==='dispatch'?'开始分工':q.type==='clarify'?'同意补问':q.type==='question'?'回复':'允许本次')}</div></div>`;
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
 return `<div class="task-box"><textarea id="task-input" placeholder="给 ${h(t.name)} 补充要求…" rows="2"></textarea><div class="split">${t.phase==='watch'?'':B('task-attach','Plus','附加材料')}<label class="sync" title="直达任务可能额外请求主 Agent 核验一次" ${!canSync?'style="display:none"':''}><input type="checkbox" id="sync" ${canSync?'':'disabled'}> 同步给主 Agent</label>${B('task-send','ArrowUp','发送补充','','send')}</div><div id="task-files"></div></div>
 <div class="detail-buttons">${t.resolvedBy?B('show-run','ArrowRight','查看重试结果',t.resolvedBy,'compact','查看重试结果'):active||queued&&t.phase==='work'?B('stop-task','Square','停止任务',t.id,'compact danger',t.driver==='desktop'?'停止跟踪':'停止任务'):!s.busy&&t.status!=='completed'&&t.phase!=='watch'?B('retry','RotateCcw','重试任务',t.id,'compact','重试任务'):''}
 ${t.session_id&&t.kind==='codex'?B('open-codex','ExternalLink','打开原会话',t.session_id,'compact','打开原会话'):''}
 ${B('copy-task','Copy','复制任务内容',t.id)}</div>`;
}
