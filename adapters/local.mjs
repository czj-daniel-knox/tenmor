import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {ROOT,check} from '../shared/io.mjs';
import {findCodexBinary} from '../plugin/server/runners.mjs';
import {Wire,deferred} from './stdio.mjs';
import {inspectAcp,runAcp} from './acp.mjs';
import {inspectCodex,runCodex,codexUsage} from './codex.mjs';
import {inspectPi,runPi} from './pi.mjs';

export const agyFile=path.join(ROOT,'tools',process.platform==='win32'?'agy.exe':'agy');
// agy resolves this relative to its own .gemini directory and rejects absolute paths.
export const agyFlags=['--disable-telemetry'];
export function findAgyBinary() {
  if(process.env.AGY_BIN && fs.existsSync(process.env.AGY_BIN)) return process.env.AGY_BIN;
  if(fs.existsSync(agyFile)) return agyFile;
  const names=process.platform==='win32'?['agy.exe','agy.cmd','agy']:['agy'];
  for(const dir of (process.env.PATH||'').split(path.delimiter).filter(Boolean)) {
    for(const name of names) {
      const full=path.join(dir,name);
      if(fs.existsSync(full)) return full;
    }
  }
  return '';
}
const live=new Map();
export function dropSession(id) {
  const wire=live.get(id);
  if(wire) {wire.close();live.delete(id);}
}
export function disposeSessions() {for(const key of live.keys()) dropSession(key);}
export function commandFor({connection:c,member:m,sessionDir,permission},probe=false) {
  if(c.kind==='codex') {
    const bin=findCodexBinary();
    if(bin?.found) return {file:bin.command,args:[...bin.prefixArgs,'app-server']};
  }
  if(c.kind==='antigravity') {
    const bin=findAgyBinary();
    if(bin) return {file:bin,args:['acp','--process-per-session',...agyFlags]};
  }
  if(c.kind==='pi') {
    const managed=path.join(os.homedir(),'.pi','agent','install');
    if(!fs.existsSync(path.join(managed,'current-version'))) return;
    const version=fs.readFileSync(path.join(managed,'current-version'),'utf8').trim();
    if(!/^[\w.-]+$/.test(version)||version.startsWith('.')) return;
    const root=path.join(managed,'releases',version,'node_modules','@earendil-works','pi-coding-agent');
    const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
    const file=path.join(root,typeof pkg.bin==='string'?pkg.bin:pkg.bin.pi);
    const args=[file,'--mode','rpc','--no-mcp'];
    if(probe) args.push('--no-session','--no-extensions','--no-tools');
    else {
      fs.mkdirSync(sessionDir,{recursive:true});
      args.push('--session-dir',sessionDir);
      if(m?.session_id) args.push('--session',m.session_id);
      if(permission==='read-only') args.push('--tools','read,grep,find,ls','--no-extensions');
    }
    return {file:process.execPath,args,env:{...process.env,PI_MANAGED_INSTALL_ROOT:managed}};
  }
  if(c.kind==='acp' && c.executable && fs.existsSync(c.executable)) return {file:c.executable,args:c.args||[]};
}
function open(ctx,probe=false) {
  const cmd=check(ctx.command||commandFor(ctx,probe),'未找到此 Agent 的可执行程序');
  return new Wire(cmd,ctx.cwd,ctx.connection.kind==='pi');
}
export async function inspectLocal(ctx) {
  const w=open(ctx,true);
  const fn=({pi:inspectPi,codex:inspectCodex})[ctx.connection.kind]||inspectAcp;
  try {return await fn(w,ctx);} finally {w.close();}
}
export async function readUsage(ctx) {
  const w=open(ctx,true);
  try {return await codexUsage(w);}finally {w.close();}
}
export async function runLocal(ctx) {
  const {signal,member:m,connection:c}=ctx;
  signal.throwIfAborted();
  const last=live.get(m.id);
  const w=last&&!last.closed?last:open(ctx);
  clearTimeout(w.idle);
  live.delete(m.id);
  let stop,completed=false;
  const cancel=deferred();
  const abort=()=>{
    Promise.resolve().then(()=>stop?.()).catch(()=>{});
    cancel.reject(new Error('任务已停止'));
  };
  signal.addEventListener('abort',abort,{once:true});
  const fn=({codex:runCodex,pi:runPi})[c.kind]||runAcp;
  try {
    const reply=await Promise.race([cancel.promise,fn(w,{...ctx,control:obj=>{stop=obj.stop;ctx.control(obj);}})]);
    completed=true;
    return reply;
  } finally {
    signal.removeEventListener('abort',abort);
    if(completed && w.keep && !w.closed) {
      live.set(m.id,w);
      w.idle=setTimeout(()=>dropSession(m.id),30*60*1000);
      w.idle.unref();
      w.notify=w.request=w.exit=null;
    } else if(signal.aborted) setTimeout(()=>w.close(),1000).unref();
    else w.close();
  }
}
