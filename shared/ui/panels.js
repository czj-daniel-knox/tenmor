import {usageNote} from './controls.js';
import {act,B,I,row,h,base,when,shortTime,avatar,prose,highlightCode,label,modelFull,elapsed,empty,bytes,workspaceDirs} from './kit.js';
import {fileLine} from './chat.js';
import {workbenchPanel,appBrandIcon,openerSplitButton,renderDocxView,renderXlsxView,renderCsvTable} from './workbench.js';

export const tabs=[['activity','活动'],['diff','变更'],['files','产物'],['context','上下文'],['side','追问']];
export function panelHead(s) {
 if(s.taskId) return `<header class="panel-head">${B('back','ArrowLeft','全部活动','','back','全部活动')}<span class="grow"></span>${B('refresh-detail','RefreshCw','刷新任务')}${B('close-panel','X','关闭')}</header>`;
 if(s.panel==='viewer') {
   const vTabs=s.viewerTabs||[];
   const activeId=s.viewerTabId||'';
   const tabStrip=vTabs.length
     ? `<div class="viewer-tabs-strip">${vTabs.map(t=>{
         const on=t.id===activeId;
         const name=t.info?.name||t.external?.name||t.title||'文件预览';
         return `<div class="viewer-tab ${on?'on':''}">
           <button type="button" class="viewer-tab-main" ${act('viewer-tab',t.id)} title="${h(t.info?.relative||t.info?.path||t.ref||name)}">${I('FileText',13)}<span class="clip">${h(name)}</span></button>
           <button type="button" class="viewer-tab-x" ${act('viewer-tab-close',t.id)} title="关闭此标签" aria-label="关闭标签">${I('X',11)}</button>
         </div>`;
       }).join('')}</div>`
     : `<span class="viewer-head-title clip">${h(s.viewer?.info?.name||s.viewer?.external?.name||'文件预览')}</span>`;
   return `<header class="panel-head viewer-tabs-head">${B('viewer-back','ArrowLeft','返回主面板','','tiny','',15)}${tabStrip}<span class="grow"></span>${B('viewer-wide',s.wbWide?'PanelRight':'ZoomIn',s.wbWide?'恢复常规宽度':'加宽查看窗口','','tiny','',14)}${B('close-panel','X','关闭')}</header>`;
 }
 const openAnn=(s.room?.annotations||[]).filter(a=>a.status==='open').length;
 const sideCount=(s.sideChat?.items||[]).filter(i=>i.role==='assistant').length;
 return `<header class="panel-head">${tabs.map(([v,n])=>B('tab','',n,v,s.panel===v?'active':'',v==='diff'&&openAnn?`${n} ${openAnn}`:v==='side'&&sideCount?`${n} ${sideCount}`:n)).join('')}<span class="grow"></span>${B('close-panel','X','关闭')}</header>`;
}
export const groups=[
 ['待我处理',['attention','failed','blocked']],['正在进行',['running']],['等待执行',['queued']],['等待额度或已暂停',['quota','paused']],['已完成',['completed']],['已停止或未授权',['cancelled','declined']]
];

const contextNames={goal:'核心目标',decisions:'已确认决定',contracts:'接口约定',modified_files:'关联文件',known_pitfalls:'注意事项',todos:'后续事项'};
const annStatusLabel={open:'待发',sent:'已发',responded:'已回应',resolved:'已解决'};

function taskItem(t,s) {
 const running=['running','attention'].includes(t.status);
 const time=t.started_at?`<span ${running?'data-timer="'+h(t.started_at)+'"':''}>${elapsed(t.started_at,t.ended_at)}</span>`:'';
 return `<button class="task-item ${h(t.status)}" ${act('task',t.id)}>
   <span class="task-who">${avatar(t,18,s)}<b class="clip">${h(t.name)}</b><i></i>${time}${I('ChevronRight',13)}</span>
   <strong>${t.number?'<small class="task-number">#'+h(t.number)+'</small> ':''}${h(t.title)}${t.integratedReview||t.canMergeReview&&t.status==='queued'?' <small class="task-number">含核验</small>':''}</strong><span class="task-step">${I(t.status==='running'?'LoaderCircle':t.status==='completed'?'Check':t.status==='failed'?'TriangleAlert':t.status==='attention'?'CircleHelp':'Clock',13,t.status==='running'?'spin':'')}
   <span class="clip">${h(t.step||label(t.status))}</span><small title="最近更新">${shortTime(t.updated_at)}</small></span></button>`;
}

function evidenceCard(run) {
 const ev=run?.evidence;
 if(!ev||!ev.total_tasks)return '';
 const done=!['running','attention'].includes(run.status);
 const vState=ev.verification_state||(ev.verified?'passed':'unverified');
 const rState=ev.review_state||'not_applicable';
 const hasFault=vState==='failed'||vState==='stale'||ev.failed_tasks>0||ev.blocked_tasks>0;
 const icon=vState==='passed'?'CircleCheck':vState==='failed'?'TriangleAlert':vState==='stale'?'RefreshCw':done?'ListChecks':'LoaderCircle';
 const cls=vState==='passed'?'ready':hasFault?'warn':'accent';
 const title=vState==='passed'?'交付已验收通过':vState==='failed'?'交付验收未通过':vState==='stale'?'产物已变更，需重新验收':done?'本轮交付概要（待验收）':'协作执行中';
 const execBadge=ev.execution_state==='completed'?`<span class="ev-badge ok">${I('Check',11)}已完成 ${ev.completed_tasks}/${ev.total_tasks}</span>`
   :ev.execution_state==='failed'?`<span class="ev-badge fail">${I('TriangleAlert',11)}失败 ${ev.failed_tasks} · 完成 ${ev.completed_tasks}/${ev.total_tasks}</span>`
   :ev.blocked_tasks?`<span class="ev-badge warn">${I('Clock',11)}完成 ${ev.completed_tasks}/${ev.total_tasks} · 受阻 ${ev.blocked_tasks}</span>`
   :`<span class="ev-badge info">${I('LoaderCircle',11,done?'':'spin')}已完成 ${ev.completed_tasks}/${ev.total_tasks}</span>`;
 const reviewBadge=rState==='approved'?`<span class="ev-badge ok">${I('Check',11)}主控已审阅</span>`
   :rState==='failed'?`<span class="ev-badge fail">${I('TriangleAlert',11)}终审发现问题</span>`
   :rState==='pending'?(done?`<span class="ev-badge warn">${I('Clock',11)}待主控审阅</span>`:`<span class="ev-badge">${I('Clock',11)}等待任务完成</span>`)
   :`<span class="ev-badge">无独立终审</span>`;
 const verifyBadge=vState==='passed'?`<span class="ev-badge ok">${I('CircleCheck',11)}${ev.human_signoff?.status==='approved'?'人工确认通过':'核验通过'}${ev.commands_run?` · 命令 ${ev.commands_run}`:''}</span>`
   :vState==='failed'?`<span class="ev-badge fail">${I('TriangleAlert',11)}${ev.human_signoff?.status==='rejected'?'人工已退回':'检查失败'}${ev.commands_failed?` (${ev.commands_failed})`:''}</span>`
   :vState==='stale'?`<span class="ev-badge warn">${I('RefreshCw',11)}产物已更新，旧验收失效</span>`
   :vState==='pending'?(done?`<span class="ev-badge warn">${I('Clock',11)}存在待核实项</span>`:`<span class="ev-badge">${I('Clock',11)}执行完成后验收</span>`)
   :`<span class="ev-badge">待人工确认或命令验证</span>`;
 const approvedDone=ev.human_signoff?.status==='approved'&&vState==='passed';
 // 运行中不重复把正常的「进行中/等待执行」项当作告警刷屏，仅展示异常或已结束后的待核实项
 const shownUnverified=done?(ev.unverified_items||[]):(ev.unverified_items||[]).filter(x=>!/（(?:进行中|等待执行)）$/.test(x));
 return `<section class="evidence-card">
   <div class="evidence-head">${I(icon,15,cls+(done?'':' spin'))}<span>${h(title)}</span></div>
   <div class="evidence-tri">
     <div class="evidence-row"><b>任务执行</b>${execBadge}</div>
     <div class="evidence-row"><b>主控审阅</b>${reviewBadge}</div>
     <div class="evidence-row"><b>实际验收</b>${verifyBadge}</div>
   </div>
   <div class="evidence-metrics" style="margin-top:6px">
     ${ev.files_touched?.length?`<span class="evidence-pill">${I('FileCode',12)}涉及 ${ev.files_touched.length} 产物</span>`:''}
     ${run.contextFields?.length?`<span class="evidence-pill">${I('BookOpen',12)}已引用状态卡</span>`:''}
   </div>
   ${shownUnverified.length?`<ul class="evidence-list">${shownUnverified.slice(0,4).map(x=>`<li>${h(x)}</li>`).join('')}</ul>`:''}
   ${run.status==='completed'?`<div class="evidence-signoff">
     ${approvedDone
       ? `<button type="button" class="compact ready" disabled>${I('CircleCheck',12)}<span>已确认验收</span></button>`
       : B('run-signoff-ok','Check','人工确认本轮产物验收通过',run.id,'compact outline','确认验收',12)}
     ${B('run-signoff-reject','RotateCcw',approvedDone?'重新审阅或退回修订':'退回本轮成果并记录意见',run.id,'compact outline',approvedDone?'重新审阅':'退回修订',12)}
     ${ev.files_touched?.length?B('files','Layers','去产物工作台审阅',run.id,'compact','打开产物',12):''}
   </div>`:''}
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
    return `<div class="task-group"><h4>${title}<span>${list.length}</span></h4>${list.map(t=>taskItem(t,s)).join('')}</div>`;
  }).join('')}
  ${s.runFilter==='all'?'':usageNote(run?.accounting,false,run?.tasks)}
  ${!tasks.length||s.statusFilter!==''&&!tasks.some(t=>groups[+s.statusFilter]?.[1].includes(t.status))?empty('ListChecks',filtered?'没有符合筛选条件的活动':'还没有活动',filtered?'换一个成员或状态试试':'发送任务后，可在这里查看进度和补充要求。'):''}
  ${legacy?.active?`<section class="legacy"><h4>旧任务</h4>${h(legacy.task_title)}<p>${h(legacy.detail)}</p></section>`:''}
  <div class="watch-list">${watches.map(w=>row('watch-detail','ScanEye',w.codex_title,w.watch_id,'<small>'+h(label(w.last_codex_state))+'</small>')).join('')}
  ${row('watch-add','Plus','跟踪 Codex 原会话','','','subtle')}</div>`;
}

export function filePanel(s) {
 return workbenchPanel(s);
}

/**
 * 右侧边栏文件预览器：支持项目内文件、会话附件以及经用户显式授权的本机项目外文件。
 */
export function fileViewer(s) {
 const v=s.viewer;
 if(!v) return empty('FileText','未选择文件','点击消息中的文件链接或附件即可在此查看。');
 if(v.loading) return `<div class="panel-pad"><p class="hint">正在读取 ${h(v.ref||'文件')}…</p></div>`;
 if(v.external) {
   const ext=v.external;
   return `<div class="panel-pad"><div class="ext-guard">
     <div class="ext-guard-head">${I('Shield',18,'warn')}<strong>项目外本机文件</strong></div>
     <p class="ext-guard-path">${h(ext.path||v.ref)}</p>
     <p class="hint">${ext.blocked?'该文件属于可执行或受限归档类型，禁止内嵌预览；可在资源管理器中定位查看。':'该文件位于当前项目目录之外，默认不会自动读取。授权后仅在你的电脑本地只读展示，绝不会自动发送给 API 模型。'}</p>
     <div class="buttons">
       ${!ext.blocked?B('viewer-allow-ext','Eye','仅允许查看此文件','','primary','允许查看此文件'):''}
       ${!ext.blocked?B('viewer-allow-ext-dir','FolderOpen','本会话允许只读查看该目录内文件','','outline','本会话允许此目录'):''}
       ${B('viewer-locate-ext','ExternalLink','在文件夹中定位','','compact','定位文件')}
     </div>
   </div></div>`;
 }
 if(v.ambiguous) {
   const amb=v.ambiguous;
   return `<div class="panel-pad"><div class="ext-guard">
     <div class="ext-guard-head">${I('FolderOpen',18,'accent')}<strong>找到多处同名文件：${h(amb.query)}</strong></div>
     <p class="hint">请选择你要在侧边栏预览的具体文件：</p>
     <div class="wb-list">${(amb.candidates||[]).map(c=>row('open-ref','FileCode',c.relative,amb.line>1?`${c.relative}:${amb.line}`:c.relative,'<small>'+bytes(c.bytes)+'</small>')).join('')}</div>
   </div></div>`;
 }
 if(v.error) return `<div class="panel-pad"><div class="notice">${h(v.error)}</div></div>`;
 const info=v.info;
 if(!info) return empty('FileText','无法读取该文件');
 const scopeLabel=info.scope==='external'?'项目外只读':info.scope==='attachment'?'会话附件':'项目文件';
 const isMd=info.kind==='markdown';
 const mdRendered=isMd&&v.mdRender!==false;
 let contentHtml='';
 if(info.kind==='image'&&(info.mediaUrl||info.data)) {
   const src=info.mediaUrl?info.mediaUrl:`data:${info.mime};base64,${info.data}`;
   contentHtml=`<div class="viewer-image-wrap"><img src="${h(src)}" alt="${h(info.name)}" ${act('viewer-zoom')}></div>`;
 } else if(info.kind==='docx'&&info.docx) {
   contentHtml=renderDocxView(info.docx);
 } else if(info.kind==='xlsx'&&info.xlsx) {
   contentHtml=renderXlsxView(info.xlsx,v.sheetIdx||0,{sheetAct:'viewer-sheet'});
 } else if(info.kind==='csv'&&info.text!=null) {
   contentHtml=renderCsvTable(info.text,'',{cellAct:''});
 } else if(info.kind==='audio'&&info.mediaUrl) {
   contentHtml=`<div class="wb-audio-stage"><div class="wb-media-badge">${I('Activity',18)}<strong>${h(info.name)}</strong><small>${bytes(info.bytes)}</small></div><audio controls preload="metadata" src="${h(info.mediaUrl)}"></audio></div>`;
 } else if(info.kind==='video'&&info.mediaUrl) {
   contentHtml=`<div class="wb-video-stage"><video controls preload="metadata" src="${h(info.mediaUrl)}"></video></div>`;
 } else if(info.kind==='pdf'&&info.mediaUrl) {
   contentHtml=`<div class="wb-pdf-stage"><iframe src="${h(info.mediaUrl)}" title="${h(info.name)}"></iframe></div>`;
 } else if(info.text!=null) {
   if(mdRendered) {
     contentHtml=`<div class="viewer-md prose">${prose(info.text)}</div>`;
   } else {
     const rawLines=info.text.split('\n');
     const hl=info.lang?highlightCode(info.text,info.lang).split('\n'):null;
     const rows=rawLines.map((lineText,i)=>{
       const ln=(info.first||1)+i;
       const codeHtml=hl&&hl[i]!=null?hl[i]:(h(lineText)||' ');
       return `<div class="source-line${ln===info.line?' line-selected':''}"><span>${ln}</span><code>${codeHtml||' '}</code></div>`;
     }).join('');
     contentHtml=`<div class="viewer-code">${rows}</div>`;
   }
 } else {
   contentHtml=`<div class="wb-external-card">${I('FileText',24)}<strong>${h(info.name)}</strong><p class="hint">此格式暂不支持内嵌渲染，可点击右上角用本机专业软件打开查看。</p><div class="buttons">${B('viewer-open','ExternalLink','用 '+(info.opener||'默认程序')+' 打开','','primary compact','用 '+(info.opener||'默认程序')+' 打开',14)}${B('viewer-locate','FolderOpen','在文件夹中定位','','outline compact','定位文件',14)}</div></div>`;
 }
 const rawCrumb=String(info.relative||info.path||info.name||'').replace(/\\/g,'/');
 const crumbParts=rawCrumb.split('/').filter(Boolean);
 const crumbText=crumbParts.length>3?`… / ${crumbParts.slice(-2).join(' / ')}`:crumbParts.join(' / ');
 return `<div class="panel-pad viewer-wrap">
   <div class="viewer-subbar">
     <div class="viewer-crumb-group clip" title="${h(info.path||info.relative)}">
       ${info.scope!=='project'?`<span class="viewer-scope ${h(info.scope||'project')}">${h(scopeLabel)}</span>`:''}
       <span class="viewer-crumb clip">${h(crumbText)}</span>
       <small class="viewer-size">${info.bytes!=null?bytes(info.bytes):''}${info.count?` · ${info.count} 行`:''}</small>
     </div>
     <div class="viewer-sub-ops">
       ${isMd?B('viewer-toggle-md',mdRendered?'FileCode':'BookOpen',mdRendered?'查看源码与行号':'排版预览','','compact outline',mdRendered?'源码':'排版',13):''}
       ${info.truncated&&!v.full?B('viewer-load-full','ScrollText','加载全文','','compact outline','全文',13):''}
       ${info.canOpen?openerSplitButton(info.openerId,info.opener,{openAct:'viewer-open',menuAct:'viewer-open-menu'}):''}
       ${B('copy-path','Copy','复制完整路径',info.path||info.relative,'tiny','',13)}
     </div>
   </div>
   ${contentHtml}
 </div>`;
}

/**
 * 右侧边栏「侧边追问」视图：独立只读上下文，不写入主会话、不改动项目文件。
 */
export function sideChat(s) {
 const sc=s.sideChat||{items:[],selection:null,member_id:''};
 const sel=sc.selection;
 const eligible=s.members.filter(p=>['codex','pi','api'].includes(p.kind));
 const activeMemberId=eligible.find(p=>p.id===sc.member_id)?.id||eligible.find(p=>p.id===s.thread?.lead_id)?.id||eligible[0]?.id;
 const items=sc.items||[];
 return `<div class="panel-pad side-chat-wrap">
   <div class="side-chat-head">
     <select id="side-member-select" class="review-select" aria-label="选择侧边回答成员">
       ${!eligible.length?'<option value="">暂无可强制只读的成员</option>':''}
       ${eligible.map(p=>`<option value="${h(p.id)}" ${p.id===activeMemberId?'selected':''}>${h(p.name)}${p.id===s.thread?.lead_id?'（主）':p.kind==='api'?'（API）':''}</option>`).join('')}
     </select>
     ${items.length||sel?B('side-clear','Trash2','清空侧边追问','','tiny','',14):''}
   </div>
   ${sel?`<div class="side-context-card">
     <div class="side-context-head">
       <span>${I('Quote',12)} 选中片段${sel.author?' · '+h(sel.author):''}</span>
       ${B('side-drop-sel','X','移除引用上下文','','tiny','',12)}
     </div>
     <div class="side-context-body">${h(sel.excerpt)}</div>
     ${sel.comment?`<div class="side-context-note">批注：${h(sel.comment)}</div>`:''}
   </div>`:''}
   <div class="side-messages">
     ${items.length?items.map(it=>it.role==='user'
       ? `<div class="side-msg user"><div class="side-bubble">${h(it.text)}</div></div>`
       : `<div class="side-msg bot">
            <div class="side-msg-head">${avatar(it,18,s)}<b>${h(it.member_name||'Agent')}</b>${it.model?`<small class="clip">${h(it.model)}</small>`:''}</div>
            <div class="prose side-prose">${prose(it.text)}</div>
            <div class="side-msg-actions">
              ${B('side-copy','CopyClean','复制回答',it.id,'tiny','',13)}
              ${B('side-to-main','QuoteClean','引用到主对话',it.id,'compact','引用到主对话',13)}
            </div>
          </div>`
     ).join(''):empty('MessagesSquare','侧边快速追问','在左侧划选任意文本点「在侧边聊天中提问」，或直接在这里发问。追问严格只读，不会写入主对话流。')}
     ${s.sideAsking?`<div class="side-msg bot"><div class="side-loading">${I('LoaderCircle',14,'spin')}<span>正在只读思考回答…</span></div></div>`:''}
   </div>
 </div>`;
}

export function sideChatBottom(s) {
 return `<div class="task-box side-box">
   <textarea id="side-input" rows="2" placeholder="针对选中内容继续追问…（Enter 发送，不污染主对话）" ${s.sideAsking?'disabled':''}></textarea>
   <div class="split">
     <small class="muted">只读追问 · 不改项目文件</small>
     ${B('side-send','ArrowUp','发送侧边提问','','send','',16)}
   </div>
 </div>`;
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
 if(rawLines.at(-1)==='')rawLines.pop();
 return `<div class="diff-view">${rawLines.map((line,idx)=>{
   let a='',b='',kind='',side='new',lineNum=0;
   const match=line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)/);
   if(match){old=+match[1];next=+match[2];kind='chunk';}
   else if(!old&&!next&&/^(?:diff --git |index |--- |\+\+\+ |new file mode|deleted file mode|old mode|new mode|similarity index|rename from|rename to|Binary files)/.test(line))kind='diff-meta-line';
   else if(line.startsWith('@@'))kind='chunk';
   else if(line.startsWith('+')) {kind='added';b=next?next++:'';side='new';lineNum=+b||0;}
   else if(line.startsWith('-')) {kind='removed';a=old?old++:'';side='old';lineNum=+a||0;}
   else if(line.startsWith(' ')&&old&&next) {a=old++;b=next++;side='new';lineNum=+b||0;}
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

export function reviewScope(s) {
 const worktree_id=s.activeWorktree||'';
 return {worktree_id,root:(worktree_id||s.activeRoot===workspaceDirs(s)[0])?'':s.activeRoot||''};
}
export function scopeAnnotations(s) {
 const {worktree_id,root}=reviewScope(s);
 return (s.room?.annotations||[]).filter(a=>(a.worktree_id||'')===worktree_id&&(a.root||'')===root);
}

export function changes(s) {
 const d=s.diff;
 const anns=scopeAnnotations(s);
 const openAnns=anns.filter(a=>a.status==='open');
 const fileAnns=d?.selected_file?anns.filter(a=>a.file===d.selected_file):[];
 const recentEditor=s.tasks().findLast(t=>t.files?.some(f=>f.replace(/\\/g,'/').endsWith(d?.selected_file||'__none__')));
 const owner=s.room?.worktrees?.find(w=>w.id===s.activeWorktree)?.memberId;
 const defaultTarget=[s.reviewTarget,owner,recentEditor?.member_id,s.thread?.lead_id].find(id=>s.members.some(m=>m.id===id))||'';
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
 const dirs=workspaceDirs(s);
 const curRoot=s.activeRoot&&dirs.includes(s.activeRoot)?s.activeRoot:(dirs[0]||'');
 const rootBar=dirs.length>1&&!activeWt?`<div class="review-bar wt-bar">
   <select id="root-select" class="review-select" aria-label="切换项目文件夹">
     ${dirs.map((dir,i)=>`<option value="${h(dir)}" ${dir===curRoot?'selected':''}>${i===0?'主目录 · ':'附加目录 · '}${h(base(dir))}（${h(dir)}）</option>`).join('')}
   </select>
 </div>`:'';
 const wtBar=wts.length?`<div class="review-bar wt-bar">
   <select id="wt-select" class="review-select" aria-label="切换工作树">
     <option value="" ${!activeWt?'selected':''}>主工作区</option>
     ${wts.map(w=>{const m=s.members.find(p=>p.id===w.memberId);return `<option value="${h(w.id)}" ${w.id===activeWt?'selected':''}>独立工作树 · ${h(m?.name||w.branch)}</option>`;}).join('')}
   </select>
   ${activeWt?`<div class="wt-actions">${B('wt-preview','GitBranch','预检并应用回主工作区',activeWt,'compact','预检并应用')}${B('wt-patch','Copy','复制完整 Patch',activeWt,'compact','复制 Patch',13)}${B('wt-remove','Trash2','清理独立工作树',activeWt,'compact danger','清理',13)}</div>`:''}
 </div>`:'';
 return `<div class="panel-pad"><div class="split"><b>工作区变更</b>${B('reload-diff','RefreshCw','刷新变更')}</div>${rootBar}${wtBar}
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
 const dirs=workspaceDirs(s);
 const curRoot=s.activeRoot&&dirs.includes(s.activeRoot)?s.activeRoot:(dirs[0]||'');
 return `<div class="panel-pad"><div class="split"><b>共享状态卡</b>${B('save-context','Check','保存状态卡','','compact','保存')}</div>
  <p class="hint">每轮协作开始时自动冻结并按需传给本地成员（API 顾问仍须单独确认）。列表每行一项。</p>
  ${contextKeys.map(([k,n])=>`<label class="stack">${n}<textarea data-field="${k}" rows="${k==='goal'?4:3}" placeholder="暂无记录">${h(Array.isArray(ctx[k])?ctx[k].join('\n'):ctx[k])}</textarea></label>`).join('')}
  <div class="rules-box">
    <div class="split"><b>项目规则文件（只读感知）</b>${B('reload-rules','RefreshCw','重新扫描项目规则')}</div>
    ${dirs.length>1?`<select id="rules-root-select" class="review-select" style="width:100%;margin:6px 0" aria-label="选择规则目录">${dirs.map((d,i)=>`<option value="${h(d)}" ${d===curRoot?'selected':''}>${i===0?'主目录 · ':'附加目录 · '}${h(base(d))}</option>`).join('')}</select>`:''}
    ${s.thread?.unassigned?'<p class="hint">无项目归属会话默认不继承外部项目规则。</p>':
      !rules?'<p class="hint">扫描中…</p>':
      rules.length?rules.map((r,i)=>row('preview-rule','BookOpen',r.name,String(i),`<small>${bytes(r.bytes)}</small>`)).join('')+'<p class="hint">由各本地引擎原生加载，不会重复注入或自动外发给 API。</p>':
      '<p class="hint">当前目录未检测到 AGENTS.md / CLAUDE.md。</p>'}
  </div></div>`;
}

export function followItem(f) {
 if(f.linked)return `<div class="fu"><div class="split"><small>${h(label(f.status))}</small>${B('show-run','ArrowRight','查看补充轮次',f.next_run_id,'compact','查看补充轮次')}</div><span>${h(f.text)}</span></div>`;
 const pending=['queued','failed','paused'].includes(f.status);
 return `<div class="fu"><div class="split"><small>${f.status==='queued'?(f.forReview?'待主 Agent 核验时送达':'等待下一轮'):h(label(f.status))}</small>
  <span>${pending?B('fu-edit','Pencil','编辑',f.id,'tiny')+B('fu-withdraw','X','撤回',f.id,'tiny'):''}${pending&&f.status!=='queued'?B('fu-retry','RotateCcw','重新发送',f.id,'tiny'):''}</span></div>
  <span>${h(f.text)}</span>${f.error?'<small class="warn">'+h(f.error)+'</small>':''}</div>`;
}

/**
 * 主页面输入框正上方的即时审批卡片：直接操作，无需进入活动详情。
 */
export function inlineApprovalCard(s) {
 const pendingTasks=(s.runs||[]).flatMap(r=>r.tasks||[]).filter(t=>t.status==='attention'&&t.request?.id);
 if(!pendingTasks.length) return '';
 const idx=Math.max(0,Math.min(pendingTasks.length-1,s.inlineApprovalIdx||0));
 const t=pendingTasks[idx];
 const q=t.request;
 const consent=q.type==='materials';
 const isQuestion=q.type==='question'||q.type==='decision';
 const pre=new Set(q.preselected||[]);
 const hasOpts=Array.isArray(q.options)&&q.options.length>0;
 const key=`${s.id}|${t.id}|${q.id}`;
 return `<div class="inline-approval" data-inline-req="${h(q.id)}" data-inline-task="${h(t.id)}" data-inline-thread="${h(s.id)}">
   <div class="inline-app-head">
     ${avatar(t,20,s)}
     <strong class="clip">${h(t.name)} · ${h(q.title||'需要你的确认')}</strong>
     <span class="grow"></span>
     ${pendingTasks.length>1?`<div class="inline-pager">${B('inline-prev','ChevronLeft','上一条','','tiny','',13)}<small>${idx+1}/${pendingTasks.length}</small>${B('inline-next','ChevronRight','下一条','','tiny','',13)}</div>`:''}
     ${B('task','ExternalLink','在右侧查看完整活动详情',t.id,'compact','详情',12)}
   </div>
   ${q.detail?`<p class="inline-app-detail">${h(q.detail)}</p>`:''}
   ${q.command?`<pre class="inline-app-cmd">${h(q.command)}</pre>`:''}
   ${consent?`<div class="inline-app-materials">
     <small class="muted">接收方：${h(q.service||'')} · ${h(q.model||'')}</small>
     <textarea id="inline-answer" rows="2">${h(q.text||'')}</textarea>
     ${q.available?.length?`<div class="inline-mat-list">${q.available.map(a=>`<label><input type="checkbox" name="inline-materials" value="${h(a.id)}" ${pre.has(a.id)?'checked':''}> <span class="clip">${h(a.name)}</span></label>`).join('')}</div>`:''}
     <label class="sync"><input type="checkbox" id="inline-answer-ctx" ${q.includeContext?'checked':''}> 附带该 API 成员最近公开历史</label>
   </div>`:''}
   ${isQuestion?`<div class="inline-app-q">
     ${hasOpts?`<div class="inline-opts">${q.options.map(o=>{const lbl=o.label||o;return `<button type="button" class="inline-opt" ${act('inline-opt',lbl)}>${h(lbl)}</button>`;}).join('')}</div>`:''}
     <input id="inline-answer" autocomplete="off" placeholder="输入答复或点击上方快捷选项…">
   </div>`:''}
   <div class="inline-app-foot">
     ${B('inline-answer','','拒绝',`${key}|no|0`,'outline compact',consent?'不发送':q.type==='clarify'?'暂不补问':q.type==='dispatch'?'取消分工':'拒绝')}
     ${q.type==='permission'&&q.canRemember?B('inline-answer','CheckCheck','允许且本会话同类自动放行',`${key}|yes|1`,'outline compact','本会话允许此类',13):''}
     ${B('inline-answer','Check','确认',`${key}|yes|0`,'primary compact',consent?'确认发送':q.type==='dispatch'?'开始分工':q.type==='clarify'?'同意补问':isQuestion?'确认回复':'允许本次',13)}
   </div>
 </div>`;
}

/**
 * 窗口右下角浮动审批通知（仅当其他非当前会话存在待审批项时弹出，支持就地一键确认）。
 */
export function floatingApprovalDock(s) {
 const others=(s.pending||[]).filter(p=>p.status==='attention'&&p.thread_id!==s.id&&p.request?.id&&!s.dismissedDock?.has(p.request.id));
 if(!others.length) return '';
 const p=others[0];
 const q=p.request;
 const key=`${p.thread_id}|${p.task_id}|${q.id}`;
 const simplePerm=q.type==='permission'||q.type==='dispatch'||q.type==='clarify';
 return `<div class="approval-dock" role="alertdialog" aria-label="待确认操作">
   <div class="dock-head">
     ${avatar(p,18,s)}
     <div class="grow clip"><strong>${h(p.member_name)} 请求确认</strong><small class="clip">${h(p.thread_title)}${others.length>1?` · 另有 ${others.length-1} 项`:''}</small></div>
     ${B('dock-dismiss','X','暂时收起',q.id,'tiny','',13)}
   </div>
   <div class="dock-body">
     <b>${h(q.title||p.detail||'需要确认操作')}</b>
     ${q.command?`<pre class="dock-cmd">${h(q.command)}</pre>`:q.detail?`<p class="dock-detail">${h(q.detail)}</p>`:''}
   </div>
   <div class="dock-foot">
     ${B('jump-task','ExternalLink','跳转查看',`${p.thread_id}:${p.task_id}`,'compact','查看',12)}
     <span class="grow"></span>
     ${simplePerm?B('dock-answer','','拒绝',`${key}|no|0`,'outline compact','拒绝'):''}
     ${simplePerm&&q.type==='permission'&&q.canRemember?B('dock-answer','CheckCheck','本会话允许此类',`${key}|yes|1`,'outline compact','同类允许',12):''}
     ${simplePerm?B('dock-answer','Check','允许本次',`${key}|yes|0`,'primary compact',q.type==='dispatch'?'开始分工':q.type==='clarify'?'同意':'允许',12):B('jump-task','ArrowRight','前往确认',`${p.thread_id}:${p.task_id}`,'primary compact','前往确认',12)}
   </div>
 </div>`;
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
  ${q.type==='permission'&&q.canRemember?B('answer','CheckCheck','本会话允许此类','yes-remember','outline','本会话允许此类'):''}
  ${B('answer','Check','确认','yes','primary',consent?'确认发送':q.type==='dispatch'?'开始分工':q.type==='clarify'?'同意补问':q.type==='question'||q.type==='decision'?'确认回复':'允许本次')}</div></div>`;
}

export function detail(s,t) {
 const conn=s.conn(s.members.find(p=>p.id===t.member_id));
 const model=t.actualModel||t.model;
 const actual=t.actualModel?modelFull({model,effort:t.actualEffort||t.effort},conn):t.model?modelFull(t,conn)+' · 待确认':'未标注模型';
 const items=t.events.filter(e=>e.kind!=='follow');
 return `<div class="detail-wrap">
 <div class="task-person">${avatar(t,28,s)}<div><b>${h(t.name)}</b><small>${h(actual)}</small></div></div>
 <h3>${h(t.title)}</h3><div class="split status-line"><span class="status-pill ${h(t.status)}">${h(label(t.status))}</span><time ${t.started_at&&!t.ended_at?'data-timer="'+h(t.started_at)+'"':''}>${elapsed(t.started_at,t.ended_at)}</time></div>
 ${question(t.request,s)}
 ${t.usedContext?.fields?.length?`<details class="ctx-used-card" data-key="used-ctx"><summary>已引用共享状态卡 · ${t.usedContext.fields.map(k=>contextNames[k]||k).join(' / ')}</summary><div class="plain">${h(t.contextSnapshot?.text||'已注入本轮冻结快照')}</div></details>`:''}
 ${t.audit?`<div class="ctx-trace">${I('ShieldCheck',13,'ready')}<span>API 外发审计：${t.audit.mode==='confirmed'?'已逐次确认':'纯手写直连'} · 正文 ${t.audit.body_length} 字符 · ${t.audit.attachments?.length||0} 项附件</span></div>`:''}
 <div class="detail-section"><details open data-key="instruction"><summary>任务内容</summary><div class="plain">${h(t.instruction)}</div>
  ${t.constraints?'<p><b>共同约束</b></p><div class="plain">'+h(t.constraints)+'</div>':''}
  ${!t.handoff&&t.dependencies?.length?'<p class="hint">依赖 '+t.dependencies.map(h).join('、')+'</p>':''}
  ${t.sent?.length?'<p class="hint">收到的材料 · '+t.sent.map(f=>h(f.name)).join('、')+'</p>':''}</details></div>
 ${handoffLinks(t)}
 ${items.length||t.events_has_more?`<div class="detail-section"><h4>执行活动 · ${t.events_total||items.length}</h4>
  ${t.events_has_more?`<div style="margin-bottom:6px">${B('detail-more','History','加载更早的活动记录',String(t.events_next_before||''),'compact outline',`加载更早记录（剩余 ${t.events_next_before} 条）`,13)}</div>`:''}
  <div class="timeline">${items.map(e=>{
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
