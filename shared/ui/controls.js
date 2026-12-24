import {act,avatar,h,checked,I,B} from './kit.js';
import {modes,approvals,permissionPresets,strategies,capability,effectiveApproval,currentPreset} from '../policy.mjs';
export const scope=s=>s.thread?.permission_mode||s.config.permission_mode||'workspace-write';
export const approvalScope=s=>s.thread?.approval_policy||s.config.approval_policy||'ask';
export const strategy=s=>s.thread?.strategy||s.config.strategy||'auto';
const nameOf=(list,k)=>list.find(([id])=>id===k)?.[1]||'';
const shortPresetLabel={
  'read-only':'只读审查',
  'standard':'请求批准',
  'auto-edit':'常规自主',
  'full-auto':'完全自主',
  'worktree':'独立工作树',
};
const shortApprovalLabel={inherit:'跟随',ask:'批准','auto-edit':'常规','full-auto':'自主'};
export const approvalMenuItems=[
  ['inherit','跟随统一'],
  ['ask','请求批准'],
  ['auto-edit','常规自主'],
  ['full-auto','完全自主'],
];
export function modeControl(s){
 const mode=scope(s),ap=approvalScope(s);
 const preset=currentPreset(mode,ap);
 const leadAp=effectiveApproval(s.lead,s.thread,s.config);
 const denied=s.lead&&!capability(s.lead,mode,s.conn(s.lead),leadAp).allowed;
 const overrides=s.members.filter(p=>p.kind!=='api'&&p.approval_policy&&p.approval_policy!=='inherit').length;
 const baseLbl=shortPresetLabel[preset.id]||preset.label;
 const labelText=baseLbl+(overrides?` · ${overrides} 定制`:'');
 const warnCls=denied?' warn':ap==='full-auto'&&mode!=='read-only'?' warn-soft':'';
 return B('permission',denied?'TriangleAlert':ap==='full-auto'?'Shield':'ShieldCheck','执行权限与审批策略','','compact perms'+warnCls,labelText,14);
}
export function permissionMenu(s){
 const mode=scope(s),ap=approvalScope(s);
 const activePreset=currentPreset(mode,ap);
 const core=[
   ['standard','请求批准','修改与命令先询问'],
   ['auto-edit','常规自主','工作区内自动放行'],
   ['full-auto','完全自主','全程自动执行'],
 ];
 const modeChips=[
   ['read-only','Eye','只读审查'],
   ['worktree','GitBranch','独立工作树'],
 ].map(([pid,ico,lbl])=>{
   const pr=permissionPresets.find(x=>x.id===pid);
   const members=s.members.map(p=>({p,access:capability(p,pr.mode,s.conn(p),pr.approval)}));
   const unsupported=members.filter(({access,p})=>!access.allowed&&p.kind!=='api');
   const disabled=s.members.length&&!members.some(({access,p})=>access.allowed&&p.kind!=='api');
   const tip=unsupported.length?`${pr.brief}（暂不支持：${unsupported.map(x=>x.p.name).join('、')}）`:pr.brief;
   return `<button type="button" class="perm-mode-chip ${activePreset.id===pid?'on':''}" ${act('set-permission-preset',pid)} data-tip="${h(tip)}" ${disabled?'disabled':''}>${I(ico,13)}<span>${lbl}</span></button>`;
 }).join('');
 const localMembers=s.members.filter(p=>p.kind!=='api');
 return `<h5>统一权限</h5>
   ${core.map(([pid,lbl,brief])=>`<button type="button" class="row" ${act('set-permission-preset',pid)} data-tip="${h(brief)}"><span class="grow">${lbl}</span>${checked(activePreset.id===pid)}</button>`).join('')}
   <div class="perm-modes">${modeChips}</div>
   ${localMembers.length?`<hr><h5>成员单独设置</h5>${localMembers.map(p=>{
     const c=s.conn(p),effAp=effectiveApproval(p,s.thread,s.config),a=capability(p,mode,c,effAp);
     const canOverride=!(p.kind==='antigravity'&&(p.driver==='desktop'||(!p.driver&&c?.transport==='desktop')));
     const curVal=p.approval_policy||'inherit';
     const curText=shortApprovalLabel[curVal]||'跟随';
     return `<button type="button" class="perm-member-row capability" ${canOverride?act('perm-member',p.id):''} data-member="${h(p.id)}" data-tip="${h(a.note)}" ${canOverride?'':'disabled'}>${avatar(p,18,s)}<span class="grow clip">${h(p.name)}</span><small>${h(curText)}</small>${canOverride?I('ChevronRight',13):''}</button>`;
   }).join('')}`:''}`;
}
export function strategyButton(s){
 const mode=strategy(s);
 return `<button type="button" class="compact strategy" ${act('strategy')} aria-label="协作方式" data-tip="协作方式：${h(nameOf(strategies,mode))}">${I(mode==='solo'?'AtSign':mode==='confirm'?'ListChecks':'Network',14)}<span>${nameOf(strategies,mode)}</span>${I('ChevronDown',11)}</button>`;
}
export function strategyMenu(s) {
 return '<h5>协作方式</h5>'+strategies.map(([k,n,d])=>`<button class="row" ${act('set-strategy',k)} data-tip="${h(d)}"><span class="grow">${n}</span>${checked(strategy(s)===k)}</button>`).join('');
}
function usageParts(a,tasks){
 const fmt=n=>Number.isSafeInteger(n)?n.toLocaleString():'—';
 const labels={direct:'直连',plan:a.calls===1?'主 Agent':'分工',work:'执行',verify:'核验',clarify:'补问'};
 let gap=0,inconsistent=false;
 const rows=tasks.filter(t=>Number.isSafeInteger(t.usage?.totalTokens)).map(t=>{
   const {inputTokens:i,outputTokens:o,cachedInputTokens:k,thoughtTokens:r,totalTokens:n,partial}=t.usage;
   let cacheLabel='缓存读取';
   if(Number.isSafeInteger(i)&&Number.isSafeInteger(o)){
     if(k&&n===i+o+k)cacheLabel='另列缓存读取';
     else if(n>i+o)gap+=n-i-o;
     else if(k&&n===i+o&&k<=i)cacheLabel='输入含缓存';
     if(n<i+o)inconsistent=true;
   }
   return `<div class="usage-part"><span>${t.integratedReview?'执行与核验':labels[t.phase]||'请求'} · ${h(t.name)}</span><strong>${partial?'已知 ':''}${fmt(n)}</strong><small>输入 ${fmt(i)} · 输出 ${fmt(o)}${k?' · '+cacheLabel+' '+fmt(k):''}${r?' · 推理 '+fmt(r):''}</small></div>`;
 });
 if(!rows.length)return '';
 return rows.join('')+(gap?'<p>引擎总量中有 '+fmt(gap)+' tokens 未在输入和输出中拆分。</p>':'')+(inconsistent?'<p>分项与总量不一致，以引擎总量为准。</p>':'')+
  (tasks.some(t=>t.usage?.cachedInputTokens||t.usage?.thoughtTokens)?'<p>以引擎总量为准，缓存与推理不重复累加。</p>':'');
}
export function usageNote(a,expand=false,tasks=[]){
 if(!a||!a.calls)return '';
 const value=a.reported?(a.complete?'':'已知 ')+a.totalTokens.toLocaleString()+' tokens':'引擎未返回用量';
 return `<details class="round-meter" data-key="cost" ${expand?'open':''}><summary>${I('Activity',14)}<span>本轮 ${a.calls} 次请求 · ${value}</span>${I('ChevronDown',13)}</summary>
   <div>${a.dispatched} 项成员任务 · ${a.reported}/${a.calls} 次返回用量
   ${usageParts(a,tasks)}
   ${a.reusedChars?'<p>已复用附件原文 '+a.reusedChars.toLocaleString()+' 字符</p>':''}
   ${a.addedChars?'<p>调度与转交 '+a.addedChars.toLocaleString()+' 字符（不含附件）</p>':''}
   ${!a.complete?'<p>部分请求没有完整用量，只展示已知数据。</p>':a.baseline?'<p>历史同条件直连记录 · '+a.baseline.toLocaleString()+' tokens</p>':''}</div></details>`;
}
export function routeWarning(s,tag){
 const p=tag||s.lead;
 if(!p)return '';
 const a=capability(p,scope(s),s.conn(p),effectiveApproval(p,s.thread,s.config));
 return !a.allowed?`<button class="warn" ${act('permission')}>${I('TriangleAlert',13)} ${h(p.name)} · ${h(a.note)}</button>`:'';
}
