import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {ROOT,check} from '../shared/io.mjs';
const execFileAsync = promisify(execFile);
import {findCodexBinary} from '../plugin/server/runners.mjs';
import {Wire,deferred} from './stdio.mjs';
import {managedWorkerEnv} from './mcp-guard.mjs';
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
const LIVE_MAX_POOL=6;
const LIVE_IDLE_TTL_MS=5*60*1000;
function poolKey(ctx) {
  const c=ctx.connection||{},m=ctx.member||{};
  return JSON.stringify([c.id||'',m.id||'',c.kind||'',path.resolve(ctx.cwd||''),ctx.permission||'',ctx.approval||'ask',m.session_id||'',c.executable||'']);
}
export function dropSession(id) {
  for(const [k,entry] of [...live]) {
    if(k===id || entry.memberId===id) {
      clearTimeout(entry.wire.idle);
      entry.wire.close();
      live.delete(k);
    }
  }
}
export function disposeSessions() {for(const key of [...live.keys()]) dropSession(key);}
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
  if(c.kind==='acp' && c.executable && fs.existsSync(c.executable)) {
    const isJs=/\.(?:m?js|cjs)$/i.test(c.executable);
    return {
      file:isJs?process.execPath:c.executable,
      args:isJs?[c.executable,...(c.args||[])]:(c.args||[]),
      ...(c.env&&Object.keys(c.env).length?{env:{...process.env,...c.env}}:{})
    };
  }
}
function open(ctx,probe=false) {
  const cmd=check(ctx.command||commandFor(ctx,probe),'未找到此 Agent 的可执行程序');
  const env=managedWorkerEnv(cmd.env||process.env,{runId:ctx.runId,taskId:ctx.taskId,memberId:ctx.member?.id});
  return new Wire({...cmd,env},ctx.cwd,ctx.connection.kind==='pi');
}
export async function inspectLocal(ctx) {
  const w=open(ctx,true);
  const fn=({pi:inspectPi,codex:inspectCodex})[ctx.connection.kind]||inspectAcp;
  try {return await fn(w,ctx);} finally {w.close();}
}
export async function readUsage(ctx) {
  const w=open(ctx,true);
  try {
    const items = await codexUsage(w);
    return items.map((x) => ({ provider: 'codex', source: 'Codex App Server', ...x }));
  } finally {
    w.close();
  }
}

/**
 * 异步读取 Antigravity CLI 真实额度（兼容 CLI v1.5.22+ 的 `agy usage --json`）。
 * 失败或旧版本时静默返回空数组，绝不阻断其他引擎额度读取。
 */
export async function readAntigravityUsage({ cwd = ROOT } = {}) {
  const bin = findAgyBinary();
  if (!bin) return [];
  try {
    const isCmd = process.platform === 'win32' && /\.(cmd|bat)$/i.test(bin);
    const { stdout } = await execFileAsync(bin, ['usage', '--json', ...agyFlags], {
      cwd,
      encoding: 'utf8',
      windowsHide: true,
      shell: isCmd,
      timeout: 7000,
      maxBuffer: 1024 * 1024,
    });
    const parsed = JSON.parse(String(stdout || '').trim() || '{}');
    const slots = [];
    const list = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed.quotas)
        ? parsed.quotas
        : Array.isArray(parsed.limits)
          ? parsed.limits
          : Array.isArray(parsed.buckets)
            ? parsed.buckets
            : [];
    for (const item of list) {
      const remaining = Number(item.remainingPercent ?? item.remaining_percent ?? item.leftPercent);
      const usedRaw = Number(item.usedPercent ?? item.used_percent);
      const used = Number.isFinite(usedRaw)
        ? Math.max(0, Math.min(100, Math.round(usedRaw)))
        : Number.isFinite(remaining)
          ? Math.max(0, Math.min(100, Math.round(100 - remaining)))
          : null;
      if (used === null) continue;
      const resetRaw = item.resetsAt ?? item.resets_at ?? item.resetTime ?? item.reset_at ?? '';
      const resets = typeof resetRaw === 'number'
        ? (resetRaw > 1e12 ? Math.floor(resetRaw / 1000) : resetRaw)
        : (resetRaw && !Number.isNaN(Date.parse(resetRaw)) ? Math.floor(Date.parse(resetRaw) / 1000) : 0);
      slots.push({
        provider: 'antigravity',
        source: 'Antigravity CLI',
        id: String(item.id || item.model || item.group || item.name || 'antigravity'),
        label: String(item.label || item.name || item.group || item.model || 'Antigravity'),
        used,
        minutes: Number(item.windowDurationMins || item.window_minutes || 0) || 0,
        resets: resets || undefined,
      });
    }
    return slots;
  } catch {
    return [];
  }
}
export async function runLocal(ctx) {
  const {signal,member:m,connection:c}=ctx;
  signal.throwIfAborted();
  const fp=poolKey(ctx);
  const hit=live.get(fp);
  // 若同成员但工作区/权限/身份发生变化，立即淘汰旧连接防越权复用
  for(const [k,entry] of [...live]) {
    if(entry.memberId===m.id && k!==fp) {
      clearTimeout(entry.wire.idle);
      entry.wire.close();
      live.delete(k);
    }
  }
  const w=hit&&!hit.wire.closed?hit.wire:open(ctx);
  clearTimeout(w.idle);
  live.delete(fp);
  let stop,completed=false;
  const cancel=deferred();
  const abort=()=>{
    Promise.resolve().then(()=>stop?.()).catch(()=>{});
    cancel.reject(new Error('任务已停止'));
  };
  signal.addEventListener('abort',abort,{once:true});
  const fn=({codex:runCodex,pi:runPi})[c.kind]||runAcp;
  // 无进展心跳检测：连续 120s 无新事件时温和提示用户，不粗暴中断正常长推理
  let lastActivity=Date.now();
  const heartbeatMs=Number(ctx.heartbeatMs||120000);
  const wrappedEvent=data=>{lastActivity=Date.now();ctx.event?.(data);};
  const heart=heartbeatMs>0?setInterval(()=>{
    if(!completed&&Date.now()-lastActivity>=heartbeatMs){
      lastActivity=Date.now();
      ctx.event?.({kind:'heartbeat',title:'成员仍在处理中（超过 '+Math.round(heartbeatMs/1000)+' 秒无新输出），可继续等待或随时停止'});
    }
  },Math.min(30000,heartbeatMs)):null;
  heart?.unref?.();
  try {
    const reply=await Promise.race([cancel.promise,fn(w,{...ctx,event:wrappedEvent,control:obj=>{stop=obj.stop;ctx.control(obj);}})]);
    completed=true;
    return reply;
  } finally {
    if(heart) clearInterval(heart);
    signal.removeEventListener('abort',abort);
    if(completed && w.keep && !w.closed) {
      const nextFp=poolKey(ctx);
      if(live.size>=LIVE_MAX_POOL) {
        const oldest=live.keys().next().value;
        if(oldest) { clearTimeout(live.get(oldest).wire.idle); live.get(oldest).wire.close(); live.delete(oldest); }
      }
      live.set(nextFp,{memberId:m.id,wire:w,at:Date.now()});
      w.idle=setTimeout(()=>{const e=live.get(nextFp);if(e){e.wire.close();live.delete(nextFp);}},LIVE_IDLE_TTL_MS);
      w.idle.unref();
      w.notify=w.request=w.exit=null;
    } else if(signal.aborted) setTimeout(()=>w.close(),1000).unref();
    else w.close();
  }
}
