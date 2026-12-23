import {$,$$,B,act,h,row,shortTime,checked,label,when,avatar} from './kit.js';
import {reviewScope,scopeAnnotations,activity,context,changes,detail,detailBottom,filePanel,fileViewer,sideChat,sideChatBottom,panelHead,groups,contextKeys} from './panels.js';
export function mountPanels(s) {
 const body=$('#panel-body'),footer=$('#panel-footer'),head=$('#panel-title');
 body.addEventListener('change',e=>{
   if(['wt-select','root-select'].includes(e.target.id)){s.annDraft=null;s.reviewTarget='';s.diff=null;}
   if(e.target.id==='wt-select'){s.activeWorktree=e.target.value||'';s.loadDiff().catch(s.fail);}
   if(e.target.id==='root-select'){s.activeRoot=e.target.value||'';s.loadDiff().catch(s.fail);}
   if(e.target.id==='rules-root-select'){s.activeRoot=e.target.value||'';s.loadRules().catch(s.fail);}
   if(e.target.id==='side-member-select'){if(!s.sideChat)s.sideChat={items:[],selection:null,member_id:''};s.sideChat.member_id=e.target.value||'';}
   if(e.target.dataset.manRole!==undefined&&s.workbench?.manifest) {
     const idx=Number(e.target.dataset.manRole);
     if(s.workbench.manifest.items[idx]) {
       s.workbench.manifest.items[idx].role=e.target.value||'';
       s.api('manifest.save',{id:s.id,items:s.workbench.manifest.items,note:$('#wb-man-note')?.value??s.workbench.manifest.note}).catch(s.fail);
     }
   }
 });
 // 图片产物拖拽框选局部区域（region 批注锚点）
 let dragOrigin=null;
 body.addEventListener('pointerdown',e=>{
   const stage=e.target.closest?.('[data-wb-image-stage="1"]');
   if(!stage||e.button!==0)return;
   const rect=stage.getBoundingClientRect();
   dragOrigin={stage,rect,x0:Math.max(0,Math.min(100,((e.clientX-rect.left)/rect.width)*100)),y0:Math.max(0,Math.min(100,((e.clientY-rect.top)/rect.height)*100))};
   stage.setPointerCapture?.(e.pointerId);
 });
 body.addEventListener('pointerup',e=>{
   if(!dragOrigin)return;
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
   const id=s.id;
   if(!s.workbench) s.workbench={loading:true,registered:[],workspace:[],manifest:{items:[],note:''},filter:'all',subtab:'files',preview:null};
   else s.workbench.loading=true;
   if(s.panel==='files') s.drawPanel(false);
   try {
     const data=await s.api('artifacts.list',{id});
     if(s.id!==id)return;
     s.workbench={
       ...(s.workbench||{}),
       loading:false,
       registered:data.registered||[],
       workspace:data.workspace||[],
       manifest:data.manifest||{items:[],note:''},
     };
     if(s.panel==='files') s.drawPanel(true);
   } catch(e) {
     if(s.workbench) s.workbench.loading=false;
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
     selection:pendingSel||data.selection||null,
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
 s.openFileInSidebar=async(ref,{allowExternal=false,allowDir=false,full=false}={})=>{
   if(!s.id)return;
   const id=s.id;
   const prev=s.panel&&s.panel!=='viewer'?s.panel:(s.lastPanel||'activity');
   s.lastPanel=prev;
   const normRef=String(ref||'').replace(/^file:\/\/\//i,'').replace(/#L\d+.*$|:\d+.*$/,'').replace(/\//g,'\\').toLowerCase();
   const dirMatch=s.allowedExternalDirs&&[...s.allowedExternalDirs].some(d=>normRef.startsWith(d+'\\'));
   const alreadyAllowed=allowExternal||dirMatch||s.allowedExternalFiles?.has(normRef)||s.allowedExternalFiles?.has(String(ref||'').toLowerCase());
   s.viewer={ref,loading:true,full:!!full,mdRender:true,info:null,external:null,error:''};
   s.showPanel('viewer');
   try{
     const info=await s.api('reference',{id,ref,allow_external:alreadyAllowed,full});
     if(s.id!==id||s.panel!=='viewer')return;
     if(info.scope==='external') {
       if(!s.allowedExternalFiles) s.allowedExternalFiles=new Set();
       s.allowedExternalFiles.add(normRef);
       if(info.path) s.allowedExternalFiles.add(String(info.path).toLowerCase());
       if(allowDir&&info.root) {
         if(!s.allowedExternalDirs) s.allowedExternalDirs=new Set();
         s.allowedExternalDirs.add(String(info.root).replace(/[\\/]+$/,'').toLowerCase());
       }
     }
     s.viewer={ref,loading:false,full:!!full,mdRender:info.kind==='markdown',info,external:null,error:''};
     s.drawPanel(true);
     setTimeout(()=>$('#panel-body .line-selected')?.scrollIntoView({block:'center'}),20);
   }catch(err){
     if(s.id!==id||s.panel!=='viewer')return;
     if(err?.code==='external_file'&&err.meta) {
       s.viewer={ref,loading:false,full:false,mdRender:false,info:null,external:err.meta,error:''};
       s.drawPanel(true);
       return;
     }
     s.viewer={ref,loading:false,full:false,mdRender:false,info:null,external:null,error:err?.message||'无法读取该文件'};
     s.drawPanel(true);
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
     const fk='side-'+(s.sideAsking?'1':'0');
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
   if(s.panel==='context'&&$('#panel-body textarea')&&!reset)return;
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
    const more=await s.api('detail',{id:s.id,task_id:s.taskId,limit:120,before:Number(before)||0});
    const seen=new Set((s.detail.events||[]).map(e=>e.id));
    const older=(more.events||[]).filter(e=>!seen.has(e.id));
    s.detail={...s.detail,events:[...older,...(s.detail.events||[])],events_has_more:more.events_has_more,events_next_before:more.events_next_before};
    set(body,detail(s,s.detail),true);
  },
  'run-signoff-ok':async runId=>{
    await s.api('run.signoff',{id:s.id,run_id:runId,status:'approved',note:'人工审阅确认通过'});
    s.notice('已标记本轮交付验收通过');
  },
  'run-signoff-reject':runId=>{
    s.rename('退回修订意见','',async note=>{
      await s.api('run.signoff',{id:s.id,run_id:runId,status:'rejected',note:note||'请按审阅意见修订'});
      s.notice('已记录退回修订状态');
    });
  },
  'wb-subtab':tab=>{if(!s.workbench)s.workbench={};s.workbench.subtab=tab;s.drawPanel(true);},
  'wb-filter':f=>{if(!s.workbench)s.workbench={};s.workbench.filter=f;s.drawPanel(true);},
  'wb-refresh':async()=>{
    await s.loadWorkbench();
    if(s.workbench?.preview) {
      const p=s.workbench.preview;
      s.workbench.preview=await s.api('artifacts.preview',{id:s.id,relative:p.relative,root:p.root||''});
      s.drawPanel(true);
    }
    s.notice('已刷新产物与外部编辑状态');
  },
  'wb-wide':()=>{s.wbWide=!s.wbWide;s.layout();s.drawPanel(true);},
  'wb-back':()=>{if(s.workbench){s.workbench.preview=null;s.wbAnnDraft={};}s.drawPanel(true);},
  'wb-toggle-md':()=>{s.wbMdRender=s.wbMdRender===false;s.drawPanel(true);},
  'wb-preview':async raw=>{
    const info=JSON.parse(decodeURIComponent(raw));
    const res=await s.api('artifacts.preview',{id:s.id,relative:info.relative,root:info.root||''});
    if(!s.workbench) s.workbench={registered:[],workspace:[],manifest:{items:[],note:''},filter:'all',subtab:'files'};
    s.workbench.subtab='files';
    s.workbench.preview=res;
    s.wbAnnDraft={start_line:1,end_line:1,start_sec:0,end_sec:0,page:1,range:'A1:C5'};
    s.drawPanel(true);
  },
  'wb-open-local':async()=>{
    const p=s.workbench?.preview;if(!p)return;
    const r=await s.api('tools.open',{id:s.id,relative:p.relative,root:p.root||''});
    s.notice(`已调用 ${r.openedWith} 打开，保存后点刷新即可同步新版本`);
  },
  'wb-quick-open':async raw=>{
    const info=JSON.parse(decodeURIComponent(raw));
    const r=await s.api('tools.open',{id:s.id,relative:info.relative,root:info.root||''});
    s.notice(`已调用 ${r.openedWith} 打开`);
  },
  'wb-restore':async val=>{
    const [artifact_id,version_id]=String(val).split('|');
    await s.api('artifacts.restore',{id:s.id,artifact_id,version_id});
    await s.a['wb-refresh']();
    s.notice('已恢复历史快照并登记为新版本');
  },
  'wb-mark-start':()=>{
    const el=$('#wb-media-player');
    if(!s.wbAnnDraft)s.wbAnnDraft={};
    s.wbAnnDraft.start_sec=Number((el?.currentTime||0).toFixed(1));
    if((s.wbAnnDraft.end_sec||0)<s.wbAnnDraft.start_sec) s.wbAnnDraft.end_sec=s.wbAnnDraft.start_sec;
    s.drawPanel(true);
  },
  'wb-mark-end':()=>{
    const el=$('#wb-media-player');
    if(!s.wbAnnDraft)s.wbAnnDraft={};
    s.wbAnnDraft.end_sec=Number((el?.currentTime||0).toFixed(1));
    if(s.wbAnnDraft.end_sec<(s.wbAnnDraft.start_sec||0)) s.wbAnnDraft.start_sec=s.wbAnnDraft.end_sec;
    s.drawPanel(true);
  },
  'wb-clear-region':()=>{if(s.wbAnnDraft){delete s.wbAnnDraft.region;s.drawPanel(true);}},
  'wb-ann-save':async()=>{
    const p=s.workbench?.preview;if(!p)return;
    const comment=$('#wb-ann-text')?.value?.trim();
    if(!comment)return s.notice('请输入批注意见');
    const d=s.wbAnnDraft||{};
    let anchor={type:'whole'};
    if(p.kind==='audio'||p.kind==='video') anchor={type:'time-range',start_sec:Number(d.start_sec||0),end_sec:Number(d.end_sec||d.start_sec||0)};
    else if(p.kind==='image'&&d.region?.w) anchor={type:'region',...d.region};
    else if(p.kind==='pdf') anchor={type:'page-region',page:Math.max(1,Number($('#wb-ann-page')?.value||1))};
    else if(p.kind==='spreadsheet') anchor={type:'cell-range',range:String($('#wb-ann-cells')?.value||'A1').trim()};
    else if(p.mode==='external') {
      const loc=String($('#wb-ann-loc')?.value||'').trim().slice(0,80);
      anchor=loc?{type:'whole',label:loc}:{type:'whole'};
    }
    else if(['code','markdown','document'].includes(p.kind)) {
      const sLine=Math.max(1,Number($('#wb-ann-start')?.value||1));
      const eLine=Math.max(sLine,Number($('#wb-ann-end')?.value||sLine));
      anchor={type:'text-range',start_line:sLine,end_line:eLine,side:'new'};
    }
    await s.api('review.add',{
      id:s.id,file:p.relative,root:p.root||'',
      artifact_id:p.artifact?.id||'',version_id:p.artifact?.current_version_id||'',
      anchor,start_line:anchor.start_line||1,end_line:anchor.end_line||1,comment,
    });
    s.room.annotations=await s.api('review.list',{id:s.id});
    s.wbAnnDraft={start_line:1,end_line:1,start_sec:0,end_sec:0,page:1,range:'A1:C5'};
    s.drawPanel(true);
    s.notice('已保存产物批注');
  },
  'wb-send-anns':async file=>{
    const open=(s.room?.annotations||[]).filter(a=>a.status==='open'&&a.file===file);
    if(!open.length)return s.notice('当前产物没有待发送批注');
    const res=await s.api('review.send',{id:s.id,annotation_ids:open.map(a=>a.id),root:open[0].root||''});
    s.room.annotations=await s.api('review.list',{id:s.id});
    s.showPanel('activity');
    s.notice(`已打包 ${res.sent_count} 条批注派回修订`);
  },
  'wb-add-manifest':async()=>{
    const p=s.workbench?.preview;if(!p)return;
    const cur=s.workbench?.manifest?.items||[];
    if(cur.some(x=>x.relative===p.relative))return s.notice('该产物已在素材清单中');
    const ver=p.artifact?.versions?.at(-1);
    const next=[...cur,{artifact_id:p.artifact?.id||'',version_id:ver?.version_id||'',version_no:ver?.version_no||1,name:p.name,relative:p.relative,root:p.root||'',kind:p.kind,role:''}];
    s.workbench.manifest=await s.api('manifest.save',{id:s.id,items:next,note:s.workbench?.manifest?.note||''});
    s.drawPanel(true);s.notice('已加入素材清单');
  },
  'wb-quick-manifest':async raw=>{
    const info=JSON.parse(decodeURIComponent(raw));
    const reg=await s.api('artifacts.register',{id:s.id,relative:info.relative,root:info.root||''});
    const art=reg.artifact;
    const cur=s.workbench?.manifest?.items||[];
    const exists=cur.findIndex(x=>x.relative===art.relative);
    const ver=art.versions.at(-1);
    const next=exists>=0?cur.filter((_,i)=>i!==exists):[...cur,{artifact_id:art.id,version_id:ver?.version_id||'',version_no:ver?.version_no||1,name:art.name,relative:art.relative,root:art.root||'',kind:art.kind,role:''}];
    s.workbench.manifest=await s.api('manifest.save',{id:s.id,items:next,note:s.workbench?.manifest?.note||''});
    s.drawPanel(true);s.notice(exists>=0?'已从素材清单移除':'已加入素材清单');
  },
  'wb-man-up':async idxStr=>{
    const i=Number(idxStr),items=[...(s.workbench?.manifest?.items||[])];
    if(i<=0||i>=items.length)return;
    [items[i-1],items[i]]=[items[i],items[i-1]];
    s.workbench.manifest=await s.api('manifest.save',{id:s.id,items,note:$('#wb-man-note')?.value??s.workbench.manifest.note});
    s.drawPanel(true);
  },
  'wb-man-down':async idxStr=>{
    const i=Number(idxStr),items=[...(s.workbench?.manifest?.items||[])];
    if(i<0||i>=items.length-1)return;
    [items[i+1],items[i]]=[items[i],items[i+1]];
    s.workbench.manifest=await s.api('manifest.save',{id:s.id,items,note:$('#wb-man-note')?.value??s.workbench.manifest.note});
    s.drawPanel(true);
  },
  'wb-man-del':async idxStr=>{
    const i=Number(idxStr),items=(s.workbench?.manifest?.items||[]).filter((_,k)=>k!==i);
    s.workbench.manifest=await s.api('manifest.save',{id:s.id,items,note:$('#wb-man-note')?.value??s.workbench.manifest.note});
    s.drawPanel(true);
  },
  'wb-man-dispatch':async()=>{
    const note=$('#wb-man-note')?.value||'';
    const target=$('#wb-man-target')?.value||'';
    await s.api('manifest.save',{id:s.id,items:s.workbench?.manifest?.items||[],note});
    await s.api('manifest.send',{id:s.id,target,note});
    s.showPanel('activity');
    s.notice('已按素材清单派发任务');
  },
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
    await s.api('review.update',{id:s.id,annotation_id:annId,status});
    s.room.annotations=await s.api('review.list',{id:s.id});
    s.drawPanel(true);
  },
  'ann-del':async annId=>{
    await s.api('review.remove',{id:s.id,annotation_id:annId});
    s.room.annotations=await s.api('review.list',{id:s.id});
    s.drawPanel(true);
  },
  'review-send':async()=>{
    const target=$('#review-target')?.value||'';
    const sync=!!$('#review-sync')?.checked;
    s.reviewTarget=target;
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
  'viewer-allow-ext':()=>{if(s.viewer?.ref)return s.openFileInSidebar(s.viewer.ref,{allowExternal:true});},
  'viewer-allow-ext-dir':()=>{if(s.viewer?.ref)return s.openFileInSidebar(s.viewer.ref,{allowExternal:true,allowDir:true});},
  'viewer-locate-ext':()=>{
    const p=s.viewer?.external?.path||s.viewer?.ref;
    if(p)return s.api('file.open',{id:s.id,relative:p,reveal:true,allow_external:true});
  },
  'viewer-toggle-md':()=>{if(s.viewer){s.viewer.mdRender=!s.viewer.mdRender;s.drawPanel(true);}},
  'viewer-load-full':()=>{if(s.viewer?.ref)return s.openFileInSidebar(s.viewer.ref,{allowExternal:s.viewer.info?.scope==='external',full:true});},
  'viewer-locate':()=>{
    const info=s.viewer?.info;if(!info)return;
    return s.api('file.open',{id:s.id,relative:info.scope==='project'?info.relative:info.path,reveal:true,root:info.scope==='project'?info.root:'',allow_external:info.scope==='external'});
  },
  'viewer-open':()=>{
    const info=s.viewer?.info;if(!info)return;
    return s.api('file.open',{id:s.id,relative:info.scope==='project'?info.relative:info.path,reveal:false,root:info.scope==='project'?info.root:'',allow_external:info.scope==='external'});
  },
  'viewer-zoom':()=>{
    const info=s.viewer?.info;if(!info?.data)return;
    s.dialog('preview',info.name,`<img alt="${h(info.name)}" src="data:${h(info.mime)};base64,${h(info.data)}">`,{extra:!!s.modal});
  },
  'side-clear':async()=>{
    if(!s.id)return;
    s.sideChat=await s.api('side.clear',{id:s.id});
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
  'side-send':async()=>{
    if(s.sideAsking)return;
    const ta=$('#side-input');
    const text=ta?.value?.trim();
    if(!text)return;
    await s.ensure();
    const id=s.id;
    const member_id=$('#side-member-select')?.value||s.sideChat?.member_id||s.thread?.lead_id||'';
    const sel=s.sideChat?.selection||null;
    if(!s.sideChat) s.sideChat={items:[],selection:sel,member_id};
    s.sideChat.member_id=member_id;
    s.sideAsking=true;
    ta.value='';
    s.drawPanel(true);
    try{
      const next=await s.api('side.ask',{id,text,member_id,selection:sel});
      if(s.id===id) s.sideChat=next;
    }catch(err){
      if(err?.code==='confirm_required'&&err.meta) {
        const m=err.meta;
        s.confirm('确认向外部 API 发送侧边追问',
          `接收服务：${m.member_name}（${m.service} · ${m.model}）\n将附带：${m.has_excerpt?'选中原文摘录':''}${m.has_excerpt&&m.history_turns?' + ':''}${m.history_turns?`最近 ${m.history_turns} 轮侧聊历史`:''}\n请确认不包含敏感内容后再发送。`,
          '确认外发',
          async()=>{
            s.sideAsking=true;s.drawPanel(true);
            try {
              const okNext=await s.api('side.ask',{id,text,member_id,selection:sel,confirm_external:true});
              if(s.id===id) s.sideChat=okNext;
            } finally {
              s.sideAsking=false;
              if(s.id===id&&s.panel==='side') s.drawPanel(true);
            }
          });
      } else {
        throw err;
      }
    }finally{
      s.sideAsking=false;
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
