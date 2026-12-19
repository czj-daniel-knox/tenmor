import fs from 'node:fs';
import path from 'node:path';
import {check,validId,ROOT,read,write} from '../../shared/io.mjs';
import {listKnownWorkspaces,listWorkspaceFiles,getWorkspaceDiff,listLocalSkills} from './workspace-index.mjs';
import {dropSession,readUsage} from '../../adapters/local.mjs';
import {openCodexDesktopThread,queueCodexFollowup} from '../../plugin/server/runners.mjs';
import {listCodexSessions,findCodexSessionByIdOrQuery} from '../../plugin/server/codex-watcher.mjs';
import {pickFolder,attachedFile,openProject,showFolder,showApp,storage,previewReference} from './desktop.mjs';
import {directory} from './conversations.mjs';

const pluginOps=new Set(('bootstrap room draft.save draft.get messages poll usage watch.list watch.add watch.cancel watch.check watch.send codex.open codex.sessions '+
  'create patch bookmark reference member members send stop edit resend retry answer detail context preview attach files skills workspaces pick diff file.open desktop').split(' '));
const restricted=new Set(['members','dispatch','status','watch.checkReport']);
const showConnections=(reg,client)=>reg.list().map(c=>{
  if(client==='plugin') {delete c.args;delete c.executable;}
  return c;
});
function showThread(thread) {
  if(!thread) return null;
  const {thread_id,title,workspace,unassigned=false,participants,lead_id,pending_lead_id,pinned,archived,status,strategy,permission_mode,created_at,updated_at,live_run,codex_session_id,bookmarks=[]}=thread;
  return {thread_id,title,workspace,unassigned:!!unassigned,participants,lead_id,pending_lead_id,pinned,archived,status,strategy,permission_mode,created_at,updated_at,live_run,codex_session_id,bookmarks};
}
export function operations({store,events,registry,scheduler:s,materials,watcher}) {
  let cachedUsage=null,usageLoading;
  const broadcast=(id,thread)=>{events.publish('thread',id,{thread:showThread(thread)});return showThread(thread);};
  const watches=()=>store.listWatches().map(({rollout_path,...w})=>w);
  function room(id) {
    const thread=showThread(store.getThread(id));
    check(thread,'找不到会话',404);
    return {thread,messages:store.getMessages(id,{limit:300}),context:store.getContext(id),runs:s.runs(id),followups:s.followups(id),busy:s.busy(id)};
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
          config:cfg,workspaces:listKnownWorkspaces(store),watches:watches(),usage:cachedUsage?.items||[],version:'2.1.0'};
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
        return broadcast(id,store.patch(thread().thread_id,b));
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
        const target=thread().participants.find(v=>v.id===b.target);
        check(target && target.kind!=='api','请明确指定本次会话的本地成员');
        check(!s.busy(id),'会话正在执行，请在协作室定向插话');
        return s.send(id,{target:target.id,text:b.text,origin:'mcp'});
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
      case 'files':return listWorkspaceFiles(project(),b.query);
      case 'skills':return listLocalSkills();
      case 'workspaces':return listKnownWorkspaces(store);
      case 'pick':return pickFolder();
      case 'diff':return getWorkspaceDiff(project(),b.relative);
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
        if(registry.get('codex').disabled) return {items:[]};
        if(cachedUsage && !b.force&&Date.now()-cachedUsage.at<90000) return cachedUsage;
        if(!usageLoading) usageLoading=readUsage({cwd:store.defaultWorkspace,connection:registry.get('codex')}).then(items=>{
          cachedUsage={items,at:Date.now()};return cachedUsage;
        }).finally(()=>usageLoading=null);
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
