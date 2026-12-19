import {act,avatar,h,checked,I,B} from './kit.js';
import {modes,strategies,capability} from '../policy.mjs';
export const scope=s=>s.thread?.permission_mode||s.config.permission_mode||'workspace-write';
export const strategy=s=>s.thread?.strategy||s.config.strategy||'auto';
const nameOf=(list,k)=>list.find(([id])=>id===k)?.[1]||'';
export function modeControl(s){
 const mode=scope(s);
 const denied=s.lead&&!capability(s.lead,mode,s.conn(s.lead)).allowed;
 return B('permission',denied?'TriangleAlert':'ShieldCheck','执行权限','','compact perms'+(denied?' warn':''),nameOf(modes,mode));
}
export function permissionMenu(s){
 const mode=scope(s);
 return `<h5>本次会话权限</h5>${modes.map(([id,title,note])=>{
    const members=s.members.map(p=>({p,access:capability(p,id,s.conn(p))}));
    const unavailable=members.filter(({access})=>!access.allowed);
    const supported=members.filter(({access,p})=>access.allowed&&p.kind!=='api');
    const detail=unavailable.length?'暂停 · '+unavailable.map(({p})=>p.name).join('、'):'';
    const disabled=s.members.length&&!supported.length;
    const brief=id==='worktree'?'为符合条件的成员隔离 Git 工作区':id==='read-only'?'禁用写入，只派给可强制执行的成员':'由成员控制工具、工作区和审批';
    return `<button type="button" title="${h(note)}" class="row permission-row" ${act('set-permission',id)} ${disabled?'disabled':''}><div class="grow"><b>${title}</b><small>${brief}</small>${detail?'<small class="blocked-note">'+h(detail)+'</small>':''}</div>${checked(id===mode)}</button>`;
 }).join('')}${s.members.length?'<hr><h5>当前成员 · '+h(nameOf(modes,mode))+'</h5>':''}
 ${s.members.map(p=>{
    const c=s.conn(p),a=capability(p,mode,c);
    return `<div class="capability">${avatar(p.kind,18)}<div class="grow"><b>${h(p.name)}${p===s.lead?' · 主 Agent':''}</b><small class="${a.allowed?'':'blocked-note'}">${h(a.note)}</small></div></div>`;
 }).join('')}
 ${s.busy?'<p class="hint">调整从下一轮开始生效</p>':''}`;
}
export function strategyButton(s){
 const mode=strategy(s);
 return `<button type="button" class="compact strategy" ${act('strategy')} aria-label="协作方式" title="${nameOf(strategies,mode)}">${I(mode==='solo'?'AtSign':mode==='confirm'?'ListChecks':'Network',15)}<span>${nameOf(strategies,mode)}</span>${I('ChevronDown',12)}</button>`;
}
export function strategyMenu(s) {
 return '<h5>本次会话的协作方式</h5>'+strategies.map(([k,n,d])=>`<button class="row" ${act('set-strategy',k)}><span class="grow">${n}<small>${h(d)}</small></span>${checked(strategy(s)===k)}</button>`).join('')+
 '<hr><p class="micro-note">消息开头 @成员 可直接交办。更改从下一轮生效，发送给 API 的材料仍需按范围确认。</p>';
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
 const a=capability(p,scope(s),s.conn(p));
 return !a.allowed?`<button class="warn" ${act('permission')}>${I('TriangleAlert',13)} ${h(p.name)} · ${h(a.note)}</button>`:'';
}
