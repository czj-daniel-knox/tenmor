import {$,$$,B,act,h,row,shortTime,checked,label,when,avatar} from './kit.js';
import {activity,context,changes,detail,detailBottom,filePanel,panelHead,groups,contextKeys} from './panels.js';
export function mountPanels(s) {
 const body=$('#panel-body'),footer=$('#panel-footer'),head=$('#panel-title');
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
   diffVersion++;s.diffPending=false;detailVersion++;
   if(s.taskId&&$('#task-input'))s.save('task.'+s.taskId,$('#task-input').value);
   s.panel=which;s.taskId=taskId;s.extra=[];s.taskFiles=[];s.detail=null;
   if(which && innerWidth<1080)s.navOpen=false;
   if(!taskId) s.save('hidePanel',!which);
   s.layout();s.drawPanel(true);
   if(which==='diff')s.loadDiff().catch(s.fail);
 };
 s.loadDiff=async(relative='')=>{
   if(!s.id)return;
   const id=s.id,seq=++diffVersion;
   s.diffPending=true;
   const button=$('[data-a=attach-diff]',body);
   if(button)button.disabled=true;
   try{
     const data=await s.api('diff',{id,relative});
     if(s.id!==id||seq!==diffVersion||s.panel!=='diff')return;
     s.diff=data;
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
         const t=await s.api('detail',{id,task_id});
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
   footer.innerHTML='';footerState='';
   if(!s.panel)return;
   if(s.panel==='context'&&$('#panel-body textarea')&&!reset)return;
   if(s.panel==='context')original={...s.room?.context};
   const html=({activity,files:filePanel,diff:changes,context})[s.panel](s);
   set(body,html,reset);
 };
 function toggle(panel) {
  s.showPanel(s.panel===panel&&!s.taskId?'':panel);
 }
 Object.assign(s.a,{
  activity:()=>toggle('activity'),diff:()=>toggle('diff'),'toggle-panel':()=>s.showPanel(s.panel?'':'activity'),
  'close-panel':()=>s.showPanel(''),tab:k=>s.showPanel(k),back:()=>s.showPanel('activity'),
  task:id=>s.showPanel('activity',id),'refresh-detail':()=>s.drawPanel(),
  'show-run':id=>{s.runFilter=id===s.runs[0]?.id?'':id;s.showPanel('activity');},
  'reload-diff':()=>s.loadDiff(s.diff?.selected_file),
  'diff-file':async v=>{if(s.panel!=='diff')s.showPanel('diff');await s.loadDiff(v);},
  'open-file':relative=>s.api('file.open',{id:s.id,relative}),locate:relative=>s.api('file.open',{id:s.id,relative,reveal:true}),
  'attach-diff':async()=>{
    if(s.diffPending||!s.diff?.selected_file||!s.diff.diff)throw Error('请等待所选文件的变更加载完成');
    await s.addMaterial({kind:'diff',name:s.diff.selected_file+'.diff',text:s.diff.diff});
    if(s.small)s.showPanel('');
    $('#composer').focus();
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
  answer:async (v,button)=>{
    const req=s.detail?.request,id=s.id,task_id=s.taskId;
    const form=button.closest('[data-request]');
    if(!req?.id||!form?.isConnected||form.dataset.request!==req.id)throw Error('提问已更新，请重新核对');
    const text=$('#answer')?.value,attachments=$$('input[name=materials]:checked').map(i=>i.value);
    await s.api('answer',{id,task_id,request_id:req.id,allow:v==='yes',text,attachments});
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
