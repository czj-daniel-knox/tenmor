import fs from 'node:fs';
import path from 'node:path';
import {check,validId,ROOT,read,write} from '../../shared/io.mjs';
import {listKnownWorkspaces,listWorkspaceFilesAsync,getWorkspaceDiffAsync,listLocalSkills,detectProjectRules} from './workspace-index.mjs';
import {dropSession,readUsage,readAntigravityUsage} from '../../adapters/local.mjs';
import {isManagedWorker} from '../../adapters/mcp-guard.mjs';
import {formatReviewBatchPrompt} from './review.mjs';
import {APP_VERSION} from '../../shared/version.mjs';
import {openCodexDesktopThread,queueCodexFollowup} from '../../plugin/server/runners.mjs';
import {listCodexSessions,findCodexSessionByIdOrQuery} from '../../plugin/server/codex-watcher.mjs';
import {pickFolder,attachedFile,openProject,showFolder,showApp,storage,previewReference} from './desktop.mjs';
import {directory} from './conversations.mjs';

const pluginOps=new Set(('bootstrap room draft.save draft.get messages poll usage watch.list watch.add watch.cancel watch.check watch.send codex.open codex.sessions '+
  'create patch bookmark reference member members send stop edit resend retry answer detail context preview attach files skills workspaces pick diff file.open desktop '+
  'review.list review.add review.update review.remove review.send pending.list handoff.prepare rules worktree.list worktree.patch worktree.preview worktree.apply worktree.remove').split(' '));
const restricted=new Set(['members','dispatch','status','watch.checkReport','mcp.claim','mcp.release']);
const showConnections=(reg,client)=>reg.list().map(c=>{
  if(client==='plugin') {delete c.args;delete c.executable;}
  return c;
});
function showThread(thread) {
  if(!thread) return null;
  const {thread_id,title,workspace,unassigned=false,participants,lead_id,pending_lead_id,pinned,archived,status,strategy,permission_mode,created_at,updated_at,live_run,codex_session_id,bookmarks=[]}=thread;
  return {thread_id,title,workspace,unassigned:!!unassigned,participants,lead_id,pending_lead_id,pinned,archived,status,strategy,permission_mode,created_at,updated_at,live_run,codex_session_id,bookmarks};
}
export function operations({store,events,registry,scheduler:s,materials,reviews,worktrees,watcher}) {
  let cachedUsage=null,usageLoading;
  const broadcast=(id,thread)=>{events.publish('thread',id,{thread:showThread(thread)});return showThread(thread);};
  const watches=()=>store.listWatches().map(({rollout_path,...w})=>w);
  function room(id) {
    const thread=showThread(store.getThread(id));
    check(thread,'找不到会话',404);
    return {
      thread,
      messages:store.getMessages(id,{limit:300}),
      context:store.getContext(id),
      runs:s.runs(id),
      followups:s.followups(id),
      annotations:reviews?reviews.list(id):[],
      worktrees:worktrees?worktrees.list(id):[],
      busy:s.busy(id),
    };
  }
  return async function invoke(action,b={},client='desktop') {
    if(client==='plugin') check(pluginOps.has(action),'请在独立应用中执行此操作',403);
    if(client==='mcp') check(restricted.has(action),'此操作仅提供给用户界面',403);
    const id=b.id?validId(b.id):'';
    const t=id?store.getThread(id):null;
    const thread=()=>check(t,'请先选择会话',404);
    const project=()=>directory(thread().workspace||store.getStudioConfig().default_workspace);
    switch(action) {
      case 'bootstrap':{
        store.migrate(registry.list());
        const threads=store.listThreads({includeArchived:true}).map(showThread);
        const cfg=store.getStudioConfig();
        const preferred=threads.find(item=>item.thread_id===(id||cfg.last_thread)&&!item.archived);
        const selected=preferred||threads.find(v=>!v.archived);
        return {cursor:events.cursor,threads,room:selected?room(selected.thread_id):null,connections:showConnections(registry,client),
          config:cfg,workspaces:listKnownWorkspaces(store),watches:watches(),usage:cachedUsage?.items||[],pending:s.pendingAttention(),version:APP_VERSION};
      }
      case 'poll':return events.since(b.after);
      case 'room':return room(id);
      case 'reference':return previewReference(project(),b.ref);
      case 'bookmark':{
        const mid=validId(b.message);
        check(store.getMessages(thread().thread_id,{limit:10000}).some(m=>m.id===mid),'未找到该条消息');
        return broadcast(id,store.change(id,t=>{
          const selected=new Set(t.bookmarks||[]);
          if(b.value===true)selected.add(mid);else selected.delete(mid);
          t.bookmarks=[...selected];
        },false));
      }
      case 'draft.save':
      case 'draft.get':{
        const folder=path.join(store.dataDir,'drafts');
        const dest=path.join(folder,thread().thread_id+'.json');
        if(!store.getStudioConfig().save_drafts)return {};
        if(action==='draft.get')return read(dest,{});
        if(b.clearIf){
          const draft=read(dest,{}),match=b.clearIf;
          if(draft.text?.trim()!==match.text||!!draft.memo!==!!match.memo||
             JSON.stringify((draft.files||[]).map(f=>f.id))!==JSON.stringify(match.attachments))return {};
        }
        const text=String(b.text||'').slice(0,100000);
        const files=materials.selected(id,b.attachments||[]).map(({id,name,kind,bytes,hash})=>({id,name,kind,bytes,hash}));
        return write(dest,{text,memo:!!b.memo,files});
      }
      case 'messages':return store.getMessages(thread().thread_id,{limit:Math.min(Math.max(Number(b.limit)||600,100),10000)});
      case 'create':{
        const next=store.createConversation({title:b.title,workspace:b.workspace,unassigned:b.unassigned},registry.list());
        store.updateStudioConfig({last_thread:next.thread_id});
        return broadcast(next.thread_id,next);
      }
      case 'patch':{
        check(!b.archived||!s.busy(id),'请先停止本次协作再归档');
        if(b.workspace!==undefined||b.unassigned!==undefined) check(!s.busy(id),'协作执行中无法切换项目归属');
        const hasHistory=store.getMessages(thread().thread_id,{limit:1}).length>0||s.runs(thread().thread_id).length>0;
        return broadcast(id,store.patch(thread().thread_id,b,{hasHistory}));
      }
      case 'members':{
        const data=thread();
        return {lead_id:data.lead_id,participants:data.participants.map(({id,name,kind,model,effort})=>({id,name,kind,model,effort,local:kind!=='api'}))};
      }
      case 'member':{
        const p=thread().participants.find(p=>p.id===b.member_id);
        const result=store.member(id,{...b,id:b.member_id},registry.list(),s.busy(id));
        if(p&&(b.action==='remove'||b.reset)) dropSession(p.id);
        return broadcast(id,result);
      }
      case 'dispatch':{
        check(!isManagedWorker()&&!(Number(b.recursion_depth)>0),'受管理的子 Agent 会话禁止递归调用协作室派单',403);
        const target=thread().participants.find(v=>v.id===b.target);
        check(target && target.kind!=='api','请明确指定本次会话的本地成员');
        check(!s.busy(id),'会话正在执行，请在协作室定向插话');
        return s.send(id,{target:target.id,text:b.text,origin:'mcp'});
      }
      case 'mcp.claim':{
        check(!isManagedWorker()&&!(Number(b.recursion_depth)>0),'受管理的子 Agent 会话禁止递归调用协作室派单',403);
        const tid=b.id?validId(b.id):'';
        check(tid,'缺少会话标识');
        return s.claimExternal(tid,{owner:String(b.owner||'mcp'),title:String(b.title||'')});
      }
      case 'mcp.release':{
        const tid=b.id?validId(b.id):'';
        if(tid) s.releaseExternal(tid,String(b.claim_id||''));
        return {ok:true};
      }
      case 'status': return s.runs(thread().thread_id).slice(0,5);
      case 'send':return s.send(id,{text:b.text,target:b.target,attachments:b.attachments,task_id:b.task_id,memo:b.memo,sync:b.sync,
        includeContext:b.includeContext,ignore_mention:b.ignore_mention,client_id:b.client_id});
      case 'stop':return s.stop(id,b.task_id);
      case 'edit':return s.edit(id,b.follow_id,b);
      case 'resend':return s.resend(id,b.follow_id);
      case 'retry':return s.retry(id,b.task_id);
      case 'detail':return s.detail(id,b.task_id);
      case 'answer':return s.answer(id,b.task_id,{...b,id:b.request_id});
      case 'context':{
        const context=store.updateContext(thread().thread_id,b.fields,{replace:true,expected:b.expected});
        events.publish('context',id,{context});return context;
      }
      case 'files':return listWorkspaceFilesAsync(project(),b.query);
      case 'skills':return listLocalSkills();
      case 'rules':return detectProjectRules(project(),{unassigned:!!thread().unassigned});
      case 'workspaces':return listKnownWorkspaces(store);
      case 'pick':return pickFolder();
      case 'diff':{
        let targetDir=project();
        let wtId='';
        if(b.worktree_id&&worktrees){
          const wt=check(worktrees.get(b.worktree_id),'工作树不存在',404);
          check(wt.threadId===thread().thread_id,'无权查看其他会话的工作树',403);
          targetDir=wt.worktreePath;wtId=wt.id;
        }
        const res=await getWorkspaceDiffAsync(targetDir,b.relative,{full:b.full===true,unassigned:!wtId&&!!thread().unassigned});
        return {...res,worktree_id:wtId};
      }
      case 'worktree.list':return worktrees?Promise.all(worktrees.list(thread().thread_id).map(w=>worktrees.inspect(w.id))):[];
      case 'worktree.patch':{
        check(worktrees,'工作树服务未启用',500);
        const wt=check(worktrees.get(b.worktree_id),'工作树不存在',404);
        check(wt.threadId===thread().thread_id,'工作树不属于此会话',403);
        return worktrees.exportPatch(wt.id);
      }
      case 'worktree.preview':{
        check(worktrees,'工作树服务未启用',500);
        const wt=check(worktrees.get(b.worktree_id),'工作树不存在',404);
        check(wt.threadId===thread().thread_id,'工作树不属于此会话',403);
        return worktrees.previewApply(wt.id);
      }
      case 'worktree.apply':{
        check(worktrees,'工作树服务未启用',500);
        const wt=check(worktrees.get(b.worktree_id),'工作树不存在',404);
        check(wt.threadId===thread().thread_id,'工作树不属于此会话',403);
        return worktrees.applyToMain(wt.id);
      }
      case 'worktree.remove':{
        check(worktrees,'工作树服务未启用',500);
        const wt=check(worktrees.get(b.worktree_id),'工作树不存在',404);
        check(wt.threadId===thread().thread_id,'工作树不属于此会话',403);
        return worktrees.remove(wt.id,{force:b.force===true});
      }
      case 'pending.list':return s.pendingAttention();
      case 'handoff.prepare':return s.handoffPacket(thread().thread_id,b.task_id);
      case 'review.list':return reviews?reviews.list(thread().thread_id):[];
      case 'review.add':{
        check(reviews,'审阅服务未启用',500);
        const item=reviews.add(thread().thread_id,b);
        events.publish('review',id,{annotations:reviews.list(id)});
        return item;
      }
      case 'review.update':{
        check(reviews,'审阅服务未启用',500);
        const item=reviews.update(thread().thread_id,b.annotation_id,b);
        events.publish('review',id,{annotations:reviews.list(id)});
        return item;
      }
      case 'review.remove':{
        check(reviews,'审阅服务未启用',500);
        const res=reviews.remove(thread().thread_id,b.annotation_id);
        events.publish('review',id,{annotations:reviews.list(id)});
        return res;
      }
      case 'review.send':{
        check(reviews,'审阅服务未启用',500);
        const tid=thread().thread_id;
        const all=reviews.list(tid);
        const ids=Array.isArray(b.annotation_ids)&&b.annotation_ids.length?new Set(b.annotation_ids):null;
        const picked=all.filter(a=>(ids?ids.has(a.id):a.status==='open'));
        check(picked.length,'请先添加至少一条待处理的审阅批注');
        const diffMeta=await getWorkspaceDiffAsync(project(),'',{unassigned:!!thread().unassigned});
        const prompt=formatReviewBatchPrompt(picked,{extraNote:b.note||'',currentHead:diffMeta.head||''});
        const targetId=b.target||'';
        const targetMember=targetId?thread().participants.find(p=>p.id===targetId):null;
        const ack=await s.send(tid,{
          text:prompt,
          target:targetId,
          task_id:b.task_id||'',
          sync:b.sync===true,
          ignore_mention:true,
          origin:targetMember?.kind==='api'?'confirm':'review',
        });
        reviews.markSent(tid,picked.map(a=>a.id),{runId:ack.run_id||'',targetMemberId:targetId||thread().lead_id});
        events.publish('review',tid,{annotations:reviews.list(tid)});
        return {...ack,sent_count:picked.length};
      }
      case 'attach':return materials.put(thread().thread_id,b.relative?attachedFile(project(),b.relative):b.material);
      case 'preview':return materials.get(thread().thread_id,b.attachment);
      case 'file.open':return openProject(project(),b.relative,b.reveal===true);
      case 'desktop':return showApp(id,b.settings);
      case 'system.open':return showFolder(b.folder,store);
      case 'storage':return storage(store);
      case 'config':{
        if(b.lead_provider) {
          const c=registry.get(b.lead_provider);
          check(c.kind!=='api'&&!c.disabled,'主 Agent 必须是本地成员');
        }
        const cfg=store.updateStudioConfig(b);
        events.publish('config','',{config:cfg});return cfg;
      }
      case 'connection.save':return registry.save(b.connection);
      case 'connection.remove':{
        for(const x of s.active.values()) check(!x.members.some(p=>p.connection_id===b.connection_id),'请先等待使用该连接的协作结束');
        await registry.remove(b.connection_id);return {ok:true};
      }
      case 'connection.refresh':return registry.refresh(b.connection_id);
      case 'login':registry.login();return {ok:true};
      case 'usage':{
        if(cachedUsage && !b.force&&Date.now()-cachedUsage.at<90000) return cachedUsage;
        if(!usageLoading) {
          usageLoading=(async()=>{
            const jobs=[];
            const cx=registry.list().find(c=>c.id==='codex'&&!c.disabled);
            if(cx) jobs.push(readUsage({cwd:store.defaultWorkspace,connection:cx}).catch(()=>[]));
            const ag=registry.list().find(c=>c.id==='antigravity'&&!c.disabled);
            if(ag) jobs.push(readAntigravityUsage({cwd:store.defaultWorkspace}).catch(()=>[]));
            const settled=await Promise.all(jobs);
            const items=settled.flat();
            cachedUsage={items,at:Date.now()};
            return cachedUsage;
          })().finally(()=>usageLoading=null);
        }
        return usageLoading;
      }
      case 'codex.open':{
        const result=openCodexDesktopThread(b.session_id);
        check(result.opened,result.error||'无法打开此 Codex 会话');
        return {ok:true};
      }
      case 'codex.sessions':return listCodexSessions({limit:32}).map(({rollout_path,...session})=>session);
      case 'watch.list':return watches();
      case 'watch.add':{
        const session=check(findCodexSessionByIdOrQuery(b.session_id),'找不到 Codex 会话');
        check(session.id===b.session_id,'请从列表中选择原会话');
        const mode=b.handoff?'handoff':'sync_only';
        const existing=store.listWatches({onlyActive:true}).find(w=>w.codex_session_id===session.id&&w.mode===mode&&w.thread_id===id);
        store.upsertWatch({watch_id:existing?.watch_id,thread_id:thread().thread_id,codex_session_id:session.id,codex_title:session.title,cwd:session.cwd,
          rollout_path:session.rollout_path,mode,status:'watching',baseline_turn_id:session.last_complete_turn_id||'',followup_prompt:b.text||''});
        events.publish('watches','',{watches:watches()});return watches();
      }
      case 'watch.send':{
        const w=check(store.getWatch(b.watch_id),'找不到监听任务');
        check(w.thread_id===id,'请在所属会话中补充');
        check(thread().permission_mode==='workspace-write','外部原会话不能强制应用本会话的只读或工作树限制，未发送');
        check(w.status==='watching','该跟踪已结束，请在原会话中确认状态');
        const result=await queueCodexFollowup({sessionId:w.codex_session_id,cwd:w.cwd,message:b.text});
        check(result.ok,result.error||'未能送达');return {status:'engine_queue'};
      }
      case 'watch.cancel':{
        check(store.getWatch(b.watch_id),'监听任务不存在');
        store.upsertWatch({watch_id:b.watch_id,status:'cancelled'});
        events.publish('watches','',{watches:watches()});return watches();
      }
      case 'watch.checkReport':{
        if(!b.dryRun) store.migrate(registry.list());
        const report=await watcher.checkAll({watchId:b.watchId||'',dryRun:b.dryRun===true});
        if(!b.dryRun) events.publish('watches','',{watches:watches()});
        return {checked:report.checked,triggered:report.triggered.map(({dispatch})=>({dispatch}))};
      }
      case 'watch.check':{
        await watcher.checkAll({watchId:b.watch_id||''});
        events.publish('watches','',{watches:watches()});return watches();
      }
      default:throw Object.assign(new Error('操作不可用'),{status:404});
    }
  };
}
