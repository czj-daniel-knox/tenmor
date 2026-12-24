import {permissionMenu,strategyMenu,approvalMenuItems} from './controls.js';
import {capability,permissionPresets,effectiveApproval} from '../policy.mjs';
import {$,$$,act,B,I,row,h,base,avatar,modelFull,levelName,effortLabel,effortShort,effortDesc,isTopEffort,effectiveEffort,checked,textInput,when,label,empty} from './kit.js';
import {preferences,settings,connForm,discoverResultsHtml,usage,permissions} from './settings.js';
import {appBrandIcon} from './workbench.js';

 const arrow=I('ChevronRight',14);
 const backArrow=I('ChevronLeft',14);
 const triggerKey=el=>el?.dataset?.a?el.dataset.a+':'+(el.dataset.v||''):'';
 export function mountDialogs(s) {
  const layer=$('#modal-layer'),extra=$('#extra-layer'),pop=$('#menu-layer');
  s.closeMenu=()=>{clearTimeout(s.picking?.hideTimer);clearTimeout(s.permPop?.hideTimer);if(s.picking)s.picking.subEl=null;if(s.permPop)s.permPop.subEl=null;s.permPop=null;pop.replaceChildren();s.menu='';s.menuTrigger='';};
 s.closeDialog=()=>{
   if(extra.children.length){extra.replaceChildren();s.extraDialog='';return;}
   s.stopUsagePolling?.();
   layer.replaceChildren();s.modal='';s.returnFocus?.focus?.({preventScroll:true});
 };
 s.closeAll=()=>{s.closeMenu();extra.replaceChildren();s.extraDialog='';s.closeDialog();};
 s.dialog=(name,title,body,opt={})=>{
   if(!opt.keepMenu) s.closeMenu();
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
 s.prefs=(key='general',opt={})=>{
   if(s.plugin)return s.api('desktop',{id:s.id,settings:'connections'}).catch(s.fail);
   const keep=s.modal==='prefs'&&s.prefKey===key;
   s.prefKey=key;
   if(key!=='usage') s.stopUsagePolling?.();
   s.dialog('prefs-window','',preferences(s,key),{keep,keepMenu:!!opt.keepMenu});
   s.modal='prefs';
   if(key==='storage'&&!s.storage)s.api('storage').then(data=>{s.storage=data;if(s.modal==='prefs'&&s.prefKey==='storage')s.prefs('storage');}).catch(s.fail);
   if(key==='tools'&&!s.localTools)s.api('tools.list').then(data=>{s.localTools=data;if(s.modal==='prefs'&&s.prefKey==='tools')s.prefs('tools');}).catch(s.fail);
   if(key==='playbooks'&&!s.playbooksLoaded){s.playbooksLoaded=true;s.api('playbooks.list').then(data=>{s.playbooks=data;if(s.modal==='prefs'&&s.prefKey==='playbooks')s.prefs('playbooks');}).catch(e=>{s.playbooksLoaded=false;s.fail(e);});}
   if(key==='usage'&&!keep) s.startUsagePolling?.();
 };
 s.stopUsagePolling=()=>{
   if(s.usagePollTimer){clearInterval(s.usagePollTimer);s.usagePollTimer=null;}
 };
 s.startUsagePolling=()=>{
   s.stopUsagePolling();
   s.refreshUsage(true,{silent:true}).catch(()=>{});
   s.usagePollTimer=setInterval(()=>{
     const active=s.modal==='usage'||(s.modal==='prefs'&&s.prefKey==='usage');
     if(!active){s.stopUsagePolling();return;}
     if(!document.hidden&&!s.usageLoading) s.refreshUsage(true,{silent:true}).catch(()=>{});
   },30000);
 };
 s.refreshUsage=async(force=false,{silent=false}={})=>{
   if(s.usageLoading)return;
   s.usageRequested=true;s.usageLoading=true;
   if(!silent){
     if(s.modal==='prefs'&&s.prefKey==='usage')s.prefs('usage');
     if(s.modal==='usage')s.dialog('usage','多 Agent 额度与 API 消耗',usage(s),{keep:true});
   }
   try{
     const result=await s.api('usage',{force,range:s.ledgerRange||'week'});
     s.usage=result.items||[];
     s.usageDetail=result;
     s.usageUpdatedAt=Date.now();
     if(result.ledger?.range===(s.ledgerRange||'week'))s.ledger=result.ledger;
   }finally{
     s.usageLoading=false;
     if(s.modal==='prefs'&&s.prefKey==='usage')s.prefs('usage');
     if(s.modal==='usage')s.dialog('usage','多 Agent 额度与 API 消耗',usage(s),{keep:true});
     s.drawNav();s.compose();
   }
 };
 s.syncPlaybookDraft=()=>{
   const d=s.pbDraft;if(!d)return;
   const nameEl=$('#pb-ed-name'),descEl=$('#pb-ed-desc');
   if(nameEl) d.name=nameEl.value;
   if(descEl) d.description=descEl.value;
   $$('.pb-step-card').forEach((card,i)=>{
     if(!d.steps[i])return;
     d.steps[i].title=$('.pb-st-title',card)?.value??d.steps[i].title;
     d.steps[i].role=$('.pb-st-role',card)?.value??d.steps[i].role;
     d.steps[i].expected_artifact=$('.pb-st-art',card)?.value??d.steps[i].expected_artifact;
     d.steps[i].instruction=$('.pb-st-inst',card)?.value??d.steps[i].instruction;
   });
 };
 s.drawPlaybookEditor=(keep=false)=>{
   const d=s.pbDraft;if(!d)return;
   const cats=[['custom','自定义'],['research','调研'],['media','音视频'],['document','文档'],['code','开发']];
   const vmodes=[['human','人工审阅'],['command','命令检验'],['none','直接交付']];
   const stepsHtml=d.steps.map((st,i)=>`<div class="pb-step-card">
     <div class="pb-step-head"><span>步骤 ${i+1}</span><span class="grow"></span>
       ${i>0?B('pb-step-up','ChevronUp','上移步骤',String(i),'tiny','',13):''}
       ${i<d.steps.length-1?B('pb-step-down','ChevronDown','下移步骤',String(i),'tiny','',13):''}
       ${d.steps.length>1?B('pb-step-del','Trash2','删除步骤',String(i),'tiny','',13):''}
     </div>
     <div class="pb-step-row">
       <input class="pb-st-title" placeholder="步骤标题（如：资料调研与汇总）" value="${h(st.title)}">
       <input class="pb-st-role" placeholder="建议角色" value="${h(st.role)}">
     </div>
     <div class="pb-step-row2">
       <input class="pb-st-art" placeholder="预期产物路径或文件名（可选）" value="${h(st.expected_artifact)}">
       <div class="wb-tabs">${vmodes.map(([k,n])=>`<button type="button" class="wb-tab ${st.verify_mode===k?'on':''}" ${act('pb-set-verify',`${i}:${k}`)}>${n}</button>`).join('')}</div>
     </div>
     <textarea class="pb-st-inst" placeholder="具体要求与交接说明…">${h(st.instruction)}</textarea>
   </div>`).join('');
   s.dialog('playbook-editor',d.id?'编辑自定义剧本':'新建自定义剧本',
     `<div class="pb-edit-head">
       <label style="margin:0">剧本名称${textInput('pb-ed-name','如：周报整理与发布流程',d.name)}</label>
       <div class="pb-cat-row"><small style="color:var(--muted);font-size:12px">分类</small>
         <div class="wb-filters">${cats.map(([k,n])=>`<button type="button" class="wb-chip ${d.category===k?'on':''}" ${act('pb-set-cat',k)}>${n}</button>`).join('')}</div>
       </div>
     </div>
     <label style="margin-bottom:10px">简短说明（可选）${textInput('pb-ed-desc','适用场景或协作说明',d.description)}</label>
     <div class="pb-step-list">${stepsHtml}</div>
     ${d.steps.length<8?`<button type="button" class="pb-add-step" ${act('pb-step-add')}>${I('Plus',14)}<span>添加协作步骤（${d.steps.length}/8）</span></button>`:''}
     <div class="buttons">${B('close-dialog','','取消','','outline','取消')}${B('pb-save','Check','保存剧本','','primary','保存剧本')}</div>`,
     {extra:true,keep,focus:keep?'':'#pb-ed-name'});
 };
 s.showMembers=(opt={})=>{
   s.dialog('members','本次会话成员',`<div class="member-list">${s.members.map(p=>{
     const c=s.conn(p),lead=s.thread.lead_id===p.id;
     return `<div class="member-line">${avatar(p,30,s)}
       <div class="grow"><div class="person-name"><strong class="clip">${h(p.name)}</strong>${lead?'<small>主 Agent</small>':p.id===s.thread.pending_lead_id?'<small>下一轮主持</small>':''}${B('rename-member','Pencil','修改称呼',p.id,'tiny','',13)}</div>
       <button class="member-model" ${act('member-model',p.id)}><span class="clip">${h(!c||c.disabled?'连接已移除':(p.name!==c.name?c.name+' · ':'')+modelFull(p,c))}</span>${I('ChevronDown',12)}</button>
       ${p.kind==='api'?'<small>API 模型 · 仅提供分析与建议</small>':''}
       </div>${B('mention','AtSign','直接提及',p.id)+B('member-more','Ellipsis','成员操作',p.id)}</div>`;
   }).join('')}</div>
   ${s.busy?'<p class="hint">当前轮沿用开始时的成员和模型。修改从下一轮生效。</p>':''}
   <div class="split">${B('add-member','Plus','添加成员','','outline','添加成员')}${B('connections','Plug','管理连接','','compact','管理连接')}</div>`,{keep:!!opt.keepMenu,keepMenu:!!opt.keepMenu});
 };
 s.changeMember=async(op,redraw=true,keepMenu=false)=>{
   const thread=await s.api('member',{id:s.id,...op});
   s.refreshThreads(thread);
   if(redraw)s.showMembers({keepMenu});
   if(s.busy && ['lead','update','remove'].includes(op.action))s.notice('修改将在下一轮生效');
 };
 s.models=(el,p,c,isDefault=false)=>{
   if(!c||c.disabled)return s.notice('请先恢复该连接');
   const list=c.models||[];
   const curModel=list.find(m=>m.id===p?.model)||list[0]||null;
   const anchorRect=el?.getBoundingClientRect()||{left:20,top:40,bottom:60,right:40};
   s.picking={p:{...p},c,isDefault,anchorEl:el,anchorRect,mainEl:null,model:curModel,mode:'effort'};
   if(curModel?.levels?.length) s.renderModelPicker('effort');
   else s.renderModelPicker('list');
 };
 s.placeModelPop=(menu,anchorEl,fallbackRect)=>{
   const r=(anchorEl?.isConnected?anchorEl.getBoundingClientRect():fallbackRect)||{left:20,top:40,bottom:60,right:40};
   const mw=menu.offsetWidth||236,mh=menu.offsetHeight||106;
   const x=Math.max(8,Math.min(innerWidth-mw-8,Math.min(r.left,r.right-mw/5)));
   const above=r.top>innerHeight*.52&&r.top>mh+8;
   const y=Math.max(8,Math.min(innerHeight-mh-8,above?r.top-mh-6:r.bottom+6));
   Object.assign(menu.style,{left:x+'px',top:y+'px'});
 };
 s.effortSliderHtml=m=>{
   const {p,c}=s.picking;
   const levels=m.levels||[];
   const cur=p?.model===m.id?effectiveEffort(p,c):(m.defaultLevel&&levels.includes(m.defaultLevel)?m.defaultLevel:levels[0]);
   const idx=Math.max(0,levels.indexOf(cur));
   const frac=levels.length>1?idx/(levels.length-1):1;
   const thumbLeft=`calc(14px + (100% - 28px) * ${frac})`;
   const fillWidth=`calc(28px + (100% - 28px) * ${frac})`;
   const ultra=isTopEffort(m,levels[idx]);
   return `<div class="effort-top-bar">
       <button type="button" class="effort-model-switch" ${act('model-open-list')} data-tip="切换模型">
         <span class="effort-level-title" id="effort-cur-label">${h(effortLabel(m,levels[idx]))}</span>
         <span class="effort-model-sub"><span class="clip">${h(m.name||m.id)}</span>${I('ChevronRight',11)}</span>
       </button>
       <div class="effort-warn-note" id="effort-warn-note">使用额度消耗更快</div>
     </div>
     <div class="effort-pill-row">
       <div class="effort-pill-track">
         <div class="effort-pill-fill" style="width:${fillWidth}"><div class="effort-pill-stars"></div></div>
         <div class="effort-pill-dots">${levels.map((v,i)=>`<button type="button" class="effort-dot-btn ${i===idx?'active':i<idx?'passed':''}" ${act('level',v)} data-idx="${i}" data-tip="${h(effortLabel(m,v))}"><i></i></button>`).join('')}</div>
         <div class="effort-pill-thumb" style="left:${thumbLeft}"></div>
         <input type="range" class="effort-range" min="0" max="${Math.max(0,levels.length-1)}" step="1" value="${idx}" aria-label="推理强度">
       </div>
       ${levels.length>=2?`<button type="button" class="effort-max-btn ${ultra?'on':''}" ${act('effort-max')} data-tip="切换最高强度（${h(effortLabel(m,levels.at(-1)))}）">${I('Infinity',13)}</button>`:''}
     </div>`;
 };
 s.modelListHtml=()=>{
   const {p,c,isDefault}=s.picking;
   const list=c.models||[];
   return `<h5>${h(c.name)}</h5>
    <div class="model-scroll">${list.map((m,i)=>{
      const active=m.id===p?.model;
      const eff=active?effectiveEffort(p,c):'';
      const ultra=active&&isTopEffort(m,eff);
      return `<button type="button" class="model-item ${active?'active-model':''}" ${act('model-item',i)} data-idx="${i}" data-tip="${h(m.id)}">${avatar(c,17,s)}<span class="clip grow">${h(m.name||m.id)}</span>${active&&eff?`<small class="cur-effort ${ultra?'ultra':''}">${h(effortLabel(m,eff))}</small>`:''}${checked(active)}</button>`;
    }).join('')||'<p class="hint">暂无可用模型</p>'}</div>
    ${row('connections','SlidersHorizontal','管理连接')+(!isDefault&&['codex','antigravity'].includes(c.kind)?row('usage','Activity','查看额度'):'')}`;
 };
 s.renderModelPicker=mode=>{
   const pk=s.picking;if(!pk)return;
   pk.mode=mode;
   const isEffort=mode==='effort'&&pk.model?.levels?.length;
   const cls=isEffort?'effort-pop':'model-pop';
   const html=isEffort?s.effortSliderHtml(pk.model):s.modelListHtml();
   const menu=s.pop(pk.anchorEl?.isConnected?pk.anchorEl:null,html,cls,'models');
   pk.mainEl=menu;
   if(isEffort) s.bindEffortSlider(menu,pk.model,false);
   s.placeModelPop(menu,pk.anchorEl,pk.anchorRect);
 };
 s.syncEffortSliderVisual=(scope,m,idx)=>{
   const levels=m?.levels||[];
   const i=Math.max(0,Math.min(levels.length-1,idx));
   const v=levels[i];
   const frac=levels.length>1?i/(levels.length-1):1;
   const ultra=isTopEffort(m,v);
   scope.classList.toggle('is-ultra',ultra);
   const fill=$('.effort-pill-fill',scope), thumb=$('.effort-pill-thumb',scope), range=$('.effort-range',scope), maxBtn=$('.effort-max-btn',scope);
   if(fill) fill.style.width=`calc(28px + (100% - 28px) * ${frac})`;
   if(thumb) thumb.style.left=`calc(14px + (100% - 28px) * ${frac})`;
   if(range && Number(range.value)!==i) range.value=String(i);
   if(maxBtn) maxBtn.classList.toggle('on',ultra);
   const title=$('#effort-cur-label',scope);
   if(title) title.textContent=effortLabel(m,v);
   $$('.effort-dot-btn',scope).forEach((el,k)=>{
     el.classList.toggle('active',k===i);
     el.classList.toggle('passed',k<i);
   });
 };
 s.bindEffortSlider=(scope,m,closeOnCommit=false)=>{
   const range=$('.effort-range',scope), track=$('.effort-pill-track',scope);
   if(!range||!track) return;
   const levels=m.levels||[];
   const initIdx=Number(range.value)||0;
   scope.classList.toggle('is-ultra',isTopEffort(m,levels[initIdx]));
   range.oninput=()=>s.syncEffortSliderVisual(scope,m,Number(range.value));
   range.onchange=()=>{
     const v=levels[Number(range.value)];
     if(v!==undefined) s.applyEffortLevel(v,{keepOpen:!closeOnCommit});
   };
   const idxFromX=clientX=>{
     const r=track.getBoundingClientRect();
     const usable=Math.max(1,r.width-28);
     const frac=Math.max(0,Math.min(1,(clientX-r.left-14)/usable));
     return Math.round(frac*(levels.length-1));
   };
   let drag=null;
   track.onpointerdown=e=>{
     if(e.button!==0||levels.length<2)return;
     const onDot=!!e.target.closest('.effort-dot-btn');
     drag={id:e.pointerId,startX:e.clientX,onDot,moved:false,idx:Number(range.value)||0};
     if(!onDot) {
       const idx=idxFromX(e.clientX);
       drag.idx=idx;
       s.syncEffortSliderVisual(scope,m,idx);
       track.classList.add('dragging');
       track.setPointerCapture?.(e.pointerId);
     }
   };
   track.onpointermove=e=>{
     if(!drag||drag.id!==e.pointerId)return;
     if(!drag.moved && Math.abs(e.clientX-drag.startX)>=5) {
       drag.moved=true;
       track.classList.add('dragging');
       track.setPointerCapture?.(e.pointerId);
     }
     if(drag.moved||!drag.onDot) {
       const idx=idxFromX(e.clientX);
       if(idx!==drag.idx){drag.idx=idx;s.syncEffortSliderVisual(scope,m,idx);}
     }
   };
   const finish=e=>{
     if(!drag||drag.id!==e.pointerId)return;
     const cur=drag;drag=null;
     track.classList.remove('dragging');
     if(cur.moved||!cur.onDot) {
       const v=levels[cur.idx];
       if(v!==undefined) s.applyEffortLevel(v,{keepOpen:!closeOnCommit});
     }
   };
   track.onpointerup=finish;
   track.onpointercancel=()=>{drag=null;track.classList.remove('dragging');};
 };
 s.applyEffortLevel=async(effort,{keepOpen=true}={})=>{
   const pk=s.picking;if(!pk?.model)return;
   const {p,c,isDefault,model}=pk;
   pk.p={...p,model:model.id,effort};
   if(keepOpen && pk.mainEl && pk.mode==='effort') {
     const idx=(model.levels||[]).indexOf(effort);
     if(idx>=0) s.syncEffortSliderVisual(pk.mainEl,model,idx);
   } else if(!keepOpen) {
     s.closeMenu();
   }
   if(isDefault){await s.api('connection.save',{connection:{id:c.id,defaultModel:model.id,defaultEffort:effort}});await s.reload();s.prefs('connections',{keepMenu:keepOpen});}
   else await s.changeMember({action:'update',member_id:p.id,model:model.id,effort},s.modal==='members',keepOpen);
 };
 s.hidePermSub=()=>{
   const pp=s.permPop;if(!pp)return;
   clearTimeout(pp.hideTimer);pp.hideTimer=null;
   if(pp.subEl){pp.subEl.remove();pp.subEl=null;}
   if(pp.mainEl)$$ ('.perm-member-row',pp.mainEl).forEach(n=>n.classList.remove('hovered'));
 };
 s.showPermSub=(memberId,rowEl)=>{
   const pp=s.permPop;if(!pp?.mainEl)return;
   const m=s.members.find(x=>x.id===memberId);if(!m)return;
   pp.memberId=memberId;
   $$('.perm-member-row',pp.mainEl).forEach(n=>n.classList.toggle('hovered',n.dataset.member===memberId));
   let sub=pp.subEl;
   if(!sub){
     sub=document.createElement('div');
     sub.className='popover perm-sub-pop';
     sub.setAttribute('role','menu');
     sub.onpointerenter=()=>{clearTimeout(pp.hideTimer);pp.hideTimer=null;};
     sub.onpointerleave=e=>{if(e.pointerType==='mouse'){clearTimeout(pp.hideTimer);pp.hideTimer=setTimeout(()=>s.hidePermSub(),200);}};
     pop.appendChild(sub);
     pp.subEl=sub;
   }
   const cur=m.approval_policy||'inherit';
   sub.innerHTML=`<h5>${h(m.name)}</h5>`+approvalMenuItems.map(([k,lbl])=>`<button type="button" class="row" ${act('set-member-approval',`${memberId}|${k}`)}><span class="grow">${h(lbl)}</span>${checked(cur===k)}</button>`).join('');
   const mr=pp.mainEl.getBoundingClientRect();
   const br=rowEl?.getBoundingClientRect()||mr;
   const sw=sub.offsetWidth||182,sh=sub.offsetHeight||176;
   const rightX=mr.right+4,leftX=mr.left-sw-4;
   const x=rightX+sw<=innerWidth-8?rightX:leftX>=8?leftX:Math.max(8,innerWidth-sw-8);
   const y=Math.max(8,Math.min(innerHeight-sh-8,br.top-8));
   Object.assign(sub.style,{left:x+'px',top:y+'px'});
 };
 s.openPermissionMenu=el=>{
   const menu=s.pop(el,permissionMenu(s),'permission','permission');
   s.permPop={mainEl:menu,subEl:null,hideTimer:null,memberId:''};
   const bind=()=>{
     const pp=s.permPop;if(!pp?.mainEl)return;
     for(const b of $$('.perm-member-row',pp.mainEl)){
       if(b.disabled)continue;
       b.onpointerenter=e=>{if(e.pointerType==='mouse'){clearTimeout(pp.hideTimer);s.showPermSub(b.dataset.member,b);}};
     }
     for(const r of $$('.permission > .row, .perm-mode-chip',pp.mainEl)){
       r.onpointerenter=e=>{if(e.pointerType==='mouse'){clearTimeout(pp.hideTimer);pp.hideTimer=setTimeout(()=>s.hidePermSub(),120);}};
     }
   };
   bind();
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
  'model-open-list':()=>s.renderModelPicker('list'),
  'model-item':async index=>{
    const pk=s.picking;
    const m=pk?.c?.models?.[+index];
    if(!m)return;
    pk.model=m;
    if(!m.levels?.length) return s.applyEffortLevel('',{keepOpen:false});
    const nextEff=pk.p?.model===m.id?effectiveEffort(pk.p,pk.c):(m.defaultLevel&&m.levels.includes(m.defaultLevel)?m.defaultLevel:m.levels[0]);
    pk.p={...pk.p,model:m.id,effort:nextEff};
    s.renderModelPicker('effort');
    await s.applyEffortLevel(nextEff,{keepOpen:true});
  },
  'model-back':()=>s.renderModelPicker('effort'),
  level:async effort=>s.applyEffortLevel(effort,{keepOpen:true}),
  'effort-low':()=>{
    const lv=s.picking?.model?.levels;
    if(lv?.length) return s.applyEffortLevel(lv[0],{keepOpen:true});
  },
  'effort-reset':()=>{
    const m=s.picking?.model;if(!m?.levels?.length)return;
    const def=m.defaultLevel&&m.levels.includes(m.defaultLevel)?m.defaultLevel:m.levels[Math.floor(m.levels.length/2)];
    return s.applyEffortLevel(def,{keepOpen:true});
  },
  'effort-max':()=>{
    const m=s.picking?.model;if(!m?.levels?.length)return;
    const top=m.levels.at(-1);
    const cur=s.picking?.p?.model===m.id?s.picking.p.effort:'';
    const next=cur===top?(m.defaultLevel&&m.levels.includes(m.defaultLevel)?m.defaultLevel:m.levels[Math.max(0,m.levels.length-2)]):top;
    return s.applyEffortLevel(next,{keepOpen:true});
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
  'restore-width':()=>{s.save('left',226);s.save('right',364);s.layout();},
  'open-storage':folder=>s.api('system.open',{folder}),
  usage:()=>{s.dialog('usage','多 Agent 额度与 API 消耗',usage(s));s.startUsagePolling();},
  'usage-tab':tab=>{
    s.usageTab=tab;
    if(tab==='ledger') s.api('usage.ledger',{range:s.ledgerRange||'week'}).then(ledger=>{s.ledger=ledger;if(s.modal==='prefs'&&s.prefKey==='usage')s.prefs('usage');if(s.modal==='usage')s.dialog('usage','多 Agent 额度与 API 消耗',usage(s),{keep:true});}).catch(()=>{});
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
  'tool-rule-menu':(ruleId,el)=>{
    const tc=s.localTools||{apps:[],rules:[]};
    const rule=(tc.rules||[]).find(r=>r.id===ruleId);
    if(!rule)return;
    s.pop(el,'<h5>选择默认打开程序</h5>'+(tc.apps||[]).map(a=>`<button type="button" class="row opener-menu-row" ${act('tool-rule-pick',`${ruleId}|${a.id}`)}>${appBrandIcon(a.id,15)}<span class="grow clip">${h(a.name)}${a.id!=='system'&&!a.detected?' · 未检测':''}</span>${checked(rule.preferredAppId===a.id)}</button>`).join(''));
  },
  'tool-rule-pick':async v=>{
    const [ruleId,appId]=String(v||'').split('|');
    if(!ruleId||!appId)return;
    s.localTools=await s.api('tools.save',{overrides:{[ruleId]:appId}});
    if(s.modal==='prefs'&&s.prefKey==='tools')s.prefs('tools');
    s.notice('已更新默认打开程序');
  },
  'conn-price-cur':(cur,el)=>{
    const hid=$('#connection-price-cur');
    if(hid) hid.value=cur||'CNY';
    const box=el?.closest('.seg-switch');
    if(box) $$('button',box).forEach(b=>b.classList.toggle('on',b.dataset.v===cur));
  },
  playbooks:async()=>{
    const list=await s.api('playbooks.list');
    s.playbooks=list;
    const catNames={research:'调研',media:'音视频',document:'文档',code:'开发',custom:'自定义'};
    const hasHiddenOrMod=list.filter(x=>x.builtin&&!x.modified).length<4;
    s.dialog('playbooks','协作剧本',
      `<div class="pb-top-bar"><div class="grow">${textInput('pb-topic','输入本次任务主题（可选）')}</div>${B('pb-new','Plus','新建剧本','','primary compact','新建',14)}</div>
      <div style="margin-top:8px">${list.length?list.map(pb=>`<div class="pb-card">
        <div class="pb-card-head"><strong>${h(pb.name)}</strong><span class="pb-tag ${pb.builtin&&!pb.modified?'':'custom'}">${h(pb.builtin&&!pb.modified?(catNames[pb.category]||'内置'):'自定义')}</span><span class="grow"></span>
          ${B('pb-edit','Pencil','编辑剧本',pb.id,'tiny','',13)}
          ${B('pb-del','Trash2','删除剧本',pb.id,'tiny','',13)}
          ${B('pb-use','ArrowUp','套用到输入框',pb.id,'outline compact','套用',13)}</div>
        ${pb.description&&!pb.description.includes('→')?`<p>${h(pb.description)}</p>`:''}
        <div class="pb-steps-mini">${(pb.steps||[]).map((st,i)=>`<span>${i+1}. ${h(st.title)}</span>`).join('')}</div>
      </div>`).join(''):empty('BookOpen','暂无协作剧本','点击右上角「新建」创建，或恢复默认剧本')}</div>
      ${hasHiddenOrMod?`<div class="buttons" style="margin-top:10px">${B('pb-restore','RotateCcw','恢复默认内置剧本','','compact','恢复默认剧本',13)}</div>`:''}`,
      {focus:'#pb-topic'});
  },
  'pb-new':()=>{
    s.pbDraft={id:'',name:'',category:'custom',description:'',steps:[
      {title:'拆解任务与资料准备',role:'主控/调研',instruction:'梳理目标约束并汇总输入材料与参考要点',expected_artifact:'',verify_mode:'human'},
      {title:'执行与交叉核验交付',role:'执行与审阅',instruction:'完成核心产出并由主控核对质量后统一交付',expected_artifact:'',verify_mode:'human'},
    ]};
    s.drawPlaybookEditor();
  },
  'pb-edit':pbId=>{
    const pb=(s.playbooks||[]).find(x=>x.id===pbId);if(!pb)return;
    s.pbDraft={id:pb.id,name:pb.name||'',category:pb.category||'custom',description:pb.description||'',steps:(pb.steps||[]).map(st=>({...st}))};
    s.drawPlaybookEditor();
  },
  'pb-clone':pbId=>{
    const pb=(s.playbooks||[]).find(x=>x.id===pbId);if(!pb)return;
    s.pbDraft={id:'',name:(pb.name||'协作剧本')+'（副本）',category:pb.category||'custom',description:pb.description||'',steps:(pb.steps||[]).map(st=>({...st}))};
    s.drawPlaybookEditor();
  },
  'pb-step-add':()=>{
    s.syncPlaybookDraft?.();
    if(!s.pbDraft||s.pbDraft.steps.length>=8)return s.notice('最多配置 8 个步骤');
    s.pbDraft.steps.push({title:'',role:'协作成员',instruction:'',expected_artifact:'',verify_mode:'human'});
    s.drawPlaybookEditor(true);
  },
  'pb-step-del':idx=>{
    s.syncPlaybookDraft?.();
    if(!s.pbDraft||s.pbDraft.steps.length<=1)return s.notice('至少保留 1 个步骤');
    s.pbDraft.steps.splice(+idx,1);
    s.drawPlaybookEditor(true);
  },
  'pb-step-up':idx=>{
    s.syncPlaybookDraft?.();
    const i=+idx;if(!s.pbDraft||i<=0)return;
    [s.pbDraft.steps[i-1],s.pbDraft.steps[i]]=[s.pbDraft.steps[i],s.pbDraft.steps[i-1]];
    s.drawPlaybookEditor(true);
  },
  'pb-step-down':idx=>{
    s.syncPlaybookDraft?.();
    const i=+idx;if(!s.pbDraft||i>=s.pbDraft.steps.length-1)return;
    [s.pbDraft.steps[i],s.pbDraft.steps[i+1]]=[s.pbDraft.steps[i+1],s.pbDraft.steps[i]];
    s.drawPlaybookEditor(true);
  },
  'pb-set-cat':cat=>{
    s.syncPlaybookDraft?.();
    if(s.pbDraft){s.pbDraft.category=cat;s.drawPlaybookEditor(true);}
  },
  'pb-set-verify':val=>{
    s.syncPlaybookDraft?.();
    const [idx,mode]=String(val||'').split(':');
    if(s.pbDraft?.steps?.[+idx]){s.pbDraft.steps[+idx].verify_mode=mode;s.drawPlaybookEditor(true);}
  },
  'pb-save':async()=>{
    s.syncPlaybookDraft?.();
    const d=s.pbDraft;if(!d)return;
    if(!d.name.trim())return s.notice('请填写剧本名称');
    if(d.steps.some(st=>!st.title.trim()||!st.instruction.trim()))return s.notice('请完善每个步骤的标题和要求');
    await s.api('playbooks.save',{id:d.id||undefined,name:d.name.trim(),category:d.category,description:d.description.trim(),steps:d.steps});
    s.playbooks=await s.api('playbooks.list');
    s.closeDialog();
    if(s.modal==='prefs'&&s.prefKey==='playbooks')s.prefs('playbooks');
    else if(s.modal==='playbooks')await s.a.playbooks();
    s.notice('已保存剧本');
  },
  'pb-use':async pbId=>{
    const topic=$('#pb-topic')?.value?.trim()||'';
    const id=s.id;
    const res=await s.api('playbooks.render',{playbook_id:pbId,topic});
    if(s.id!==id||s.modal!=='playbooks')return;
    s.closeDialog();
    const ed=$('#composer');
    if(ed){ed.value=ed.value.trim()?ed.value+'\n\n'+res.text:res.text;s.compose();s.draft();ed.focus();}
    s.notice('已套用到输入框');
  },
  'pb-del':async pbId=>{
    const res=await s.api('playbooks.remove',{playbook_id:pbId});
    s.playbooks=res.items||await s.api('playbooks.list');
    if(s.modal==='prefs'&&s.prefKey==='playbooks')s.prefs('playbooks');
    else if(s.modal==='playbooks')await s.a.playbooks();
    s.notice('已删除剧本');
  },
  'pb-restore':async()=>{
    const res=await s.api('playbooks.restore');
    s.playbooks=res.items||await s.api('playbooks.list');
    if(s.modal==='prefs'&&s.prefKey==='playbooks')s.prefs('playbooks');
    else if(s.modal==='playbooks')await s.a.playbooks();
    s.notice('已恢复默认剧本');
  },
  permission:(_,el)=>s.openPermissionMenu(el),
  'perm-member':(id,el)=>s.showPermSub(id,el),
  'set-member-approval':async v=>{
    const [member_id,approval_policy]=String(v||'').split('|');
    if(!member_id||!s.id)return;
    await s.changeMember({action:'update',member_id,approval_policy:approval_policy||'inherit'},false);
    if(s.permPop?.mainEl) {
      s.permPop.mainEl.innerHTML=permissionMenu(s);
      for(const b of $$('.perm-member-row',s.permPop.mainEl)){
        if(b.disabled)continue;
        b.onpointerenter=e=>{if(e.pointerType==='mouse'){clearTimeout(s.permPop.hideTimer);s.showPermSub(b.dataset.member,b);}};
      }
      const rowBtn=$$('.perm-member-row',s.permPop.mainEl).find(n=>n.dataset.member===member_id);
      if(rowBtn) s.showPermSub(member_id,rowBtn);
    }
    s.notice('已更新成员权限');
  },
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
