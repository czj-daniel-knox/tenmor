import {permissionMenu,strategyMenu} from './controls.js';
import {capability,permissionPresets,effectiveApproval} from '../policy.mjs';
import {$,$$,act,B,I,row,h,base,avatar,modelFull,levelName,effortLabel,effectiveEffort,checked,textInput,when,label,empty} from './kit.js';
import {preferences,settings,connForm,discoverResultsHtml,usage,permissions} from './settings.js';

 const arrow=I('ChevronRight',14);
 const backArrow=I('ChevronLeft',14);
 const triggerKey=el=>el?.dataset?.a?el.dataset.a+':'+(el.dataset.v||''):'';
 export function mountDialogs(s) {
  const layer=$('#modal-layer'),extra=$('#extra-layer'),pop=$('#menu-layer');
  s.closeMenu=()=>{clearTimeout(s.picking?.hideTimer);if(s.picking)s.picking.subEl=null;pop.replaceChildren();s.menu='';s.menuTrigger='';};
 s.closeDialog=()=>{
   if(extra.children.length){extra.replaceChildren();s.extraDialog='';return;}
   layer.replaceChildren();s.modal='';s.returnFocus?.focus?.({preventScroll:true});
 };
 s.closeAll=()=>{s.closeMenu();extra.replaceChildren();s.extraDialog='';s.closeDialog();};
 s.dialog=(name,title,body,opt={})=>{
   s.closeMenu();
   if(!opt.keep)$('#toast')?.classList.remove('show');
   const box=opt.extra?extra:layer;
   if(!s.modal)s.returnFocus=document.activeElement;
   if(opt.extra)s.extraDialog=name;
   else{s.modal=name;extra.replaceChildren();s.extraDialog='';}
   const top=$('.scroll',box)?.scrollTop||0;
   box.innerHTML=`<div class="shade"><div tabindex="-1" class="modal ${name}" role="dialog" aria-modal="true" aria-label="${h(title||'设置')}">
     ${title?`<header><h3>${h(title)}</h3>${B('close-dialog','X','关闭')}</header><div class="modal-content scroll">${body}</div>`:body}
   </div></div>`;
   if(opt.keep && $('.scroll',box))$('.scroll',box).scrollTop=top;
   const focus=$(opt.focus||'.modal',box);
   focus?.focus({preventScroll:true});if(focus?.select)focus.select();
 };
 s.pop=(el,html,cls='',name='menu')=>{
   const r=el?.getBoundingClientRect()||{left:20,top:40,bottom:60,right:40};
   clearTimeout(s.picking?.hideTimer);
   s.menu=name;s.menuTrigger=triggerKey(el);
   pop.innerHTML=`<div class="popover ${cls}" role="dialog">${html}</div>`;
   const menu=pop.firstElementChild;
   const x=Math.max(8,Math.min(innerWidth-menu.offsetWidth-8,Math.min(r.left,r.right-menu.offsetWidth/5)));
   const above=r.top>innerHeight*.55&&r.top>menu.offsetHeight;
   const y=Math.max(8,Math.min(innerHeight-menu.offsetHeight-8,above?r.top-menu.offsetHeight-6:r.bottom+6));
   Object.assign(menu.style,{left:x+'px',top:y+'px'});
   return menu;
 };
 s.confirm=(title,detail,yes,callback)=>{
   s.confirmAction=callback;
   s.dialog('confirm',title,`<p>${h(detail)}</p><div class="buttons">${B('close-dialog','','取消','','outline','取消')+B('confirm','',yes,'','primary',yes)}</div>`,{extra:!!s.modal});
 };
 s.rename=(title,value,fn)=>{
   s.onRename=fn;
   s.dialog('rename',title,`<form id="rename-form">${textInput('rename',title,value)}<div class="buttons"><button type="submit" class="primary">保存</button></div></form>`,{extra:!!s.modal,focus:'#rename'});
 };
 s.prefs=(key='general')=>{
   if(s.plugin)return s.api('desktop',{id:s.id,settings:'connections'}).catch(s.fail);
   const keep=s.modal==='prefs'&&s.prefKey===key;
   s.prefKey=key;
   s.dialog('prefs-window','',preferences(s,key),{keep});
   s.modal='prefs';
   if(key==='storage'&&!s.storage)s.api('storage').then(data=>{s.storage=data;if(s.modal==='prefs'&&s.prefKey==='storage')s.prefs('storage');}).catch(s.fail);
   if(key==='tools'&&!s.localTools)s.api('tools.list').then(data=>{s.localTools=data;if(s.modal==='prefs'&&s.prefKey==='tools')s.prefs('tools');}).catch(s.fail);
   if(key==='usage'&&!s.usageRequested)s.refreshUsage().catch(s.fail);
 };
 s.refreshUsage=async(force=false)=>{
   s.usageRequested=true;s.usageLoading=true;
   if(s.modal==='prefs'&&s.prefKey==='usage')s.prefs('usage');
   if(s.modal==='usage')s.dialog('usage','多 Agent 额度与 API 消耗',usage(s),{keep:true});
   try{
     const result=await s.api('usage',{force,range:s.ledgerRange||'week'});
     s.usage=result.items||[];
     s.usageDetail=result;
     if(result.ledger?.range===(s.ledgerRange||'week'))s.ledger=result.ledger;
   }finally{
     s.usageLoading=false;
     if(s.modal==='prefs'&&s.prefKey==='usage')s.prefs('usage');
     if(s.modal==='usage')s.dialog('usage','多 Agent 额度与 API 消耗',usage(s),{keep:true});
     s.compose();
   }
 };
 s.showMembers=()=>{
   s.dialog('members','本次会话成员',`<div class="member-list">${s.members.map(p=>{
     const c=s.conn(p),lead=s.thread.lead_id===p.id;
     return `<div class="member-line">${avatar(p,30,s)}
       <div class="grow"><div class="person-name"><strong class="clip">${h(p.name)}</strong>${lead?'<small>主 Agent</small>':p.id===s.thread.pending_lead_id?'<small>下一轮主持</small>':''}${B('rename-member','Pencil','修改称呼',p.id,'tiny','',13)}</div>
       <button class="member-model" ${act('member-model',p.id)}><span class="clip">${h(!c||c.disabled?'连接已移除':(p.name!==c.name?c.name+' · ':'')+modelFull(p,c))}</span>${I('ChevronDown',12)}</button>
       ${p.kind==='api'?'<small>API 模型 · 仅提供分析与建议</small>':''}
       </div>${B('mention','AtSign','直接提及',p.id)+B('member-more','Ellipsis','成员操作',p.id)}</div>`;
   }).join('')}</div>
   ${s.busy?'<p class="hint">当前轮沿用开始时的成员和模型。修改从下一轮生效。</p>':''}
   <div class="split">${B('add-member','Plus','添加成员','','outline','添加成员')}${B('connections','Plug','管理连接','','compact','管理连接')}</div>`);
 };
 s.changeMember=async(op,redraw=true)=>{
   const thread=await s.api('member',{id:s.id,...op});
   s.refreshThreads(thread);
   if(redraw)s.showMembers();
   if(s.busy && ['lead','update','remove'].includes(op.action))s.notice('修改将在下一轮生效');
 };
 s.models=(el,p,c,isDefault=false)=>{
   if(!c||c.disabled)return s.notice('请先恢复该连接');
   clearTimeout(s.picking?.hideTimer);
   const list=c.models||[];
   const curEffort=effectiveEffort(p,c);
   const listHtml=`<h5>${h(c.name)} · 可用模型</h5>
    <div class="model-scroll">${list.map((m,i)=>{
      const active=m.id===p?.model,hasLevels=!!m.levels?.length;
      return `<button type="button" class="model-item ${active?'active-model':''}" ${act('model-item',i)} data-idx="${i}" title="${h(m.id)}">${avatar(c,17,s)}<span class="clip grow">${h(m.name||m.id)}</span>${active&&curEffort?'<small class="cur-effort">'+h(effortLabel(m,curEffort))+'</small>':''}${checked(active)}${hasLevels?arrow:''}</button>`;
    }).join('')||'<p class="hint">没有可用模型，请先在设置中检测连接。</p>'}</div>
    ${row('connections','SlidersHorizontal','管理连接')+(!isDefault&&['codex','antigravity'].includes(c.kind)?row('usage','Activity','查看剩余额度'):'')}`;
   const menu=s.pop(el,listHtml,'model-pop','models');
   s.picking={p,c,isDefault,anchorEl:el,mainEl:menu,subEl:null,hoverIdx:-1,hideTimer:null,narrowMode:false,listHtml};
   s.bindModelMenuEvents();
 };
 s.bindModelMenuEvents=()=>{
   const pk=s.picking;if(!pk?.mainEl)return;
   const clearHide=()=>{clearTimeout(pk.hideTimer);pk.hideTimer=null;};
   const scheduleHide=()=>{clearHide();pk.hideTimer=setTimeout(()=>s.hideEffortSub(),150);};
   const scroll=$('.model-scroll',pk.mainEl);
   scroll?.addEventListener('pointerleave',e=>{if(e.pointerType==='mouse')scheduleHide();});
   for(const b of $$('.model-item',pk.mainEl)){
     b.onpointerenter=e=>{
       if(e.pointerType!=='mouse'||innerWidth<=540)return;
       clearHide();
       const idx=+b.dataset.v;
       const m=pk.c.models?.[idx];
       if(m?.levels?.length) s.showEffortSub(idx,b);
       else{pk.hoverIdx=idx;pk.model=m;s.hideEffortSub(false);$$('.model-item',pk.mainEl).forEach((n,i)=>n.classList.toggle('hovered',i===idx));}
     };
   }
   for(const r of $$('.model-pop > .row',pk.mainEl)){
     r.onpointerenter=e=>{if(e.pointerType==='mouse'){clearHide();s.hideEffortSub();}};
   }
 };
 s.hideEffortSub=(clearHover=true)=>{
   const pk=s.picking;if(!pk)return;
   clearTimeout(pk.hideTimer);pk.hideTimer=null;
   if(pk.subEl){pk.subEl.remove();pk.subEl=null;}
   if(clearHover&&pk.mainEl)$$ ('.model-item',pk.mainEl).forEach(n=>n.classList.remove('hovered'));
 };
 s.effortRowsHtml=m=>{
   const {p,c}=s.picking;
   const cur=p?.model===m.id?effectiveEffort(p,c):'';
   return (m.levels||[]).map(v=>{
     const isCur=!!cur&&v===cur;
     return `<button type="button" class="row effort-item ${isCur?'chosen':''}" ${act('level',v)}><span class="grow clip">${h(effortLabel(m,v))}</span>${checked(isCur)}</button>`;
   }).join('');
 };
 s.showEffortSub=(index,itemEl)=>{
   const pk=s.picking;if(!pk?.mainEl)return;
   const m=pk.c.models?.[index];if(!m?.levels?.length){s.hideEffortSub();return;}
   pk.model=m;pk.hoverIdx=index;
   $$('.model-item',pk.mainEl).forEach((b,i)=>b.classList.toggle('hovered',i===index));
   let sub=pk.subEl;
   if(!sub){
     sub=document.createElement('div');
     sub.className='popover effort-pop';
     sub.setAttribute('role','menu');
     sub.onpointerenter=()=>{clearTimeout(pk.hideTimer);pk.hideTimer=null;};
     sub.onpointerleave=e=>{if(e.pointerType==='mouse'){clearTimeout(pk.hideTimer);pk.hideTimer=setTimeout(()=>s.hideEffortSub(),150);}};
     pop.appendChild(sub);
     pk.subEl=sub;
   }
   sub.innerHTML=`<h5>推理强度</h5>${s.effortRowsHtml(m)}`;
   const mr=pk.mainEl.getBoundingClientRect();
   const br=(itemEl||$$('.model-item',pk.mainEl)[index])?.getBoundingClientRect()||mr;
   const sw=sub.offsetWidth||180,sh=sub.offsetHeight||160;
   const rightX=mr.right+6,leftX=mr.left-sw-6;
   const x=rightX+sw<=innerWidth-8?rightX:leftX>=8?leftX:Math.max(8,innerWidth-sw-8);
   const y=Math.max(8,Math.min(innerHeight-sh-8,br.top-6));
   Object.assign(sub.style,{left:x+'px',top:y+'px'});
 };
 s.showEffortInline=index=>{
   const pk=s.picking;if(!pk?.mainEl)return;
   const m=pk.c.models?.[index];if(!m?.levels?.length)return;
   pk.model=m;pk.hoverIdx=index;pk.narrowMode=true;
   s.hideEffortSub();
   pk.mainEl.innerHTML=`<button type="button" class="row model-back" ${act('model-back')}>${backArrow}<span class="grow clip">${h(m.name||m.id)}</span></button><hr><h5>推理强度</h5><div class="model-scroll">${s.effortRowsHtml(m)}</div>`;
   const mr=pk.mainEl.getBoundingClientRect();
   if(mr.bottom>innerHeight-8)pk.mainEl.style.top=Math.max(8,innerHeight-pk.mainEl.offsetHeight-8)+'px';
 };
 s.saveConfig=async patch=>{s.config=await s.api('config',patch);s.applyTheme();s.compose();if(s.modal==='prefs')s.prefs(s.prefKey);};
 s.saveConnection=async form=>{
   const {id,kind}=form.dataset;
   const env=$('#connection-electron-node')?.checked?{ELECTRON_RUN_AS_NODE:'1'}:{};
   const pIn=$('#connection-price-in')?.value, pOut=$('#connection-price-out')?.value, pCache=$('#connection-price-cache')?.value, pCur=$('#connection-price-cur')?.value;
   const pricing=kind==='api'?((pIn||pOut)?{inputPer1M:Number(pIn||0),outputPer1M:Number(pOut||0),...(pCache!==''&&pCache!=null?{cachePer1M:Number(pCache)}:{}),currency:pCur||'CNY'}:null):undefined;
   const connection={id:id||undefined,kind,name:$('#connection-name')?.value,url:$('#connection-url')?.value,secret:$('#connection-key')?.value,
     ...(pricing!==undefined?{pricing}:{}),
     executable:$('#connection-exe')?.value,args:$('#connection-args')?.value.split('\n').map(s=>s.trim()).filter(Boolean),
     ...(kind==='acp'?{env}:{}),transport:$('input[name=transport]:checked')?.value};
   await s.api('connection.save',{connection});s.closeDialog();await s.reload();s.prefs('connections');s.notice('连接已保存');
 };
 let discoverSeq=0,discoverTimer=null;
 s.runDiscover=async({query='',force=false,includeRegistry=false}={})=>{
   const seq=++discoverSeq;
   const listEl=$('#agent-discover-list');
   if(listEl&&force) listEl.innerHTML=discoverResultsHtml([],true);
   const items=await s.api('agent.discover',{query,force,include_registry:includeRegistry||!!s.discoverWithRegistry}).catch(e=>{
     if(seq===discoverSeq&&listEl) listEl.innerHTML=`<div class="notice">${h(e.message)}</div>`;
     return null;
   });
   if(!items||seq!==discoverSeq) return;
   s.discoverItems=items;
   const box=$('#agent-discover-list');
   if(box) box.innerHTML=discoverResultsHtml(items,false);
 };
 s.bindDiscoverInput=()=>{
   const q=$('#agent-discover-q');
   if(!q)return;
   q.oninput=()=>{
     clearTimeout(discoverTimer);
     discoverTimer=setTimeout(()=>s.runDiscover({query:q.value.trim()}).catch(s.fail),120);
   };
   s.runDiscover({query:''}).catch(s.fail);
 };
 pop.addEventListener('change',async e=>{
   const sel=e.target.closest('select[data-member-approval]');
   if(!sel||!s.id)return;
   const member_id=sel.dataset.memberApproval;
   const approval_policy=sel.value||'inherit';
   try{
     await s.changeMember({action:'update',member_id,approval_policy},false);
     const menu=$('.popover.permission');
     if(menu) menu.innerHTML=permissionMenu(s);
     s.notice('已更新该成员权限策略');
   }catch(err){s.fail(err);}
 });
 layer.addEventListener('change',async e=>{
   const ruleSel=e.target.closest('select[data-tool-rule]');
   if(!ruleSel)return;
   try{
     s.localTools=await s.api('tools.save',{overrides:{[ruleSel.dataset.toolRule]:ruleSel.value}});
     s.notice('已更新默认本地打开器');
   }catch(err){s.fail(err);}
 });
 for(const [key]of settings)s.a['prefs-'+key]=()=>s.prefs(key);
 for(const theme of ['light','dark','system'])s.a['theme-'+theme]=()=>s.saveConfig({theme});
 Object.assign(s.a,{
  'close-dialog':()=>s.closeDialog(),confirm:async()=>{s.closeDialog();await s.confirmAction();},
  members:async()=>{await s.ensure();s.showMembers();},
  'add-member':(_,el)=>s.pop(el,'<h5>添加成员</h5>'+s.connections.filter(c=>!c.disabled).map(c=>`<button class="row" ${act('join',c.id)}>${avatar(c,19,s)}<span class="grow clip">${h(c.name)}</span><small>${c.kind==='api'?'API':'本机'}</small>${I('Plus',14)}</button>`).join('')+'<hr>'+row('connections','Plug','管理连接')),
  join:id=>s.changeMember({action:'add',connection_id:id}),
  'rename-member':id=>s.rename('修改会话内的称呼',s.members.find(p=>p.id===id).name,name=>s.changeMember({action:'update',member_id:id,name})),
  'member-more':(id,el)=>{
    const p=s.members.find(m=>m.id===id);
    s.pop(el,(p.kind!=='api'&&(id!==s.thread.lead_id||s.thread.pending_lead_id)?row('lead','Check','设为主 Agent',id):'')+
     row('rename-member','Pencil','修改称呼',id)+(p.kind==='codex'&&p.session_id?row('open-codex','ExternalLink','打开原会话',p.session_id):'')+
     (p.session_id?row('reset-member','RotateCcw','新建底层会话',id):'')+
     (id!==s.thread.lead_id?row('remove-member','Trash2','移出会话',id,'','danger'):''));
  },
  lead:id=>s.changeMember({action:'lead',member_id:id}),
  'reset-member':id=>s.confirm('新建底层会话','该成员将使用新的上下文，协作室记录会保留。','继续',()=>s.changeMember({action:'update',member_id:id,reset:true})),
  'remove-member':id=>s.confirm('移出成员','该成员的历史任务和回复会保留。','移出',()=>s.changeMember({action:'remove',member_id:id})),
  'member-model':(id,el)=>{const p=s.members.find(m=>m.id===id);s.models(el,p,s.conn(p));},
  model:async(id,el)=>{if(!s.id){await s.ensure();el=$('[data-a=model]');}s.models(el,s.lead,s.conn(s.lead));},
  'model-item':(index,el)=>{
    const idx=+index,m=s.picking?.c?.models?.[idx];
    if(!m)return;
    s.picking.model=m;
    if(!m.levels?.length)return s.a.level('');
    if(innerWidth>540)s.showEffortSub(idx,el);
    else s.showEffortInline(idx);
  },
  'model-back':()=>{
    const pk=s.picking;if(!pk?.mainEl)return;
    pk.narrowMode=false;
    pk.mainEl.innerHTML=pk.listHtml;
    s.bindModelMenuEvents();
  },
  level:async effort=>{
    const {p,c,isDefault,model}=s.picking;s.closeMenu();
    if(isDefault){await s.api('connection.save',{connection:{id:c.id,defaultModel:model.id,defaultEffort:effort}});await s.reload();s.prefs('connections');}
    else await s.changeMember({action:'update',member_id:p.id,model:model.id,effort},s.modal==='members');
  },
  settings:()=>s.prefs(),connections:()=>s.prefs('connections'),
  'refresh-model':async id=>{
    s.refreshing=id;s.prefs('connections');
    try{const r=await s.api('connection.refresh',{connection_id:id});s.notice(r.error||'模型列表已刷新');}
    finally{s.refreshing='';await s.reload();if(s.modal==='prefs')s.prefs('connections');}
  },
  'default-model':(id,el)=>{const c=s.connections.find(c=>c.id===id);s.models(el,{model:c.defaultModel,effort:c.defaultEffort},c,true);},
  'default-lead':(_,el)=>s.pop(el,s.connections.filter(c=>!c.disabled&&c.kind!=='api').map(c=>row('save-lead','',c.name,c.id,checked(c.id===s.config.lead_provider))).join('')),
  'save-lead':id=>s.saveConfig({lead_provider:id}),
  'default-dir':async()=>{const picked=await s.api('pick');if(picked.path)await s.saveConfig({default_workspace:picked.path});},
  'default-permission':v=>s.saveConfig({permission_mode:v}),
  'default-approval':v=>s.saveConfig({approval_policy:v}),
  'default-model-open':()=>s.prefs('connections'),
  'add-conn':kind=>{
    s.discoverWithRegistry=false;
    s.dialog('conn',kind==='acp'?'搜索并添加本地 Agent':'添加连接',connForm(null,kind),{extra:true,focus:kind==='acp'?'#agent-discover-q':'#connection-name'});
    if(kind==='acp') s.bindDiscoverInput();
  },
  'discover-rescan':()=>s.runDiscover({query:$('#agent-discover-q')?.value?.trim()||'',force:true}),
  'discover-registry':()=>{
    s.discoverWithRegistry=true;
    s.notice('正在加载官方 ACP 目录…');
    return s.runDiscover({query:$('#agent-discover-q')?.value?.trim()||'',includeRegistry:true});
  },
  'discover-connect':async id=>{
    const item=(s.discoverItems||[]).find(x=>x.id===id);
    if(!item||!item.executable)return s.notice('未找到该 Agent 的可执行程序');
    const saved=await s.api('connection.save',{connection:{kind:'acp',name:item.name,executable:item.executable,args:item.args||[],env:item.env||{}}});
    s.closeDialog();
    await s.reload();
    s.prefs('connections');
    s.notice(`已添加 ${item.name}，正在检测连接与模型…`);
    await s.a['refresh-model'](saved.id);
  },
  'discover-fill':id=>{
    const item=(s.discoverItems||[]).find(x=>x.id===id);
    if(!item)return;
    const det=$('#manual-acp-box');
    if(det) det.open=true;
    if($('#connection-name')) $('#connection-name').value=item.name||'';
    if($('#connection-exe')) $('#connection-exe').value=item.executable||'';
    if($('#connection-args')) $('#connection-args').value=(item.args||[]).join('\n');
    if($('#connection-electron-node')) $('#connection-electron-node').checked=item.env?.ELECTRON_RUN_AS_NODE==='1';
    $('#connection-exe')?.focus();
    s.notice(`已填入 ${item.name} 模板，请选择或粘贴本机 .exe 路径`);
  },
  'pick-conn-exe':async()=>{
    const files=await s.pickLocalFiles({multi:false,title:'选择本地 Agent 可执行程序 (.exe)'});
    if(files?.[0]&&$('#connection-exe')) $('#connection-exe').value=files[0];
  },
  'manage-conn':id=>{const c=s.connections.find(c=>c.id===id);s.dialog('conn','管理 '+c.name,connForm(c,c.kind),{extra:true});},
  'remove-conn':id=>s.confirm('移除连接','API 密钥将从系统凭据中删除。历史会话仍可查看。','确认移除',async()=>{
    await s.api('connection.remove',{connection_id:id});await s.reload();s.prefs('connections');
  }),
  'restore-conn':async id=>{await s.api('connection.save',{connection:{id,disabled:false}});await s.reload();s.prefs('connections');},
  login:()=>s.api('login'),
  switch:v=>s.saveConfig({[v]:!s.config[v]}),
  'restore-width':()=>{s.save('left',236);s.save('right',384);s.layout();},
  'open-storage':folder=>s.api('system.open',{folder}),
  usage:()=>{s.dialog('usage','多 Agent 额度与 API 消耗',usage(s));if(!s.usageRequested)s.refreshUsage().catch(s.fail);},
  'reload-usage':()=>s.refreshUsage(true),
  'usage-tab':tab=>{
    s.usageTab=tab;
    if(s.modal==='prefs'&&s.prefKey==='usage')s.prefs('usage');
    if(s.modal==='usage')s.dialog('usage','多 Agent 额度与 API 消耗',usage(s),{keep:true});
  },
  'ledger-range':async range=>{
    s.ledgerRange=range;
    const ledger=await s.api('usage.ledger',{range});
    if(s.ledgerRange!==range)return;
    s.ledger=ledger;
    if(s.modal==='prefs'&&s.prefKey==='usage')s.prefs('usage');
    if(s.modal==='usage')s.dialog('usage','多 Agent 额度与 API 消耗',usage(s),{keep:true});
  },
  'tool-add':()=>{
    s.dialog('tool-add','添加自定义本地专业应用',
      `<label>应用名称${textInput('tool-name','如：Photoshop / Audition / Typora')}</label>
      <label>可执行程序 (.exe)<div class="exe-pick-row">${textInput('tool-exe','本机应用完整路径')}${B('pick-tool-exe','FolderOpen','浏览选择','','outline compact','浏览…')}</div></label>
      <p class="hint">仅用于「外部打开」指定产物，不会赋予 Agent 任意命令执行权限。</p>
      <div class="buttons">${B('close-dialog','','取消','','outline','取消')}${B('tool-save-custom','Check','保存应用','','primary','保存应用')}</div>`,
      {extra:true,focus:'#tool-name'});
  },
  'pick-tool-exe':async()=>{
    const files=await s.pickLocalFiles({multi:false,title:'选择本地专业应用 (.exe)'});
    if(files?.[0]&&$('#tool-exe')) $('#tool-exe').value=files[0];
  },
  'tool-save-custom':async()=>{
    const name=$('#tool-name')?.value?.trim(), executable=$('#tool-exe')?.value?.trim();
    if(!name||!executable)return s.notice('请填写应用名称与程序路径');
    s.localTools=await s.api('tools.save',{addApp:{name,executable}});
    s.closeDialog();
    if(s.modal==='prefs'&&s.prefKey==='tools')s.prefs('tools');
    s.notice(`已登记本地应用 ${name}`);
  },
  'tool-del':async id=>{
    s.localTools=await s.api('tools.save',{removeAppId:id});
    if(s.modal==='prefs'&&s.prefKey==='tools')s.prefs('tools');
    s.notice('已移除自定义应用');
  },
  playbooks:async()=>{
    const list=await s.api('playbooks.list');
    s.playbooks=list;
    s.dialog('playbooks','协作剧本模板',
      `<p class="hint">选择一套结构化协作模板并输入本次主题，一键填入多 Agent 分工与验收指令。</p>
      <label>本次任务主题（可选）${textInput('pb-topic','如：撰写 2026 Q4 行业分析报告 / 制作 60 秒产品介绍视频')}</label>
      <div style="margin-top:10px">${list.map(pb=>`<div class="pb-card">
        <div class="pb-card-head"><strong>${h(pb.name)}</strong><span class="grow"></span>${!pb.builtin?B('pb-del','Trash2','删除剧本',pb.id,'tiny','',13):''}${B('pb-use','ArrowUp','套用此剧本到输入框',pb.id,'outline compact','套用剧本',13)}</div>
        ${pb.description&&!pb.description.includes('→')?`<p>${h(pb.description)}</p>`:''}
        <div class="pb-steps-mini">${(pb.steps||[]).map((st,i)=>`<span>${i+1}. ${h(st.title)}</span>`).join('')}</div>
      </div>`).join('')}</div>`,
      {focus:'#pb-topic'});
  },
  'pb-use':async pbId=>{
    const topic=$('#pb-topic')?.value?.trim()||'';
    const id=s.id;
    const res=await s.api('playbooks.render',{playbook_id:pbId,topic});
    if(s.id!==id||s.modal!=='playbooks')return;
    s.closeDialog();
    const ed=$('#composer');
    if(ed){ed.value=ed.value.trim()?ed.value+'\n\n'+res.text:res.text;s.compose();s.draft();ed.focus();}
    s.notice('已套用协作剧本到输入框，确认或微调后即可发送');
  },
  'pb-del':async pbId=>{
    await s.api('playbooks.remove',{playbook_id:pbId});
    await s.a.playbooks();
  },
  permission:(_,el)=>s.pop(el,permissionMenu(s),'permission'),
  strategy:(_,el)=>s.pop(el,strategyMenu(s),'strategy-menu'),
  'set-strategy':async strategy=>{await s.ensure();await s.patch(s.id,{strategy});if(s.busy)s.notice('协作方式从下一轮生效');},
  'default-strategy':strategy=>s.saveConfig({strategy}),
  'set-permission':async v=>{await s.ensure();s.refreshThreads(await s.api('patch',{id:s.id,permission_mode:v}));if(s.busy)s.notice('执行权限从下一轮生效');else if(!capability(s.lead,v,s.conn(s.lead),effectiveApproval(s.lead,s.thread,s.config)).allowed)s.notice('当前主 Agent 不适用。请切换主 Agent 或在开头 @ 可用成员。');else $('#toast').classList.remove('show');},
  'set-permission-preset':async presetId=>{
    const pr=permissionPresets.find(x=>x.id===presetId);
    if(!pr)return;
    await s.ensure();
    s.refreshThreads(await s.api('patch',{id:s.id,permission_mode:pr.mode,approval_policy:pr.approval}));
    if(s.busy)s.notice(`已设为「${pr.label}」，从下一轮或下次审批生效`);
    else if(!capability(s.lead,pr.mode,s.conn(s.lead),effectiveApproval(s.lead,s.thread,s.config)).allowed)s.notice('当前主 Agent 不适用该模式，请切换主 Agent 或在开头 @ 可用成员。');
    else s.notice(`已统一应用「${pr.label}」权限策略`);
  }
 });
}
