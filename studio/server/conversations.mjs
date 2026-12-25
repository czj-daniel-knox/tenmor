import {strategies,approvals} from '../../shared/policy.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {CollabStore} from '../../plugin/server/store.mjs';
import {ROOT,read,write,locked,now,uid,check,validId} from '../../shared/io.mjs';
export const DEFAULT_DATA_DIR=path.join(ROOT,'data');
export const DEFAULT_STUDIO_CONFIG={
  strategy:'auto', lead_provider:'antigravity', permission_mode:'workspace-write', approval_policy:'ask', auto_open_codex:false, reuse_codex_session:true,
  recent_workspaces:[], projects:[], theme:'system', reduce_motion:false, enter_send:true, show_activity:true, save_drafts:true,
  default_workspace:path.join(ROOT,'workspace')
};
const local = c=>c.kind!=='api' && !c.disabled;
const key=name=>name.normalize('NFKC').toLowerCase();
export const sameWorkspacePath=(a,b)=>!!a&&!!b&&path.resolve(a).replace(/[\\/]+$/,'').toLowerCase()===path.resolve(b).replace(/[\\/]+$/,'').toLowerCase();
export function isUnderWorkspace(parent,child){
  if(!parent||!child)return false;
  const p=path.resolve(parent).replace(/[\\/]+$/,'').toLowerCase();
  const c=path.resolve(child).replace(/[\\/]+$/,'').toLowerCase();
  return c===p||c.startsWith(p+path.sep);
}
const defaultLevel=option=>option?.levels?.length?(option.defaultLevel&&option.levels.includes(option.defaultLevel)?option.defaultLevel:option.levels[0]):'';
export function selection(c, model, effort) {
  if(!model) {check(!effort,'请先选择模型');return {model:'',effort:''};}
  const option=check(c.models?.find(m=>m.id===model),'该模型不在连接的可用列表中，请刷新模型');
  if(effort) check(option.levels?.includes(effort),'该模型不支持所选推理强度');
  return {model,effort:effort||defaultLevel(option)};
}
function newMember(c,list,custom='') {
  const used=new Set(list.map(p=>key(p.name)));
  const base=String(custom||c.name).trim().slice(0,30);
  let name=base;
  for(let n=2;used.has(key(name));n++) name=base+' '+n;
  check(validName(name),'称呼不能包含 @、换行或控制字符');
  const model=c.models?.find(m=>m.id===c.defaultModel);
  const effort=model?.levels?.includes(c.defaultEffort)?c.defaultEffort:defaultLevel(model);
  return {id:uid('p'),connection_id:c.id,kind:c.kind,name,model:model?.id||'',
    effort,session_id:'',driver:''};
}
function validName(name) { return name && name.length<=36 && !/[@\p{Cc}\p{Cf}]/u.test(name); }
function initialise(t,connections,cfg,isOld) {
  const preferred=t.team_config?.lead_provider||t.lead||cfg.lead_provider;
  const people=[];
  for (const id of ['antigravity','codex']) {
    const c=connections.find(c=>c.id===id && (!c.disabled||isOld));
    if(!c) continue;
    const p=newMember(c,people);
    const isCx=id==='codex';
    const oldId=isCx?t.codex_session_id:(t.antigravity_conversation_id||t.ag_conversation_ids?.[preferred===id?'lead':'worker']||(Array.isArray(t.ag_conversation_ids)?t.ag_conversation_ids.at(-1):''));
    if(oldId && typeof oldId==='string') Object.assign(p,{session_id:oldId,driver:isCx?'cli':'desktop'});
    if(isOld) {
      const oldModel=isCx?(t.team_config?.codex_model||t.codex_model):(t.team_config?.[preferred===id?'lead_model_id':'ag_model_id']);
      const match=c.models?.find(m=>m.id===oldModel);
      if(match) {
        p.model=match.id;
        const e=isCx?(t.team_config?.codex_reasoning||t.codex_reasoning):t.team_config?.[preferred===id?'lead_effort':'ag_effort'];
        p.effort=match.levels?.includes(e)?e:'';
      } else if(oldModel && oldModel!=='默认模型') p.previous_model=oldModel;
    }
    people.push(p);
  }
  const pref=connections.find(c=>c.id===preferred && local(c));
  if(pref && !people.some(p=>p.connection_id===pref.id)) people.unshift(newMember(pref,people));
  if(!people.length) people.push(newMember(check(connections.find(local),'请先添加本地 Agent'),people));
  const lead=people.find(p=>p.connection_id===preferred)||people[0];
  Object.assign(t,{version:2,participants:people,lead_id:lead.id,lead:lead.connection_id,pending_lead_id:'',
    strategy:t.strategy||cfg.strategy||'auto',permission_mode:t.permission_mode||t.team_config?.permission_mode||cfg.permission_mode,
    approval_policy:t.approval_policy||cfg.approval_policy||'ask'});
}
export class StudioStore extends CollabStore {
  constructor(dataDir=DEFAULT_DATA_DIR) {
    super(dataDir);
    this.db=null;
    this.configFile=path.join(dataDir,'studio-config.json');
    this.base=path.dirname(dataDir);
    this.defaultWorkspace=dataDir===DEFAULT_DATA_DIR?DEFAULT_STUDIO_CONFIG.default_workspace:path.join(dataDir,'workspace');
    fs.mkdirSync(this.defaultWorkspace,{recursive:true});
  }
  attachDatabase(db) {
    this.db=db||null;
    if(this.db) this.db.syncMessagesDir(this.messagesDir);
    return this.db;
  }
  appendMessage(threadId,msg={}) {
    const record=super.appendMessage(threadId,msg);
    if(this.db) {
      try {
        this.db.upsertMessage(record);
        this.db.markThreadSynced(record.thread_id,path.join(this.messagesDir,`${record.thread_id}.jsonl`));
      } catch {}
    }
    return record;
  }
  searchMessages(query,{limit=30,includeArchived=false}={}) {
    if(!this.db) return [];
    const text=String(query||'').trim();
    if(!text) return [];
    this.db.syncMessagesDir(this.messagesDir);
    const threads=this.listThreads({includeArchived});
    const map=new Map(threads.map(t=>[t.thread_id,t]));
    const hits=this.db.searchMessages(text,{limit,allowedThreadIds:[...map.keys()],includeMemo:true});
    return hits.map(h=>{
      const t=map.get(h.thread_id);
      return {
        ...h,
        thread_title:t?.title||'未命名会话',
        project_name:t?.unassigned?'':(t?.project_name||(t?.workspace?path.basename(t.workspace):'')),
        unassigned:Boolean(t?.unassigned),
        archived:Boolean(t?.archived),
      };
    });
  }
  getStudioConfig() {
    return {...DEFAULT_STUDIO_CONFIG,default_workspace:this.defaultWorkspace,...read(this.configFile,{}),app_workspace:this.defaultWorkspace,auto_open_codex:false};
  }
  updateStudioConfig(patch={}) {
    return locked(this.configFile,()=>{
      const cfg=this.getStudioConfig();
      if(strategies.some(([key])=>key===patch.strategy))cfg.strategy=patch.strategy;
      if(['system','light','dark'].includes(patch.theme)) cfg.theme=patch.theme;
      if(['read-only','workspace-write','worktree'].includes(patch.permission_mode)) cfg.permission_mode=patch.permission_mode;
      if(approvals.some(([k])=>k===patch.approval_policy)) cfg.approval_policy=patch.approval_policy;
      for (const k of ['reduce_motion','enter_send','show_activity','save_drafts']) if(typeof patch[k]==='boolean') cfg[k]=patch[k];
      if(patch.default_workspace) cfg.default_workspace=directory(patch.default_workspace);
      if(patch.lead_provider) cfg.lead_provider=validId(patch.lead_provider);
      if(patch.last_thread!==undefined) cfg.last_thread=patch.last_thread?validId(patch.last_thread):'';
      if(Array.isArray(patch.recent_workspaces)) cfg.recent_workspaces=patch.recent_workspaces.filter(v=>typeof v==='string').slice(0,30);
      if(Array.isArray(patch.projects)) cfg.projects=patch.projects.slice(0,40);
      return write(this.configFile,cfg);
    });
  }
  listProjects() {
    const raw=this.getStudioConfig().projects;
    return Array.isArray(raw)?raw.filter(p=>p&&typeof p.id==='string'&&Array.isArray(p.folders)&&p.folders.length):[];
  }
  saveProject({id='',name='',folders=[],files=[]}={}) {
    const cleanFiles=normalizeProjectFiles(files);
    const mergedFolders=normalizeWorkspaces('',[...(Array.isArray(folders)?folders:[]),...cleanFiles.map(f=>path.dirname(f))]);
    check(mergedFolders.length>0,'请至少选择一个存在的本地文件夹或本地文件');
    const projectId=id?validId(id):uid('proj');
    const title=String(name||'').trim().slice(0,60)||(mergedFolders.length>1?`${path.basename(mergedFolders[0])} +${mergedFolders.length-1}`:path.basename(mergedFolders[0]));
    const item={id:projectId,name:title,folders:mergedFolders,files:cleanFiles,updated_at:now()};
    const list=this.listProjects().filter(p=>p.id!==projectId);
    this.updateStudioConfig({projects:[item,...list]});
    for(const dir of mergedFolders) this.rememberWorkspace(dir);
    return item;
  }
  removeProject(projectId) {
    const pid=validId(projectId);
    const list=this.listProjects().filter(p=>p.id!==pid);
    this.updateStudioConfig({projects:list});
    return {ok:true,projects:list};
  }
  roomWorkspace(threadId) {
    const dir=path.join(this.defaultWorkspace,'rooms',validId(threadId));
    fs.mkdirSync(dir,{recursive:true});
    return dir;
  }
  isUnassignedWorkspace(dir) {
    if(!dir)return true;
    return sameWorkspacePath(dir,this.defaultWorkspace)||isUnderWorkspace(path.join(this.defaultWorkspace,'rooms'),dir);
  }
  rememberWorkspace(dir) {
    if(!dir||this.isUnassignedWorkspace(dir)) return;
    const recent=this.getStudioConfig().recent_workspaces;
    this.updateStudioConfig({recent_workspaces:[dir,...recent.filter(w=>w.toLowerCase()!==dir.toLowerCase())]});
  }
  migrate(catalog) {
    const cfg=this.getStudioConfig();
    return locked(this.threadsFile,()=>{
      const threads=this._readThreadsMap();
      let dirty=false;
      for(const t of Object.values(threads)) if(!t.participants?.length) {
        initialise(t,catalog,cfg,true);
        dirty=true;
      }
      if(dirty) this._writeThreadsMap(threads);
      return dirty;
    });
  }
  createConversation(input,catalog) {
    const cfg=this.getStudioConfig();
    const threadId=uid('room');
    const proj=input.project_id?this.listProjects().find(p=>p.id===input.project_id):null;
    const rawFiles=Array.isArray(input.project_files)?input.project_files:proj?.files||[];
    const cleanFiles=normalizeProjectFiles(rawFiles);
    const rawFolders=[
      ...(Array.isArray(input.workspaces)?input.workspaces:[]),
      ...(proj?.folders||[]),
      ...cleanFiles.map(f=>path.dirname(f)),
    ].filter(Boolean);
    const forceUnassigned=input.unassigned===true||(!rawFolders.length&&(input.workspace===null||input.workspace===''));
    const rawPrimary=forceUnassigned?'':(input.workspace||rawFolders[0]||cfg.default_workspace);
    const unassigned=forceUnassigned?true:(typeof input.unassigned==='boolean'?input.unassigned:(!rawFolders.length&&this.isUnassignedWorkspace(rawPrimary)));
    const workspaces=unassigned?[]:normalizeWorkspaces(rawPrimary,rawFolders);
    const workspace=unassigned?this.roomWorkspace(threadId):workspaces[0];
    const projectName=unassigned?'':String(input.project_name||proj?.name||'').trim().slice(0,60);
    const t={title:String(input.title||'新会话').trim().slice(0,100),workspace,unassigned,thread_id:threadId,status:'idle',
      ...(workspaces.length?{workspaces}:{}),...(projectName?{project_name:projectName}:{}),...(proj?.id||input.project_id?{project_id:proj?.id||validId(input.project_id)}:{}),
      ...(cleanFiles.length?{project_files:cleanFiles}:{}),
      created_at:now(),updated_at:now(),archived:false,pinned:false};
    initialise(t,catalog,cfg,false);
    locked(this.threadsFile,()=>this._writeThreadsMap({...this._readThreadsMap(),[t.thread_id]:t}));
    if(!unassigned) {
      for(const dir of workspaces) this.rememberWorkspace(dir);
    }
    return t;
  }
  forkConversation(sourceId,{message_id='',exclude_message=false,title=''}={},catalog=[]) {
    const src=check(this.getThread(validId(sourceId)),'找不到源会话',404);
    const allMsgs=this.getMessages(src.thread_id,{limit:10000});
    let picked=allMsgs;
    let cutMsg=allMsgs.at(-1)||null;
    if(message_id) {
      const idx=allMsgs.findIndex(m=>m.id===message_id);
      check(idx>=0,'找不到要分支的目标消息',404);
      picked=exclude_message?allMsgs.slice(0,idx):allMsgs.slice(0,idx+1);
      cutMsg=exclude_message?(allMsgs[idx-1]||null):allMsgs[idx];
    }
    const threadId=uid('room');
    const unassigned=Boolean(src.unassigned);
    const workspace=unassigned?this.roomWorkspace(threadId):src.workspace;
    const workspaces=unassigned?[]:(Array.isArray(src.workspaces)&&src.workspaces.length?[...src.workspaces]:[workspace]);
    const baseTitle=String(title||'').trim()||`${String(src.title||'新会话').replace(/\s*·\s*分支(?:\s*\d+)?$/,'')} · 分支`;
    const idMap=new Map();
    const participants=(src.participants||[]).map(p=>{
      const nextId=uid('p');
      idMap.set(p.id,nextId);
      return {id:nextId,connection_id:p.connection_id,kind:p.kind,name:p.name,model:p.model||'',effort:p.effort||'',...(p.approval_policy?{approval_policy:p.approval_policy}:{}),session_id:'',driver:''};
    });
    const leadId=idMap.get(src.lead_id)||participants.find(p=>p.kind!=='api')?.id||participants[0]?.id||'';
    const next={
      version:2,
      thread_id:threadId,
      title:baseTitle.slice(0,100),
      workspace,
      unassigned,
      ...(workspaces.length?{workspaces}:{}),
      ...(src.project_id?{project_id:src.project_id}:{}),
      ...(src.project_name?{project_name:src.project_name}:{}),
      ...(src.project_files?.length?{project_files:[...src.project_files]}:{}),
      participants,
      lead_id:leadId,
      lead:participants.find(p=>p.id===leadId)?.connection_id||src.lead||'antigravity',
      pending_lead_id:'',
      strategy:src.strategy||'auto',
      permission_mode:src.permission_mode||'workspace-write',
      approval_policy:src.approval_policy||'ask',
      status:'idle',
      archived:false,
      pinned:false,
      bookmarks:[],
      forked_from:{thread_id:src.thread_id,title:src.title,message_id:cutMsg?.id||'',at:now()},
      created_at:now(),
      updated_at:now(),
    };
    if(!next.participants.length&&catalog.length) initialise(next,catalog,this.getStudioConfig(),false);
    locked(this.threadsFile,()=>this._writeThreadsMap({...this._readThreadsMap(),[threadId]:next}));
    const srcCtx=this.getContext(src.thread_id);
    if(srcCtx) {
      const ctxFields={};
      for(const k of ['goal','decisions','contracts','modified_files','known_pitfalls','todos']) {
        if(srcCtx[k]&&(typeof srcCtx[k]==='string'?srcCtx[k].trim():srcCtx[k].length)) ctxFields[k]=srcCtx[k];
      }
      if(Object.keys(ctxFields).length) this.updateContext(threadId,ctxFields,{replace:true});
    }
    const oldMarks=new Set(src.bookmarks||[]);
    const nextMarks=[];
    const attachmentIds=[];
    for(const m of picked) {
      const {id:oldMsgId,task_id:_,run_id:__,...rest}=m;
      const cloned=this.appendMessage(threadId,{...rest,participant_id:idMap.get(m.participant_id)||m.participant_id||''});
      if(oldMarks.has(oldMsgId)) nextMarks.push(cloned.id);
      for(const a of m.attachments||[]) if(a?.id) attachmentIds.push(a.id);
    }
    if(nextMarks.length) {
      this.change(threadId,t=>{t.bookmarks=nextMarks;},false);
      next.bookmarks=nextMarks;
    }
    return {thread:this.getThread(threadId),attachmentIds};
  }
  change(id,fn,touch=true) {
    return locked(this.threadsFile,()=>{
      const all=this._readThreadsMap();
      const t=check(all[validId(id)],'找不到该会话',404);
      fn(t);
      if(touch) t.updated_at=now();
      this._writeThreadsMap(all);
      return t;
    });
  }
  patch(id,input,{hasHistory=false}={}) {
    let remember='';
    const updated=this.change(id,t=>{
      if(strategies.some(([key])=>key===input.strategy))t.strategy=input.strategy;
      if(input.title?.trim()) t.title=input.title.trim().slice(0,100);
      if(['read-only','workspace-write','worktree'].includes(input.permission_mode)) t.permission_mode=input.permission_mode;
      if(approvals.some(([k])=>k===input.approval_policy)) t.approval_policy=input.approval_policy;
      const changingWorkspace=input.unassigned!==undefined||input.workspace!==undefined||Array.isArray(input.workspaces)||Array.isArray(input.project_files)||input.project_id!==undefined;
      if(changingWorkspace) {
        const hasSession=(t.participants||[]).some(p=>!!p.session_id);
        const proj=input.project_id?this.listProjects().find(p=>p.id===input.project_id):null;
        const cleanFiles=Array.isArray(input.project_files)?normalizeProjectFiles(input.project_files):(proj?.files?normalizeProjectFiles(proj.files):undefined);
        const rawList=[
          ...(Array.isArray(input.workspaces)?input.workspaces:[]),
          ...(proj?.folders||[]),
          ...(cleanFiles?cleanFiles.map(f=>path.dirname(f)):[]),
        ].filter(Boolean);
        const wantUnassigned=input.unassigned===true||(!rawList.length&&(input.workspace===null||input.workspace===''));
        const nextDirs=wantUnassigned?[]:normalizeWorkspaces(typeof input.workspace==='string'&&input.workspace.trim()?input.workspace:(rawList[0]||t.workspace),rawList);
        const nextDir=wantUnassigned?this.roomWorkspace(t.thread_id):nextDirs[0];
        const primaryChanged=!sameWorkspacePath(nextDir,t.workspace)||Boolean(t.unassigned)!==wantUnassigned;
        if(primaryChanged&&(hasSession||hasHistory)){
          check(false,'已有对话历史或底层会话时不能静默切换主项目目录，请新建会话或先重置成员会话',409);
        }
        if(wantUnassigned) {
          t.workspace=nextDir;
          t.unassigned=true;
          delete t.workspaces;delete t.project_id;delete t.project_name;delete t.project_files;
        } else {
          t.workspace=nextDir;
          t.unassigned=this.isUnassignedWorkspace(nextDir);
          if(!t.unassigned) {
            t.workspaces=nextDirs;
            if(proj?.id||input.project_id) t.project_id=proj?.id||validId(input.project_id);
            if(input.project_name!==undefined||proj?.name) t.project_name=String(input.project_name??proj?.name??'').trim().slice(0,60);
            if(cleanFiles!==undefined) t.project_files=cleanFiles;
            remember=nextDir;
          }
        }
      }
      if(input.project_name!==undefined&&!changingWorkspace&&!t.unassigned) {
        t.project_name=String(input.project_name||'').trim().slice(0,60);
      }
      for(const k of ['archived','pinned']) if(typeof input[k]==='boolean') t[k]=input[k];
    });
    if(remember) this.rememberWorkspace(remember);
    return updated;
  }
  member(id,op,catalog,busy=false) {
    return this.change(id,t=>{
      const list=t.participants;
      const p=list.find(p=>p.id===op.id);
      const c=catalog.find(c=>c.id===(p?.connection_id||op.connection_id));
      if(op.action==='add') {
        check(c && !c.disabled,'该连接已移除');
        list.push(newMember(c,list,op.name));
        return;
      }
      check(p,'找不到该成员',404);
      if(op.action==='remove') {
        check(p.id!==t.lead_id && p.id!==t.pending_lead_id,'请先切换主 Agent');
        list.splice(list.indexOf(p),1);
        if(p.connection_id==='codex') t.codex_session_id=list.find(p=>p.connection_id==='codex')?.session_id||'';
      } else if(op.action==='lead') {
        check(c && local(c),'只有本地 Agent 可以担任主 Agent');
        if(busy) t.pending_lead_id=p.id===t.lead_id?'':p.id;
        else Object.assign(t,{lead_id:p.id,lead:c.id,pending_lead_id:''});
      } else {
        check(op.action==='update','未知的成员操作');
        if(op.name!==undefined) {
          const name=String(op.name).trim();
          check(validName(name),'称呼限 1–36 个字符，不能包含 @ 或换行');
          check(!list.some(m=>m!==p && key(m.name)===key(name)),'该称呼已被使用');
          p.name=name;
        }
        if(op.model!==undefined||op.effort!==undefined) {
          check(c && !c.disabled,'连接不可用');
          Object.assign(p,selection(c,op.model??p.model,op.effort));
          delete p.previous_model;
        }
        if(op.approval_policy!==undefined) {
          if(!op.approval_policy||op.approval_policy==='inherit') delete p.approval_policy;
          else {
            check(approvals.some(([k])=>k===op.approval_policy),'不支持的审批策略');
            p.approval_policy=op.approval_policy;
          }
        }
        if(op.reset) {
          check(!busy,'请等当前轮结束后再新建底层会话');
          p.session_id=p.driver='';delete p.isolated;
          if(p===list.find(m=>m.connection_id==='codex')) t.codex_session_id='';
        }
      }
    });
  }
  bind(id,pid,{session_id,driver,isolated,worktree_id,worktree_path}) {
    return this.change(id,t=>{
      const p=t.participants.find(v=>v.id===pid);
      if(!p) return;
      if(session_id) {
        check(!t.participants.some(v=>p!==v && v.session_id===session_id && v.connection_id===p.connection_id),'此会话已经绑定其他实例');
        p.session_id=session_id;
        if(p===t.participants.find(v=>v.connection_id==='codex')) t.codex_session_id=session_id;
      }
      if(driver) p.driver=driver;
      if(isolated!==undefined)p.isolated=!!isolated;
      if(worktree_id!==undefined)p.worktree_id=worktree_id;
      if(worktree_path!==undefined)p.worktree_path=worktree_path;
    },false);
  }
  finishRound(id,status='idle') {
    return this.change(id,t=>{
      const lead=t.participants.find(v=>v.id===t.pending_lead_id);
      if(lead) Object.assign(t,{lead_id:lead.id,lead:lead.connection_id});
      t.pending_lead_id='';
      t.status=status;
    });
  }
  _rewriteMessages(threadId,list) {
    const id=validId(threadId);
    const filePath=path.join(this.messagesDir,`${id}.jsonl`);
    const body=list.map(m=>JSON.stringify(m)).join('\n')+(list.length?'\n':'');
    const tmp=`${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.mkdirSync(path.dirname(filePath),{recursive:true});
    fs.writeFileSync(tmp,body,'utf8');
    fs.renameSync(tmp,filePath);
  }
  updateMemoMessage(threadId,messageId,nextText) {
    const id=validId(threadId);
    const text=String(nextText||'').trim();
    check(text,'消息内容不能为空');
    const all=this.getMessages(id,{limit:10000});
    const idx=all.findIndex(m=>m.id===messageId);
    check(idx>=0,'找不到该条消息',404);
    const target=all[idx];
    check(target.sender==='user'&&target.kind==='memo','仅个人备忘支持原地修改',400);
    const updated={...target,summary:text,edited_at:now()};
    all[idx]=updated;
    this._rewriteMessages(id,all);
    if(this.db) {
      try {
        this.db.upsertMessage(updated);
        this.db.markThreadSynced(id,path.join(this.messagesDir,`${id}.jsonl`));
      } catch {}
    }
    this.change(id,()=>{});
    return updated;
  }
  removeRunMessages(threadId,runId,messageId='') {
    const id=validId(threadId);
    const all=this.getMessages(id,{limit:10000});
    const userMsg=all.find(m=>m.sender==='user'&&((messageId&&m.id===messageId)||(!messageId&&runId&&m.run_id===runId)));
    const targetRun=runId||userMsg?.run_id||'';
    const removedIds=new Set();
    const kept=all.filter(m=>{
      const drop=(userMsg&&m.id===userMsg.id)||(targetRun&&m.run_id===targetRun);
      if(drop) removedIds.add(m.id);
      return !drop;
    });
    if(removedIds.size) {
      this._rewriteMessages(id,kept);
      if(this.db) {
        try {
          this.db.deleteMessages(removedIds);
          this.db.markThreadSynced(id,path.join(this.messagesDir,`${id}.jsonl`));
        } catch {}
      }
      this.change(id,t=>{
        if(Array.isArray(t.bookmarks)) t.bookmarks=t.bookmarks.filter(b=>!removedIds.has(b));
      });
    }
    return {recalled:userMsg||null,removed:removedIds.size};
  }
}
export function directory(dir) {
  check(typeof dir==='string' && path.isAbsolute(dir) && fs.statSync(dir,{throwIfNoEntry:false})?.isDirectory(),'请选择存在的本地项目文件夹');
  return path.resolve(dir);
}
export function normalizeWorkspaces(primary='',list=[]) {
  const seen=new Set();
  const out=[];
  for(const raw of [primary,...(Array.isArray(list)?list:[])]) {
    if(!raw||typeof raw!=='string'||!raw.trim()) continue;
    const resolved=directory(raw.trim());
    const low=resolved.replace(/[\\/]+$/,'').toLowerCase();
    if(seen.has(low)) continue;
    seen.add(low);
    out.push(resolved);
    if(out.length>=12) break;
  }
  return out;
}
export function normalizeProjectFiles(files=[]) {
  const seen=new Set();
  const out=[];
  for(const raw of (Array.isArray(files)?files:[])) {
    if(!raw||typeof raw!=='string'||!raw.trim()) continue;
    const p=path.resolve(raw.trim());
    check(path.isAbsolute(p)&&fs.statSync(p,{throwIfNoEntry:false})?.isFile(),'请选择存在的本地文件');
    const low=p.toLowerCase();
    if(seen.has(low)) continue;
    seen.add(low);
    out.push(p);
    if(out.length>=20) break;
  }
  return out;
}
