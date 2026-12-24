import {routeWarning,strategy} from './controls.js';
import {routingTarget} from '../policy.mjs';
import {$,$$,act,I,B,h,logo,greetingLockup,isUnassigned,workspaceLabel,base,avatar,elapsed,modelFull} from './kit.js';
import {nav,header,toolbar,progress,message} from './chat.js';
import {mountPanels} from './inspect.js';
import {mountDialogs} from './dialogs.js';
import {mountActions} from './actions.js';
import {mountOutline} from './outline.js';
import {mountSelection} from './selection.js';
import {mountTooltips} from './tooltip.js';
import {followItem,inlineApprovalCard,floatingApprovalDock} from './panels.js';

const pref='collab2.';
const stripMdPreview=t=>String(t||'')
  .replace(/\[([^\]]+)\]\([^)]+\)/g,'$1')
  .replace(/`([^`]+)`/g,'$1')
  .replace(/\*\*([^*]+)\*\*/g,'$1')
  .replace(/__([^_]+)__/g,'$1')
  .replace(/~~([^~]+)~~/g,'$1')
  .replace(/(^|\s)#{1,6}\s+/g,'$1')
  .replace(/\s+/g,' ')
  .trim();
function saved(key,fallback) {
 try{return JSON.parse(localStorage.getItem(pref+key))??fallback;}catch{return fallback;}
}
function save(key,value) {
 try{if(value==null)localStorage.removeItem(pref+key);else localStorage.setItem(pref+key,JSON.stringify(value));}catch{}
}
export async function mount(bridge) {
 const dark=matchMedia('(prefers-color-scheme: dark)');
 const s={...bridge,saved,save,online:true,room:null,threads:[],connections:[],usage:[],pending:[],workspaces:[],projects:[],watches:[],attention:new Set(),closed:new Set(),
   navOpen:!bridge.plugin&&innerWidth>=980&&saved('nav',true),panel:'',lastPanel:'activity',taskId:'',runFilter:'',personFilter:'',statusFilter:'',extra:[],taskFiles:[],annDraft:null,projectRules:null,reviewTarget:'',activeWorktree:'',activeRoot:'',diffFilesCollapsed:false,ctxEditKey:'',
   viewer:null,viewerTabs:[],viewerTabId:'',sideChat:null,sideAsking:false,allowedExternalFiles:new Set(),allowedExternalDirs:new Set(),inlineApprovalIdx:0,dismissedDock:new Set(),
   memo:false,files:[],quotes:[],editingMsgId:'',modal:'',menu:'',pinnedScroll:true,lastId:'',config:{},requesting:false,
   get id(){return this.room?.thread.thread_id||'';},get thread(){return this.room?.thread;},
   get small(){return this.plugin||innerWidth<820;},get members(){return this.thread?.participants||[];},
   get messages(){return this.room?.messages||[];},get runs(){return this.room?.runs||[];},
   get busy(){return !!this.room?.busy;},get lead(){return this.members.find(p=>p.id===this.thread.lead_id);},
   conn(p){return this.connections.find(c=>c.id===p?.connection_id);},tasks(){return this.runs.flatMap(r=>r.tasks);},
   a:{},notice(text){const el=$('#toast');el.textContent=text;el.classList.add('show');clearTimeout(s.toastTimer);s.toastTimer=setTimeout(()=>el.classList.remove('show'),3800);},
   fail(e){s.notice(e?.message||String(e));},
   applyTheme(){
    const set=s.config.theme==='system'?(s.theme||(dark.matches?'dark':'light')):s.config.theme||'light';
    document.documentElement.dataset.theme=set;
    document.documentElement.classList.toggle('reduce',!!s.config.reduce_motion);
    try{window.chrome?.webview?.postMessage({action:'theme',dark:set==='dark'});}catch{}
   }
 };
 $('#app').innerHTML=`<div id="workspace" class="${bridge.plugin?'embed':''}">
   <aside id="nav"></aside><div class="grip" data-grip="left"></div>
   <main id="center"><header id="header"></header><div id="feed" class="scroll"><div id="history"></div></div>
   <div id="bottom"><button id="to-bottom" ${act('end')} data-tip="回到底部">${I('ArrowDown',15)}</button><div class="greeting"><div class="brand-stage">${logo(116)}</div>${greetingLockup}</div>
    <div id="inline-approval"></div><div id="pending"></div><div id="composer-meta"><button type="button" ${act('workspace-menu')} class="workspace-pill workspace-name"></button></div><div id="composer-wrap">
     <div id="quote-chips"></div><div id="attachments"></div><textarea id="composer" rows="2" placeholder="描述任务，输入 @ 提及成员…" aria-label="群聊消息"></textarea>
     <div id="toolbar"></div>
    </div><div id="caption"></div></div></main>
   <div class="grip" data-grip="right"></div>
   <aside id="inspect"><div id="panel-title"></div><div id="panel-body" class="scroll"></div><div id="panel-footer"></div></aside>
   <div class="nav-shade" ${act('nav')}></div></div>
   <div id="approval-dock"></div>
   <div id="modal-layer"></div><div id="extra-layer"></div><div id="menu-layer"></div><div id="toast" role="status"></div>
   <input id="picker" hidden type="file" multiple>`;
 const editor=$('#composer'),feed=$('#feed'),shell=$('#workspace');
 const replace=(q,html)=>{const node=$(q);if(node._html!==html) {node.innerHTML=html;node._html=html;}};
 const draftKey=()=> 'draft.'+(s.id||'new');
 const saves=new Map(),positions=new Map();
 let draftVersion=0,navigation=0;
 s.clearSentDraft=({id,text,memo,attachments})=>{
   if(!s.config.save_drafts)return;
   const key='draft.'+id,prior=saved(key,null);
   if(prior?.text?.trim()===text&&!!prior.memo===!!memo&&JSON.stringify((prior.files||[]).map(f=>f.id))===JSON.stringify(attachments))save(key,null);
   if(!s.plugin)return;
   const pending=saves.get(id);
   if(pending&&pending.data.text.trim()===text&&!!pending.data.memo===!!memo&&JSON.stringify(pending.data.attachments)===JSON.stringify(attachments)){
     clearTimeout(pending.timer);saves.delete(id);
   }
   s.api('draft.save',{id,clearIf:{text,memo:!!memo,attachments},text:'',attachments:[]}).catch(s.fail);
 };
 s.draft=()=>{
  if(!s.config.save_drafts)return;
  draftVersion++;
  save(draftKey(),{text:editor.value,files:s.files,quotes:s.quotes,memo:s.memo});
  if(!s.plugin||!s.id)return;
  const data={id:s.id,text:editor.value,attachments:s.files.map(f=>f.id),memo:s.memo};
  clearTimeout(saves.get(s.id)?.timer);
  saves.set(s.id,{data,timer:setTimeout(()=>{saves.delete(data.id);s.api('draft.save',data).catch(s.fail);},data.text?180:0)});
 };
 s.restore=()=>{
  const draft=s.config.save_drafts?saved(draftKey(),{}):{};
  s.files=draft.files||[];s.quotes=Array.isArray(draft.quotes)?draft.quotes:[];s.memo=!!draft.memo;editor.value=draft.text||'';
  s.compose();
  if(s.plugin&&s.id&&s.config.save_drafts) {
    const id=s.id,version=++draftVersion;
    s.api('draft.get',{id}).then(data=>{
      if(s.id!==id||draftVersion!==version||data.text===undefined)return;
      editor.value=data.text;s.files=data.files||[];s.memo=!!data.memo;s.compose();
    }).catch(s.fail);
  }
 };
 s.end=()=>{s.pinnedScroll=true;s.changingScroll=false;requestAnimationFrame(()=>{if(s.pinnedScroll){feed.scrollTop=feed.scrollHeight;$('#to-bottom').classList.remove('show');}});};
 feed.addEventListener('scroll',()=>{s.pinnedScroll=feed.scrollHeight-feed.clientHeight-feed.scrollTop<65;$('#to-bottom').classList.toggle('show',!s.pinnedScroll);});
 s.autoSize=el=>{if(!el)return;el.style.height='auto';el.style.height=Math.min(184,Math.max(42,el.scrollHeight))+'px';};
 s.layout=()=>{
  const narrow=s.small;
  shell.classList.toggle('compact-mode',narrow);
  shell.classList.toggle('has-nav',s.navOpen);
  shell.classList.toggle('has-panel',!!s.panel);
  shell.classList.toggle('blank',!s.messages.length&&!s.runs.some(r=>r.status!=='withdrawn'));
  shell.style.setProperty('--nav',Math.min(Math.max(204,saved('left',226)),Math.max(204,innerWidth*.26))+'px');
  const maxRight=Math.max(300,innerWidth-(s.navOpen&&!narrow?Math.max(226,innerWidth*.2)+400:360));
  const preferredRight=s.wbWide&&(s.panel==='files'||s.panel==='viewer'||s.panel==='diff')?Math.min(700,maxRight):saved('right',364);
  const rightW=Math.min(Math.max(310,preferredRight),maxRight);
  shell.style.setProperty('--right',rightW+'px');
  const dock=$('#approval-dock');
  if(dock) dock.style.right=(s.panel&&!narrow?rightW+18:18)+'px';
  replace('#header',header(s));
 };
 s.drawNav=()=>{
   const top=$('.nav-list')?.scrollTop||0;
   replace('#nav',nav(s));$('.nav-list').scrollTop=top;
 };
 s.drawApprovals=()=>{
   const inlineEl=$('#inline-approval');
   if(inlineEl&&!$('#inline-answer',inlineEl)?.matches(':focus')) {
     replace('#inline-approval',inlineApprovalCard(s));
   }
   replace('#approval-dock',floatingApprovalDock(s));
 };
 s.compose=()=>{
   const who=s.lead;
   const tag=s.members.find(p=>p.id===routingTarget(s.members,editor.value)?.target);
   const pending=s.thread?.pending_lead_id;
   replace('#toolbar',toolbar(s));
   const btn=$('[data-a="send"]');
   btn.disabled=!editor.value.trim()||s.requesting||!!s.thread?.archived;
   editor.placeholder=s.memo?'记录备忘，仅在会话中保存…':s.busy?'补充要求，或 @ 提及成员…':
    strategy(s)==='solo'?'交给主 Agent，或 @ 指定成员…':strategy(s)==='confirm'?'描述目标，派单前先看分工…':'直接描述目标，或 @ 指定成员…';
   replace('#quote-chips',(s.quotes||[]).map(q=>{
     const snippet=stripMdPreview(q.excerpt||'');
     const short=snippet.length>32?snippet.slice(0,32)+'…':snippet;
     return `<div class="quote-chip" title="${h(snippet+(q.comment?'\n批注：'+q.comment:''))}"><button type="button" class="quote-chip-main" ${act('edit-quote',q.id)}>${I('MessageSquare',13,'thin')}<span class="clip">${h(short)}</span>${q.comment?'<small class="quote-note-dot" title="已添加批注">评</small>':''}</button>${B('del-quote','X','移除引用',q.id,'tiny','',12)}</div>`;
   }).join(''));
   replace('#attachments',(s.memo?B('memo','StickyNote','退出备忘模式','','chip','备忘 ×'):'')+
    s.files.map(a=>`<div class="chip">${B('preview','FileText',a.name,a.id,'',a.name)}${B('detach','X','移除附件',a.id,'tiny')}</div>`).join(''));
   replace('#pending',(s.room?.followups||[]).filter(f=>!f.task_id&&['sending','failed','queued','paused'].includes(f.status)).map(followItem).join(''));
   s.drawApprovals();
   const unassigned=isUnassigned(s,s.thread);
   const wsBtn=$('.workspace-name');
   if(wsBtn){wsBtn.removeAttribute('title');wsBtn.dataset.tip=unassigned?'无项目归属 · 默认工作区：'+(s.thread?.workspace||s.config.app_workspace||s.config.default_workspace):(s.thread?.workspace||s.config.default_workspace||'');}
   replace('.workspace-name',I(unassigned?'Inbox':'Folder',15)+'<span class="clip">'+h(workspaceLabel(s,s.thread))+'</span>'+I('ChevronDown',13));
   replace('#caption',!s.online?'正在重新连接…':s.memo?'备忘仅保存在当前会话':routeWarning(s,tag)?routeWarning(s,tag):tag?.kind==='api'?'将发给 '+h(tag.name)+' · 仅发送本条正文与所选附件':
    pending?'下一轮主 Agent · '+h(s.members.find(p=>p.id===pending)?.name):s.busy?'可继续发送补充要求，送达状态见活动':who?`<button ${act('members')}>由 ${h(who.name)} 主持${I('ChevronDown',11)}</button>`:'选择工作项目后即可开始');
   s.autoSize(editor);
 };
 s.drawChat=({reset=false}={})=>{
   const hst=$('#history'),pinned=s.pinnedScroll,oldTop=feed.scrollTop;
   const list=s.messages,anchor=!reset&&s.readAnchor();
   const runs=new Map(s.runs.map(r=>[r.id,r]));
   const planned=new Set(list.filter(m=>m.kind==='plan').map(m=>m.run_id));
   if(reset){hst.replaceChildren();s.rendered=new Map();}
   if(!s.rendered)s.rendered=new Map();
   const order=[];
   if(s.thread?.forked_from?.thread_id) {
     const src=s.thread.forked_from;
     const exists=s.threads.some(x=>x.thread_id===src.thread_id);
     order.push(['fork-origin',()=>`<div class="fork-banner">${I('ForkBranch',13,'thin')}<span>已从${exists?`<button type="button" ${act('room',src.thread_id)}>「${h(src.title||'原会话')}」</button>`:`「${h(src.title||'原会话')}」`}分支</span></div>`]);
   }
   if(list.length>=300 && !s.expanded)order.push(['more',()=>B('older','History','加载更早的消息','','compact','加载更早的消息')]);
   const activeRun=s.runs.find(r=>['running','attention'].includes(r.status))||null;
   const seen=new Set();
   for(const [idx,m] of list.entries()) {
     const run=runs.get(m.run_id);
     const mine=m.sender==='user';
     const sig=mine
       ? `mine:${m.id}:${activeRun?.id===m.run_id&&m.kind!=='supplement'&&m.kind!=='memo'?activeRun.status:''}:${s.editingMsgId===m.id?'edit':''}:${m.edited_at||''}:${m.summary||''}`
       : undefined;
     order.push([m.id,()=>message(s,m,list[idx-1],activeRun),sig,'msg-slot']);
     if(run && run.status!=='withdrawn' && !seen.has(run.id)&&!run.from_task&&!(run.status==='completed'&&run.tasks.length<=1)) {
       if(!planned.has(run.id)||m.kind==='plan') {order.push([run.id,()=>progress(run),run,'progress-slot']);seen.add(run.id);}
     }
   }
   for(const r of s.runs.slice().reverse()) if(!seen.has(r.id)&&r.from_task&&['running','attention'].includes(r.status))order.push([r.id,()=>progress(r),r,'progress-slot']);
   const keys=new Set(order.map(v=>v[0]));
   for(const [key,el] of s.rendered)if(!keys.has(key)){el.remove();s.rendered.delete(key);}
   let prev=null;
   for(const [key,render,dynamic,slot='msg-slot'] of order){
     let el=s.rendered.get(key);
     if(!el){el=document.createElement('div');el.dataset.key=key;el.className=slot;s.rendered.set(key,el);el.innerHTML=render();}
     else if(dynamic!==undefined&&dynamic!==el._run){const html=render();if(html!==el._content)el.innerHTML=html;el._content=html;}
     if(dynamic!==undefined)el._run=dynamic;
     if(el.previousElementSibling!==prev||!el.isConnected)hst.insertBefore(el,prev?prev.nextElementSibling:hst.firstChild);
     prev=el;
   }
   shell.classList.toggle('blank',!list.length&&!s.runs.some(r=>r.status!=='withdrawn'));
   const position=reset?positions.get(s.id):anchor;
   if(s.changingScroll&&!reset)return s.redrawOutline();
   if(position){s.pinnedScroll=false;s.restoreAnchor(position);}
   else if(reset||pinned)s.end();else feed.scrollTop=oldTop;
   s.redrawOutline();
 };
 s.showRoom=room=>{
   navigation++;
   s.extra=[];
   s.clearSelectionUi?.();
   if(s.id){const a=s.readAnchor();if(a)positions.set(s.id,a);else positions.delete(s.id);}
   s.room=room;s.editingMsgId='';s.runFilter='';s.personFilter='';s.statusFilter='';s.taskId='';s.expanded=false;s.detail=null;s.diff=null;s.taskFiles=[];s.workbench=null;s.wbAnnDraft={};s.wbWide=false;s.wbSheetIdx=0;s.annDraft=null;s.projectRules=null;s.activeWorktree='';s.activeRoot='';s.reviewTarget='';s.diffFilesCollapsed=false;s.ctxEditKey='';s.viewer=null;s.viewerTabs=[];s.viewerTabId='';s.sideChat=null;s.sideAsking=false;s.inlineApprovalIdx=0;
   if(s.panel==='viewer') s.panel=s.lastPanel||'';
   if(s.small) {s.panel='';s.navOpen=false;}
   if(room?.busy&&s.config.show_activity&&innerWidth>=1080&&!s.plugin&&!saved('hidePanel',false))s.panel='activity';
   if(s.id) save('room',s.id);
   s.layout();s.drawNav();s.restore();s.drawChat({reset:true});s.drawPanel();
   if(s.id&&s.panel==='files')s.loadWorkbench().catch(s.fail);
   if(s.id&&s.panel==='diff')s.loadDiff().catch(s.fail);
   if(s.id&&s.panel==='side')s.loadSideChat().catch(()=>{});
 };
 s.refreshThreads=thread=>{
   const idx=s.threads.findIndex(t=>t.thread_id===thread.thread_id);
   if(idx<0)s.threads.unshift(thread);else s.threads[idx]=thread;
   s.threads.sort((a,b)=>String(b.updated_at).localeCompare(String(a.updated_at)));
   if(thread.thread_id===s.id)s.room.thread=thread;
   s.drawNav();s.layout();s.compose();s.redrawOutline();
 };
 s.open=async id=>{
   const turn=++navigation;
   s.draft();s.closeAll();
   const next=await s.api('room',{id});
   if(turn!==navigation)return false;
   s.showRoom(next);editor.focus();return true;
 };
 s.create=async (workspace,opts={})=>{
   const turn=++navigation;
   const payload=opts.unassigned?{unassigned:true}:{
     workspace:workspace||opts.workspaces?.[0]||s.config.default_workspace,
     ...(Array.isArray(opts.workspaces)&&opts.workspaces.length?{workspaces:opts.workspaces}:{}),
     ...(opts.project_id?{project_id:opts.project_id}:{}),
     ...(opts.project_name?{project_name:opts.project_name}:{}),
     ...(Array.isArray(opts.project_files)&&opts.project_files.length?{project_files:opts.project_files}:{}),
   };
   const t=await s.api('create',payload);
   s.refreshThreads(t);if(turn!==navigation)return false;
   return s.open(t.thread_id);
 };
 s.ensure=async()=>{
   if(s.id)return;
   const value=editor.value,files=s.files,memo=s.memo;
   if(!await s.create())throw Error('会话已切换，未发送');
   editor.value=value;s.files=files;s.memo=memo;s.compose();
 };
 s.reload=async (id=s.id)=>{
   const turn=navigation;
   const data=await s.api('bootstrap',{id});
   if(turn!==navigation)return data.cursor;
   s.threads=data.threads;s.connections=data.connections;s.config=data.config;s.workspaces=data.workspaces;s.projects=data.projects||[];s.watches=data.watches;
   if(Array.isArray(data.pending))s.pending=data.pending;
   if(data.usage?.length)s.usage=data.usage;
   if(data.usageDetail)s.usageDetail=data.usageDetail;
   if(data.ledger)s.ledger=data.ledger;
   if(data.localTools)s.localTools=data.localTools;
   if(Array.isArray(data.playbooks))s.playbooks=data.playbooks;
   s.applyTheme();
   if(!s.id||data.room?.thread.thread_id!==s.id) s.showRoom(data.room);
   else {
     s.room=data.room;s.layout();s.drawNav();s.drawChat();s.compose();s.drawPanel();
   }
   return data.cursor;
 };
 s.navigate=async data=>{
   if(data.theme){s.theme=data.theme;s.applyTheme();}
   if(data.session&&data.session!==s.id)await s.open(data.session).catch(s.fail);
   if(data.settings)s.prefs(data.settings);
 };
 mountPanels(s);mountDialogs(s);mountActions(s);mountOutline(s);mountSelection(s);mountTooltips(s);
 function update({type,id,data:d}) {
   if(type==='reset'){s.reload().catch(s.fail);return;}
   if(type==='connections') {s.connections=d.connections;s.compose();if(s.modal==='prefs'&&s.prefKey==='connections')s.prefs(s.prefKey);return;}
   if(type==='config'){s.config=d.config;s.applyTheme();s.compose();return;}
   if(type==='watches'){s.watches=d.watches;if(s.panel==='activity')s.drawPanel();return;}
   if(type==='projects'){s.projects=d.projects||[];s.drawNav();return;}
   if(type==='tools'){s.localTools=d.localTools;if(s.modal==='prefs'&&s.prefKey==='tools')s.prefs('tools');return;}
   if(type==='playbooks'){s.playbooks=d.playbooks||[];if(s.modal==='prefs'&&s.prefKey==='playbooks')s.prefs('playbooks');return;}
   if(type==='thread'){s.refreshThreads(d.thread);return;}
   if(type==='external'){
     if(id!==s.id&&!s.threads.some(t=>t.thread_id===id))s.reload().catch(s.fail);
     else if(id===s.id&&!s.busy)s.api('room',{id}).then(r=>{
       if(s.id!==id||s.busy)return;
       if(d?.edited||d?.recalled||r.messages.length!==s.messages.length||r.messages.at(-1)?.id!==s.messages.at(-1)?.id){s.room=r;s.drawChat();s.compose();}
       s.refreshThreads(r.thread);
     }).catch(()=>{});
     return;
   }
   if(type==='run'){
    if(d.run.status==='attention')s.attention.add(id);else s.attention.delete(id);
    s.api('pending.list').then(list=>{s.pending=list;s.drawNav();s.drawApprovals();}).catch(()=>{});
    if(id!==s.id){s.drawNav();s.drawApprovals();return;}
   }
   if(id!==s.id||!s.room)return;
   if(type==='review'){
     s.room.annotations=d.annotations||[];
     if(s.panel==='diff'||s.panel==='files')s.drawPanel();
     return;
   }
   if(type==='artifacts'){
     if(s.workbench) {
       s.workbench.registered=d.artifacts||[];
       s.workbench.workspace=(s.workbench.workspace||[]).filter(f=>!s.workbench.registered.some(a=>a.relative===f.relative&&a.root===f.root));
     }
     if(s.panel==='files') s.drawPanel();
     return;
   }
   if(type==='manifest'){
     if(s.workbench?.saving)return;
     if(s.workbench)s.workbench.manifest=d.manifest||{items:[],note:''};
     if(s.panel==='files') s.drawPanel();
     return;
   }
   if(type==='message'){
     if(!s.messages.some(m=>m.id===d.message.id))s.messages.push(d.message);
     s.drawChat();s.compose();
   }
   if(type==='run'){
     const i=s.runs.findIndex(r=>r.id===d.run.id);
     if(i<0) s.runs.unshift(d.run);else s.runs[i]=d.run;
     s.room.busy=s.runs.some(r=>['running','attention'].includes(r.status));
     const expand=()=>{if(id===s.id&&s.busy&&s.config.show_activity&&!s.plugin&&innerWidth>=1080&&!saved('hidePanel',false)&&!s.panel)s.showPanel('activity');};
     if(d.run.status==='attention'||d.run.tasks.length>1)expand();
     else if(i<0)setTimeout(()=>{if(s.runs.some(r=>r.id===d.run.id&&r.status==='running'))expand();},1300);
     s.drawChat();s.layout();s.drawNav();s.compose();
     if(['activity','files'].includes(s.panel)) s.drawPanel();
   }
   if(type==='follow'){
     const f=s.room.followups,i=f.findIndex(v=>v.id===d.item.id);
     if(i<0)f.push(d.item);else f[i]=d.item;
     s.compose();if(s.taskId)s.drawPanel();
   }
   if(type==='context'&&s.room&&id===s.id)s.mergeContext(d.context);
 }
 dark.addEventListener('change',s.applyTheme);
 let resize,lastFocusRefresh=0;
 window.addEventListener('focus',()=>{
   const now=Date.now();
   if(!s.id||!s.panel||now-lastFocusRefresh<2500)return;
   lastFocusRefresh=now;
   if(s.panel==='diff'&&!s.diffPending)s.loadDiff(s.diff?.selected_file||'').catch(()=>{});
   if(s.panel==='files'&&!s.workbench?.preview&&!s.workbench?.loading)s.loadWorkbench().catch(()=>{});
   if(s.panel==='context'&&!s.ctxEditKey)s.loadRules().catch(()=>{});
 });
 window.addEventListener('resize',()=>{clearTimeout(resize);resize=setTimeout(()=>{
    if(s.small)s.navOpen=false;
    if(innerWidth<1040&&s.panel&&!s.plugin)s.navOpen=false;
    s.layout();s.autoSize(editor);s.closeMenu();
 },100);});
 setInterval(()=>$$('[data-timer]').forEach(el=>el.textContent=elapsed(el.dataset.timer)),1000);
 try {
   const cursor=await s.reload(bridge.session||saved('room',''));
   if(bridge.settings)s.prefs(bridge.settings);
   bridge.watch(cursor,e=>{try{update(e);}catch(err){console.error(err);}},online=>{if(online!==s.online){s.online=online;s.drawNav();s.compose();}});
   if(!s.plugin&&!s.modal)editor.focus();
 }catch(e) {
   s.notice(e.message);$('#history').innerHTML=`<div class="empty-mini">${I('Unplug',26)}<b>未连接到协作室</b>${B('reconnect','RefreshCw','重试','','outline','重试')}</div>`;
 }
 return s;
}
