import {$,$$,act,h,row,I,B,avatar,empty,base,samePath,isUnassigned,workspaceDirs,workspaceLabel,when,textInput,label,checked} from './kit.js';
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
 s.addQuote=({message_id='',author='',excerpt='',comment=''}={})=>{
   const clean=String(excerpt||'').replace(/\r\n/g,'\n').trim();
   if(!clean) return null;
   if(!Array.isArray(s.quotes)) s.quotes=[];
   const q={id:'q-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,6),message_id,author,excerpt:clean.slice(0,1400),comment:String(comment||'').trim().slice(0,600)};
   s.quotes=[...s.quotes.slice(-5),q];
   s.compose();s.draft();
   return q;
 };
 s.removeQuote=qid=>{
   s.quotes=(s.quotes||[]).filter(q=>q.id!==qid);
   s.compose();s.draft();
 };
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
   const quotes=!task&&!memo?[...(s.quotes||[])]:[];
   const sync=task&&$('#sync')?.checked;
   s.requesting=true;s.compose();s.closeMenu();
   try {
     await s.ensure();
     const id=s.id;
     if((origin&&origin!==id)||(task&&task_id!==s.taskId))throw Error('发送位置已变化，请核对后重发');
     const payload={id,text,task_id,memo,sync,attachments:list.map(a=>a.id),...(quotes.length?{quotes}:{})};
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
       const sentQIds=new Set(quotes.map(q=>q.id));
       s.quotes=(s.quotes||[]).filter(q=>!sentQIds.has(q.id));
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
       parts.push('<div class="palette-group">待我处理</div>'+pend.slice(0,5).map(p=>`<button type="button" class="pending-card" ${act('jump-task',p.thread_id+':'+p.task_id)}>${avatar(p,22,s)}<div class="grow"><strong>${h(p.thread_title)} · ${h(p.member_name)}</strong><small>${h(p.task_title)}${p.detail?' — '+h(p.detail):''}</small></div><small class="warn">${h(label(p.status))}</small></button>`).join(''));
     }
     const rooms=s.threads.filter(t=>!t.archived&&(t.title+' '+t.workspace).toLowerCase().includes(q)).slice(0,8);
     if(rooms.length){
       parts.push('<div class="palette-group">最近会话</div>'+rooms.map(t=>row('room','MessageSquare',t.title,t.thread_id,'<small>'+h(when(t.updated_at))+'</small>')).join(''));
     }
     const mems=s.members.filter(m=>m.name.toLowerCase().includes(q));
     if(mems.length&&q){
       parts.push('<div class="palette-group">当前会话成员（点击 @ 提及）</div>'+mems.map(m=>`<button type="button" class="row" ${act('mention',m.id)}>${avatar(m,19,s)}<span class="grow clip">@${h(m.name)}</span><small>${m.kind==='api'?'API 顾问':'本地'}</small></button>`).join(''));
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
     ? list.map(p=>`<button type="button" class="pending-card" ${act('jump-task',p.thread_id+':'+p.task_id)}>${avatar(p,24,s)}<div class="grow"><div class="pending-card-head"><strong>${h(p.thread_title)}</strong><span class="member-chip">${h(p.member_name)}</span><span class="status-pill ${h(p.status)}">${h(label(p.status))}</span></div><small>${h(p.task_title)}</small>${p.detail?`<small class="warn">${h(p.detail)}</small>`:''}</div><small>${h(when(p.updated_at))}</small></button>`).join('')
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
   s.pop(el,'<h5>直接发给</h5>'+filtered.map(p=>`<button class="row" ${act('mention',p.id)}>${avatar(p,20,s)}<span class="grow clip">${h(p.name)}</span><small>${p.kind==='api'?'仅审阅':p.id===s.thread.lead_id?'主 Agent':'本地'}</small></button>`).join(''),'','mention');
 };
 const applyWorkspace=async(workspace,unassigned=false,extra={})=>{
   s.closeAll();
   const blank=!!s.id&&!s.messages.length&&!s.runs.length&&!s.busy;
   if(blank) {
     await s.patch(s.id,unassigned?{unassigned:true}:{workspace,unassigned:false,...extra});
     s.notice(unassigned?'已设为无项目归属（默认工作区）':'已切换项目 · '+(extra.project_name||base(workspace)));
     return;
   }
   await s.create(unassigned?'':workspace,{unassigned,...extra});
 };
 s.pickLocalFolders=async({multi=true,title='选择项目文件夹'}={})=>{
   if(s.hostPickFolders) {
     const res=await s.hostPickFolders({multi,title});
     if(Array.isArray(res)) return res.filter(Boolean);
   }
   const v=await s.api('pick',{multi,title});
   if(Array.isArray(v?.paths)&&v.paths.length) return v.paths.filter(Boolean);
   return v?.path?[v.path]:[];
 };
 s.pickLocalFiles=async({multi=true,title='选择本地文件'}={})=>{
   if(s.hostPickFiles) {
     const res=await s.hostPickFiles({multi,title});
     if(Array.isArray(res)) return res.filter(Boolean);
   }
   const v=await s.api('pick.files',{multi,title});
   return Array.isArray(v?.paths)?v.paths.filter(Boolean):[];
 };
 const parentDirOf=filePath=>{
   const clean=String(filePath||'').replace(/[\\/]+$/,'');
   const idx=Math.max(clean.lastIndexOf('\\'),clean.lastIndexOf('/'));
   return idx>0?clean.slice(0,idx):'';
 };
 const dedupPaths=list=>{
   const seen=new Set(),out=[];
   for(const raw of list||[]) {
     const v=String(raw||'').trim();if(!v)continue;
     const low=v.replace(/[\\/]+$/,'').toLowerCase();
     if(seen.has(low))continue;
     seen.add(low);out.push(v);
   }
   return out;
 };
 s.openProjectEditor=(opts={})=>{
   s.projDraft={
     id:opts.id||'',
     mode:opts.mode||'create', // 'create' | 'edit-saved' | 'edit-thread'
     name:opts.name||'',
     folders:dedupPaths(opts.folders||[]),
     files:dedupPaths(opts.files||[]),
     showManual:false,
   };
   s.drawProjectEditor();
 };
 s.drawProjectEditor=()=>{
   const d=s.projDraft;if(!d)return;
   const title=d.mode==='edit-thread'||d.mode==='edit-saved'?'管理项目':'创建项目';
   const btnText=d.mode==='edit-thread'?'保存修改':d.mode==='edit-saved'?'保存项目':'创建项目';
   const canSubmit=d.folders.length>0||d.files.length>0;
   const filesStrip=d.files.length
     ? `<div class="proj-files-strip"><small>已关联文件</small>${d.files.map((f,i)=>`<span class="chip" title="${h(f)}">${I('FileText',12,'thin')}<span class="clip">${h(base(f))}</span>${B('proj-del-file','X','移除文件',String(i),'tiny','',11)}</span>`).join('')}</div>`
     : '';
   const folderBox=d.folders.length
     ? `<div class="proj-box">
          <div class="proj-rows">${d.folders.map((dir,i)=>`<div class="proj-dir-row">${I('Folder',15,'thin')}<div class="grow"><strong title="${h(dir)}">${h(base(dir))}/</strong><small title="${h(dir)}">${h(dir)}</small></div>${i===0&&d.folders.length>1?'<span class="primary-tag">主目录</span>':i>0?`<button type="button" class="set-main-btn" ${act('proj-set-primary',String(i))}>设为主目录</button>`:''}${B('proj-del-dir','X','移除文件夹',String(i),'tiny','',13)}</div>`).join('')}</div>
          ${filesStrip}
          <button type="button" class="proj-add-footer" ${act('proj-pick-dirs')}>${I('Plus',15,'thin')}<span>添加文件夹</span></button>
        </div>`
     : `<div class="proj-box">
          <div class="proj-empty">
            <p>在<b>此电脑</b>上添加源文件夹</p>
            <button type="button" class="proj-pill-btn" ${act('proj-pick-dirs')}>${I('FolderPlus',15,'thin')}<span>添加</span></button>
          </div>
          ${filesStrip}
        </div>`;
   const manualBar=d.showManual
     ? `<div class="proj-path-row"><input id="proj-manual-path" placeholder="粘贴本机文件夹或文件绝对路径后按 Enter 添加…" aria-label="粘贴本机路径">${B('proj-add-manual','Plus','添加路径','','outline','添加')}</div>`
     : '';
   s.dialog('project-editor',title,`
     <div class="proj-name-bar">
       <span class="proj-name-ico">${I(d.folders.length>1?'Layers':'Folder',17,'thin')}</span>
       <input id="proj-name" autocomplete="off" placeholder="项目名称" aria-label="项目名称" value="${h(d.name)}">
     </div>
     <div class="proj-sec-head">
       <span>源文件夹</span>
       <div class="proj-sec-tools">
         ${B('proj-pick-files','FilePlus2','从本地文件添加','','','添加本地文件',13)}
         ${B('proj-toggle-manual','Link2','手动粘贴路径','','',d.showManual?'收起路径':'粘贴路径',13)}
       </div>
     </div>
     ${folderBox}
     ${manualBar}
     <div class="proj-footer">
       <button type="button" class="proj-cancel" ${act('close-dialog')}>取消</button>
       <button type="button" class="proj-submit-btn" ${act('proj-submit')} ${canSubmit?'':'disabled'}>${h(btnText)}</button>
     </div>
   `,{keep:true,focus:d.showManual?'#proj-manual-path':'#proj-name'});
 };
 Object.assign(s.a,{
  reconnect:()=>location.reload(),nav:()=>{s.navOpen=!s.navOpen;if(s.navOpen&&innerWidth<1140&&s.panel&&!s.small)s.panel='';if(!s.small)s.save('nav',s.navOpen);s.layout();},
  'workspace-menu':async(_,el)=>{
    const [ws,projs]=await Promise.all([s.api('workspaces'),s.api('projects').catch(()=>s.projects||[])]);
    s.workspaces=ws;s.projects=projs;
    const appWs=s.config?.app_workspace||'';
    const curUnassigned=isUnassigned(s,s.thread);
    const blank=!!s.id&&!s.messages.length&&!s.runs.length&&!s.busy;
    const list=s.workspaces.filter(w=>!samePath(w.path,appWs));
    const savedProjs=(s.projects||[]).filter(p=>p.folders?.length);
    const curManage=!curUnassigned&&s.id?row('project-edit-current','SlidersHorizontal','管理当前项目…')+'<hr>':'';
    s.pop(el,`<h5>${blank?'当前会话项目归属':'切换项目（将新建会话）'}</h5>`+
      curManage+
      `<button type="button" class="row" ${act('assign-unassigned')}>${I('Inbox')}<div class="grow clip">无项目归属<small class="clip">默认工作区 · workspace</small></div>${checked(curUnassigned)}</button>`+
      row('project-new','FolderPlus','创建项目…')+
      (savedProjs.length?'<hr><h5>已创建项目</h5>'+savedProjs.slice(0,8).map(p=>`<button type="button" class="row" ${act('assign-project',p.id)}>${I(p.folders.length>1?'Layers':'Folder')}<div class="grow clip">${h(p.name)}<small class="clip">${p.folders.length>1?`${p.folders.length} 个目录 · `:''}${h(p.folders.map(base).join(' / '))}</small></div>${checked(!curUnassigned&&s.thread?.project_id===p.id)}</button>`).join(''):'')+
      (list.length?'<hr><h5>最近文件夹</h5>'+list.slice(0,10).map(w=>`<button type="button" class="row" ${act('assign-workspace',w.path)}>${I('Folder')}<div class="grow clip">${h(w.name)}<small class="clip">${h(w.path)}</small></div>${checked(!curUnassigned&&!s.thread?.project_id&&samePath(w.path,s.thread?.workspace))}</button>`).join(''):''));
  },
  'assign-unassigned':()=>applyWorkspace('',true),
  'assign-workspace':p=>applyWorkspace(p,false),
  'assign-project':pid=>{
    const p=(s.projects||[]).find(x=>x.id===pid);if(!p)return;
    return applyWorkspace(p.folders[0],false,{workspaces:p.folders,project_id:p.id,project_name:p.name,project_files:p.files||[]});
  },
  'pick-assign':async()=>{
    const dirs=await s.pickLocalFolders({multi:true,title:'选择项目文件夹（按住 Ctrl 可多选）'});
    if(!dirs.length)return;
    if(dirs.length>1) {
      const saved=await s.api('project.save',{folders:dirs});
      s.projects=await s.api('projects').catch(()=>s.projects);
      return applyWorkspace(saved.folders[0],false,{workspaces:saved.folders,project_id:saved.id,project_name:saved.name});
    }
    await applyWorkspace(dirs[0],false);
  },
  'pick-files-assign':async()=>{
    const files=await s.pickLocalFiles({multi:true,title:'选择本地文件以创建项目'});
    if(!files.length)return;
    const dirs=dedupPaths(files.map(parentDirOf));
    if(!dirs.length)return s.notice('无法解析所选文件的目录');
    const name=files.length===1?base(files[0]):`${base(dirs[0])}（${files.length} 文件）`;
    const saved=await s.api('project.save',{name,folders:dirs,files});
    s.projects=await s.api('projects').catch(()=>s.projects);
    await applyWorkspace(saved.folders[0],false,{workspaces:saved.folders,project_id:saved.id,project_name:saved.name,project_files:saved.files});
  },
  'project-menu':(v,el)=>{
    if(String(v||'').startsWith('p:')) {
      const pid=v.slice(2);
      s.pop(el,row('create-project','Plus','在此项目中新建会话',pid)+row('project-edit-saved','SlidersHorizontal','管理源文件夹与名称',pid)+'<hr>'+row('project-del-saved','Trash2','从项目列表移除',pid,'','danger'));
    } else if(String(v||'').startsWith('d:')) {
      const dir=v.slice(2);
      s.pop(el,row('create','Plus','在此目录新建会话',dir)+row('project-promote-dir','Layers','转为多文件夹项目…',dir));
    }
  },
  'project-promote-dir':dir=>{
    s.closeAll();
    s.openProjectEditor({mode:'create',name:base(dir),folders:[dir]});
  },
  'proj-toggle-manual':()=>{
    if(!s.projDraft)return;
    s.projDraft.name=$('#proj-name')?.value??s.projDraft.name;
    s.projDraft.showManual=!s.projDraft.showManual;
    s.drawProjectEditor();
  },
  'project-new':()=>{s.closeAll();s.openProjectEditor({mode:'create'});},
  'project-edit-current':()=>{
    s.closeAll();
    const t=s.thread;if(!t||isUnassigned(s,t))return s.openProjectEditor({mode:'create'});
    s.openProjectEditor({mode:'edit-thread',id:t.project_id||'',name:t.project_name||'',folders:workspaceDirs(s,t),files:t.project_files||[]});
  },
  'project-edit-saved':pid=>{
    s.closeAll();
    const p=(s.projects||[]).find(x=>x.id===pid);if(!p)return;
    s.openProjectEditor({mode:'edit-saved',id:p.id,name:p.name,folders:p.folders,files:p.files||[]});
  },
  'project-del-saved':async pid=>{
    const res=await s.api('project.remove',{project_id:pid});
    s.projects=res.projects||[];s.drawNav();if(s.modal==='projects')s.a.new();s.notice('已从项目列表移除');
  },
  'proj-pick-dirs':async()=>{
    if(!s.projDraft)return;
    s.projDraft.name=$('#proj-name')?.value??s.projDraft.name;
    const dirs=await s.pickLocalFolders({multi:true,title:'选择要加入项目的文件夹（可多选）'});
    if(!dirs.length)return;
    s.projDraft.folders=dedupPaths([...s.projDraft.folders,...dirs]);
    s.drawProjectEditor();
  },
  'proj-pick-files':async()=>{
    if(!s.projDraft)return;
    s.projDraft.name=$('#proj-name')?.value??s.projDraft.name;
    const files=await s.pickLocalFiles({multi:true,title:'选择本地文件加入项目'});
    if(!files.length)return;
    s.projDraft.files=dedupPaths([...s.projDraft.files,...files]);
    s.projDraft.folders=dedupPaths([...s.projDraft.folders,...files.map(parentDirOf)]);
    s.drawProjectEditor();
  },
  'proj-add-manual':()=>{
    if(!s.projDraft)return;
    s.projDraft.name=$('#proj-name')?.value??s.projDraft.name;
    const raw=$('#proj-manual-path')?.value?.trim().replace(/^["']|["']$/g,'');
    if(!raw)return s.notice('请先粘贴本机文件夹或文件路径');
    if(/\.[a-z0-9]{1,8}$/i.test(raw)&&parentDirOf(raw)) {
      s.projDraft.files=dedupPaths([...s.projDraft.files,raw]);
      s.projDraft.folders=dedupPaths([...s.projDraft.folders,parentDirOf(raw)]);
    } else {
      s.projDraft.folders=dedupPaths([...s.projDraft.folders,raw]);
    }
    s.drawProjectEditor();
  },
  'proj-set-primary':idx=>{
    if(!s.projDraft)return;
    s.projDraft.name=$('#proj-name')?.value??s.projDraft.name;
    const i=+idx;
    if(i>0&&i<s.projDraft.folders.length) {
      const [picked]=s.projDraft.folders.splice(i,1);
      s.projDraft.folders.unshift(picked);
      s.drawProjectEditor();
    }
  },
  'proj-del-dir':idx=>{
    if(!s.projDraft)return;
    s.projDraft.name=$('#proj-name')?.value??s.projDraft.name;
    s.projDraft.folders.splice(+idx,1);
    s.drawProjectEditor();
  },
  'proj-del-file':idx=>{
    if(!s.projDraft)return;
    s.projDraft.name=$('#proj-name')?.value??s.projDraft.name;
    s.projDraft.files.splice(+idx,1);
    s.drawProjectEditor();
  },
  'proj-submit':async()=>{
    const d=s.projDraft;if(!d)return;
    d.name=($('#proj-name')?.value??d.name).trim();
    if(!d.folders.length&&!d.files.length)return s.notice('请至少添加一个本地文件夹或本地文件');
    const saved=await s.api('project.save',{project_id:d.id,name:d.name,folders:d.folders,files:d.files});
    s.projects=await s.api('projects').catch(()=>s.projects);
    s.closeAll();
    if(d.mode==='edit-thread'&&s.id) {
      await s.patch(s.id,{workspace:saved.folders[0],workspaces:saved.folders,project_id:saved.id,project_name:saved.name,project_files:saved.files,unassigned:false});
      s.activeRoot='';s.notice('已更新当前项目文件夹');
      if(s.panel==='diff')s.loadDiff().catch(()=>{});
      if(s.panel==='context')s.loadRules().catch(()=>{});
      return;
    }
    if(d.mode==='edit-saved') {
      s.drawNav();s.notice(`已更新项目「${saved.name}」`);
      return;
    }
    await s.create(saved.folders[0],{workspaces:saved.folders,project_id:saved.id,project_name:saved.name,project_files:saved.files});
    s.notice(`已创建项目「${saved.name}」`);
  },
  'create-from-thread':tid=>{
    const sample=s.threads.find(t=>t.thread_id===tid);if(!sample)return;
    const dirs=workspaceDirs(s,sample);
    return s.create(dirs[0]||sample.workspace,{workspaces:dirs,project_id:sample.project_id||'',project_name:sample.project_name||'',project_files:sample.project_files||[]});
  },
  new:async()=>{
    const [ws,projs]=await Promise.all([s.api('workspaces'),s.api('projects').catch(()=>s.projects||[])]);
    s.workspaces=ws;s.projects=projs;
    const appWs=s.config?.app_workspace||'';
    const curUnassigned=isUnassigned(s,s.thread);
    const list=s.workspaces.filter(w=>!samePath(w.path,appWs));
    const savedProjs=(s.projects||[]).filter(p=>p.folders?.length);
    s.listDialog('projects','新建会话','搜索最近的项目或文件夹',q=>`<button type="button" class="row" ${act('create-unassigned')}>${I('Inbox')}<div class="grow clip">无项目归属<small class="clip">默认工作区 · workspace</small></div>${checked(curUnassigned)}</button>`+
       row('project-new','FolderPlus','创建项目（支持多文件夹 / 本地文件）…')+
       (savedProjs.filter(p=>(p.name+' '+p.folders.join(' ')).toLowerCase().includes(q)).length?'<hr><div class="palette-group">已创建项目</div>'+savedProjs.filter(p=>(p.name+' '+p.folders.join(' ')).toLowerCase().includes(q)).map(p=>`<div class="proj-saved-row"><button type="button" class="row" ${act('create-project',p.id)}>${I(p.folders.length>1?'Layers':'Folder')}<div class="grow clip">${h(p.name)}<small class="clip">${p.folders.length>1?`${p.folders.length} 个目录 · `:''}${h(p.folders.map(base).join(' / '))}</small></div></button>${B('project-edit-saved','SlidersHorizontal','管理项目',p.id,'tiny','',13)}${B('project-del-saved','Trash2','移除项目',p.id,'tiny','',13)}</div>`).join(''):'')+
       '<hr><div class="palette-group">最近文件夹</div>'+
       list.filter(w=>w.path.toLowerCase().includes(q)||w.name.toLowerCase().includes(q)).map(w=>`<button type="button" class="row" ${act('create',w.path)}>${I('Folder')}<div class="grow clip">${h(w.name)}<small class="clip">${h(w.path)}</small></div>${checked(!curUnassigned&&!s.thread?.project_id&&samePath(w.path,s.thread?.workspace))}</button>`).join(''));
  },
  'create-project':pid=>{
    const p=(s.projects||[]).find(x=>x.id===pid);if(!p)return;
    s.closeAll();
    return s.create(p.folders[0],{workspaces:p.folders,project_id:p.id,project_name:p.name,project_files:p.files||[]});
  },
  'create-unassigned':()=>s.create('',{unassigned:true}),
  create:p=>s.create(p),
  pick:async()=>{
    const dirs=await s.pickLocalFolders({multi:true,title:'选择项目文件夹（按住 Ctrl 可多选）'});
    if(!dirs.length)return;
    s.closeAll();
    if(dirs.length>1) {
      const saved=await s.api('project.save',{folders:dirs});
      s.projects=await s.api('projects').catch(()=>s.projects);
      return s.create(saved.folders[0],{workspaces:saved.folders,project_id:saved.id,project_name:saved.name});
    }
    await s.create(dirs[0]);
  },
  'pick-files':async()=>{
    const files=await s.pickLocalFiles({multi:true,title:'选择本地文件以创建项目'});
    if(!files.length)return;
    const dirs=dedupPaths(files.map(parentDirOf));
    if(!dirs.length)return s.notice('无法解析所选文件的目录');
    const name=files.length===1?base(files[0]):`${base(dirs[0])}（${files.length} 文件）`;
    const saved=await s.api('project.save',{name,folders:dirs,files});
    s.projects=await s.api('projects').catch(()=>s.projects);
    s.closeAll();
    await s.create(saved.folders[0],{workspaces:saved.folders,project_id:saved.id,project_name:saved.name,project_files:saved.files});
  },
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
  copy:async(v,el)=>{
    const msg=s.messages.find(m=>m.id===v);if(!msg)return;
    await s.copy(msg.summary);
    if(el){
      el.classList.add('copied');el.innerHTML=I('Check',14,'thin');
      clearTimeout(el._ct);el._ct=setTimeout(()=>{el.classList.remove('copied');el.innerHTML=I('CopyClean',14,'thin');},1400);
    }
  },
  'recall-edit':async v=>{
    if(!s.id||s.requesting)return;
    s.requesting=true;s.compose();
    try {
      const id=s.id;
      const res=await s.api('recall',{id,message_id:v});
      const fresh=await s.api('room',{id});
      if(s.id!==id)return;
      s.editingMsgId='';
      s.room=fresh;
      s.refreshThreads(fresh.thread);
      s.drawChat();s.drawPanel();
      if(res?.recalled) {
        input.value=res.recalled.text||'';
        if(Array.isArray(res.recalled.attachments)&&res.recalled.attachments.length) {
          const exists=new Set(s.files.map(f=>f.id));
          s.files=[...res.recalled.attachments.filter(a=>a?.id&&!exists.has(a.id)),...s.files];
        }
        if(Array.isArray(res.recalled.quotes)&&res.recalled.quotes.length) {
          s.quotes=res.recalled.quotes;
        }
        s.memo=false;
        s.compose();s.draft();
        input.focus();
        input.setSelectionRange(input.value.length,input.value.length);
      }
      s.notice('已停止当前任务并撤回消息，可重新编辑发送');
    } finally {s.requesting=false;s.compose();}
  },
  'edit-msg':v=>{
    const m=s.messages.find(x=>x.id===v&&x.sender==='user');if(!m)return;
    const activeRun=s.runs.find(r=>['running','attention'].includes(r.status));
    if(m.kind!=='memo'&&m.kind!=='supplement'&&activeRun&&m.run_id===activeRun.id) {
      return s.a['recall-edit'](v);
    }
    s.editingMsgId=m.id;
    s.drawChat();
    const box=$('#msg-edit-input');
    if(box){s.autoSize(box);box.focus();box.setSelectionRange(box.value.length,box.value.length);}
  },
  'edit-msg-cancel':()=>{
    if(!s.editingMsgId)return;
    s.editingMsgId='';
    s.drawChat();
  },
  'edit-msg-save':async v=>{
    const m=s.messages.find(x=>x.id===v&&x.sender==='user');if(!m)return;
    const box=$('#msg-edit-input');
    const text=String(box?.value||'').trim();
    if(!text)return s.notice('消息内容不能为空');
    if(m.kind==='memo') {
      const updated=await s.api('message.edit',{id:s.id,message_id:m.id,text});
      const idx=s.messages.findIndex(x=>x.id===m.id);
      if(idx>=0)s.messages[idx]=updated;
      s.editingMsgId='';
      s.drawChat();
      s.notice('已保存备忘修改');
      return;
    }
    if(s.busy)return s.notice('当前会话正在执行任务，请先停止或撤回正在进行的任务后再编辑历史消息');
    if(s.requesting)return;
    s.requesting=true;s.compose();
    try {
      const origAttIds=(m.attachments||[]).map(a=>typeof a==='object'?a.id:a).filter(Boolean);
      const origQuotes=Array.isArray(m.quotes)?m.quotes:[];
      const forked=await s.api('fork',{id:s.id,message_id:m.id,exclude_message:true,extra_attachments:origAttIds});
      s.editingMsgId='';
      s.refreshThreads(forked);
      const opened=await s.open(forked.thread_id);
      if(!opened)return;
      await s.api('send',{id:forked.thread_id,text,attachments:origAttIds,...(origQuotes.length?{quotes:origQuotes}:{})});
      const fresh=await s.api('room',{id:forked.thread_id});
      if(s.id===forked.thread_id){s.room=fresh;s.drawChat();s.drawPanel();s.end();}
      s.notice('已从新分支重新发送修改后的消息');
    } finally {s.requesting=false;s.compose();}
  },
  fork:async v=>{
    if(!s.id)return;
    const forked=await s.api('fork',{id:s.id,message_id:v});
    s.refreshThreads(forked);
    await s.open(forked.thread_id);
    s.notice('已从该消息分支出新会话');
  },
  quote:v=>{
    const m=s.messages.find(x=>x.id===v);if(!m)return;
    const author=m.sender==='user'?'你':(m.display_name||m.sender);
    const plain=String(m.summary||'').replace(/\[([^\]]+)\]\(file:\/\/\/[^)]+\)/g,'$1').replace(/```[\s\S]*?```/g,'[代码片段]').replace(/\s+/g,' ').trim();
    s.addQuote({message_id:m.id,author,excerpt:plain.slice(0,480),comment:''});
    input.focus();
  },
  'edit-quote':(qid,el)=>s.editQuoteComment?.(qid,el),
  'del-quote':qid=>s.removeQuote(qid),
  'locate-any':file=>s.api('file.open',{id:s.id,relative:file,reveal:true,allow_external:true}),
  'inline-opt':v=>{const el=$('#inline-answer');if(el){el.value=v;el.focus();}},
  'inline-prev':()=>{s.inlineApprovalIdx=Math.max(0,(s.inlineApprovalIdx||0)-1);s.drawApprovals?.();},
  'inline-next':()=>{s.inlineApprovalIdx=(s.inlineApprovalIdx||0)+1;s.drawApprovals?.();},
  'inline-answer':async v=>{
    const [threadId,taskId,reqId,yn,rem]=String(v||'').split('|');
    if(!threadId||!taskId||!reqId)return;
    const allow=yn==='yes';
    const remember=rem==='1';
    const text=$('#inline-answer')?.value;
    const attachments=$$('input[name=inline-materials]:checked').map(i=>i.value);
    const includeContext=!!$('#inline-answer-ctx')?.checked;
    await s.api('answer',{id:threadId,task_id:taskId,request_id:reqId,allow,remember,text,attachments,includeContext});
    s.notice(allow?(remember?'已允许，本会话同类操作自动放行':'已允许本次操作'):'已拒绝本次操作');
    if(s.panel==='activity'&&s.taskId===taskId)s.drawPanel(true);
  },
  'dock-answer':async v=>{
    const [threadId,taskId,reqId,yn,rem]=String(v||'').split('|');
    if(!threadId||!taskId||!reqId)return;
    const allow=yn==='yes';
    const remember=rem==='1';
    await s.api('answer',{id:threadId,task_id:taskId,request_id:reqId,allow,remember});
    s.pending=await s.api('pending.list').catch(()=>s.pending||[]);
    s.drawNav();s.drawApprovals?.();
    s.notice(allow?(remember?'已允许，该会话同类操作自动放行':'已允许该操作'):'已拒绝该操作');
  },
  'dock-dismiss':reqId=>{
    if(!s.dismissedDock)s.dismissedDock=new Set();
    if(reqId)s.dismissedDock.add(reqId);
    s.drawApprovals?.();
  },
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
   if(a!=='model-open-list'&&a!=='model-item'&&a!=='model-back'&&a!=='level'&&a!=='effort-low'&&a!=='effort-reset'&&a!=='effort-max'&&a!=='perm-member'&&a!=='set-member-approval'&&!e.target.closest('.effort-pop')&&!e.target.closest('.perm-sub-pop')&&!e.target.closest('.popover:not(:has([data-a]))'))s.closeMenu();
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
   if(e.target.id==='msg-edit-input')s.autoSize(e.target);
 });
 document.addEventListener('keydown',async e=>{
   if(e.isComposing||e.keyCode===229)return;
   const ctrl=e.ctrlKey||e.metaKey,k=e.key.toLowerCase();
   try{
    if(k==='escape') {
     if(s.menu)s.closeMenu();else if(s.modal)s.closeDialog();else if(s.ctxEditKey){s.ctxEditKey='';s.drawPanel(true);}else if(s.editingMsgId){s.editingMsgId='';s.drawChat();}else if(s.small&&s.navOpen)s.a.nav();else if(s.taskId)s.a.back();else if(s.panel)s.showPanel('');
     return;
    }
    if(s.menu&&['arrowdown','arrowup','arrowright','arrowleft','enter'].includes(k)){
     const inSub=document.activeElement?.closest('.effort-pop');
     const scope=inSub||$('.model-pop')||$('.popover');
     const buttons=$$('button',scope);
     if(k==='arrowright'&&s.menu==='models'&&!inSub){
       const cur=document.activeElement?.closest('.model-item')||buttons.find(b=>b.classList.contains('model-item'));
       if(cur){const m=s.picking?.c?.models?.[+cur.dataset.v];if(m?.levels?.length){e.preventDefault();s.showEffortSub(+cur.dataset.v,cur);($('.effort-pop .effort-range')||$('.effort-pop button'))?.focus();return;}}
     }
     if(k==='arrowleft'&&s.menu==='models'){
       if(inSub&&!document.activeElement?.classList.contains('effort-range')){e.preventDefault();const idx=s.picking?.hoverIdx??0;s.hideEffortSub();$$('.model-pop .model-item')[idx]?.focus();return;}
       if(s.picking?.narrowMode&&!document.activeElement?.classList.contains('effort-range')){e.preventDefault();s.a['model-back']();$$('.model-pop .model-item')[s.picking?.hoverIdx??0]?.focus();return;}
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
    if(ctrl&&['n','k','b',','].includes(k)||ctrl&&e.shiftKey&&(k==='a'||k==='m')){
     e.preventDefault();
     if(ctrl&&e.shiftKey&&k==='m'){
       if(s.menu==='models')s.closeMenu();
       else await s.a.model('',$('[data-a=model]'));
       return;
     }
     await s.a[({n:'new',k:'search',b:'nav',',':'settings',a:'activity'})[k]]('');return;
    }
    if(k==='tab'&&s.modal&&!s.menu){
     const box=$('#extra-layer .modal')||$('#modal-layer .modal');
     const focus=$$('button:not([disabled]),textarea,input,a[href]',box).filter(n=>n.offsetParent);
     if(e.shiftKey&&e.target===focus[0]||!e.shiftKey&&e.target===focus.at(-1)){e.preventDefault();(e.shiftKey?focus.at(-1):focus[0])?.focus();}
    }
    if(k==='enter'&&!e.shiftKey){
     if(e.target.id==='proj-manual-path'){e.preventDefault();s.a['proj-add-manual']();return;}
     if(e.target.id==='msg-edit-input'&&ctrl){e.preventDefault();await s.a['edit-msg-save'](e.target.dataset.msg);return;}
     if(e.target.id==='side-input'){e.preventDefault();await s.a['side-send']();return;}
     if(e.target.dataset?.ctxField&&ctrl){e.preventDefault();await s.a['ctx-save-field'](e.target.dataset.ctxField);return;}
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
