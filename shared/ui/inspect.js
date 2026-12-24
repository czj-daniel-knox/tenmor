import {$,$$,B,act,h,row,shortTime,checked,label,when,avatar,base,workspaceDirs} from './kit.js';
import {reviewScope,scopeAnnotations,activity,context,changes,detail,detailBottom,filePanel,fileViewer,sideChat,sideChatBottom,panelHead,groups,contextKeys} from './panels.js';
import {previewAnnotations,fmtTime,appBrandIcon} from './workbench.js';
export function mountPanels(s) {
 const body=$('#panel-body'),footer=$('#panel-footer'),head=$('#panel-title');
 function updateTimeLabels(){
    // 只更新标注按钮，保留当前播放位置和批注草稿。
    for(const [key,label] of [['start','标起点'],['end','标终点']]){
      const btn=$('[data-a="wb-mark-'+key+'"]',body);
      if(btn)btn.textContent=label+' ('+fmtTime(s.wbAnnDraft[key+'_sec'])+')';
    }
 }
 let loadVersion=0,previewVersion=0;
 // 同一会话按输入顺序保存清单，忽略过期回包。切换会话后不再写入新界面。
 const saveManifest=async(items,note,redraw=true)=>{
   const wb=s.workbench,id=s.id;
   const payload={id,items:items.map(item=>({...item})),note};
   wb.manifest={...wb.manifest,items,note};
   const saving=Promise.resolve(wb.saving).catch(()=>{}).then(()=>s.api('manifest.save',payload));
   wb.saving=saving;
   try {
     const result=await saving;
     if(wb!==s.workbench||wb.saving!==saving)return false;
     wb.manifest=result;
     if(redraw)s.drawPanel(true);
     return true;
   }catch(err){
     if(s.workbench===wb&&wb.saving===saving)s.loadWorkbench().catch(s.fail);
     throw err;
   }finally{
     if(wb.saving===saving)delete wb.saving;
   }
 };
 body.addEventListener('input',e=>{
   const key={'wb-ann-text':'comment','wb-ann-page':'page','wb-ann-start':'start_line','wb-ann-end':'end_line','wb-ann-loc':'loc','wb-ann-cells':'range'}[e.target.id];
   if(key&&s.wbAnnDraft)s.wbAnnDraft[key]=e.target.value;
 });
 body.addEventListener('dblclick',e=>{
   const card=e.target.closest?.('.ctx-card[data-ctx-key]');
   if(!card||e.target.closest('textarea,button'))return;
   const k=card.dataset.ctxKey;
   if(k&&s.ctxEditKey!==k) s.a['ctx-edit'](k);
 });
 body.addEventListener('change',e=>{
   if((e.target.dataset.manRole!==undefined||e.target.id==='wb-man-note')&&s.workbench?.manifest){
     const items=s.workbench.manifest.items;
     const i=Number(e.target.dataset.manRole);
     if(items[i])items[i].role=e.target.value;
     saveManifest(items,$('#wb-man-note')?.value??s.workbench.manifest.note,false).catch(s.fail);
   }
 });
 // 图片产物拖拽框选局部区域（region 批注锚点）
 let dragOrigin=null;
 body.addEventListener('pointerdown',e=>{
   const stage=e.target.closest?.('[data-wb-image-stage="1"]');
   if(!stage||e.button!==0)return;
   const rect=stage.getBoundingClientRect();
   if(!rect.width||!rect.height)return;
   dragOrigin={stage,rect,pointer:e.pointerId,x0:Math.max(0,Math.min(100,((e.clientX-rect.left)/rect.width)*100)),y0:Math.max(0,Math.min(100,((e.clientY-rect.top)/rect.height)*100))};
   stage.setPointerCapture?.(e.pointerId);
 });
 body.addEventListener('pointercancel',()=>{dragOrigin=null;});
 body.addEventListener('lostpointercapture',()=>{dragOrigin=null;});
 body.addEventListener('pointerup',e=>{
   if(!dragOrigin||dragOrigin.pointer!==e.pointerId||!dragOrigin.stage.isConnected)return;
   const {rect,x0,y0}=dragOrigin;
   dragOrigin=null;
   const x1=Math.max(0,Math.min(100,((e.clientX-rect.left)/rect.width)*100));
   const y1=Math.max(0,Math.min(100,((e.clientY-rect.top)/rect.height)*100));
   const w=Math.abs(x1-x0),hVal=Math.abs(y1-y0);
   if(w<2||hVal<2)return;
   if(!s.wbAnnDraft) s.wbAnnDraft={};
   s.wbAnnDraft.region={
     x:Number(Math.min(x0,x1).toFixed(1)),
     y:Number(Math.min(y0,y1).toFixed(1)),
     w:Number(w.toFixed(1)),
     h:Number(hVal.toFixed(1)),
     unit:'percent',
   };
   s.drawPanel(true);
   $('#wb-ann-text')?.focus();
 });
 let detailVersion=0,diffVersion=0,footerState='',bodyState='',original={};
 const forField=(ctx,key)=>ctx?.[key]??(key==='goal'?'':[]);
 const shown=value=>Array.isArray(value)?value.join('\n'):value;
 s.mergeContext=(ctx,sent={})=>{
   s.room.context=ctx;
   if(s.panel!=='context')return;
   if(!s.ctxEditKey){original={...ctx};s.drawPanel(true);return;}
   for(const [key] of contextKeys){
     const el=$('[data-field="'+key+'"]',body);
     if(!el)continue;
     const unchanged=el.value===el.defaultValue;
     const saved=Object.hasOwn(sent,key);
     if(!unchanged&&!saved)continue;
     const prior=el.value;
     original[key]=forField(ctx,key);
     el.defaultValue=shown(original[key]);
     el.value=unchanged||prior===sent[key]?el.defaultValue:prior;
   }
 };
 s.showPanel=(which,taskId='')=>{
   previewVersion++;dragOrigin=null;
   diffVersion++;s.diffPending=false;detailVersion++;s.annDraft=null;
   if(s.taskId&&$('#task-input'))s.save('task.'+s.taskId,$('#task-input').value);
   if(which&&which!=='viewer'&&s.panel&&s.panel!=='viewer') s.lastPanel=s.panel;
   s.panel=which;s.taskId=taskId;s.extra=[];s.taskFiles=[];s.detail=null;
   if(which && innerWidth<1080)s.navOpen=false;
   if(!taskId) s.save('hidePanel',!which);
   s.layout();s.drawPanel(true);
   if(which==='diff')s.loadDiff().catch(s.fail);
   if(which==='files')s.loadWorkbench().catch(s.fail);
   if(which==='context')s.loadRules().catch(()=>{});
   if(which==='side')s.loadSideChat().catch(()=>{});
 };
 s.loadWorkbench=async()=>{
   if(!s.id)return;
   const id=s.id,version=++loadVersion;
   if(!s.workbench) s.workbench={loading:true,registered:[],workspace:[],manifest:{items:[],note:''},filter:'all',subtab:'files',preview:null};
   else s.workbench.loading=true;
   const wb=s.workbench;
   if(s.panel==='files') s.drawPanel(false);
   try {
     const data=await s.api('artifacts.list',{id});
     if(s.id!==id||wb!==s.workbench||version!==loadVersion)return;
     wb.loading=false;
     wb.registered=data.registered||[];
     wb.workspace=data.workspace||[];
     if(!wb.saving)wb.manifest=data.manifest||{items:[],note:''};
     if(s.panel==='files')s.drawPanel(true);
   } catch(e) {
     if(wb!==s.workbench||version!==loadVersion)return;
     wb.loading=false;
     throw e;
   }
 };
 s.loadSideChat=async()=>{
   if(!s.id)return;
   const id=s.id;
   const data=await s.api('side.list',{id}).catch(()=>null);
   if(!data||s.id!==id)return;
   const pendingSel=s.sideChat?.selection;
   s.sideChat={
     items:Array.isArray(data.items)?data.items:[],
     selection:s.sideChat?pendingSel:data.selection||null,
     member_id:s.sideChat?.member_id||data.member_id||s.thread?.lead_id||'',
   };
   if(s.panel==='side') s.drawPanel(true);
 };
 s.openSideChat=async(selection=null)=>{
   await s.ensure();
   if(!s.sideChat) s.sideChat={items:[],selection:null,member_id:s.thread?.lead_id||''};
   if(selection) s.sideChat.selection=selection;
   s.showPanel('side');
   setTimeout(()=>$('#side-input')?.focus(),30);
 };
 function showOpenerMenu(el,{openers=[],openerId='system',ruleId='',openWithAct='viewer-open-with',locateAct='viewer-locate',copyPath='',refreshAct=''}={}) {
   const list=openers.length?openers:[{id:'system',name:'系统默认关联程序'}];
   const itemsHtml=list.map(a=>`<button type="button" class="row opener-menu-row" ${act(openWithAct,a.id)}>${appBrandIcon(a.id,16)}<span class="grow clip">${h(a.name)}</span>${checked(a.id===openerId)}</button>`).join('');
   const ruleSetHtml=(ruleId&&!s.plugin)?'<hr>'+row('prefs-tools','SlidersHorizontal','更改此类文件默认打开器'):'';
   const extraHtml='<hr>'+(locateAct?row(locateAct,'FolderOpen','在文件夹中定位'):'')+(copyPath?row('copy-path','Copy','复制完整路径',copyPath):'')+(refreshAct?row(refreshAct,'RefreshCw','检测外部修改'):'');
   s.pop(el,'<h5>选择本机软件打开</h5>'+itemsHtml+ruleSetHtml+extraHtml,'opener-pop','opener-menu');
 }
 let viewerSeq=0;
 function upsertViewerTab(entry,{activate=true}={}) {
   if(!Array.isArray(s.viewerTabs)) s.viewerTabs=[];
   const idx=s.viewerTabs.findIndex(t=>t.id===entry.id);
   if(idx>=0) s.viewerTabs[idx]={...s.viewerTabs[idx],...entry};
   else {
     s.viewerTabs.push(entry);
     if(s.viewerTabs.length>10) s.viewerTabs.shift();
   }
   if(activate) {
     s.viewerTabId=entry.id;
     s.viewer=s.viewerTabs.find(t=>t.id===entry.id)||entry;
   }
 }
 s.openFileInSidebar=async(ref,{allowExternal=false,allowDir=false,full=false}={})=>{
   if(!s.id)return;
   const id=s.id,seq=++viewerSeq;
   const prev=s.panel&&s.panel!=='viewer'?s.panel:(s.lastPanel||'activity');
   s.lastPanel=prev;
   const normRef=String(ref||'').replace(/^file:\/\/\//i,'').replace(/#L\d+.*$|:\d+.*$/,'').replace(/\//g,'\\').toLowerCase();
   const tabId=normRef||String(ref||'file').toLowerCase();
   const shortTitle=String(ref||'').replace(/#L\d+.*$|:\d+.*$/,'').split(/[\\/]/).pop()||'文件预览';
   const dirMatch=s.allowedExternalDirs&&[...s.allowedExternalDirs].some(d=>normRef.startsWith(d+'\\'));
   const alreadyAllowed=allowExternal||dirMatch||s.allowedExternalFiles?.has(normRef)||s.allowedExternalFiles?.has(String(ref||'').toLowerCase());
   upsertViewerTab({id:tabId,ref,title:shortTitle,loading:true,full:!!full,mdRender:true,sheetIdx:0,info:null,external:null,ambiguous:null,error:''});
   s.showPanel('viewer');
   try{
     const info=await s.api('reference',{id,ref,allow_external:alreadyAllowed,full});
     if(s.id!==id)return;
     const isCurrent=seq===viewerSeq&&s.panel==='viewer';
     if(info.scope==='external') {
       if(!s.allowedExternalFiles) s.allowedExternalFiles=new Set();
       s.allowedExternalFiles.add(normRef);
       if(info.path) s.allowedExternalFiles.add(String(info.path).toLowerCase());
       if(allowDir&&info.root) {
         if(!s.allowedExternalDirs) s.allowedExternalDirs=new Set();
         s.allowedExternalDirs.add(String(info.root).replace(/[\\/]+$/,'').toLowerCase());
       }
     }
     const resolvedId=String(info.path||info.relative||tabId).replace(/\//g,'\\').toLowerCase();
     if(resolvedId!==tabId && Array.isArray(s.viewerTabs)) {
       const dup=s.viewerTabs.findIndex(t=>t.id===resolvedId);
       if(dup>=0) s.viewerTabs=s.viewerTabs.filter(t=>t.id!==tabId);
       else {
         const cur=s.viewerTabs.find(t=>t.id===tabId);
         if(cur) cur.id=resolvedId;
       }
     }
     upsertViewerTab({id:resolvedId,ref,title:info.name||shortTitle,loading:false,full:!!full,mdRender:info.kind==='markdown',sheetIdx:0,info,external:null,ambiguous:null,error:''},{activate:isCurrent});
     if(s.panel==='viewer') s.drawPanel(true);
     if(isCurrent) setTimeout(()=>$('#panel-body .line-selected')?.scrollIntoView({block:'center'}),20);
   }catch(err){
     if(s.id!==id)return;
     const isCurrent=seq===viewerSeq&&s.panel==='viewer';
     if(err?.code==='external_file'&&err.meta) {
       upsertViewerTab({id:tabId,ref,title:err.meta.name||shortTitle,loading:false,full:false,mdRender:false,info:null,external:err.meta,ambiguous:null,error:''},{activate:isCurrent});
       if(s.panel==='viewer') s.drawPanel(true);
       return;
     }
     if(err?.code==='ambiguous_file'&&err.meta) {
       upsertViewerTab({id:tabId,ref,title:err.meta.query||shortTitle,loading:false,full:false,mdRender:false,info:null,external:null,ambiguous:err.meta,error:''},{activate:isCurrent});
       if(s.panel==='viewer') s.drawPanel(true);
       return;
     }
     upsertViewerTab({id:tabId,ref,title:shortTitle,loading:false,full:false,mdRender:false,info:null,external:null,ambiguous:null,error:err?.message||'无法读取该文件'},{activate:isCurrent});
     if(s.panel==='viewer') s.drawPanel(true);
   }
 };
 s.loadRules=async()=>{
   if(!s.id)return;
   const id=s.id;
   const rules=await s.api('rules',{id,root:s.activeRoot||''});
   if(s.id!==id)return;
   s.projectRules=rules;
   if(s.panel==='context'&&!$('#panel-body textarea:focus'))s.drawPanel(true);
 };
 s.loadDiff=async(relative='')=>{
   if(!s.id)return;
   const id=s.id,seq=++diffVersion;
   s.diffPending=true;
   const button=$('[data-a=attach-diff]',body);
   if(button)button.disabled=true;
   try{
     const data=await s.api('diff',{id,relative,worktree_id:s.activeWorktree||'',root:s.activeWorktree?'':(s.activeRoot||'')});
     if(s.id!==id||seq!==diffVersion||s.panel!=='diff')return;
     const trees=await s.api('worktree.list',{id});
     if(s.id!==id||seq!==diffVersion||s.panel!=='diff')return;
     s.diff=data;
     s.room.worktrees=trees;
   }catch(error){
     if(s.id!==id||seq!==diffVersion||s.panel!=='diff')return;
     s.diff={error:'读取失败，请刷新重试。'};throw error;
   }finally{
     if(seq===diffVersion){
       s.diffPending=false;
       if(s.id===id&&s.panel==='diff'){
         s.drawPanel();
         const current=$('[data-a=attach-diff]',body);
         if(current)current.disabled=false;
       }
     }
   }
 };
 const set=(el,html,reset)=>{
   if(!reset&&el._contents===html)return;
   const top=el.scrollTop;
   const opened=new Map($$('details[data-key]',el).map(n=>[n.dataset.key,n.open]));
   const value=$('#answer',el)?.value, checked=$$('input[name=materials]:checked',el).map(n=>n.value);
   const focus=$('#answer',el)===document.activeElement;
   if(focus&&!reset)return;
   el.innerHTML=html;el._contents=html;
   if(!reset) {
     for(const n of $$('details[data-key]',el)) if(opened.has(n.dataset.key))n.open=opened.get(n.dataset.key);
     if(value!=null && $('#answer',el))$('#answer',el).value=value;
     for(const n of $$('input[name=materials]',el))n.checked=checked.includes(n.value);
   }
   el.scrollTop=reset?0:top;
 };
 s.drawPanel=(reset=false)=>{
   const key=s.id+s.panel+s.taskId;
   reset=reset||key!==bodyState;
   bodyState=key;
   set(head,panelHead(s),reset);
   if(s.taskId){
     clearTimeout(s.detailTimer);
     const request=++detailVersion;
     const id=s.id,task_id=s.taskId;
     if(reset) {set(body,'',true);footer.innerHTML='';footerState='';}
     s.detailTimer=setTimeout(async()=>{
       try{
         const t=await s.api('detail',{id,task_id,limit:120});
         if(request!==detailVersion||task_id!==s.taskId||s.id!==id)return;
         const changed=t.request?.id!==s.detail?.request?.id;
         if(changed)s.extra=[];
         const prior=s.detail;
         if(prior?.id===t.id&&prior.events?.length>120&&prior.events_next_before<t.events_next_before&&
            prior.events_total>=t.events_next_before){
           const offset=t.events_next_before-prior.events_next_before;
           t.events=[...prior.events.slice(0,offset),...t.events];
           t.events_next_before=prior.events_next_before;
           t.events_has_more=prior.events_has_more;
         }
         s.detail=t;
         set(body,detail(s,t),reset||changed);
         const fk=t.id+'-'+t.status+'-'+t.session_id;
         if(footerState!==fk) {
           const previous=$('#task-input')?.value, sync=$('#sync')?.checked, focus=$('#task-input')===document.activeElement;
           footer.innerHTML=detailBottom(s,t);footerState=fk;
           $('#task-input').value=previous??s.saved('task.'+task_id,'');
           $('#sync').checked=sync||false;
           if(focus)$('#task-input').focus();
           s.taskChips?.();
         }
       }catch(e){s.fail(e);}
     },reset?0:80);
     return;
   }
   if(s.panel==='side') {
     const prevVal=$('#side-input')?.value;
     const hadFocus=$('#side-input')===document.activeElement;
     const html=sideChat(s);
     set(body,html,reset);
     const eligible=s.members.filter(p=>['codex','pi','api'].includes(p.kind));
     const activeId=(eligible.find(p=>p.id===s.sideChat?.member_id)||eligible.find(p=>p.id===s.thread?.lead_id)||eligible[0])?.id||'';
     const hasAny=!!(s.sideChat?.items?.length||s.sideChat?.selection);
     const fk=`side-${s.sideAsking?'1':'0'}-${activeId}-${hasAny?'1':'0'}`;
     if(footerState!==fk) {
       footer.innerHTML=sideChatBottom(s);footerState=fk;
       if(prevVal!=null&&$('#side-input'))$('#side-input').value=prevVal;
       if(hadFocus)$('#side-input')?.focus();
     }
     if(reset) body.scrollTop=body.scrollHeight;
     return;
   }
   footer.innerHTML='';footerState='';
   if(!s.panel)return;
   if(s.panel==='context'&&s.ctxEditKey&&$('#panel-body textarea')&&!reset)return;
   if(s.panel==='context')original={...s.room?.context};
   const html=({activity,files:filePanel,diff:changes,context,viewer:fileViewer})[s.panel](s);
   set(body,html,reset);
 };
 function toggle(panel) {
  s.showPanel(s.panel===panel&&!s.taskId?'':panel);
 }
 Object.assign(s.a,{
  activity:()=>toggle('activity'),files:()=>toggle('files'),diff:()=>toggle('diff'),'toggle-panel':()=>s.showPanel(s.panel?'':'activity'),
  'close-panel':()=>{s.wbWide=false;s.showPanel('');},tab:k=>s.showPanel(k),back:()=>s.showPanel('activity'),
  task:id=>s.showPanel('activity',id),'refresh-detail':()=>s.drawPanel(),
  'detail-more':async before=>{
    if(!s.id||!s.taskId||!s.detail)return;
    const {id,taskId,detail:prior}=s;
    const more=await s.api('detail',{id,task_id:taskId,limit:120,before:Number(before)||0});
    if(s.id!==id||s.taskId!==taskId||s.detail!==prior)return;
    const seen=new Set((s.detail.events||[]).map(e=>e.id));
    const older=(more.events||[]).filter(e=>!seen.has(e.id));
    s.detail={...s.detail,events:[...older,...(s.detail.events||[])],events_has_more:more.events_has_more,events_next_before:more.events_next_before};
    set(body,detail(s,s.detail),false);
  },
  'run-signoff-ok':async runId=>{
    const signed=await s.api('run.signoff',{id:s.id,run_id:runId,status:'approved',note:'人工审阅确认通过'});
    s.notice(signed.evidence.verified?'已标记本轮交付验收通过':'已记录人工签收，其他检查仍未通过');
  },
  'run-signoff-reject':runId=>{
    s.rename('退回修订意见','',async note=>{
      await s.api('run.signoff',{id:s.id,run_id:runId,status:'rejected',note:note||'请按审阅意见修订'});
      s.notice('已记录退回修订状态');
    });
  },
  'wb-subtab':tab=>{previewVersion++;if(!s.workbench)s.workbench={};s.workbench.subtab=tab;s.drawPanel(true);},
  'wb-filter':f=>{if(!s.workbench)s.workbench={};s.workbench.filter=f;s.drawPanel(true);},
  'wb-refresh':async()=>{
    const wb=s.workbench,p=wb?.preview,version=++previewVersion;
    const prevVerId=p?.artifact?.current_version_id||'';
    const ref=await s.api('artifacts.refresh',{id:s.id}).catch(()=>({changed:[]}));
    await s.loadWorkbench();
    if(wb!==s.workbench||version!==previewVersion)return;
    const changedCount=ref?.changed?.length||0;
    if(p) {
      const updated=await s.api('artifacts.preview',{id:s.id,relative:p.relative,root:p.root||''});
      if(wb!==s.workbench||version!==previewVersion)return;
      wb.preview=updated;
      const curVer=updated.artifact?.versions?.at(-1);
      const isFileChanged=updated.artifact?.current_version_id&&updated.artifact.current_version_id!==prevVerId;
      wb.syncMsg=isFileChanged
        ? {changed:true,text:`检测到外部保存，已同步生成 v${curVer?.version_no||''}（${shortTime(curVer?.created_at)}）`}
        : {changed:false,text:`已检查外部修改（${shortTime(new Date().toISOString())}），当前内容无变化`};
      s.drawPanel(true);
      s.notice(isFileChanged?`已同步外部修改并生成 v${curVer?.version_no||''}`:'已检查，未检测到新的外部修改');
      return;
    }
    s.notice(changedCount?`检测到 ${changedCount} 项外部编辑并已生成新版本`:'已刷新，未检测到新的外部修改');
  },
  'wb-wide':()=>{s.wbWide=!s.wbWide;s.layout();s.drawPanel(true);},
  'wb-back':()=>{previewVersion++;if(s.workbench){s.workbench.preview=null;s.workbench.syncMsg=null;s.wbAnnDraft={};s.wbFocusAnn='';}s.drawPanel(true);},
  'wb-toggle-md':()=>{s.wbMdRender=s.wbMdRender===false;s.drawPanel(true);},
  'wb-toggle-marks':()=>{s.wbHideMarks=!s.wbHideMarks;s.drawPanel(true);},
  'wb-focus-ann':annId=>{
    s.wbFocusAnn=s.wbFocusAnn===annId?'':annId;
    s.drawPanel(true);
    if(s.wbFocusAnn) $('[data-wb-ann="'+s.wbFocusAnn+'"]',body)?.scrollIntoView({block:'nearest',behavior:'smooth'});
  },
  'wb-seek':secStr=>{
    const el=$('#wb-media-player',body);
    const t=Math.max(0,Number(secStr)||0);
    if(el) {
      el.currentTime=Number.isFinite(el.duration)&&el.duration>0?Math.min(t,el.duration):t;
      el.play?.().catch(()=>{});
    }
  },
  'wb-csv-cell':(ref,_el,e)=>{
    if(!s.wbAnnDraft)s.wbAnnDraft={};
    if(e?.shiftKey&&s.wbCsvAnchor&&s.wbCsvAnchor!==ref) {
      s.wbAnnDraft.range=`${s.wbCsvAnchor}:${ref}`;
    } else {
      s.wbCsvAnchor=ref;
      s.wbAnnDraft.range=ref;
    }
    s.drawPanel(true);
  },
  'wb-preview':async raw=>{
    const info=JSON.parse(decodeURIComponent(raw));
    const wb=s.workbench,version=++previewVersion;
    const res=await s.api('artifacts.preview',{id:s.id,relative:info.relative,root:info.root||''});
    if(wb!==s.workbench||version!==previewVersion||s.panel!=='files')return;
    s.workbench.subtab='files';
    s.workbench.preview=res;
    s.workbench.syncMsg=null;
    s.wbSheetIdx=0;
    s.wbFocusAnn='';
    s.wbCsvAnchor='';
    s.wbAnnDraft={start_line:1,end_line:1,start_sec:0,end_sec:0,page:1,range:'',loc:''};
    s.drawPanel(true);
  },
  'wb-sheet':idx=>{s.wbSheetIdx=Number(idx)||0;s.drawPanel(true);},
  'wb-open-local':async()=>{
    const p=s.workbench?.preview;if(!p)return;
    const r=await s.api('tools.open',{id:s.id,relative:p.relative,root:p.root||''});
    s.notice(`已调用 ${r.openedWith} 打开，保存后点「检测外部修改」同步新版本`);
  },
  'wb-open-menu':(_v,el)=>{
    const p=s.workbench?.preview;if(!p)return;
    showOpenerMenu(el,{openers:p.openers||[],openerId:p.openerId||'system',ruleId:p.ruleId||'',openWithAct:'wb-open-with',locateAct:'wb-locate-preview',copyPath:p.relative,refreshAct:'wb-refresh'});
  },
  'wb-open-with':async appId=>{
    s.closeMenu();
    const p=s.workbench?.preview;if(!p)return;
    const r=await s.api('tools.open',{id:s.id,relative:p.relative,root:p.root||'',app_id:appId});
    s.notice(`已使用 ${r.openedWith} 打开，保存后点「检测外部修改」同步`);
  },
  'wb-locate-preview':()=>{
    s.closeMenu();
    const p=s.workbench?.preview;if(!p)return;
    return s.api('file.open',{id:s.id,relative:p.relative,root:p.root||'',reveal:true});
  },
  'wb-quick-open':async raw=>{
    const info=JSON.parse(decodeURIComponent(raw));
    const r=await s.api('tools.open',{id:s.id,relative:info.relative,root:info.root||''});
    s.notice(`已调用 ${r.openedWith} 打开`);
  },
  'wb-restore':val=>{
    const [artifact_id,version_id,verNo]=String(val).split('|');
    const wb=s.workbench;
    s.confirm(
      `恢复到历史版本${verNo?' v'+verNo:''}？`,
      '系统将先自动检查并备份当前工作区文件（包含尚未登记的外部修改），再基于所选快照生成新版本。原有历史版本与批注全部保留。',
      '确认恢复',
      async()=>{
        const res=await s.api('artifacts.restore',{id:s.id,artifact_id,version_id});
        if(wb!==s.workbench)return;
        await s.a['wb-refresh']();
        s.notice(res?.backed_up_version?`已自动备份当前修改并恢复至 v${verNo||''}`:`已恢复历史快照并登记为新版本`);
      }
    );
  },
  'wb-mark-start':()=>{
    const el=$('#wb-media-player');
    if(!s.wbAnnDraft)s.wbAnnDraft={};
    const raw=Number((el?.currentTime||0).toFixed(1));
    const maxD=Number.isFinite(el?.duration)&&el.duration>0?el.duration:Infinity;
    s.wbAnnDraft.start_sec=Math.max(0,Math.min(raw,maxD));
    if((s.wbAnnDraft.end_sec||0)<s.wbAnnDraft.start_sec) s.wbAnnDraft.end_sec=s.wbAnnDraft.start_sec;
    updateTimeLabels();
  },
  'wb-mark-end':()=>{
    const el=$('#wb-media-player');
    if(!s.wbAnnDraft)s.wbAnnDraft={};
    const raw=Number((el?.currentTime||0).toFixed(1));
    const maxD=Number.isFinite(el?.duration)&&el.duration>0?el.duration:Infinity;
    s.wbAnnDraft.end_sec=Math.max(0,Math.min(raw,maxD));
    if(s.wbAnnDraft.end_sec<(s.wbAnnDraft.start_sec||0)) s.wbAnnDraft.start_sec=s.wbAnnDraft.end_sec;
    updateTimeLabels();
  },
  'wb-clear-region':()=>{if(s.wbAnnDraft){delete s.wbAnnDraft.region;s.drawPanel(true);}},
  'wb-ann-save':async()=>{
    const p=s.workbench?.preview;if(!p)return;
    const comment=$('#wb-ann-text')?.value?.trim();
    if(!comment)return s.notice('请输入批注意见');
    const d=s.wbAnnDraft||{};
    const isMdRendered=p.kind==='markdown'&&s.wbMdRender!==false;
    let anchor={type:'whole'};
    if(p.kind==='audio'||p.kind==='video') {
      const el=$('#wb-media-player');
      const maxD=Number.isFinite(el?.duration)&&el.duration>0?el.duration:Infinity;
      const startSec=Math.max(0,Math.min(Number(d.start_sec||0),maxD));
      const endSec=Math.max(startSec,Math.min(Number(d.end_sec||startSec),maxD));
      anchor={type:'time-range',start_sec:Number(startSec.toFixed(1)),end_sec:Number(endSec.toFixed(1))};
    }
    else if(p.kind==='image'&&d.region?.w) anchor={type:'region',...d.region};
    else if(p.kind==='pdf') anchor={type:'page-region',page:Math.max(1,Number($('#wb-ann-page')?.value||1))};
    else if(p.kind==='spreadsheet') {
      const rng=String($('#wb-ann-cells')?.value||'').trim();
      anchor=rng?{type:'cell-range',range:rng}:{type:'whole',label:'整表批注'};
    }
    else if(p.mode==='external'||(p.mode==='office'&&p.officeKind==='docx')||isMdRendered) {
      const loc=String($('#wb-ann-loc')?.value||'').trim().slice(0,80);
      anchor=loc?{type:'whole',label:loc}:{type:'whole'};
    }
    else if(['code','markdown','document'].includes(p.kind)) {
      const sLine=Math.max(1,Number($('#wb-ann-start')?.value||1));
      const eLine=Math.max(sLine,Number($('#wb-ann-end')?.value||sLine));
      anchor={type:'text-range',start_line:sLine,end_line:eLine,side:'new'};
    }
    const id=s.id;
    await s.api('review.add',{
      id,file:p.relative,root:p.root||'',
      artifact_id:p.artifact?.id||'',version_id:p.artifact?.current_version_id||'',
      anchor,start_line:anchor.start_line||1,end_line:anchor.end_line||1,comment,
    });
    const annotations=await s.api('review.list',{id});
    if(id!==s.id||p!==s.workbench?.preview)return;
    s.room.annotations=annotations;
    s.wbAnnDraft={start_line:1,end_line:1,start_sec:0,end_sec:0,page:1,range:'',loc:''};
    s.drawPanel(true);
    s.notice('已保存产物批注');
  },
  'wb-send-anns':async file=>{
    const id=s.id,p=s.workbench?.preview;
    if(!p||p.relative!==file)return;
    const open=previewAnnotations(s,p).filter(a=>a.status==='open');
    if(!open.length)return s.notice('当前产物没有待发送批注');
    const res=await s.api('review.send',{id:s.id,annotation_ids:open.map(a=>a.id),root:open[0].root||''});
    const annotations=await s.api('review.list',{id});
    if(id!==s.id||p!==s.workbench?.preview)return;
    s.room.annotations=annotations;
    s.showPanel('activity');
    s.notice(`已打包 ${res.sent_count} 条批注派回修订`);
  },
  'wb-add-manifest':async()=>{
    const p=s.workbench?.preview;if(!p)return;
    const cur=s.workbench?.manifest?.items||[];
    if(cur.some(x=>x.artifact_id===p.artifact?.id))return s.notice('该产物已在素材清单中');
    const ver=p.artifact?.versions?.at(-1);
    const next=[...cur,{artifact_id:p.artifact?.id||'',version_id:ver?.version_id||'',version_no:ver?.version_no||1,name:p.name,relative:p.relative,root:p.root||'',kind:p.kind,role:''}];
    if(!await saveManifest(next,s.workbench.manifest?.note||''))return;
    s.notice('已加入素材清单');
  },
  'wb-quick-manifest':async raw=>{
    const info=JSON.parse(decodeURIComponent(raw));
    const wb=s.workbench;
    const reg=await s.api('artifacts.register',{id:s.id,relative:info.relative,root:info.root||''});
    if(wb!==s.workbench)return;
    const art=reg.artifact;
    const cur=s.workbench?.manifest?.items||[];
    const exists=cur.findIndex(x=>x.artifact_id===art.id);
    const ver=art.versions.at(-1);
    const next=exists>=0?cur.filter((_,i)=>i!==exists):[...cur,{artifact_id:art.id,version_id:ver?.version_id||'',version_no:ver?.version_no||1,name:art.name,relative:art.relative,root:art.root||'',kind:art.kind,role:''}];
    if(!await saveManifest(next,s.workbench.manifest?.note||''))return;
    s.notice(exists>=0?'已从素材清单移除':'已加入素材清单');
  },
  'wb-man-up':async idxStr=>{
    const i=Number(idxStr),items=[...(s.workbench?.manifest?.items||[])];
    if(i<=0||i>=items.length)return;
    [items[i-1],items[i]]=[items[i],items[i-1]];
    await saveManifest(items,$('#wb-man-note')?.value??s.workbench.manifest.note);
  },
  'wb-man-down':async idxStr=>{
    const i=Number(idxStr),items=[...(s.workbench?.manifest?.items||[])];
    if(i<0||i>=items.length-1)return;
    [items[i+1],items[i]]=[items[i],items[i+1]];
    await saveManifest(items,$('#wb-man-note')?.value??s.workbench.manifest.note);
  },
  'wb-man-del':async idxStr=>{
    const i=Number(idxStr),items=(s.workbench?.manifest?.items||[]).filter((_,k)=>k!==i);
    await saveManifest(items,$('#wb-man-note')?.value??s.workbench.manifest.note);
  },
  'wb-man-upgrade':async idxStr=>{
    const i=Number(idxStr),items=[...(s.workbench?.manifest?.items||[])];
    const it=items[i];if(!it)return;
    const art=(s.workbench?.registered||[]).find(a=>a.id===it.artifact_id);
    const latest=art?.versions?.at(-1);if(!latest)return;
    items[i]={...it,version_id:latest.version_id,version_no:latest.version_no};
    await saveManifest(items,$('#wb-man-note')?.value??s.workbench.manifest.note);
    s.notice(`已更新「${it.name}」至最新版本 v${latest.version_no}`);
  },
  'wb-man-target-menu':(_,el)=>{
    const cur=s.workbench?.target||'';
    s.pop(el,'<h5>派发给</h5>'+row('wb-man-target-pick','Users','主 Agent 统筹','',checked(!cur))+
      (s.members||[]).map(p=>`<button type="button" class="row" ${act('wb-man-target-pick',p.id)}>${avatar(p,18,s)}<span class="grow clip">${h(p.name)}</span>${p.kind==='api'?'<small>API</small>':''}${checked(cur===p.id)}</button>`).join(''));
  },
  'wb-man-target-pick':v=>{
    if(!s.workbench)s.workbench={};
    s.workbench.target=v||'';
    s.drawPanel(true);
  },
  'wb-man-dispatch':async()=>{
    const note=$('#wb-man-note')?.value||'';
    const target=s.workbench?.target||'';
    const id=s.id;
    if(!await saveManifest(s.workbench?.manifest?.items||[],note,false))return;
    await s.api('manifest.send',{id,target,note});
    if(s.id!==id)return;
    s.showPanel('activity');
    s.notice('已按素材清单派发任务');
  },
  'diff-wide':()=>{s.wbWide=!s.wbWide;s.layout();s.drawPanel(true);},
  'diff-toggle-files':()=>{s.diffFilesCollapsed=!s.diffFilesCollapsed;s.drawPanel(true);},
  'diff-scope-menu':(_,el)=>{
    const wts=s.room?.worktrees||[];
    const activeWt=s.activeWorktree||'';
    const dirs=workspaceDirs(s);
    const curRoot=s.activeRoot&&dirs.includes(s.activeRoot)?s.activeRoot:(dirs[0]||'');
    let html='';
    if(dirs.length>1) {
      html+='<h5>项目目录</h5>'+dirs.map((dir,i)=>row('diff-pick-root','Folder',(i===0?'主目录 · ':'')+base(dir),dir,checked(!activeWt&&dir===curRoot))).join('');
    }
    if(wts.length) {
      html+=(html?'<hr>':'')+'<h5>工作树</h5>'+row('diff-pick-wt','Folder','主工作区','',checked(!activeWt))+
        wts.map(w=>{const m=s.members.find(p=>p.id===w.memberId);return row('diff-pick-wt','GitBranch',m?.name||w.branch,w.id,checked(activeWt===w.id));}).join('');
    }
    if(html) s.pop(el,html);
  },
  'diff-pick-root':dir=>{s.annDraft=null;s.reviewTarget='';s.diff=null;s.activeWorktree='';s.activeRoot=dir||'';s.loadDiff().catch(s.fail);},
  'diff-pick-wt':wt=>{s.annDraft=null;s.reviewTarget='';s.diff=null;s.activeWorktree=wt||'';s.loadDiff().catch(s.fail);},
  'review-target-menu':(_,el)=>{
    const cur=s.reviewTarget||'';
    s.pop(el,'<h5>返工成员</h5>'+row('review-target-pick','Users','主 Agent 分工','',checked(!cur))+
      s.members.map(p=>`<button type="button" class="row" ${act('review-target-pick',p.id)}>${avatar(p,18,s)}<span class="grow clip">${h(p.name)}</span>${p.kind==='api'?'<small>API</small>':''}${checked(cur===p.id)}</button>`).join(''));
  },
  'review-target-pick':v=>{s.reviewTarget=v||'';s.drawPanel(true);},
  'show-run':id=>{s.runFilter=id===s.runs[0]?.id?'':id;s.showPanel('activity');},
  'reload-diff':()=>s.loadDiff(s.diff?.selected_file),
  'wt-patch':async wtId=>{
    const res=await s.api('worktree.patch',{id:s.id,worktree_id:wtId});
    if(!res.patch)return s.notice('该工作树暂无变更补丁');
    await s.copy(res.patch);s.notice('已复制完整 Patch');
  },
  'wt-preview':async wtId=>{
    const id=s.id;
    const prev=await s.api('worktree.preview',{id,worktree_id:wtId});
    if(id!==s.id||wtId!==s.activeWorktree||s.panel!=='diff')return;
    if(prev.empty)return s.notice('该工作树暂无可应用的变更');
    const warn=prev.overlap?.length?`<div class="notice">主工作区以下文件有未提交改动，无法自动覆盖：${h(prev.overlap.join('、'))}</div>`:prev.error?`<div class="notice">${h(prev.error)}</div>`:'';
    s.dialog('wt-apply','将工作树变更应用回主工作区',
      `${warn}<p class="hint">涉及 ${prev.files?.length||0} 个文件。${prev.ok?'已通过 git apply --check 预检。':'预检未通过，未修改主工作区。'}${prev.truncated?'仅显示补丁开头，请先复制完整 Patch 审阅。':''}</p>
      <pre>${h(prev.patch)}</pre>
      <div class="buttons">${B('close-dialog','','取消','','outline','取消')}${prev.ok?B('wt-apply','Check','确认应用回主工作区',wtId+'|'+prev.revision,'primary','确认应用'):''}</div>`);
  },
  'wt-apply':async value=>{
    const [wtId,revision]=value.split('|'),id=s.id;
    s.closeDialog();
    if(wtId!==s.activeWorktree)throw Error('已切换工作树，请重新预检');
    const res=await s.api('worktree.apply',{id,worktree_id:wtId,revision});
    if(id!==s.id)return;
    s.notice(`已安全应用 ${res.appliedFiles} 个文件的变更到主工作区`);
    await s.loadDiff();
  },
  'wt-remove':async wtId=>{
    try {
      await s.api('worktree.remove',{id:s.id,worktree_id:wtId});
      if(s.activeWorktree===wtId)s.activeWorktree='';
      s.notice('已清理独立工作树');await s.loadDiff();
    } catch(e) {
      if(/未整合|拒绝自动清理/.test(e.message)) {
        s.confirm('工作树存在未整合修改',e.message,'仍要强制清理',async()=>{
          await s.api('worktree.remove',{id:s.id,worktree_id:wtId,force:true});
          if(s.activeWorktree===wtId)s.activeWorktree='';
          s.notice('已强制清理独立工作树');await s.loadDiff();
        });
      } else throw e;
    }
  },
  'diff-file':async v=>{if(s.panel!=='diff')s.showPanel('diff');await s.loadDiff(v);},
  'open-file':relative=>s.api('file.open',{id:s.id,relative,root:s.activeRoot||''}),locate:relative=>s.api('file.open',{id:s.id,relative,reveal:true,root:s.activeRoot||''}),
  'attach-diff':async()=>{
    if(s.diffPending||!s.diff?.selected_file||!s.diff.diff)throw Error('请等待所选文件的变更加载完成');
    const id=s.id,diff=s.diff;
    const full=diff.truncated?await s.api('diff',{id,relative:diff.selected_file,full:true,...reviewScope(s)}):diff;
    if(id!==s.id||diff!==s.diff||s.diffPending||full?.selected_file!==diff.selected_file||full?.worktree_id!==diff.worktree_id)
      throw Error('变更来源已切换，请重新选择');
    if(full.truncated||!full.diff)throw Error('无法读取完整 Diff，请改用导出补丁');
    await s.addMaterial({kind:'diff',name:diff.selected_file+'.diff',text:full.diff});
    if(s.small)s.showPanel('');
    $('#composer').focus();
  },
  'ann-open':v=>{
    if(s.diffPending||!s.diff?.selected_file)return;
    const [idxStr,side,lineStr]=String(v||'').split(':');
    const idx=Number(idxStr),line=Number(lineStr);
    const lines=String(s.diff?.diff||'').split('\n');
    const snippet=lines.slice(Math.max(0,idx-1),Math.min(lines.length,idx+2)).join('\n');
    s.annDraft={file:s.diff?.selected_file||'',side:side||'new',line,snippet,text:''};
    s.drawPanel(true);
    $('#ann-text')?.focus();
  },
  'ann-cancel':()=>{s.annDraft=null;s.drawPanel(true);},
  'ann-save':async()=>{
    if(!s.annDraft)return;
    const comment=$('#ann-text')?.value?.trim();
    if(!comment)return s.notice('请输入批注内容');
    const id=s.id;
    await s.api('review.add',{id,...reviewScope(s),file:s.annDraft.file,side:s.annDraft.side,start_line:s.annDraft.line,end_line:s.annDraft.line,
      snippet:s.annDraft.snippet,comment,base_head:s.diff?.head||''});
    if(s.id!==id)return;
    s.annDraft=null;
    s.room.annotations=await s.api('review.list',{id:s.id});
    s.drawPanel(true);s.notice('已添加行级批注');
  },
  'ann-resolve':async annId=>{
    const cur=(s.room?.annotations||[]).find(a=>a.id===annId);
    if(!cur)return;
    const status=cur.status==='resolved'?'open':'resolved';
    const id=s.id;
    await s.api('review.update',{id,annotation_id:annId,status});
    const annotations=await s.api('review.list',{id});
    if(s.id!==id)return;
    s.room.annotations=annotations;
    s.drawPanel(true);
  },
  'ann-del':async annId=>{
    const id=s.id;
    await s.api('review.remove',{id,annotation_id:annId});
    const annotations=await s.api('review.list',{id});
    if(s.id!==id)return;
    s.room.annotations=annotations;
    s.drawPanel(true);
  },
  'review-send':async()=>{
    const owner=s.room?.worktrees?.find(w=>w.id===s.activeWorktree)?.memberId;
    const target=s.reviewTarget||owner||'';
    const sync=!!$('#review-sync')?.checked;
    const id=s.id;
    const annotation_ids=scopeAnnotations(s).filter(a=>a.status==='open').map(a=>a.id);
    if(s.diffPending||!annotation_ids.length)throw Error('请重新核对要发送的批注');
    const scope=reviewScope(s);
    const res=await s.api('review.send',{id,target,sync,annotation_ids,...scope});
    if(s.id!==id)return;
    const annotations=await s.api('review.list',{id});
    if(s.id!==id)return;
    s.room.annotations=annotations;
    const current=reviewScope(s);
    if(s.panel==='diff'&&scope.worktree_id===current.worktree_id&&scope.root===current.root)s.showPanel('activity');
    s.notice(`已打包 ${res.sent_count} 条批注发起返工`);
  },
  'ctx-edit':k=>{
    s.ctxEditKey=k||'';
    s.drawPanel(true);
    const ta=$('[data-ctx-field="'+k+'"]',body);
    if(ta){ta.focus();ta.setSelectionRange(ta.value.length,ta.value.length);}
  },
  'ctx-cancel':()=>{s.ctxEditKey='';s.drawPanel(true);},
  'ctx-save-field':async k=>{
    await s.ensure();
    const id=s.id,node=$('[data-ctx-field="'+k+'"]',body);
    if(!node)return;
    const raw=node.value.trim();
    const fields={[k]:k==='goal'?raw:raw.split('\n').map(x=>x.trim()).filter(Boolean)};
    const expected={[k]:forField(original,k)};
    const result=await s.api('context',{id,fields,expected});
    if(s.id!==id)return;
    s.ctxEditKey='';
    s.mergeContext(result,{[k]:node.value});
    s.notice('已保存');
  },
  'reload-rules':()=>s.loadRules(),
  'preview-rule':idx=>{
    const r=s.projectRules?.[Number(idx)];
    if(!r)return;
    s.dialog('rule-preview',r.name,`<p class="hint">${h(r.scope)} · ${h(r.path)}</p><pre>${h(r.preview)}</pre>`);
  },
  handoff:async taskId=>{
    const pkt=await s.api('handoff.prepare',{id:s.id,task_id:taskId});
    if(!pkt.candidates?.length)return s.notice('会话中没有其他可转交成员，请先添加成员');
    s.handoffDraft=pkt;
    s.dialog('handoff','整理交接包转交其他成员',
      `<p class="hint">原任务：${h(pkt.title)}（原成员：${h(pkt.from_member)} · ${h(label(pkt.status))}）</p>
      <label class="stack">接收成员<select id="handoff-target" class="review-select">${pkt.candidates.map(c=>`<option value="${h(c.id)}">${h(c.name)}${c.kind==='api'?'（API · 将触发材料确认）':''}</option>`).join('')}</select></label>
      <label class="stack">交接内容（发送前可自由删改）<textarea id="handoff-text" rows="8">${h(pkt.text)}</textarea></label>
      <div class="buttons">${B('close-dialog','','取消','','outline','取消')}${B('handoff-send','ArrowUp','确认转交','','primary','确认转交')}</div>`,
      {focus:'#handoff-text'});
  },
  'handoff-send':async()=>{
    const target=$('#handoff-target')?.value;
    const text=$('#handoff-text')?.value?.trim();
    if(!target||!text)return s.notice('请选择接收成员并填写交接内容');
    s.closeDialog();
    await s.api('send',{id:s.id,target,text,ignore_mention:true});
    s.showPanel('activity');s.notice('已交接给替代成员执行');
  },
  'recover-retry':async taskId=>{
    const t=s.detail;
    if(!t)return;
    await s.api('member',{id:s.id,action:'update',member_id:t.member_id,reset:true});
    await s.api('retry',{id:s.id,task_id:taskId});
    s.showPanel('activity');s.runFilter='';s.notice('已新建底层会话并重新执行');
  },
  'save-context':async ()=>{
    await s.ensure();
    const id=s.id,fields={},expected={},sent={};
    for(const [key] of contextKeys){
     const node=$('[data-field="'+key+'"]',body);
     if(!node||node.value===node.defaultValue)continue;
     const value=node.value.trim();
     expected[key]=forField(original,key);
     sent[key]=node.value;
     fields[key]=key==='goal'?value:value.split('\n').filter(Boolean);
    }
    if(!Object.keys(fields).length)return s.notice('没有未保存的改动');
    const result=await s.api('context',{id,fields,expected});
    if(s.id!==id)return;
    s.mergeContext(result,sent);s.notice('状态卡已保存');
  },
  rounds:(_,el)=>s.pop(el, row('round','Activity','当前轮次','',checked(!s.runFilter))+row('round','History','全部轮次','all',checked(s.runFilter==='all'))+
    '<hr>'+s.runs.map((r,i)=>row('round','', '第 '+(s.runs.length-i)+' 轮 · '+r.title,r.id,checked(s.runFilter===r.id))).join('')),
  round:v=>{s.runFilter=v;s.drawPanel(true);},
  filter:(_,el)=>s.pop(el,'<h5>成员</h5>'+row('filter-p','','所有成员','',checked(!s.personFilter))+
    [...new Map([...s.tasks().map(t=>[t.member_id,t.name]),...s.members.map(p=>[p.id,p.name])])].map(([id,n])=>row('filter-p','',n,id,checked(s.personFilter===id))).join('')+
    '<hr><h5>状态</h5>'+row('filter-s','','所有状态','',checked(s.statusFilter===''))+groups.map(([n],i)=>row('filter-s','',n,String(i),checked(s.statusFilter===String(i)))).join('')),
  'filter-p':v=>{s.personFilter=v;s.drawPanel(true);},'filter-s':v=>{s.statusFilter=v;s.drawPanel(true);},
  'viewer-back':()=>s.showPanel(s.lastPanel||'activity'),
  'viewer-wide':()=>{s.wbWide=!s.wbWide;s.layout();s.drawPanel(true);},
  'viewer-tab':tabId=>{
    const hit=(s.viewerTabs||[]).find(t=>t.id===tabId);
    if(!hit)return;
    s.viewerTabId=hit.id;
    s.viewer=hit;
    s.drawPanel(true);
  },
  'viewer-tab-close':tabId=>{
    const list=(s.viewerTabs||[]).filter(t=>t.id!==tabId);
    s.viewerTabs=list;
    if(!list.length) {
      s.viewerTabId='';s.viewer=null;
      s.showPanel(s.lastPanel||'activity');
      return;
    }
    if(s.viewerTabId===tabId) {
      const next=list.at(-1);
      s.viewerTabId=next.id;
      s.viewer=next;
    }
    s.drawPanel(true);
  },
  'viewer-sheet':idx=>{if(s.viewer){s.viewer.sheetIdx=Number(idx)||0;s.drawPanel(true);}},
  'viewer-allow-ext':()=>{if(s.viewer?.ref)return s.openFileInSidebar(s.viewer.ref,{allowExternal:true});},
  'viewer-allow-ext-dir':()=>{if(s.viewer?.ref)return s.openFileInSidebar(s.viewer.ref,{allowExternal:true,allowDir:true});},
  'viewer-locate-ext':()=>{
    const p=s.viewer?.external?.path||s.viewer?.ref;
    if(p)return s.api('file.open',{id:s.id,relative:p,reveal:true,allow_external:true});
  },
  'viewer-toggle-md':()=>{if(s.viewer){s.viewer.mdRender=s.viewer.mdRender===false;s.drawPanel(true);}},
  'viewer-load-full':()=>{if(s.viewer?.ref)return s.openFileInSidebar(s.viewer.ref,{allowExternal:s.viewer.info?.scope==='external',full:true});},
  'viewer-locate':()=>{
    s.closeMenu();
    const info=s.viewer?.info;if(!info)return;
    return s.api('file.open',{id:s.id,relative:info.scope==='project'?info.relative:info.path,reveal:true,root:info.scope==='project'?info.root:'',allow_external:info.scope==='external'});
  },
  'viewer-open':async()=>{
    const info=s.viewer?.info;if(!info)return;
    const r=await s.api('file.open',{id:s.id,relative:info.scope==='project'?info.relative:info.path,reveal:false,root:info.scope==='project'?info.root:'',allow_external:info.scope==='external'});
    if(r?.openedWith) s.notice(`已调用 ${r.openedWith} 打开`);
  },
  'viewer-open-menu':(_v,el)=>{
    const info=s.viewer?.info;if(!info)return;
    showOpenerMenu(el,{openers:info.openers||[],openerId:info.openerId||'system',ruleId:info.ruleId||'',openWithAct:'viewer-open-with',locateAct:'viewer-locate',copyPath:info.path||info.relative});
  },
  'viewer-open-with':async appId=>{
    s.closeMenu();
    const info=s.viewer?.info;if(!info)return;
    const r=await s.api('file.open',{id:s.id,relative:info.scope==='project'?info.relative:info.path,reveal:false,root:info.scope==='project'?info.root:'',allow_external:info.scope==='external',app_id:appId});
    if(r?.openedWith) s.notice(`已使用 ${r.openedWith} 打开`);
  },
  'viewer-zoom':()=>{
    const info=s.viewer?.info;if(!info)return;
    const src=info.mediaUrl||(info.data?`data:${info.mime};base64,${info.data}`:'');
    if(!src)return;
    s.dialog('preview',info.name,`<img alt="${h(info.name)}" src="${h(src)}">`,{extra:!!s.modal});
  },
  'side-clear':async()=>{
    if(!s.id)return;
    const id=s.id,empty=await s.api('side.clear',{id});
    if(s.id!==id)return;
    s.sideChat=empty;
    s.drawPanel(true);
  },
  'side-drop-sel':()=>{
    if(s.sideChat){s.sideChat.selection=null;s.drawPanel(true);}
  },
  'side-copy':id=>{
    const it=(s.sideChat?.items||[]).find(x=>x.id===id);
    if(it?.text) return s.copy(it.text);
  },
  'side-to-main':(id,_el,e)=>{
    e?.stopPropagation?.();
    const it=(s.sideChat?.items||[]).find(x=>x.id===id);
    if(!it?.text)return;
    s.addQuote?.({message_id:'',author:(it.member_name||'侧边追问')+'（侧边结论）',excerpt:it.text.slice(0,1200),comment:''});
    s.notice('已引用到主对话输入框');
    $('#composer')?.focus();
  },
  'side-member-menu':(_,el)=>{
    const eligible=s.members.filter(p=>['codex','pi','api'].includes(p.kind));
    if(!eligible.length)return;
    const cur=s.sideChat?.member_id||eligible.find(p=>p.id===s.thread?.lead_id)?.id||eligible[0].id;
    s.pop(el,'<h5>侧边回答成员</h5>'+eligible.map(p=>`<button type="button" class="row" ${act('side-member-pick',p.id)}>${avatar(p,18,s)}<span class="grow clip">${h(p.name)}</span>${p.kind==='api'?'<small>API</small>':''}${checked(cur===p.id)}</button>`).join(''));
  },
  'side-member-pick':id=>{
    if(!s.sideChat)s.sideChat={items:[],selection:null,member_id:''};
    s.sideChat.member_id=id||'';
    s.drawPanel(true);
  },
  'side-send':async()=>{
    if(s.sideAsking)return;
    const ta=$('#side-input');
    const text=ta?.value?.trim();
    if(!text)return;
    await s.ensure();
    const id=s.id;
    const eligible=s.members.filter(p=>['codex','pi','api'].includes(p.kind));
    const member_id=(eligible.find(p=>p.id===s.sideChat?.member_id)||eligible.find(p=>p.id===s.thread?.lead_id)||eligible[0])?.id||'';
    if(!member_id)return s.notice('请先添加支持只读追问的成员');
    const sel=s.sideChat?.selection||null;
    if(!s.sideChat) s.sideChat={items:[],selection:sel,member_id};
    s.sideChat.member_id=member_id;
    s.sideAsking=true;
    s.drawPanel(true);
    try{
      const next=await s.api('side.ask',{id,text,member_id,selection:sel});
      if(s.id===id){s.sideChat=next;const box=$('#side-input');if(box?.value.trim()===text)box.value='';}
    }catch(err){
      if(s.id!==id)return;
      if(err?.code==='confirm_required'&&err.meta) {
        const m=err.meta;
        s.confirm('确认向外部 API 发送侧边追问',
          `接收服务：${m.member_name}（${m.service} · ${m.model}）\n将附带：${m.has_excerpt?'选中原文摘录':''}${m.has_excerpt&&m.history_turns?' + ':''}${m.history_turns?`最近 ${m.history_turns} 轮侧聊历史`:''}\n请确认不包含敏感内容后再发送。`,
          '确认外发',
          async()=>{
            if(s.id!==id)return;
            s.sideAsking=true;s.drawPanel(true);
            try {
              const okNext=await s.api('side.ask',{id,text,member_id,selection:sel,confirm_external:true});
              if(s.id===id){s.sideChat=okNext;const box=$('#side-input');if(box?.value.trim()===text)box.value='';}
            } finally {
              if(s.id===id)s.sideAsking=false;
              if(s.id===id&&s.panel==='side') s.drawPanel(true);
            }
          });
      } else {
        throw err;
      }
    }finally{
      if(s.id===id)s.sideAsking=false;
      if(s.id===id&&s.panel==='side'){s.drawPanel(true);$('#side-input')?.focus();}
    }
  },
  answer:async (v,button)=>{
    const req=s.detail?.request,id=s.id,task_id=s.taskId;
    const form=button.closest('[data-request]');
    if(!req?.id||!form?.isConnected||form.dataset.request!==req.id)throw Error('提问已更新，请重新核对');
    const text=$('#answer')?.value,attachments=$$('input[name=materials]:checked').map(i=>i.value);
    const includeContext=!!$('#answer-ctx')?.checked;
    const allow=v==='yes'||v==='yes-remember';
    const remember=v==='yes-remember';
    await s.api('answer',{id,task_id,request_id:req.id,allow,remember,text,attachments,includeContext});
    if(s.id!==id||s.taskId!==task_id||s.detail?.request?.id!==req.id)return;
    s.extra=[];s.drawPanel(true);
  },
  option:v=>{$('#answer').value=v;},
  'copy-task':()=>s.copy(s.detail.result||s.detail.instruction),
  'stop-task':task_id=>s.api('stop',{id:s.id,task_id}),
  retry:async task_id=>{
    await s.api('retry',{id:s.id,task_id});s.showPanel('activity');s.runFilter='';
  },
  'open-codex':session_id=>s.api('codex.open',{session_id}),
  'task-send':()=>s.send(true),
  'watch-add':async()=>{
    await s.ensure();
    const sessions=await s.api('codex.sessions');
    s.codexSessions=sessions;
    s.dialog('watch','跟踪 Codex 原会话',
      '<p class="hint">可查看原会话的执行状态，在下一次完成时同步答复或交给 Antigravity 继续。</p>'+
      (sessions.map(t=>row('watch-pick','MessageSquare',t.title,t.id,'<small>'+h(when(t.updated_at))+'</small>')).join('')||'<p>暂无可用的 Codex 会话</p>'));
  },
  'watch-pick':id=>{
    const item=s.codexSessions.find(c=>c.id===id);
    s.dialog('watch','开始跟踪',`<p>${h(item.title)}</p><label class="radio"><input type="checkbox" id="handoff"> 完成后自动交给 Antigravity</label>
    <p class="hint">勾选后会在 Codex 下一次完成时发起实际任务，可能产生用量。</p>
    <textarea id="watch-text" placeholder="交接时附加的要求（可选）"></textarea><div class="buttons">${B('watch-start','Check','开始跟踪',id,'primary','开始跟踪')}</div>`);
  },
  'watch-start':async session_id=>{
    s.watches=await s.api('watch.add',{id:s.id,session_id,handoff:$('#handoff').checked,text:$('#watch-text').value});
    s.closeAll();s.showPanel('activity');
  },
  'watch-detail':id=>{
    const w=s.watches.find(w=>w.watch_id===id);
    s.dialog('watch','会话跟踪',`<b>${h(w.codex_title)}</b><p>${h(label(w.last_codex_state))} · ${w.mode==='handoff'?'完成后自动交棒':'仅同步状态与答复'}</p>
    <p>${h(w.last_error||w.trigger_result||'')}</p><textarea id="watch-text" placeholder="给 Codex 补充要求…"></textarea>
    <div class="buttons">${B('watch-send','ArrowUp','加入原会话队列',id,'primary','发送补充')}</div>
    ${row('open-codex','ExternalLink','打开原会话',w.codex_session_id)+row('watch-check','RefreshCw','立即检查',id)+row('watch-stop','Square','停止跟踪',id)}`);
  },
  'watch-send':async watch_id=>{await s.api('watch.send',{id:s.id,watch_id,text:$('#watch-text').value});s.notice('已加入 Codex 队列');s.closeAll();},
  'watch-check':async watch_id=>{s.watches=await s.api('watch.check',{watch_id});s.a['watch-detail'](watch_id);},
  'watch-stop':async watch_id=>{s.watches=await s.api('watch.cancel',{watch_id});s.closeAll();s.drawPanel();}
 });
}
