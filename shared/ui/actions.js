import {$,$$,act,h,row,I,B,avatar,empty,base,samePath,isUnassigned,when,textInput,label,checked} from './kit.js';
import {mountFiles} from './files.js';

export function mountActions(s) {
 const input=$('#composer');
 mountFiles(s);
 s.copy=async text=>{
   try{await navigator.clipboard.writeText(text);}
   catch {
     const node=document.createElement('textarea');node.value=text;document.body.append(node);node.select();
     const copied=document.execCommand('copy');node.remove();if(!copied)throw Error('无法访问剪贴板');
   }
   s.notice('已复制');
 };
 s.insert=text=>{input.focus();input.setRangeText(text,input.selectionStart,input.selectionEnd,'end');s.compose();s.draft();};
 s.send=async task=>{
   if(s.requesting)return;
   const el=task?$('#task-input'):input,text=el?.value.trim();
   if(!text)return;
   const task_id=task?s.taskId:undefined;
   if(task&&s.detail?.phase==='watch'){
     const watcher=s.watches.find(w=>w.thread_id===s.id&&w.codex_session_id===s.detail.session_id);
     if(!watcher)throw Error('请重新选择跟踪的会话');
     await s.api('watch.send',{id:s.id,watch_id:watcher.watch_id,text});el.value='';s.notice('已加入原会话队列');return;
   }
   const memo=!task&&s.memo;
   if(memo&&s.files.length)throw Error('备忘只保留文字，请移除附件或切回群聊');
   const list=[...(task?s.taskFiles:s.files)],origin=s.id;
   const sync=task&&$('#sync')?.checked;
   s.requesting=true;s.compose();s.closeMenu();
   try {
     await s.ensure();
     const id=s.id;
     if((origin&&origin!==id)||(task&&task_id!==s.taskId))throw Error('发送位置已变化，请核对后重发');
     const payload={id,text,task_id,memo,sync,attachments:list.map(a=>a.id)};
     const key=JSON.stringify(payload);
     if(s.delivery?.key!==key)s.delivery={key,client_id:'msg-'+Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')};
     const reply=await s.api('send',{...payload,client_id:s.delivery.client_id});
     s.delivery=null;
     if(reply.status==='failed')s.notice('投递失败 · '+(reply.error||'请检查活动'));
     else if(['accepted','queued','engine_queue','sending'].includes(reply.status))s.notice(reply.status==='queued'?(reply.forReview?'已排入主 Agent 核验，可编辑或撤回':'已排入下一轮'):label(reply.status));
     if(id!==s.id||task&&task_id!==s.taskId){
       if(!task)s.clearSentDraft(payload);
       else if(s.saved('task.'+task_id,'').trim()===text)s.save('task.'+task_id,null);
       return;
     }
     const current=task?$('#task-input'):input;
     const same=current?.value.trim()===text;
     if(same)current.value='';
     const remaining=files=>files.filter(f=>!payload.attachments.includes(f.id));
     if(task){
       if(same)s.save('task.'+task_id,null);
       s.taskFiles=remaining(s.taskFiles);s.taskChips();s.drawPanel();
     }else{
       s.files=remaining(s.files);
       if(same&&memo===s.memo)s.memo=false;
       s.draft();s.end();
     }
     if(s.plugin){
       const fresh=await s.api('room',{id});
       if(s.id===id){s.room=fresh;s.drawChat();s.drawPanel();}
     }
     el.focus();
   }finally{s.requesting=false;s.compose();}
 };
 s.search=async filter=>{
   const names={attention:'待我处理',running:'进行中',archive:'已归档'};
   if(filter){
     s.listDialog('search',names[filter]||'搜索会话','搜索会话标题或项目',q=>s.threads.filter(t=>!!t.archived===(filter==='archive')&&
      (filter==='attention'?s.attention.has(t.thread_id)||['attention','quota','failed','partial','paused'].includes(t.status):filter==='running'?t.status==='running':true)&&
      (t.title+' '+t.workspace).toLowerCase().includes(q))
      .map(t=>row(t.archived?'restore-room':'room',t.archived?'ArchiveRestore':'MessageSquare',t.title,t.thread_id,'<small>'+h(t.archived?'恢复':when(t.updated_at))+'</small>')).join(''));
     return;
   }
   // Ctrl+K 快速定位面板：跨会话待处理 + 会话 + 当前成员 + 高频操作
   s.api('pending.list').then(list=>{s.pending=list;}).catch(()=>{});
   const quickCmds=[
     {id:'create-unassigned',icon:'Inbox',name:'新建无项目归属会话',keys:'new unassigned 自由 闲聊'},
     {id:'diff',icon:'FileDiff',name:'查看工作区变更与 Diff 批注',keys:'diff git review 变更 批注'},
     {id:'tab-context',icon:'BookOpen',name:'打开共享状态卡与项目规则',keys:'context rules agents 状态卡 规则'},
     {id:'members',icon:'Users',name:'管理本次会话成员与主 Agent',keys:'members lead 成员 主控'},
     {id:'usage',icon:'Activity',name:'查看多引擎剩余额度',keys:'usage quota 额度 用量'},
     {id:'settings',icon:'Settings',name:'打开协作室设置',keys:'settings config 设置'},
   ];
   s.listDialog('search','快速定位与操作','搜索会话、待处理项、成员或操作…',q=>{
     const parts=[];
     const pend=(s.pending||[]).filter(p=>(p.thread_title+' '+p.task_title+' '+p.member_name+' '+p.detail).toLowerCase().includes(q));
     if(pend.length){
       parts.push('<div class="palette-group">待我处理</div>'+pend.slice(0,5).map(p=>`<button type="button" class="pending-card" ${act('jump-task',p.thread_id+':'+p.task_id)}>${avatar(p.member_kind,22)}<div class="grow"><strong>${h(p.thread_title)} · ${h(p.member_name)}</strong><small>${h(p.task_title)}${p.detail?' — '+h(p.detail):''}</small></div><small class="warn">${h(label(p.status))}</small></button>`).join(''));
     }
     const rooms=s.threads.filter(t=>!t.archived&&(t.title+' '+t.workspace).toLowerCase().includes(q)).slice(0,8);
     if(rooms.length){
       parts.push('<div class="palette-group">最近会话</div>'+rooms.map(t=>row('room','MessageSquare',t.title,t.thread_id,'<small>'+h(when(t.updated_at))+'</small>')).join(''));
     }
     const mems=s.members.filter(m=>m.name.toLowerCase().includes(q));
     if(mems.length&&q){
       parts.push('<div class="palette-group">当前会话成员（点击 @ 提及）</div>'+mems.map(m=>`<button type="button" class="row" ${act('mention',m.id)}>${avatar(m.kind,19)}<span class="grow clip">@${h(m.name)}</span><small>${m.kind==='api'?'API 顾问':'本地'}</small></button>`).join(''));
     }
     const cmds=quickCmds.filter(c=>(c.name+' '+c.keys).toLowerCase().includes(q));
     if(cmds.length){
       parts.push('<div class="palette-group">快捷操作</div>'+cmds.map(c=>row(c.id,c.icon,c.name)).join(''));
     }
     return parts.join('');
   });
 };
 s.showPendingCenter=async()=>{
   const list=await s.api('pending.list').catch(()=>s.pending||[]);
   s.pending=list;s.drawNav();
   const body=list.length
     ? list.map(p=>`<button type="button" class="pending-card" ${act('jump-task',p.thread_id+':'+p.task_id)}>${avatar(p.member_kind,24)}<div class="grow"><div class="pending-card-head"><strong>${h(p.thread_title)}</strong><span class="member-chip">${h(p.member_name)}</span><span class="status-pill ${h(p.status)}">${h(label(p.status))}</span></div><small>${h(p.task_title)}</small>${p.detail?`<small class="warn">${h(p.detail)}</small>`:''}</div><small>${h(when(p.updated_at))}</small></button>`).join('')
     : empty('CircleCheck','所有协作项均已处理','当有权限审批、材料确认、受阻或限流项时，会集中显示在这里。');
   s.dialog('pending-center','待我处理中心',body);
 };
 s.patch=async (id,fields)=>{
   const r=await s.api('patch',{id,...fields});s.refreshThreads(r);
   if(r.archived&&s.id===id){s.draft();s.showRoom(null);await s.reload('');}
   if(fields.archived===false)await s.open(id);
 };
 const mention=()=>input.value.slice(0,input.selectionStart).match(/(?:^|\s)@([^@\n]*)$/);
 s.peopleMenu=(el,q='')=>{
   const filtered=s.members.filter(p=>p.name.toLowerCase().startsWith(q.toLowerCase()));
   if(!filtered.length){s.closeMenu();return;}
   s.pop(el,'<h5>直接发给</h5>'+filtered.map(p=>`<button class="row" ${act('mention',p.id)}>${avatar(p.kind,20)}<span class="grow clip">${h(p.name)}</span><small>${p.kind==='api'?'仅审阅':p.id===s.thread.lead_id?'主 Agent':'本地'}</small></button>`).join(''),'','mention');
 };
 const applyWorkspace=async(workspace,unassigned=false)=>{
   s.closeAll();
   const blank=!!s.id&&!s.messages.length&&!s.runs.length&&!s.busy;
   if(blank) {
     await s.patch(s.id,unassigned?{unassigned:true}:{workspace,unassigned:false});
     s.notice(unassigned?'已设为无项目归属（默认工作区）':'已切换项目 · '+base(workspace));
     return;
   }
   await s.create(unassigned?'':workspace,{unassigned});
 };
 Object.assign(s.a,{
  reconnect:()=>location.reload(),nav:()=>{s.navOpen=!s.navOpen;if(s.navOpen&&innerWidth<1140&&s.panel&&!s.small)s.panel='';if(!s.small)s.save('nav',s.navOpen);s.layout();},
  'workspace-menu':async(_,el)=>{
    s.workspaces=await s.api('workspaces');
    const appWs=s.config?.app_workspace||'';
    const curUnassigned=isUnassigned(s,s.thread);
    const blank=!!s.id&&!s.messages.length&&!s.runs.length&&!s.busy;
    const list=s.workspaces.filter(w=>!samePath(w.path,appWs));
    s.pop(el,`<h5>${blank?'当前会话项目归属':'切换项目（将新建会话）'}</h5>`+
      `<button type="button" class="row" ${act('assign-unassigned')}>${I('Inbox')}<div class="grow clip">无项目归属<small class="clip">默认工作区 · workspace</small></div>${checked(curUnassigned)}</button>`+
      (list.length?'<hr>'+list.slice(0,12).map(w=>`<button type="button" class="row" ${act('assign-workspace',w.path)}>${I('Folder')}<div class="grow clip">${h(w.name)}<small class="clip">${h(w.path)}</small></div>${checked(!curUnassigned&&samePath(w.path,s.thread?.workspace))}</button>`).join(''):'')+
      '<hr>'+row('pick-assign','FolderPlus','选择其他文件夹…'));
  },
  'assign-unassigned':()=>applyWorkspace('',true),
  'assign-workspace':p=>applyWorkspace(p,false),
  'pick-assign':async()=>{const v=await s.api('pick');if(v.path)await applyWorkspace(v.path,false);},
  new:async(_,el)=>{
    s.workspaces=await s.api('workspaces');
    const appWs=s.config?.app_workspace||'';
    const curUnassigned=isUnassigned(s,s.thread);
    const list=s.workspaces.filter(w=>!samePath(w.path,appWs));
    s.listDialog('projects','新建会话','搜索最近的项目',q=>`<button type="button" class="row" ${act('create-unassigned')}>${I('Inbox')}<div class="grow clip">无项目归属<small class="clip">默认工作区 · workspace</small></div>${checked(curUnassigned)}</button>`+
       row('pick','FolderPlus','选择其他文件夹')+'<hr>'+
       list.filter(w=>w.path.toLowerCase().includes(q)||w.name.toLowerCase().includes(q)).map(w=>`<button type="button" class="row" ${act('create',w.path)}>${I('Folder')}<div class="grow clip">${h(w.name)}<small class="clip">${h(w.path)}</small></div>${checked(!curUnassigned&&samePath(w.path,s.thread?.workspace))}</button>`).join(''));
  },
  'create-unassigned':()=>s.create('',{unassigned:true}),
  create:p=>s.create(p),pick:async()=>{const v=await s.api('pick');if(v.path)await s.create(v.path);},
  'pending-center':()=>s.showPendingCenter(),
  'tab-context':()=>{s.closeAll();s.showPanel('context');},
  'jump-task':async v=>{
    const [tid,taskId]=String(v||'').split(':');
    s.closeAll();
    if(tid&&tid!==s.id)await s.open(tid);
    if(taskId)s.showPanel('activity',taskId);
  },
  group:key=>{if(s.closed.has(key))s.closed.delete(key);else s.closed.add(key);s.drawNav();},
  room:id=>s.open(id),search:v=>s.search(v),
  'thread-menu':(id,el)=>{
    const t=s.threads.find(t=>t.thread_id===id);if(!t)return s.a.new();
    s.pop(el,row('rename-room','Pencil','重命名',id)+row('pin',t.pinned?'PinOff':'Pin',t.pinned?'取消置顶':'置顶',id)+row('archive','Archive','归档',id));
  },
  'rename-room':id=>s.rename('重命名会话',s.threads.find(t=>t.thread_id===id).title,title=>s.patch(id,{title})),
  pin:id=>s.patch(id,{pinned:!s.threads.find(t=>t.thread_id===id).pinned}),
  archive:id=>s.patch(id,{archived:true}),'restore-room':id=>s.patch(id,{archived:false}),
  desktop:()=>s.api('desktop',{id:s.id}),more:(_,el)=>s.pop(el,row('new','SquarePen','新建会话')+row('members','Users','本次成员')+row('diff','FileDiff','变更')+
    row('watch-add','ScanEye','跟踪 Codex')+row('memo','StickyNote',s.memo?'返回群聊':'记录备忘')+'<hr>'+row('connections','Plug','管理连接')+row('settings','Settings','打开设置')),
  'mention-menu':async(_,el)=>{await s.ensure();s.peopleMenu(input);input.focus();},
  mention:id=>{
    const p=s.members.find(m=>m.id===id);s.closeAll();
    const match=mention();
    if(match)input.setSelectionRange(input.selectionStart-match[1].length-1,input.selectionStart);
    else input.setSelectionRange(0,0);
    if(input.selectionStart){input.setRangeText('',input.selectionStart,input.selectionEnd,'end');input.setSelectionRange(0,0);}
    s.insert('@'+p.name+' ');
  },
  memo:()=>{s.memo=!s.memo;s.compose();s.draft();input.focus();},
  copy:v=>s.copy(s.messages.find(m=>m.id===v).summary),
  quote:v=>s.insert(s.messages.find(m=>m.id===v).summary.split('\n').map(line=>'> '+line).join('\n')+'\n\n'),
  expand:(id,el)=>{const block=el.previousElementSibling;block.classList.toggle('long');$('span',el).textContent=block.classList.contains('long')?'展开全文':'收起';},
  older:async()=>{const id=s.id,history=await s.api('messages',{id,limit:10000});if(id!==s.id)return;
    const ids=new Set(history.map(m=>m.id));s.room.messages=history.concat(s.messages.filter(m=>!ids.has(m.id)));
    s.expanded=true;s.drawChat();},
  end:s.end,send:()=>s.send(false),stop:()=>s.api('stop',{id:s.id}),
  'fu-edit':v=>s.rename('编辑补充要求',s.room.followups.find(t=>t.id===v).text,text=>s.api('edit',{id:s.id,follow_id:v,text,resolveMention:true})),
  'fu-withdraw':v=>s.api('edit',{id:s.id,follow_id:v,withdraw:true}),
  'fu-retry':v=>s.api('resend',{id:s.id,follow_id:v})
 });
 document.addEventListener('click',async e=>{
   const button=e.target.closest('button[data-a],[data-a].nav-shade');
   const a=button?.dataset.a;
   const key=a?a+':'+(button.dataset.v||''):'';
   if(s.menu&&key&&key===s.menuTrigger&&!e.target.closest('.popover')){s.closeMenu();return;}
   if(a!=='model-item'&&a!=='model-back'&&!e.target.closest('.popover:not(:has([data-a]))'))s.closeMenu();
   try {
     const copyBtn=e.target.closest('.code-copy');
     if(copyBtn){
       await s.copy(copyBtn.closest('.fence').querySelector('code').textContent);
       const labelSpan=$('span',copyBtn)||copyBtn;
       const oldText=labelSpan.textContent;
       copyBtn.classList.add('copied');labelSpan.textContent='已复制';
       clearTimeout(copyBtn._t);copyBtn._t=setTimeout(()=>{copyBtn.classList.remove('copied');labelSpan.textContent=oldText;},1400);
       return;
     }
     const link=e.target.closest('.prose a');
     if(link){if(s.openLink){e.preventDefault();if(/^https?:/.test(link.protocol))await s.openLink(link.href);}return;}
     if(e.target.classList.contains('shade')){s.closeDialog();return;}
     if(button&&Object.hasOwn(s.a,a))await s.a[a](button.dataset.v,button,e);
   }catch(err){s.fail(err);}
 });
 document.addEventListener('submit',async e=>{
  e.preventDefault();
  try{
   if(e.target.id==='rename-form'){
     const value=$('#rename').value.trim();if(!value)return;
     s.closeDialog();await s.onRename(value);
   }
   if(e.target.id==='connection-form')await s.saveConnection(e.target);
  }catch(err){s.fail(err);}
 });
 input.addEventListener('input',e=>{
   s.compose();s.draft();
   const match=mention();
   if(match && !e.isComposing && match[1].length<35)s.peopleMenu(input,match[1]);else if(s.menu==='mention')s.closeMenu();
 });
 document.addEventListener('input',e=>{
   if(e.target.id==='task-input'&&s.config.save_drafts)s.save('task.'+s.taskId,e.target.value);
 });
 document.addEventListener('keydown',async e=>{
   if(e.isComposing||e.keyCode===229)return;
   const ctrl=e.ctrlKey||e.metaKey,k=e.key.toLowerCase();
   try{
    if(k==='escape') {
     if(s.menu)s.closeMenu();else if(s.modal)s.closeDialog();else if(s.small&&s.navOpen)s.a.nav();else if(s.taskId)s.a.back();else if(s.panel)s.showPanel('');
     return;
    }
    if(s.menu&&['arrowdown','arrowup','arrowright','arrowleft','enter'].includes(k)){
     const inSub=document.activeElement?.closest('.effort-pop');
     const scope=inSub||$('.model-pop')||$('.popover');
     const buttons=$$('button',scope);
     if(k==='arrowright'&&s.menu==='models'&&!inSub){
       const cur=document.activeElement?.closest('.model-item')||buttons.find(b=>b.classList.contains('model-item'));
       if(cur){const m=s.picking?.c?.models?.[+cur.dataset.v];if(m?.levels?.length){e.preventDefault();s.showEffortSub(+cur.dataset.v,cur);$('.effort-pop button')?.focus();return;}}
     }
     if(k==='arrowleft'&&s.menu==='models'){
       if(inSub){e.preventDefault();const idx=s.picking?.hoverIdx??0;s.hideEffortSub();$$('.model-pop .model-item')[idx]?.focus();return;}
       if(s.picking?.narrowMode){e.preventDefault();s.a['model-back']();$$('.model-pop .model-item')[s.picking?.hoverIdx??0]?.focus();return;}
     }
     if(k==='arrowdown'||k==='arrowup'){
       e.preventDefault();
       let i=buttons.indexOf(document.activeElement);
       if(i<0)i=buttons.findIndex(b=>b.classList.contains('chosen'));
       const next=buttons[(i+(k==='arrowdown'?1:-1)+buttons.length)%buttons.length];
       if(s.menu==='mention')buttons.forEach(b=>b.classList.toggle('chosen',b===next));
       next?.focus();return;
     }
     if(k==='enter'&&s.menu==='mention'&&e.target===input){e.preventDefault();($('.popover button.chosen')||buttons[0])?.click();return;}
    }
    if(ctrl&&['n','k','b',','].includes(k)||ctrl&&e.shiftKey&&k==='a'){
     e.preventDefault();await s.a[({n:'new',k:'search',b:'nav',',':'settings',a:'activity'})[k]]('');return;
    }
    if(k==='tab'&&s.modal&&!s.menu){
     const box=$('#extra-layer .modal')||$('#modal-layer .modal');
     const focus=$$('button:not([disabled]),textarea,input,a[href]',box).filter(n=>n.offsetParent);
     if(e.shiftKey&&e.target===focus[0]||!e.shiftKey&&e.target===focus.at(-1)){e.preventDefault();(e.shiftKey?focus.at(-1):focus[0])?.focus();}
    }
    if(k==='enter'&&!e.shiftKey){
     if(e.target.id==='ann-text'&&ctrl){e.preventDefault();await s.a['ann-save']();return;}
     if(e.target.id==='query'){e.preventDefault();$('#results button')?.click();}
     if((e.target===input||e.target.id==='task-input')&&(ctrl||s.config.enter_send)){
       e.preventDefault();await s.send(e.target.id==='task-input');
     }
    }
   }catch(err){s.fail(err);}
 });
 for(const grip of $$('.grip')){
   grip.onpointerdown=e=>{grip.setPointerCapture(e.pointerId);document.body.classList.add('resize');};
   grip.onpointermove=e=>{if(!grip.hasPointerCapture(e.pointerId))return;
    const key=grip.dataset.grip;s.save(key,Math.max(180,Math.min(640,key==='left'?e.clientX:innerWidth-e.clientX)));
    s.layout();
   };
   grip.onlostpointercapture=()=>document.body.classList.remove('resize');
 }
 document.addEventListener('paste',e=>{
   if(e.clipboardData?.files.length&&[input,$('#task-input')].includes(e.target)){
      e.preventDefault();s.acceptFiles([...e.clipboardData.files],e.target===input?'compose':'task').catch(s.fail);
   }
 });
 document.addEventListener('dragover',e=>{if(e.dataTransfer?.types.includes('Files')){e.preventDefault();$('#composer-wrap').classList.add('drop');}});
 document.addEventListener('dragleave',e=>{if(!e.relatedTarget)$('#composer-wrap').classList.remove('drop');});
 document.addEventListener('drop',e=>{e.preventDefault();$('#composer-wrap').classList.remove('drop');if(e.dataTransfer.files.length)s.acceptFiles([...e.dataTransfer.files]).catch(s.fail);});
}
