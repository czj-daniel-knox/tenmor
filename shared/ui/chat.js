import {modeControl,strategyButton} from './controls.js';
import {$,$$,act,B,I,row,h,base,when,shortAge,shortTime,logo,navWordmark,isUnassigned,workspaceLabel,workspaceDirs,avatar,prose,label,modelName,modelFull,ring,elapsed,effortLabel,isTopEffort,effectiveEffort} from './kit.js';

export function nav(s) {
 const threads=s.threads.filter(t=>!t.archived);
 const pendingCount=Math.max((s.pending||[]).length,threads.filter(t=>s.attention.has(t.thread_id)||['attention','quota','failed','paused','partial'].includes(t.status)).length);
 const running=threads.filter(t=>t.status==='running');
 const pinned=threads.filter(t=>t.pinned);
 const item=t=>{
   const isAttn=s.attention.has(t.thread_id),isRun=t.status==='running';
   const age=shortAge(t.updated_at||t.created_at);
   return `<div class="nav-row ${t.thread_id===s.id?'chosen':''}"><button ${act('room',t.thread_id)} class="conversation" data-thread-tip="${h(t.thread_id)}">
   ${isAttn?'<i class="nav-dot attn" aria-hidden="true"></i>':isRun?I('LoaderCircle',13,'spin'):''}<span class="clip">${h(t.title)}</span>
  </button>${age?`<time class="nav-age">${h(age)}</time>`:''}${B('thread-menu','Ellipsis','会话操作',t.thread_id,'tiny')}</div>`;
 };
 const unassigned=[];
 const projects=new Map();
 // 先挂载已保存的项目（即使尚未创建会话也能在左侧栏直接管理与开会话）
 for(const p of s.projects||[]) {
   if(!p?.id||!p.folders?.length) continue;
   const gKey='proj:'+p.id;
   projects.set(gKey,{key:gKey,name:p.name||base(p.folders[0]),dirs:p.folders,projectId:p.id,sample:null,list:[]});
 }
 for(const t of threads) if(!t.pinned) {
   if(isUnassigned(s,t)) {unassigned.push(t);continue;}
   const dirs=workspaceDirs(s,t);
   const gKey=t.project_id?'proj:'+t.project_id:(dirs.length>1?'multi:'+dirs.map(d=>d.toLowerCase()).join('|'):(t.workspace||s.config.default_workspace));
   if(!projects.has(gKey))projects.set(gKey,{key:gKey,name:workspaceLabel(s,t),dirs,projectId:t.project_id||'',sample:t,list:[]});
   const entry=projects.get(gKey);
   if(!entry.sample)entry.sample=t;
   entry.list.push(t);
 }
 const group=(key,name,list,icon,allow=false,addAction='create',addTitle='在此项目中新建会话',addVal=key,tip=key,badge='',menuVal='')=>{
   const closed=s.closed.has(key);
   return `<section><div class="group-head"><button ${act('group',key)} data-tip="${h(tip)}" aria-expanded="${!closed}">${I(closed?'ChevronRight':'ChevronDown',12)}${I(icon,14)}<span class="clip">${h(name)}</span>${badge?`<small class="proj-badge">${h(badge)}</small>`:''}</button>${menuVal?B('project-menu','Ellipsis','管理项目',menuVal,'tiny','',13):''}${allow?B(addAction,'Plus',addTitle,addVal,'tiny'):''}</div>
   ${closed?'':list.map(item).join('')}</section>`;
 };
 const count=n=>n?'<small class="number">'+n+'</small>':'';
 // 底部紧凑多引擎额度微环条（参考 Orca 左下角）
 const byProv=new Map();
 for(const u of s.usage||[]) {
   const k=u.provider||'codex';
   const left=Math.max(0,Math.min(100,Math.round(100-(Number(u.used)||0))));
   if(!byProv.has(k)||left<byProv.get(k).left) byProv.set(k,{provider:k,left,name:k==='antigravity'?'Antigravity':'Codex'});
 }
 const quotaChips=[...byProv.values()].map(q=>{
   const cls=q.left<=10?'danger':q.left<=25?'low':'';
   return `<span class="nav-q-chip ${cls}">${avatar(q.provider,13,s)}${ring(q.left,13)}<span>${q.left}%</span></span>`;
 }).join('');
 const quotaTip=[...byProv.values()].map(q=>`${q.name} 剩余 ${q.left}%`).join(' · ');
 return `<header class="brand-head">${logo(30)}<div class="brand-copy">${navWordmark}<span class="brand-sub">Agent 协作室</span></div>${B('nav','PanelLeft','收起导航')}</header>
  <div class="quick">
   ${row('new','SquarePen','新建会话','', '<kbd>Ctrl N</kbd>','new')}
   <div class="quick-strip">
    <button type="button" class="quick-pill" ${act('search')} data-tip="搜索会话与命令" data-tip-kbd="Ctrl K">${I('Search',13)}<span>搜索</span></button>
    <button type="button" class="quick-pill ${pendingCount?'has-warn':''}" ${act('pending-center')} data-tip="待我处理的审批与异常">${I('Inbox',13)}<span>待处理</span>${count(pendingCount)}</button>
    <button type="button" class="quick-pill ${running.length?'has-count':''}" ${act('search','running')} data-tip="正在运行的协作会话">${I('Activity',13)}<span>进行中</span>${count(running.length)}</button>
   </div>
  </div>
  <div class="scroll nav-list">
   ${pinned.length?group('置顶','置顶',pinned,'Pin'):''}
   ${unassigned.length?group('无项目归属','无项目归属',unassigned,'Inbox',true,'create-unassigned','新建无项目归属会话',''):''}
   <div class="group-label">项目<span class="grow"></span>${B('project-new','FolderPlus','创建项目','','tiny')}</div>
   ${[...projects.values()].map(g=>group(
     g.key,g.name,g.list,g.dirs.length>1?'Layers':'Folder',true,
     g.projectId?'create-project':(g.dirs.length>1?'create-from-thread':'create'),
     '在此项目中新建会话',
     g.projectId||(g.dirs.length>1?g.sample?.thread_id:g.dirs[0]),
     g.dirs.join('\n'),
     g.dirs.length>1?`${g.dirs.length} 目录`:'',
     g.projectId?('p:'+g.projectId):(g.dirs[0]?('d:'+g.dirs[0]):'')
   )).join('')}
   ${!projects.size&&!unassigned.length?'<div class="hint nav-tip">新会话会按项目显示在这里</div>':''}
  </div>
  <div class="nav-bottom">
   ${quotaChips?`<button type="button" class="nav-quota-bar" ${act('usage')} data-tip="多引擎实时剩余额度" data-tip-sub="${h(quotaTip)}"><span class="nav-quota-label">余量</span><span class="nav-quota-chips">${quotaChips}</span></button>`:''}
   ${row('settings','Settings','设置','',`<span class="muted status"><i class="led ${s.online?'':'off'}"></i>${s.online?'已连接':'重连中'}</span>`)}
  </div>`;
}
export function header(s) {
 const t=s.thread, count=s.tasks().filter(t=>t.status==='attention').length;
 const dirs=workspaceDirs(s,t);
 const projTitle=isUnassigned(s,t)?'无项目归属 · 默认工作区：'+(t?.workspace||s.config.app_workspace||s.config.default_workspace):(dirs.length>1?`${workspaceLabel(s,t)}（${dirs.length} 个文件夹）\n`+dirs.join('\n'):t?.workspace);
 const people=`<button class="people" ${act('members')} data-tip="管理本次会话成员" aria-label="本次会话成员">${s.members.slice(0,4).map(p=>avatar(p,22,s)).join('')}<span class="avatar more">${s.members.length>4?'+'+(s.members.length-4):I('Plus',13)}</span></button>`;
 const segTabs=s.plugin
   ? B('activity','ListChecks','活动','','head-tab '+(s.panel==='activity'?'selected':''),'',16)+(count?`<span class="badge">${count}</span>`:'')
   : `<div class="head-seg" role="tablist" aria-label="右侧工作台视图">${B('activity','ListChecks','协作活动与交付验收','','head-tab '+(s.panel==='activity'?'selected':''),'活动',15)}${count?`<span class="badge">${count}</span>`:''}${B('files','Layers','产物工作台与多模态审阅','','head-tab '+(s.panel==='files'||s.panel==='viewer'?'selected':''),'产物',15)}${B('diff','FileDiff','工作区变更与行级批注','','head-tab '+(s.panel==='diff'?'selected':''),'变更',15)}</div>`;
 return `<div class="crumbs">${s.plugin?B('nav','Menu','切换会话'):s.navOpen&&!s.small?'':B('nav','PanelLeft','打开导航')}
   <button class="crumb-project" ${act('workspace-menu')} data-tip="${h(projTitle)}">${h(workspaceLabel(s,t))}</button><span class="slash">/</span>
   <button class="thread-title" ${act(s.plugin?'nav':'thread-menu',s.id)} data-tip="会话操作"><span class="clip">${h(t?.title||'新会话')}</span>${I('ChevronDown',13)}</button></div>
  <div class="head-tools">${s.plugin?'':people}${B('outline','History','会话目录与书签','','outline-open','',16)}${segTabs}
  ${s.plugin?B('desktop','ExternalLink','打开独立窗口')+B('more','Ellipsis','更多操作'):
   B('toggle-panel','PanelRight',s.panel?'收起侧栏':'打开侧栏')}</div>`;
}
export function toolbar(s) {
 const p=s.lead, c=s.conn(p);
 const can=s.busy;
 const minLeft=(s.usage||[]).length?Math.min(...s.usage.map(u=>Math.max(0,Math.round(100-u.used)))):null;
 const icon=minLeft!==null?ring(minLeft):'';
 const usageTip=(s.usage||[]).map(u=>`${u.provider==='antigravity'?'Antigravity':'Codex'} 剩余 ${Math.max(0,Math.round(100-u.used))}%`).join(' · ');
 const m=c?.models?.find(x=>x.id===p?.model), effort=effectiveEffort(p,c), ultra=isTopEffort(m,effort);
 return `<div class="compose-left">
   ${B('add','Plus','添加文件、技能或引用','','add', '',16)}
   <button class="model-btn compact" ${act('model',p?.id)} data-tip="选择推理强度与模型" data-tip-kbd="Ctrl+Shift+M">${avatar(c||p||'antigravity',15,s)}<span class="clip">${h(modelName(p,c))}</span>
   ${effort?`<small class="${ultra?'effort-ultra':''}">${h(effortLabel(m,effort))}</small>`:''}${I('ChevronDown',11)}</button>
   ${B('members','Users','选择成员','','compact members-btn','成员',14)}
   ${strategyButton(s)}
   ${B('playbooks','BookOpen','协作剧本模板','','compact','剧本',14)}
   </div>
   <div class="compose-right">
   <button type="button" class="icon-btn meter ${minLeft!==null&&minLeft<=10?'danger':minLeft!==null&&minLeft<=25?'warn':''}" ${act('usage')} data-tip="多 Agent 额度与 API 消耗" ${usageTip?`data-tip-sub="${h(usageTip)}"`:''}>${icon||I('Activity',14)}</button>
   ${modeControl(s)}
   ${can?B('stop','Square','停止本轮','','stop','',12):''}
   ${B('send','ArrowUp',s.memo?'保存备忘':can?'补充要求':'发送','','send','',16)}
  </div>`;
}
export function fileLine(file,show=true) {
  const doc=/\.(docx?|md|pdf|txt|xlsx|pptx|json|yml|yaml|toml|log|csv)$/i.test(file);
  const img=/\.(png|jpe?g|webp|gif|svg)$/i.test(file);
  const isAbs=/^[a-z]:[\\/]/i.test(file);
  return `<div class="file-line" title="${h(file)}"><span class="file-ico">${I(img?'Eye':doc?'FileText':'FileCode',18)}</span><div class="grow clip"><strong>${h(base(file))}</strong>
   <small>${h(img?'图片':doc&&!isAbs?'文档':file)}</small></div>
  ${B('open-ref','Eye','在侧边栏预览',file,'compact','查看',13)}
  ${!img&&!isAbs?B('diff-file','FileDiff','查看变更',file):''}
  ${show?B(isAbs?'locate-any':'locate','FolderOpen','在文件夹中显示',file):''}</div>`;
}
export function progress(run) {
  const work=run.tasks.filter(t=>t.phase==='work');
  const pool=work.length?work:run.tasks;
  const count=pool.filter(t=>t.status==='completed').length;
  const current=run.tasks.find(t=>t.status==='running'||t.status==='attention');
  const waiting=run.status==='attention', active=['running','attention'].includes(run.status),ok=run.status==='completed';
  const duration=elapsed(run.created_at,run.ended_at);
  const summary=waiting?'待我处理'+(current?' · '+current.name:''):active?(current?'正在协作 · '+current.name+' · '+current.title:'正在协作'):ok?(run.evidence?.verified?'交付已核验':'协作完成'):label(run.status);
  const meta=pool.length>1?` · ${count}/${pool.length} 项完成`:ok&&duration?' · '+duration:'';
  const steps=work.length?`<div class="plan-steps">${work.slice(0,5).map(t=>`<button type="button" class="plan-step ${h(t.status)}" ${act('task',t.id)}>${I(t.status==='running'?'LoaderCircle':t.status==='completed'?'Check':t.status==='failed'||t.status==='attention'?'TriangleAlert':'Clock',12,t.status==='running'?'spin':'')}<b class="clip">${h(t.name)}</b><span class="clip">${h(t.title)}</span><small>${h(label(t.status))}</small></button>`).join('')}${work.length>5?`<button type="button" class="plan-step more" ${act('show-run',run.id)}><small>另有 ${work.length-5} 项任务，点击查看全部</small></button>`:''}</div>`:'';
  return `<div class="run-block"><button class="run-link ${!ok&&!active?'warn':''}" ${act('show-run',run.id)}>${waiting?I('CircleHelp',15,'warn'):active?I('LoaderCircle',15,'spin'):I(ok?'CircleCheck':'TriangleAlert',15)}
   <span class="clip">${h(summary+meta)}</span>${I('ChevronRight',13)}</button>${steps}</div>`;
}
export function message(s,m,last,activeRun=null) {
 const mine=m.sender==='user',memo=m.kind==='memo',who=m.display_name||({user:'你',antigravity:'Antigravity',codex:'Codex',system:'协作室'})[m.sender]||m.sender;
 const first=!mine && (last?.sender!==m.sender||last?.participant_id!==m.participant_id||last?.run_id!==m.run_id);
 const kind=mine?'mine':m.sender==='system'?'system-msg':'agent';
 const marked=s.thread?.bookmarks?.includes(m.id);
 const canFork=m.sender!=='system';
 const isRunningMine=mine&&!memo&&m.kind!=='supplement'&&!!activeRun&&['running','attention'].includes(activeRun.status)&&m.run_id===activeRun.id;
 const isEditing=mine&&s.editingMsgId===m.id;
 const actions=mine
   ? B('copy','CopyClean','复制消息',m.id,'msg-act','',14)
     +(isRunningMine
       ? `<button type="button" class="msg-recall-btn" ${act('recall-edit',m.id)} data-tip="停止当前任务并撤回至输入框重新编辑">${I('RotateCcw',13)}<span>撤回重编</span></button>`
       : B('edit-msg','Pencil',memo?'编辑备忘':'编辑并重新发送',m.id,'msg-act','',14))
   : B('copy','CopyClean','复制消息',m.id,'msg-act','',14)
     +(canFork?B('fork','ForkBranch','从此处分支新会话',m.id,'msg-act','',14):'')
     +B('quote','QuoteClean','引用回复',m.id,'msg-act','',14)
     +B('bookmark',marked?'BookmarkSolid':'Bookmark',marked?'取消书签':'添加书签',m.id,'msg-act '+(marked?'accent':''),'',14)
     +(m.task_id?B('task','ListChecks','查看活动详情',m.task_id,'msg-act','',14):'');
 const raw=m.summary||m.title||'';
 const titleLine=!mine&&m.title&&m.summary&&m.title.trim()!==m.summary.trim()&&!m.summary.trim().startsWith('#')?`<div class="msg-title">${h(m.title)}</div>`:'';
 const metaLines=!mine&&(m.verification||m.next_step)?`<div class="msg-meta">${m.verification?`<div><b>核验与变更</b><div class="prose">${prose(m.verification)}</div></div>`:''}${m.next_step?`<div><b>下一步</b><div class="prose">${prose(m.next_step)}</div></div>`:''}</div>`:'';
 const long=!isEditing&&(raw.length>3200 || raw.split('\n').length>68);
 const quotesHtml=Array.isArray(m.quotes)&&m.quotes.length
  ? `<div class="msg-quotes">${m.quotes.map(q=>`<details class="msg-quote-item"><summary>${I('Quote',12)}<span class="clip">${h(q.author?q.author+'：':'')}${h(String(q.excerpt||'').replace(/\s+/g,' ').slice(0,72))}</span>${q.comment?'<em class="quote-has-note">含批注</em>':''}</summary><div class="msg-quote-body"><p>${h(q.excerpt)}</p>${q.comment?`<small>批注：${h(q.comment)}</small>`:''}</div></details>`).join('')}</div>`
  : '';
 const bodyHtml=isEditing
  ? `<div class="msg-edit-box"><textarea id="msg-edit-input" data-msg="${h(m.id)}" rows="3" aria-label="编辑消息内容">${h(raw)}</textarea><div class="msg-edit-foot"><span class="msg-edit-tip">${memo?'原地更新备忘':'保存后将分支重发'}</span><div class="msg-edit-acts"><button type="button" class="msg-edit-cancel" ${act('edit-msg-cancel')}>取消</button><button type="button" class="msg-edit-save" ${act('edit-msg-save',m.id)}>${memo?'保存备忘':'重新发送'}</button></div></div></div>`
  : `${titleLine}<div class="${mine?'bubble':'prose'} ${long?'long':''}">${mine?h(raw):prose(raw)}</div>${long?B('expand','ChevronDown','展开全文',m.id,'text-link','展开全文'):''}`;
 return `<article class="message ${kind} ${memo?'memo':''} ${isRunningMine?'running-mine':''} ${isEditing?'editing-mine':''} ${!mine&&!first?'continued':''}" data-msg="${h(m.id)}">
  ${first?`<header>${m.sender==='system'?logo(18):avatar(m,21,s)}<b>${h(who)}</b>${m.model?`<span class="model-hint clip">${h(m.model)}</span>`:''}</header>`:''}
  ${memo?`<div class="memo-mark">${I('StickyNote',13)} 仅备忘</div>`:''}
  ${quotesHtml}
  ${m.attachments?.length?`<div class="file-chips">${m.attachments.map(a=>typeof a==='object'?B('preview','FileText',a.name,a.id,'chip',a.name):'').join('')}</div>`:''}
  ${bodyHtml}
  ${metaLines}
  ${!mine?(m.files||[]).slice(0,4).map(f=>fileLine(f)).join(''):''}
  ${isEditing?'':`<footer><time>${shortTime(m.timestamp)}</time>${m.edited_at?'<span class="msg-edited-tag">已编辑</span>':''}${actions}</footer>`}</article>`;
}
