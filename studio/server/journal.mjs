import fs from 'node:fs';
import path from 'node:path';
import {read,write,append,lines,validId,uid,now,check} from '../../shared/io.mjs';

export function brief(task) {
  const {id,run_id,member_id,name,kind,model,effort,actualModel,actualEffort,title,step,phase,status,started_at,updated_at,ended_at,created_at,files,usage}=task;
  return {id,run_id,member_id,name,kind,model,effort,actualModel,actualEffort,title,step,phase,status,started_at,updated_at,ended_at,created_at,files,usage,
    number:task.number,integratedReview:task.integratedReview,canMergeReview:task.canMergeReview,
    attention:task.request?.type||'',error:task.error?.slice(0,200)};
}
function overview(run) {
  const {id,thread_id,title,created_at,ended_at,updated_at,status,lead_id,error,external,from_task,retry_of,strategy,accounting,merged,checkPending}=run;
  return {id,thread_id,title,created_at,ended_at,updated_at,status,lead_id,error,external,from_task,retry_of,strategy,accounting,merged,checkPending,tasks:run.tasks.map(brief)};
}
export class Journal {
  constructor({store,publish=()=>{}}) {
    this.store=store;this.publish=publish;this.index=new Map();
  }
  dir(id) {return path.join(this.store.dataDir,'runs',validId(id));}
  log(id,task){return path.join(this.dir(id),'events',validId(task)+'.jsonl');}
  file(id,run){return path.join(this.dir(id),validId(run)+'.json');}
  getRun(id,rid){return check(read(this.file(id,rid),null),'轮次不存在',404);}
  runs(id) {
    if(!this.index.has(id)) {
      const dir=this.dir(id);
      const items=fs.existsSync(dir)?fs.readdirSync(dir).filter(f=>/^r-[\da-f-]+\.json$/.test(f)).map(f=>overview(read(path.join(dir,f),{}))):[];
      this.index.set(id,items.sort((a,b)=>b.created_at.localeCompare(a.created_at)));
    }
    return this.index.get(id);
  }
  save(run,task=null) {
    const id=run.thread_id;
    run.updated_at=now();
    if(task) task.updated_at=run.updated_at;
    const list=this.runs(id);
    write(this.file(id,run.id),run);
    const pos=list.findIndex(v=>v.id===run.id);
    const summary=overview(run);
    if(pos<0) list.unshift(summary);else list[pos]=summary;
    this.publish('run',id,{run:summary,task_id:task?.id});
  }
  event(run,task,data) {
    const evt=append(this.log(run.thread_id,task.id),{...data,id:uid('e'),task_id:task.id,at:now()});
    if(evt.status==='failed'&&evt.kind!=='error'){
      task.issues=[...new Set([...(task.issues||[]),(evt.title||'工具调用')+' 失败'+(evt.exit!=null?' (退出码 '+evt.exit+')':'')])].slice(-12);
    }
    if(evt.title) task.step=evt.title.slice(0,180);
    if(evt.files) task.files=[...new Set([...task.files,...evt.files])].slice(-200);
    this.save(run,task);
    this.publish('event',run.thread_id,evt);
  }
  detail(id,tid) {
    const summary=check(this.runs(id).find(r=>r.tasks.some(t=>t.id===tid)),'活动不存在',404);
    const run=this.getRun(id,summary.id);
    const task=run.tasks.find(t=>t.id===tid);
    const followups=this.followups(id).filter(f=>f.task_id===tid||f.bound_task_id===tid);
    const linked=new Set(followups.map(f=>f.next_run_id).filter(Boolean));
    for(const later of this.runs(id).filter(r=>r.from_task===tid&&!linked.has(r.id)).reverse()){
      const source=this.getRun(id,later.id);
      followups.push({id:later.id,task_id:tid,status:later.status,text:source.text||later.title,
        next_run_id:later.id,created_at:later.created_at,linked:true});
    }
    const resolved=this.runs(id).find(r=>r.retry_of===tid&&r.status==='completed');
    const jobs=run.tasks.filter(t=>t.phase==='work');
    const link=t=>({id:t.id,number:t.number,title:t.title,name:t.name,status:t.status,kind:t.kind});
    const inputs=(task.deps||[]).map(i=>jobs[i]).filter(Boolean);
    const next=jobs.filter(t=>t.deps?.some(i=>jobs[i]===task));
    const source=run.tasks.find(t=>t.id===(task.parent_task_id||task.clarification?.task_id));
    const questions=run.tasks.filter(t=>t.parent_task_id===tid);
    const review=run.tasks.find(t=>t.id===task.verification_id&&t.id!==tid);
    return {...task,verification:task.verification||run.tasks.find(t=>t.id===task.verification_id)?.result,
      constraints:run.constraints||'',dependencies:inputs.map(t=>t.title),
      handoff:{inputs:inputs.map(link),next:next.map(link),source:source&&link(source),questions:questions.map(link),review:review&&link(review)},
      accounting:run.accounting,events:lines(this.log(id,tid)),followups,resolvedBy:resolved?.id};
  }
  followups(id){return read(path.join(this.dir(id),'followups.json'),[]);}
  follow(id,next) {
    const items=this.followups(id),i=items.findIndex(v=>v.id===next.id);
    next.updated_at=now();
    if(i<0) items.push(next); else items[i]=next;
    write(path.join(this.dir(id),'followups.json'),items);
    this.publish('follow',id,{item:next});
    return next;
  }
  recover() {
    for(const thread of this.store.listThreads({includeArchived:true})) {
      const id=thread.thread_id;
      for(const r of [...this.runs(id)]) {
        if(!['running','attention','queued'].includes(r.status)) continue;
        const run=this.getRun(id,r.id);
        run.status='paused';run.error='上次服务中断，未自动重发。请检查原会话后再试。';
        for(const task of run.tasks) if(['running','attention','queued'].includes(task.status)) {
          task.status='paused';task.step=run.error;task.ended_at=now();delete task.request;
        }
        this.save(run);
        this.store.finishRound(id,'paused');
      }
      for(const f of this.followups(id)) if(['sending','queued'].includes(f.status))
        this.follow(id,{...f,status:f.status==='sending'?'failed':'paused',error:'上次服务中断，未自动重发'});
    }
  }
}
