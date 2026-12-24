import fs from 'node:fs';
import path from 'node:path';
import {check,validId,ROOT,read,write,uid,now} from '../../shared/io.mjs';
import {listKnownWorkspaces,listWorkspaceFilesAsync,getWorkspaceDiffAsync,listLocalSkills,detectProjectRules} from './workspace-index.mjs';
import {dropSession,readUsage,readAntigravityUsageDetail} from '../../adapters/local.mjs';
import {discoverLocalAgents} from '../../adapters/discovery.mjs';
import {isManagedWorker} from '../../adapters/mcp-guard.mjs';
import {formatReviewBatchPrompt} from './review.mjs';
import {evaluateExecutionGate} from './access-gate.mjs';
import {probeApiPrepaidBalance,supportsBalance} from './usage-ledger.mjs';
import {classifyFile} from './artifacts.mjs';
import {parseDocxPreview,parseXlsxPreview} from './office-preview.mjs';
import {APP_VERSION} from '../../shared/version.mjs';
import {openCodexDesktopThread,queueCodexFollowup} from '../../plugin/server/runners.mjs';
import {listCodexSessions,findCodexSessionByIdOrQuery} from '../../plugin/server/codex-watcher.mjs';
import {pickFolder,pickFiles,attachedFile,projectFile,openProject,showFolder,showApp,storage,previewReference} from './desktop.mjs';
import {directory,sameWorkspacePath} from './conversations.mjs';

const pluginOps=new Set(('bootstrap room draft.save draft.get messages poll usage usage.ledger watch.list watch.add watch.cancel watch.check watch.send codex.open codex.sessions '+
  'create fork patch bookmark reference member members send stop recall message.edit edit resend retry answer detail context preview attach files skills workspaces projects project.save project.remove pick pick.files diff file.open desktop '+
  'review.list review.add review.update review.remove review.send pending.list handoff.prepare rules worktree.list worktree.patch worktree.preview worktree.apply worktree.remove '+
  'artifacts.list artifacts.register artifacts.refresh artifacts.restore artifacts.preview manifest.get manifest.save manifest.send run.signoff '+
  'tools.list tools.open playbooks.list playbooks.save playbooks.remove playbooks.restore playbooks.render '+
  'side.list side.ask side.clear').split(' '));
const restricted=new Set(['members','dispatch','status','watch.checkReport','mcp.claim','mcp.release']);
const showConnections=(reg,client)=>reg.list().map(c=>{
  if(client==='plugin') {delete c.args;delete c.executable;delete c.env;}
  return c;
});
function showThread(thread) {
  if(!thread) return null;
  const {thread_id,title,workspace,workspaces,project_id,project_name,project_files,forked_from,unassigned=false,participants,lead_id,pending_lead_id,pinned,archived,status,strategy,permission_mode,approval_policy='ask',created_at,updated_at,live_run,codex_session_id,bookmarks=[]}=thread;
  return {thread_id,title,workspace,
    ...(Array.isArray(workspaces)&&workspaces.length?{workspaces}:{}),
    ...(project_id?{project_id}:{}),
    ...(project_name?{project_name}:{}),
    ...(Array.isArray(project_files)&&project_files.length?{project_files}:{}),
    ...(forked_from?{forked_from}:{}),
    unassigned:!!unassigned,participants,lead_id,pending_lead_id,pinned,archived,status,strategy,permission_mode,approval_policy,created_at,updated_at,live_run,codex_session_id,bookmarks};
}
export function operations({store,events,registry,scheduler:s,materials,reviews,worktrees,artifacts,media,localTools,usageLedger,playbooks,watcher}) {
  let cachedUsage=null,usageLoading;
  const sideJobs=new Map();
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
      artifacts:artifacts?artifacts.list(id):[],
      manifest:artifacts?artifacts.getManifest(id):{items:[],note:''},
      busy:s.busy(id),
    };
  }
  return async function invoke(action,b={},client='desktop') {
    if(client==='plugin') check(pluginOps.has(action),'请在独立应用中执行此操作',403);
    if(client==='mcp') check(restricted.has(action),'此操作仅提供给用户界面',403);
    const id=b.id&&!action.startsWith('playbooks.')?validId(b.id):'';
    const t=id?store.getThread(id):null;
    const thread=()=>check(t,'请先选择会话',404);
    const projectDirs=()=>{
      const cur=thread();
      const raw=Array.isArray(cur.workspaces)&&cur.workspaces.length?cur.workspaces:[cur.workspace||store.getStudioConfig().default_workspace];
      return raw.filter(Boolean).map(d=>directory(d));
    };
    const attachmentDirs=()=>{
      const cur=thread();
      const dirs=(cur.participants||[]).map(p=>path.join(store.dataDir,'sessions',p.id,'attachments'));
      return dirs.filter(d=>fs.existsSync(d));
    };
    const sideFile=tid=>path.join(store.dataDir,'runs',validId(tid),'side-chat.json');
    const readSide=tid=>read(sideFile(tid),{items:[],selection:null,member_id:''});
    const writeSide=(tid,data)=>write(sideFile(tid),data);
    const project=(overrideRoot='')=>{
      const dirs=projectDirs();
      if(overrideRoot&&typeof overrideRoot==='string'&&overrideRoot.trim()) {
        const hit=dirs.find(d=>sameWorkspacePath(d,overrideRoot));
        check(hit,'所选目录不属于当前项目',403);
        return hit;
      }
      return dirs[0];
    };
    switch(action) {
      case 'bootstrap':{
        store.migrate(registry.list());
        const threads=store.listThreads({includeArchived:true}).map(showThread);
        const cfg=store.getStudioConfig();
        const preferred=threads.find(item=>item.thread_id===(id||cfg.last_thread)&&!item.archived);
        const selected=preferred||threads.find(v=>!v.archived);
        return {cursor:events.cursor,threads,room:selected?room(selected.thread_id):null,connections:showConnections(registry,client),
          config:cfg,workspaces:listKnownWorkspaces(store),projects:store.listProjects(),watches:watches(),
          usage:cachedUsage?.items||[],usageDetail:cachedUsage||null,
          ledger:usageLedger?usageLedger.summarize('week'):null,
          localTools:localTools?localTools.getConfig():null,
          playbooks:playbooks?playbooks.list():[],
          pending:s.pendingAttention(),version:APP_VERSION};
      }
      case 'poll':return events.since(b.after);
      case 'room':return room(id);
      case 'reference':return previewReference(projectDirs(),b.ref,{
        allowExternal:b.allow_external===true,
        extraAllowedDirs:attachmentDirs(),
        full:b.full===true,
        media,
        localTools,
      });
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
        const next=store.createConversation({
          title:b.title,workspace:b.workspace,workspaces:b.workspaces,project_id:b.project_id,
          project_name:b.project_name,project_files:b.project_files,unassigned:b.unassigned,
        },registry.list());
        store.updateStudioConfig({last_thread:next.thread_id});
        return broadcast(next.thread_id,next);
      }
      case 'fork':{
        const srcId=thread().thread_id;
        const forked=store.forkConversation(srcId,{message_id:b.message_id||'',exclude_message:b.exclude_message===true,title:b.title||''},registry.list());
        const extraAtts=Array.isArray(b.extra_attachments)?b.extra_attachments.filter(Boolean):[];
        const cloneIds=[...new Set([...forked.attachmentIds,...extraAtts])];
        if(cloneIds.length) materials.cloneFor(srcId,forked.thread.thread_id,cloneIds);
        store.updateStudioConfig({last_thread:forked.thread.thread_id});
        return broadcast(forked.thread.thread_id,forked.thread);
      }
      case 'patch':{
        check(!b.archived||!s.busy(id),'请先停止本次协作再归档');
        if(b.workspace!==undefined||b.unassigned!==undefined||b.workspaces!==undefined||b.project_id!==undefined) check(!s.busy(id),'协作执行中无法切换项目归属');
        if(b.permission_mode!==undefined||b.approval_policy!==undefined) s.clearSessionApprovals(id);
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
      case 'send':return s.send(id,{text:b.text,target:b.target,attachments:b.attachments,quotes:b.quotes,task_id:b.task_id,memo:b.memo,sync:b.sync,
        includeContext:b.includeContext,ignore_mention:b.ignore_mention,client_id:b.client_id});
      case 'stop':return s.stop(id,b.task_id);
      case 'recall':return s.recall(id,b.message_id||'');
      case 'message.edit':{
        const updated=store.updateMemoMessage(thread().thread_id,b.message_id,b.text);
        events.publish('external',id,{edited:updated.id});
        return updated;
      }
      case 'edit':return s.edit(id,b.follow_id,b);
      case 'resend':return s.resend(id,b.follow_id);
      case 'retry':return s.retry(id,b.task_id);
      case 'detail':return s.detail(id,b.task_id,{limit:b.limit,before:b.before});
      case 'run.signoff':{
        return s.signoffRun(thread().thread_id,b.run_id,{status:b.status||'approved',note:b.note||'',versionIds:b.version_ids||[]});
      }
      case 'answer':return s.answer(id,b.task_id,{...b,id:b.request_id});
      case 'context':{
        const context=store.updateContext(thread().thread_id,b.fields,{replace:true,expected:b.expected});
        events.publish('context',id,{context});return context;
      }
      case 'files':return listWorkspaceFilesAsync(project(b.root),b.query);
      case 'skills':return listLocalSkills();
      case 'rules':return detectProjectRules(project(b.root),{unassigned:!!thread().unassigned});
      case 'workspaces':return listKnownWorkspaces(store);
      case 'projects':return store.listProjects();
      case 'project.save':{
        const item=store.saveProject({id:b.project_id||b.id||'',name:b.name||'',folders:b.folders||[],files:b.files||[]});
        events.publish('projects','',{projects:store.listProjects()});
        return item;
      }
      case 'project.remove':{
        const res=store.removeProject(b.project_id||b.id);
        events.publish('projects','',{projects:res.projects});
        return res;
      }
      case 'pick':return pickFolder({multi:b.multi===true,title:b.title||''});
      case 'pick.files':return pickFiles({multi:b.multi!==false,title:b.title||''});
      case 'diff':{
        let targetDir=project(b.root);
        let wtId='';
        if(b.worktree_id&&worktrees){
          const wt=check(worktrees.get(b.worktree_id),'工作树不存在',404);
          check(wt.threadId===thread().thread_id,'无权查看其他会话的工作树',403);
          targetDir=wt.worktreePath;wtId=wt.id;
        }
        const res=await getWorkspaceDiffAsync(targetDir,b.relative,{full:b.full===true,unassigned:!wtId&&!!thread().unassigned});
        return {...res,worktree_id:wtId,root:targetDir};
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
        check(!s.busy(id),'会话正在执行，暂不能合并工作树',409);
        check(thread().permission_mode!=='read-only','只读模式禁止合并工作树',403);
        s.acquireWorkspace({...thread(),permission_mode:'workspace-write'});
        try {return await worktrees.applyToMain(wt.id,b.revision);}
        finally {s.resourceLocks.release(id);}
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
        if(b.worktree_id)check(worktrees?.get(b.worktree_id)?.threadId===id,'所选工作树不属于当前会话',403);
        const root=(b.worktree_id||!b.root||sameWorkspacePath(project(),b.root))?'':project(b.root);
        if(b.artifact_id||b.version_id) {
          const art=check(artifacts?.get(id,b.artifact_id),'批注产物不存在',404);
          check(!b.worktree_id&&art.relative===b.file&&sameWorkspacePath(art.root,root||project()),'批注与产物路径不匹配',409);
          check(!b.version_id||art.versions.some(v=>v.version_id===b.version_id),'批注版本不存在',409);
        }
        const item=reviews.add(thread().thread_id,{...b,root});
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
        const wt=b.worktree_id?worktrees?.get(b.worktree_id):null;
        if(b.worktree_id)check(wt?.threadId===tid,'所选工作树不属于当前会话',403);
        const root=(wt||!b.root||sameWorkspacePath(project(),b.root))?'':project(b.root);
        const picked=all.filter(a=>a.status==='open'&&(!ids||ids.has(a.id))&&
          (a.worktree_id||'')===(b.worktree_id||'')&&(a.root||'')===root);
        if(ids)check(picked.length===ids.size,'批注来源或状态已变化，请刷新后确认',409);
        check(picked.length,'请先添加至少一条待处理的审阅批注');
        const diffMeta=await getWorkspaceDiffAsync(wt?.worktreePath||root||project(),'',{unassigned:!wt&&!!thread().unassigned});
        check(!s.busy(tid),'请等待当前任务完成后再派回批注',409);
        const current=reviews.list(tid);
        check(picked.every(a=>current.some(c=>c.id===a.id&&c.status==='open'&&a.updated_at===c.updated_at)),'批注已更新，请重新核对',409);
        const artMap=artifacts?new Map(artifacts.list(tid).map(a=>[a.id,a.current_version_id])):null;
        const prompt=formatReviewBatchPrompt(picked,{extraNote:b.note||'',currentHead:diffMeta.head||'',artifactVersions:artMap});
        const targetId=b.target||'';
        const targetMember=targetId?thread().participants.find(p=>p.id===targetId):null;
        if(targetId)check(targetMember,'所选成员已离开，请重新选择返工成员',409);
        const ack=await s.send(tid,{
          text:prompt,
          target:targetId,
          task_id:b.task_id||'',
          sync:b.sync===true,
          ignore_mention:true,
          origin:targetMember?.kind==='api'?'confirm':'review',
        });
        check(ack.status!=='failed',ack.error||'投递失败，批注仍待发送',409);
        reviews.markSent(tid,picked.map(a=>a.id),{runId:ack.run_id||'',targetMemberId:targetId||thread().lead_id});
        events.publish('review',tid,{annotations:reviews.list(tid)});
        return {...ack,sent_count:picked.length};
      }
      case 'attach':return materials.put(thread().thread_id,b.relative?attachedFile(project(),b.relative):b.material);
      case 'preview':return materials.get(thread().thread_id,b.attachment);
      case 'file.open':{
        if(localTools && !b.reveal && typeof b.relative==='string') {
          if(!b.allow_external && !path.isAbsolute(b.relative)) {
            const abs=projectFile(project(b.root),b.relative);
            return localTools.openWithLocalApp(abs,{appId:b.app_id||'',reveal:false});
          }
          if(b.allow_external && path.isAbsolute(b.relative)) {
            check(client==='desktop','请在独立桌面应用中打开项目外本机文件',403);
            const candidate=path.resolve(b.relative);
            check(fs.statSync(candidate,{throwIfNoEntry:false})?.isFile(),'目标文件不存在',404);
            const real=fs.realpathSync.native(candidate);
            check(!/\.(?:exe|com|msi|lnk|url|scr|hta|reg|pif|cpl|dll|sys|bat|cmd|zip|asar)$/i.test(real)&&!real.split(path.sep).includes('.git'),'此类文件不可直接外部打开',403);
            return localTools.openWithLocalApp(real,{appId:b.app_id||'',reveal:false});
          }
        }
        return openProject(project(b.root),b.relative,b.reveal===true,{allowExternal:b.allow_external===true,extraAllowedDirs:attachmentDirs()});
      }
      case 'tools.list':return localTools?localTools.getConfig():{apps:[],rules:[]};
      case 'tools.save':{
        check(client==='desktop','请在独立桌面应用中更改本地工具配置',403);
        check(localTools,'本地工具服务未启用',500);
        const cfg=localTools.saveConfig(b);
        events.publish('tools','',{localTools:cfg});
        return cfg;
      }
      case 'tools.open':{
        check(localTools,'本地工具服务未启用',500);
        const baseRoot=project(b.root);
        const rel=String(b.relative||'').replace(/\\/g,'/');
        const abs=projectFile(baseRoot,rel);
        const res=await localTools.openWithLocalApp(abs,{appId:b.app_id||'',reveal:b.reveal===true});
        if(artifacts) {
          try {
            artifacts.registerFile(thread().thread_id,baseRoot,rel,{source:'workspace'});
            events.publish('artifacts',thread().thread_id,{artifacts:artifacts.list(thread().thread_id)});
          } catch {}
        }
        return res;
      }
      case 'artifacts.list':{
        check(artifacts,'产物服务未启用',500);
        const tid=thread().thread_id;
        const ref=artifacts.refreshExternalChanges(tid);
        if(ref.changed.length) {
          events.publish('artifacts',tid,{artifacts:ref.items,changed:ref.changed.map(a=>a.id)});
        }
        return artifacts.scanWorkspace(tid,projectDirs());
      }
      case 'artifacts.register':{
        check(artifacts,'产物服务未启用',500);
        const tid=thread().thread_id;
        const baseRoot=project(b.root);
        const res=check(artifacts.registerFile(tid,baseRoot,b.relative,{source:'user',note:b.note||'',forceSnapshot:b.snapshot===true}),'无法登记该文件，请确认文件位于当前项目中');
        events.publish('artifacts',tid,{artifacts:artifacts.list(tid)});
        return res;
      }
      case 'artifacts.refresh':{
        check(artifacts,'产物服务未启用',500);
        const tid=thread().thread_id;
        const ref=artifacts.refreshExternalChanges(tid);
        if(ref.changed.length) {
          events.publish('artifacts',tid,{artifacts:ref.items,changed:ref.changed.map(a=>a.id)});
        }
        return ref;
      }
      case 'artifacts.restore':{
        check(artifacts,'产物服务未启用',500);
        const tid=thread().thread_id;
        const art=check(artifacts.get(tid,b.artifact_id),'产物不存在',404);
        project(art.root);
        check(thread().permission_mode==='workspace-write','当前权限不允许覆盖项目原件',403);
        check(!s.busy(tid),'项目正在写入，请稍后恢复',409);
        s.acquireWorkspace(thread());
        let res;
        try {res=artifacts.restoreVersion(tid,b.artifact_id,b.version_id);}
        finally {s.resourceLocks.release(tid);}
        events.publish('artifacts',tid,{artifacts:artifacts.list(tid)});
        return res;
      }
      case 'artifacts.preview':{
        const baseRoot=project(b.root);
        const rel=String(b.relative||'').replace(/\\/g,'/');
        const abs=projectFile(baseRoot,rel);
        const stat=fs.statSync(abs);
        const {kind,mime}=classifyFile(abs);
        const opener=localTools?localTools.resolveOpenerForFile(abs):null;
        const openers=localTools?(localTools.getConfig().apps||[]).filter(a=>a.id==='system'||a.detected).map(a=>({id:a.id,name:a.name,category:a.category})):[];
        const openerMeta={
          opener:opener?.app?.name||'系统默认关联程序',
          openerId:opener?.app?.id||'system',
          ruleId:opener?.ruleId||'',
          openers,
        };
        let registered=null;
        if(artifacts) {
          const r=artifacts.registerFile(thread().thread_id,baseRoot,rel,{source:'workspace'});
          registered=r?.artifact||null;
          if(r?.changed)events.publish('artifacts',id,{artifacts:artifacts.list(id)});
        }
        if(['image','audio','video','pdf'].includes(kind)&&media) {
          const grant=media.issueGrant(abs);
          return {mode:'media',kind,mime,name:path.basename(abs),relative:rel,root:baseRoot,bytes:stat.size,
            mediaUrl:grant.url,expiresInSec:grant.expiresInSec,...openerMeta,artifact:registered};
        }
        if(/\.docx$/i.test(abs)) {
          const docx=parseDocxPreview(abs);
          if(docx) {
            return {mode:'office',officeKind:'docx',kind,mime,name:path.basename(abs),relative:rel,root:baseRoot,bytes:stat.size,
              docx,...openerMeta,artifact:registered};
          }
        }
        if(/\.xlsx$/i.test(abs)) {
          const xlsx=parseXlsxPreview(abs);
          if(xlsx) {
            return {mode:'office',officeKind:'xlsx',kind,mime,name:path.basename(abs),relative:rel,root:baseRoot,bytes:stat.size,
              xlsx,...openerMeta,artifact:registered};
          }
        }
        if(['code','markdown'].includes(kind)||/\.(csv|tsv)$/i.test(abs)||kind==='document'&&/\.(?:txt|rtf|md|tex)$/i.test(abs)) {
          const maxBytes=b.full===true?600000:180000;
          const truncated=stat.size>maxBytes;
          const fd=fs.openSync(abs,'r');
          let text='';
          try {
            const buf=Buffer.alloc(Math.min(stat.size,maxBytes));
            const n=fs.readSync(fd,buf,0,buf.length,0);
            text=buf.subarray(0,n).toString('utf8');
          } finally { fs.closeSync(fd); }
          return {mode:'text',kind,mime,name:path.basename(abs),relative:rel,root:baseRoot,bytes:stat.size,
            text,truncated,...openerMeta,artifact:registered};
        }
        return {mode:'external',kind,mime,name:path.basename(abs),relative:rel,root:baseRoot,bytes:stat.size,
          note:'此格式无法直接内嵌解析，点击右上角即可使用本机专业软件打开编辑，保存后点刷新自动同步新版本。',
          ...openerMeta,artifact:registered};
      }
      case 'manifest.get':return artifacts?artifacts.getManifest(thread().thread_id):{items:[],note:''};
      case 'manifest.save':{
        check(artifacts,'产物服务未启用',500);
        const tid=thread().thread_id;
        const m=artifacts.saveManifest(tid,{items:b.items,note:b.note});
        events.publish('manifest',tid,{manifest:m});
        return m;
      }
      case 'manifest.send':{
        check(artifacts,'产物服务未启用',500);
        const tid=thread().thread_id;
        for(const item of artifacts.getManifest(tid).items) project(item.root);
        const prompt=artifacts.formatManifestPrompt(tid,{extraNote:b.note||''});
        const targetId=b.target||'';
        const targetMember=targetId?thread().participants.find(p=>p.id===targetId):null;
        if(targetId) check(targetMember,'所选成员已离开，请重新选择',409);
        return s.send(tid,{
          text:prompt,target:targetId,ignore_mention:true,
          origin:'confirm',
        });
      }
      case 'playbooks.list':return playbooks?playbooks.list():[];
      case 'playbooks.save':{
        check(playbooks,'协作剧本服务未启用',500);
        const item=playbooks.save(b);
        events.publish('playbooks','',{playbooks:playbooks.list()});
        return item;
      }
      case 'playbooks.remove':{
        check(playbooks,'协作剧本服务未启用',500);
        const res=playbooks.remove(b.playbook_id||b.id);
        events.publish('playbooks','',{playbooks:res.items});
        return res;
      }
      case 'playbooks.restore':{
        check(playbooks,'协作剧本服务未启用',500);
        const res=playbooks.restoreBuiltins();
        events.publish('playbooks','',{playbooks:res.items});
        return res;
      }
      case 'playbooks.render':{
        check(playbooks,'协作剧本服务未启用',500);
        return {text:playbooks.renderPrompt(b.playbook_id||b.id,{topic:b.topic||''})};
      }
      case 'agent.discover':return discoverLocalAgents({
        query:String(b.query||''),
        force:b.force===true,
        includeRegistry:b.include_registry===true,
        existingConnections:registry.list(),
      });
      case 'side.list':{
        const tid=thread().thread_id;
        return readSide(tid);
      }
      case 'side.clear':{
        const tid=thread().thread_id;
        sideJobs.get(tid)?.abort();
        const emptyState={items:[],selection:null,member_id:''};
        writeSide(tid,emptyState);
        return emptyState;
      }
      case 'side.ask':{
        const cur=thread();
        const tid=cur.thread_id;
        check(!sideJobs.has(tid),'侧边追问正在执行，请稍后再试',409);
        const questionText=String(b.text||'').trim();
        check(questionText&&questionText.length<=20000,'请输入侧边提问内容');
        const state=b.reset?{items:[],selection:null,member_id:''}:readSide(tid);
        const sel=b.selection&&typeof b.selection==='object'&&String(b.selection.excerpt||'').trim()?{
          message_id:String(b.selection.message_id||'').slice(0,80),
          author:String(b.selection.author||'').trim().slice(0,48),
          excerpt:String(b.selection.excerpt).trim().slice(0,2400),
          comment:String(b.selection.comment||'').trim().slice(0,600),
        }:Object.hasOwn(b,'selection')?null:state.selection;
        check(!b.member_id||cur.participants.some(p=>p.id===b.member_id),'侧问成员已变更，请重新选择',409);
        const targetMember=cur.participants.find(p=>p.id===(b.member_id||state.member_id||cur.lead_id))||cur.participants.find(p=>p.id===cur.lead_id)||cur.participants[0];
        check(targetMember,'当前会话没有可用成员');
        const connection=registry.get(targetMember.connection_id);
        check(connection&&!connection.disabled,'所选成员连接不可用');
        const historyPairs=[];
        for(let i=0;i<state.items.length;i++) {
          const it=state.items[i];
          if(it.role==='user'&&state.items[i+1]?.role==='assistant') {
            historyPairs.push({question:it.text,answer:state.items[i+1].text});
          }
        }
        const recentHistory=historyPairs.slice(-4);
        const gate=evaluateExecutionGate({
          entry:'side',member:targetMember,connection,thread:cur,config:store.getStudioConfig(),
          permission:'read-only',phase:'direct',origin:'side',
          hasExcerpt:Boolean(sel?.excerpt),hasSideHistory:recentHistory.length>0,
        });
        check(gate.allowed,gate.note,403);
        // 统一门禁：侧边追问发往外部 API 且携带原文摘录或前文时，必须与主聊一致经过用户确认
        if(gate.needMaterialConfirm && b.confirm_external!==true) {
          const err=new Error(`向外部 API 服务「${targetMember.name}」发送侧边追问将附带选中原文或前文上下文，请先确认外发内容`);
          err.status=409;
          err.code='confirm_required';
          err.meta={
            member_id:targetMember.id,
            member_name:targetMember.name,
            service:connection.url||'',
            model:targetMember.model||'',
            has_excerpt:Boolean(sel?.excerpt),
            history_turns:recentHistory.length,
            excerpt_preview:sel?.excerpt?sel.excerpt.slice(0,300):'',
          };
          throw err;
        }
        const contextLines=[
          '【侧边快速追问 · 严格只读模式】',
          '这是用户在阅读对话时发起的侧边独立提问。请直接、清晰、简洁地解答问题，严禁修改任何项目文件或执行写操作命令。',
          sel?.excerpt?`\n【用户选中的原文片段${sel.author?'（来自 '+sel.author+'）':''}】\n${sel.excerpt}`:'',
          sel?.comment?`【用户附注】${sel.comment}`:'',
          recentHistory.length&&!gate.isApi?`\n【本次侧边追问前文】\n${recentHistory.map(p=>`问：${p.question}\n答：${p.answer.slice(0,800)}`).join('\n\n')}`:'',
          `\n【用户当前问题】\n${questionText}`,
        ].filter(Boolean).join('\n');
        const controller=new AbortController();
        const sideMember={...targetMember,id:uid('side'),session_id:'',driver:targetMember.driver==='desktop'?'desktop':''};
        const isApi=gate.isApi;
        const ctx={
          member:sideMember,
          connection,
          phase:'direct',
          title:'侧边追问',
          signal:controller.signal,
          runId:uid('sr'),
          taskId:uid('st'),
          text:contextLines,
          materials:[],
          bind:()=>{},
          reportUsage:()=>{},
          control:()=>{},
          event:()=>{},
          // 侧边只读提问中一律自动拒绝任何写文件/命令授权弹窗，确保绝不误改文件且不阻塞
          ask:async()=>false,
          ...(isApi?{approvedContext:recentHistory}:{
            cwd:project(),
            permission:gate.effectivePermission,
            approval:'ask',
            allowedDirs:projectDirs(),
            sessionDir:path.join(store.dataDir,'sessions','side-'+tid),
            history:'',
          }),
        };
        let res;
        sideJobs.set(tid,controller);
        try {
          res=await s.execute(ctx);
          controller.signal.throwIfAborted();
        } finally {
          sideJobs.delete(tid);
        }
        const answerText=String(res?.text||'').trim();
        check(answerText,'成员未返回有效答复');
        if(res?.usage&&usageLedger) {
          try {
            usageLedger.record({
              threadId:tid,connectionId:targetMember.connection_id,connectionName:connection.name||targetMember.name,
              kind:targetMember.kind,model:res?.actualModel||targetMember.model,usage:res.usage,pricing:connection.pricing||null,
            });
          } catch {}
        }
        const userEntry={id:uid('sm'),role:'user',text:questionText,at:now()};
        const botEntry={id:uid('sm'),role:'assistant',text:answerText,member_id:targetMember.id,member_name:targetMember.name,member_kind:targetMember.kind,model:res?.actualModel||targetMember.model||'',readOnlyEnforced:gate.readOnlyEnforced,at:now()};
        const nextState={selection:sel||null,member_id:targetMember.id,items:[...state.items,userEntry,botEntry].slice(-40)};
        writeSide(tid,nextState);
        return nextState;
      }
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
      case 'usage.ledger':return usageLedger?usageLedger.summarize(b.range||'week'):{range:b.range||'week',totals:{},byConnection:[],byModel:[]};
      case 'usage':{
        const range=b.range||'week';
        const ledger=usageLedger?usageLedger.summarize(range):null;
        if(cachedUsage && !b.force&&Date.now()-cachedUsage.at<90000) return {...cachedUsage,ledger};
        if(!usageLoading) {
          usageLoading=(async()=>{
            const conns=registry.list().filter(c=>!c.disabled);
            const providers=[];
            const allItems=[];
            const ts=Date.now();
            const tasks=[];
            const cx=conns.find(c=>c.id==='codex');
            if(cx) tasks.push((async()=>{
              try {
                const buckets=await readUsage({cwd:store.defaultWorkspace,connection:cx});
                allItems.push(...buckets);
                providers.push({provider:'codex',name:cx.name||'Codex',kind:'codex',status:buckets.length?'ok':'unavailable',source:'Codex App Server',updatedAt:ts,buckets,note:buckets.length?'':'未返回订阅额度窗口'});
              } catch(e) {
                providers.push({provider:'codex',name:cx.name||'Codex',kind:'codex',status:'error',source:'Codex App Server',updatedAt:ts,buckets:[],error:String(e.message||'读取失败').slice(0,180)});
              }
            })());
            const ag=conns.find(c=>c.id==='antigravity');
            if(ag) tasks.push((async()=>{
              const detail=await readAntigravityUsageDetail({cwd:store.defaultWorkspace});
              if(detail.buckets?.length) allItems.push(...detail.buckets);
              providers.push({provider:'antigravity',name:ag.name||'Antigravity',kind:'antigravity',status:detail.status,source:detail.source,updatedAt:ts,buckets:detail.buckets||[],error:detail.error||'',note:detail.note||''});
            })());
            for(const c of conns.filter(x=>x.kind==='pi'||x.kind==='acp')) {
              providers.push({provider:c.id,name:c.name,kind:c.kind,status:'unsupported',source:c.kind==='pi'?'Pi RPC':'自定义 ACP',updatedAt:ts,buckets:[],note:'此本地引擎未提供远端订阅额度查询，Token 消耗见「API 与 Token 消耗」'});
            }
            for(const c of conns.filter(x=>x.kind==='api')) {
              tasks.push((async()=>{
                let balance=null;
                try {
                  if(c.hasKey&&supportsBalance(c)&&registry.vault?.get) {
                    const key=await registry.vault.get(c.id);
                    if(key) balance=await probeApiPrepaidBalance(c,key);
                  }
                } catch {}
                providers.push({provider:c.id,name:c.name,kind:'api',status:balance?'ok':'unsupported',source:c.url||'API 服务',updatedAt:ts,buckets:[],balance,note:balance?'':'按量计费 API，可在「Agent 与模型」中填写百万 Token 单价以实时统计估算费用'});
              })());
            }
            await Promise.all(tasks);
            cachedUsage={items:allItems,providers,at:Date.now()};
            return cachedUsage;
          })().finally(()=>usageLoading=null);
        }
        const res=await usageLoading;
        return {...res,ledger:usageLedger?usageLedger.summarize(range):null};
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
