import {strategies} from '../../shared/policy.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {CollabStore} from '../../plugin/server/store.mjs';
import {ROOT,read,write,locked,now,uid,check,validId} from '../../shared/io.mjs';
export const DEFAULT_DATA_DIR=path.join(ROOT,'data');
export const DEFAULT_STUDIO_CONFIG={
  strategy:'auto', lead_provider:'antigravity', permission_mode:'workspace-write', auto_open_codex:false, reuse_codex_session:true,
  recent_workspaces:[], theme:'system', reduce_motion:false, enter_send:true, show_activity:true, save_drafts:true,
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
    strategy:t.strategy||cfg.strategy||'auto',permission_mode:t.permission_mode||t.team_config?.permission_mode||cfg.permission_mode});
}
export class StudioStore extends CollabStore {
  constructor(dataDir=DEFAULT_DATA_DIR) {
    super(dataDir);
    this.configFile=path.join(dataDir,'studio-config.json');
    this.base=path.dirname(dataDir);
    this.defaultWorkspace=dataDir===DEFAULT_DATA_DIR?DEFAULT_STUDIO_CONFIG.default_workspace:path.join(dataDir,'workspace');
    fs.mkdirSync(this.defaultWorkspace,{recursive:true});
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
      for (const k of ['reduce_motion','enter_send','show_activity','save_drafts']) if(typeof patch[k]==='boolean') cfg[k]=patch[k];
      if(patch.default_workspace) cfg.default_workspace=directory(patch.default_workspace);
      if(patch.lead_provider) cfg.lead_provider=validId(patch.lead_provider);
      if(patch.last_thread!==undefined) cfg.last_thread=patch.last_thread?validId(patch.last_thread):'';
      if(Array.isArray(patch.recent_workspaces)) cfg.recent_workspaces=patch.recent_workspaces.filter(v=>typeof v==='string').slice(0,30);
      return write(this.configFile,cfg);
    });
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
    const forceUnassigned=input.unassigned===true||input.workspace===null||input.workspace==='';
    const rawTarget=forceUnassigned?'':(input.workspace||cfg.default_workspace);
    const unassigned=forceUnassigned?true:(typeof input.unassigned==='boolean'?input.unassigned:this.isUnassignedWorkspace(rawTarget));
    const workspace=unassigned?this.roomWorkspace(threadId):directory(rawTarget);
    const t={title:String(input.title||'新会话').trim().slice(0,100),workspace,unassigned,thread_id:threadId,status:'idle',
      created_at:now(),updated_at:now(),archived:false,pinned:false};
    initialise(t,catalog,cfg,false);
    locked(this.threadsFile,()=>this._writeThreadsMap({...this._readThreadsMap(),[t.thread_id]:t}));
    if(!unassigned) this.rememberWorkspace(workspace);
    return t;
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
      const changingWorkspace=input.unassigned!==undefined||input.workspace!==undefined;
      if(changingWorkspace) {
        const hasSession=(t.participants||[]).some(p=>!!p.session_id);
        const wantUnassigned=input.unassigned===true||input.workspace===null||input.workspace==='';
        const nextDir=wantUnassigned?this.roomWorkspace(t.thread_id):(typeof input.workspace==='string'&&input.workspace.trim()?directory(input.workspace):t.workspace);
        const actuallyMoved=!sameWorkspacePath(nextDir,t.workspace)||Boolean(t.unassigned)!==wantUnassigned;
        if(actuallyMoved&&(hasSession||hasHistory)){
          check(false,'已有对话历史或底层会话时不能静默切换项目，请新建会话或先重置成员会话',409);
        }
        if(wantUnassigned) {
          t.workspace=nextDir;
          t.unassigned=true;
        } else if(typeof input.workspace==='string'&&input.workspace.trim()) {
          t.workspace=nextDir;
          t.unassigned=this.isUnassignedWorkspace(nextDir);
          if(!t.unassigned) remember=nextDir;
        }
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
}
export function directory(dir) {
  check(typeof dir==='string' && path.isAbsolute(dir) && fs.statSync(dir,{throwIfNoEntry:false})?.isDirectory(),'请选择存在的本地项目文件夹');
  return path.resolve(dir);
}
