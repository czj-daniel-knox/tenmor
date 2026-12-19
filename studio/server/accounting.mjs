import {createHash} from 'node:crypto';
import {tokenComparison} from '../../shared/policy.mjs';
export const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function comparable(x){
 const {member,run,t,data,attachments}=x;
 return digest([t.workspace,member.connection_id,member.id,member.model,member.effort,run.permission,data.body,attachments.map(a=>[a.name,a.hash])]);
}
export function baseline(r,past){
 if(r.from_task||r.retry_of||r.changed||!r.key)return;
 return past.find(p=>p.id!==r.id&&p.accounting?.referenceKey===r.key&&p.accounting.solo&&p.accounting.totalTokens>0
    &&(p.accounting.finishedContext||'')===(r.initialContext||''))?.accounting.totalTokens;
}
export function account(x,past){
 const r=x.run;
 const tasks=r.tasks.filter(t=>t.invoked);
 const reported=tasks.filter(t=>Number.isSafeInteger(t.usage?.totalTokens)&&t.usage.totalTokens>=0);
 const stats={calls:tasks.length,reported:reported.length,totalTokens:reported.reduce((n,t)=>n+t.usage.totalTokens,0),
   complete:tasks.length>0&&tasks.length===reported.length&&reported.every(t=>!t.usage.partial),
   addedChars:tasks.reduce((n,t)=>n+(t.addedChars||0),0),
   reusedChars:tasks.reduce((n,t)=>n+(t.reusedChars||0),0),
   integratedReview:tasks.some(t=>t.integratedReview&&t.status==='completed')&&!tasks.some(t=>t.phase==='verify'),
   dispatched:tasks.filter(t=>t.phase==='work'||t.phase==='clarify').length};
 // Don't run a baseline. A previous, user-initiated, measured solo turn is the only reference.
 const solo=r.tasks.length===1&&r.tasks[0].phase==='direct'&&r.tasks[0].member_id===r.lead_id;
 stats.solo=solo;
 if(!r.from_task&&!r.retry_of&&r.status==='completed'&&!r.changed&&stats.complete&&r.key){
   stats.referenceKey=r.key;
   if(solo&&x.member?.session_id)stats.finishedContext=digest(x.member.session_id);
   const match=baseline(r,past);
   if(!solo&&match)Object.assign(stats,tokenComparison(stats.totalTokens,match));
 }
 return stats;
}
