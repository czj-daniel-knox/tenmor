import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawn} from 'node:child_process';
import {check,now,uid,read,write} from '../shared/io.mjs';
import {Vault,inspectApi,endpoint} from './api.mjs';
import {selection} from '../studio/server/conversations.mjs';
import {commandFor,inspectLocal,agyFlags,findAgyBinary} from './local.mjs';
import {probeEngines} from '../studio/server/adapters/engines.mjs';
import {safeText} from './stdio.mjs';

function builtin(kind,name,config) {
  let present=false;
  try {present=!!commandFor({connection:{kind}},true);}catch {}
  const c={id:kind,kind,name,builtin:true,status:present?'detected':'missing',models:[],defaultModel:'',defaultEffort:''};
  if(kind==='codex') {
    try {
      const disk=read(path.join(os.homedir(),'.codex','models_cache.json'),{});
      c.models=(disk.models||[]).filter(m=>m.visibility==='list'&&m.slug).map(m=>({id:m.slug,name:m.display_name||m.slug,
        levels:(m.supported_reasoning_levels||[]).map(x=>x.effort),defaultLevel:m.default_reasoning_level}));
      c.source='本机缓存';
    }catch {}
    prefer(c,config.codex_model,config.codex_reasoning);
  }
  return c;
}
function defaultLevel(m) {
  if(!m?.levels?.length) return '';
  return m.defaultLevel && m.levels.includes(m.defaultLevel) ? m.defaultLevel : m.levels[0];
}
function prefer(c,model,effort) {
  const found=c.models.find(m=>m.id===model);
  if(found) {
    c.defaultModel=model;
    c.defaultEffort=found.levels?.includes(effort)?effort:defaultLevel(found);
  }
}
const ALLOWED_ACP_ENV_KEYS=new Set(['ELECTRON_RUN_AS_NODE','DSH_HOME','NO_COLOR','FORCE_COLOR']);
function validateAcpEnv(env) {
  if(!env) return undefined;
  check(typeof env==='object'&&!Array.isArray(env),'环境变量格式不正确');
  const clean={};
  for(const [k,v] of Object.entries(env)) {
    const key=String(k||'').trim();
    if(!key) continue;
    check(ALLOWED_ACP_ENV_KEYS.has(key),'不允许配置高风险环境变量：'+key);
    const val=String(v??'');
    check(val.length<500&&!/[\r\n\0]/.test(val),'环境变量值格式不正确');
    clean[key]=val;
  }
  return Object.keys(clean).length?clean:undefined;
}
function resolveNpmCmdShim(cmdFile) {
  try {
    const raw=fs.readFileSync(cmdFile,'utf8');
    const m=raw.match(/%dp0%\\([^"'\r\n]+\.(?:m?js|cjs))/i);
    if(m) {
      const target=path.resolve(path.dirname(cmdFile),m[1]);
      if(fs.statSync(target,{throwIfNoEntry:false})?.isFile()) return fs.realpathSync(target);
    }
  } catch {}
  return '';
}
function validateAcp(file,args) {
  const isWin=process.platform==='win32';
  const validPath=typeof file==='string' && (isWin?/^[a-z]:[\\/].+\.(?:exe|m?js|cjs|cmd)$/i.test(file):path.isAbsolute(file)) && fs.statSync(file,{throwIfNoEntry:false})?.isFile();
  check(validPath,isWin?'请选择本机 ACP 可执行程序 (.exe / npm CLI 脚本)':'请选择本机存在的 ACP 可执行程序绝对路径');
  let real=fs.realpathSync(file);
  if(isWin&&/\.cmd$/i.test(real)) {
    const jsEntry=resolveNpmCmdShim(real);
    check(jsEntry,'不支持通用 .cmd 批处理脚本，请选择独立 .exe 或 npm 安装的 CLI 入口');
    real=jsEntry;
  }
  if(!isWin&&!/\.(?:m?js|cjs)$/i.test(real)) {
    try { fs.accessSync(real,fs.constants.X_OK); } catch { check(false,'所选程序缺少可执行权限'); }
  }
  const baseName=path.basename(real);
  check(!/^(cmd|powershell|pwsh|wscript|cscript|mshta|rundll32|regsvr32|node|python[\d.]*|bash|sh|zsh|fish|dash|wsl|conhost|explorer|msiexec)(\.exe)?$/i.test(baseName),'请选择独立的 ACP Agent 程序');
  check(Array.isArray(args)&&args.length<32&&args.every(a=>typeof a==='string'&&a.length<500&&!/[\r\n\0]/.test(a)),'请每行输入一个参数');
  return real;
}
export class Registry {
  constructor(store,{vault=new Vault(),notify=()=>{}}={}) {
    this.store=store;
    this.vault=vault;
    this.notify=notify;
    this.busy=new Map();
    this.file=path.join(store.dataDir,'connections.json');
    const cfg=store.getStudioConfig();
    const data=read(this.file,[]);
    for(const [kind,name] of [['antigravity','Antigravity'],['codex','Codex'],['pi','Pi']]) {
      if(!data.some(c=>c.id===kind)) data.push(builtin(kind,name,cfg));
    }
    this.data=data;
  }
  list(){return structuredClone(this.data);}
  get(id){return structuredClone(check(this.data.find(c=>c.id===id),'未找到连接',404));}
  persist(next) {
    const items=this.data.filter(c=>c.id!==next.id);
    const i=this.data.findIndex(c=>c.id===next.id);
    items.splice(i===-1?items.length:i,0,next);
    this.data=write(this.file,items);
    this.notify();
    return structuredClone(next);
  }
  async save(input) {
    const prev=input.id?this.get(input.id):null;
    if(!prev) check(['api','acp'].includes(input.kind),'请选择 API 服务或标准 ACP');
    const c=prev||{id:uid(input.kind),kind:input.kind,models:[],status:'unknown',defaultModel:'',defaultEffort:''};
    const name=String(input.name??c.name??'').trim();
    check(name.length&&name.length<=30&&!/[@\p{Cc}\p{Cf}]/u.test(name),'请输入不超过 30 字的连接名称，不含 @');
    check(!this.data.some(item=>item.id!==c.id&&item.name.toLowerCase()===name.toLowerCase()),'连接名称已被使用');
    if(!c.builtin) c.name=name;
    if(input.disabled===false) c.disabled=false;
    if(c.kind==='api') {
      const u=endpoint(input.url??c.url);
      check(!c.url||c.url===u,'为保护凭据，变更服务地址时请添加新连接');
      c.url=u;
      if(input.pricing!==undefined) {
        if(input.pricing&&typeof input.pricing==='object') {
          const inR=Number(input.pricing.inputPer1M||0), outR=Number(input.pricing.outputPer1M||0), cacheR=input.pricing.cachePer1M!==undefined&&input.pricing.cachePer1M!==''?Number(input.pricing.cachePer1M):undefined;
          const cur=String(input.pricing.currency||'USD').trim().toUpperCase().slice(0,8)||'USD';
          check([inR,outR,cacheR??0].every(n=>Number.isFinite(n)&&n>=0)&&/^[A-Z]{3,8}$/.test(cur),'请填写有效的非负单价与币种');
          if(inR>0||outR>0) c.pricing={inputPer1M:Math.max(0,inR),outputPer1M:Math.max(0,outR),...(Number.isFinite(cacheR)&&cacheR>=0?{cachePer1M:cacheR}:{}),currency:cur};
          else delete c.pricing;
        } else delete c.pricing;
      }
    } else if(c.kind==='acp') {
      const args=input.args??c.args??[];
      c.executable=validateAcp(input.executable??c.executable,args);
      c.args=args;
      const env=input.env!==undefined?validateAcpEnv(input.env):c.env;
      if(env) c.env=env; else delete c.env;
    }
    if(c.id==='antigravity'&&['auto','desktop','acp'].includes(input.transport)) c.transport=input.transport;
    if(c.id==='codex'&&['auto','cli','codex'].includes(input.transport)) c.transport=input.transport;
    if(input.defaultModel!==undefined) {
      const {model,effort}=selection(c,input.defaultModel,input.defaultEffort);
      c.defaultModel=model;c.defaultEffort=effort;
    }
    if(c.kind==='api'&&input.secret) {
      check(typeof input.secret==='string'&&input.secret.trim()&&!/[\r\n\0]/.test(input.secret)&&Buffer.byteLength(input.secret)<=2400,'密钥格式不正确');
      await this.vault.save(c.id,input.secret.trim());
      c.hasKey=true;
    }
    if(prev) this.get(input.id);
    return this.persist(c);
  }
  async remove(id) {
    const c=this.get(id);
    const used=this.store.listThreads().find(t=>t.participants?.some(p=>[t.lead_id,t.pending_lead_id].includes(p.id)&&p.connection_id===id));
    check(!used,'请先切换会话「'+used?.title+'」的主 Agent');
    if(c.builtin) return this.persist({...c,disabled:true});
    if(c.hasKey) await this.vault.remove(c.id);
    this.data=write(this.file,this.data.filter(item=>item.id!==id));
    this.notify();
  }
  refresh(id) {
    if(this.busy.has(id)) return this.busy.get(id);
    const job=this.inspect(id).finally(()=>this.busy.delete(id));
    this.busy.set(id,job);
    return job;
  }
  async inspect(id) {
    const c=this.get(id);
    check(!c.disabled,'此连接已停用');
    const cfg=this.store.getStudioConfig();
    let data;
    try {
      data=c.kind==='api'?await inspectApi(c,this.vault):await inspectLocal({connection:c,cwd:this.store.defaultWorkspace});
      data.error='';
    }catch(e) {
      data={status:e.login?'login':e.message.includes('未找到此 Agent')?'missing':'error',error:safeText(e.message,340)};
    }
    if(c.id==='antigravity') {
      const running=await probeEngines(this.store,{force:true}).catch(()=>null);
      data.desktopReady=!!running?.antigravity?.online;
      if(data.status!=='ready'&&data.desktopReady&&!c.models.length) {
        data.source='桌面接口';
        data.models=['pro','flash','flash_lite'].map(id=>({id,name:id,levels:[]}));
      }
    }
    const next={...this.get(id),...data,updated_at:now()};
    if(next.models.length && !next.models.some(m=>m.id===next.defaultModel)) {
      const def=next.models.find(m=>m.default)||next.models[0];
      next.defaultModel=def.id;next.defaultEffort=defaultLevel(def);
      if(c.id==='codex') prefer(next,cfg.codex_model,cfg.codex_reasoning);
      if(c.id==='antigravity') prefer(next,cfg.lead_provider===id?cfg.lead_model_id:cfg.ag_model_id,cfg.lead_provider===id?cfg.lead_effort:cfg.ag_effort);
    } else if(next.models.length && !next.defaultEffort) {
      const cur=next.models.find(m=>m.id===next.defaultModel);
      if(cur) next.defaultEffort=defaultLevel(cur);
    }
    return this.persist(next);
  }
  login() {
    const bin=findAgyBinary();
    check(bin,'未安装 Antigravity CLI');
    const child=spawn(bin,['acp','--login',...agyFlags],{stdio:'inherit',windowsHide:false,detached:true});
    child.on('error',()=>{});
    child.once('exit',()=>this.refresh('antigravity').catch(()=>{}));
    child.unref();
  }
}
