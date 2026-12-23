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

function compareSemver(a, b) {
  const pa = String(a || '').split('.').map((n) => Number.parseInt(n, 10) || 0);
  const pb = String(b || '').split('.').map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i += 1) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  }
  return 0;
}

const agyUnsupportedRuntimes = new Set();

export function parseAntigravityUsageStdout(stdout) {
  const text = String(stdout || '');
  let errorMsg = '';
  let spentTurn = false;
  let result;
  // CLI 可输出多行 JSON 或夹杂日志的 JSONL。先收集完整记录，避免漏掉后置的扣费信号。
  const records = [];
  const lines = text.trim().split(/\r?\n/);
  try {
    records.push(JSON.parse(text.trim()));
  } catch {
    // 对带前后日志的美化输出按顶层闭合行分段，损坏的行不能吞掉后续轮次信号。
    let start = -1;
    for (const [i, raw] of lines.entries()) {
      const line = raw.trim();
      if (line.startsWith('{') || line.startsWith('[')) {
        try { records.push(JSON.parse(line)); continue; } catch {}
        if (line === '{' || line === '[') start = start < 0 ? i : start;
      }
      if (start >= 0 && (raw === '}' || raw === ']')) {
        try { records.push(JSON.parse(lines.slice(start, i + 1).join('\n'))); } catch {}
        start = -1;
      }
    }
  }
  for (const obj of records) {
    if (!obj || typeof obj !== 'object') continue;
    if ((Number(obj.num_turns) > 0) ||
        (Array.isArray(obj.denied_actions) && obj.denied_actions.length > 0) ||
        (typeof obj.conversation_id === 'string' && obj.conversation_id.length > 0)) {
      spentTurn = true;
    }
    if (obj.status === 'ERROR' && typeof obj.error === 'string' && obj.error) {
      errorMsg = obj.error;
      continue;
    }
    // 兼容 agy >= 1.1.11 的标准 JSON envelope: { status:'SUCCESS', command:{ name:'usage', data:{ groups:[{ name, buckets:[...] }] } } }
    if (obj.status === 'SUCCESS' && obj.command?.name === 'usage' && Array.isArray(obj.command?.data?.groups)) {
      const slots = [];
      const notes = [];
      for (const group of obj.command.data.groups) {
        if (!group || typeof group !== 'object') continue;
        const groupName = String(group.name || '').trim() || 'Antigravity';
        const rawBuckets = Array.isArray(group.buckets) ? group.buckets : [];
        const enabled = rawBuckets.filter((b) => b && typeof b === 'object' && b.disabled !== true);
        if (!rawBuckets.length && group.description) {
          notes.push(`${groupName}: ${String(group.description).trim()}`);
        }
        for (const b of enabled) {
          if (b.remaining_fraction == null || b.remaining_fraction === '') continue;
          const frac = Number(b.remaining_fraction);
          if (!Number.isFinite(frac)) continue;
          const used = Math.max(0, Math.min(100, Math.round((1 - frac) * 100)));
          const win = String(b.window || '');
          const minutes = win === 'weekly' ? 10080 : win === '5h' ? 300 : (Number(b.windowDurationMins || 0) || 0);
          const resetMs = b.reset_time ? Date.parse(String(b.reset_time)) : NaN;
          const resets = Number.isFinite(resetMs) && resetMs > 0 ? Math.floor(resetMs / 1000) : undefined;
          const winLabel = win === '5h' ? '5 小时窗口' : win === 'weekly' ? '每周窗口' : String(b.name || '').trim();
          const label = enabled.length > 1 && winLabel ? `${groupName} · ${winLabel}` : groupName;
          slots.push({
            provider: 'antigravity',
            source: 'Antigravity CLI',
            id: String(b.id || `${groupName}:${win || winLabel || slots.length}`),
            group: groupName,
            windowName: winLabel || win || undefined,
            label,
            used,
            minutes,
            resets,
          });
        }
      }
      result = { ok: true, buckets: slots, note: notes.join(' '), error: '' };
      continue;
    }
    // 向后兼容旧版扁平数组或 quotas/limits/buckets 字段
    const flat = Array.isArray(obj) ? obj : Array.isArray(obj.quotas) ? obj.quotas : Array.isArray(obj.limits) ? obj.limits : Array.isArray(obj.buckets) ? obj.buckets : null;
    if (flat) {
      const slots = [];
      for (const item of flat) {
        if (!item || typeof item !== 'object' || item.disabled === true) continue;
        const remaining = Number(item.remainingPercent ?? item.remaining_percent ?? item.leftPercent);
        const usedRaw = Number(item.usedPercent ?? item.used_percent);
        const used = Number.isFinite(usedRaw) ? Math.max(0, Math.min(100, Math.round(usedRaw)))
          : Number.isFinite(remaining) ? Math.max(0, Math.min(100, Math.round(100 - remaining))) : null;
        if (used === null) continue;
        const resetRaw = item.resetsAt ?? item.resets_at ?? item.resetTime ?? item.reset_at ?? '';
        const resets = typeof resetRaw === 'number'
          ? (resetRaw > 1e12 ? Math.floor(resetRaw / 1000) : resetRaw)
          : (resetRaw && !Number.isNaN(Date.parse(resetRaw)) ? Math.floor(Date.parse(resetRaw) / 1000) : undefined);
        slots.push({
          provider: 'antigravity',
          source: 'Antigravity CLI',
          id: String(item.id || item.model || item.group || item.name || 'antigravity'),
          label: String(item.label || item.name || item.group || item.model || 'Antigravity'),
          used,
          minutes: Number(item.windowDurationMins || item.window_minutes || 0) || 0,
          resets,
        });
      }
      result = { ok: true, buckets: slots, note: '', error: '' };
    }
  }
  return result ? { ...result, spentTurn } : { ok: false, buckets: [], note: '', error: errorMsg, spentTurn };
}

/**
 * 异步读取 Antigravity CLI 真实额度：
 * - 先检测 `agy --version`（零额度消耗），严禁对 < 1.1.11 发起 `/usage` 防扣费
 * - v1.5.22+ 使用官方 `agy usage --output-format json`，v1.1.11..1.5.21 回退 `agy -p /usage --output-format json --print-timeout 20s`
 * - 注入 `AGY_CLI_DISABLE_AUTO_UPDATE=true` 防止弹窗抢焦点，并做模型轮次熔断
 */
export async function readAntigravityUsageDetail({ cwd = ROOT, bin: customBin = '', run = execFileAsync } = {}) {
  const bin = customBin || findAgyBinary();
  if (!bin) {
    return { status: 'unavailable', source: 'Antigravity CLI', buckets: [], error: '', note: '未检测到 agy CLI' };
  }
  if (agyUnsupportedRuntimes.has(bin)) {
    return { status: 'unsupported', source: 'Antigravity CLI', buckets: [], error: '', note: '当前 Antigravity CLI 版本不支持静默额度查询，已跳过以防消耗额度' };
  }
  const env = { ...process.env, AGY_CLI_DISABLE_AUTO_UPDATE: 'true' };
  const isCmd = process.platform === 'win32' && /\.(cmd|bat)$/i.test(bin);
  let version = '';
  try {
    const verRes = await run(bin, ['--version'], {
      cwd, env, encoding: 'utf8', windowsHide: true, shell: isCmd, timeout: 5000, maxBuffer: 64 * 1024,
    });
    const m = [verRes.stdout, verRes.stderr].join('\n').match(/^(?:(?:agy|antigravity(?:[- ]cli)?)\s+)?(?:version[: ]+)?v?(\d+\.\d+\.\d+)(?=\s|$)/im);
    version = m ? m[1] : '';
  } catch (e) {
    return { status: 'error', source: 'Antigravity CLI', buckets: [], error: '无法读取 agy 版本，请检查 CLI 安装和运行权限', note: '' };
  }
  if (!version || compareSemver(version, '1.1.11') < 0) {
    agyUnsupportedRuntimes.add(bin);
    return { status: 'unsupported', source: 'Antigravity CLI', buckets: [], error: '', note: `agy 版本（${version || '未知'}）过低，需升级至 1.1.11+ 才支持免扣费额度查询` };
  }

  // 注意：agy >= 1.5.22 的 `usage` 子命令不接受根级 `--disable-telemetry` 参数
  const args = compareSemver(version, '1.5.22') >= 0
    ? ['usage', '--output-format', 'json']
    : ['-p', '/usage', '--output-format', 'json', '--print-timeout', '20s', ...agyFlags];

  try {
    const { stdout, stderr } = await run(bin, args, {
      cwd, env, encoding: 'utf8', windowsHide: true, shell: isCmd, timeout: 22000, maxBuffer: 512 * 1024,
    });
    const parsed = parseAntigravityUsageStdout(stdout);
    if (parsed.spentTurn || parseAntigravityUsageStdout(stderr).spentTurn) {
      agyUnsupportedRuntimes.add(bin);
      return { status: 'unsupported', source: 'Antigravity CLI', buckets: [], error: '', note: '检测到旧版 CLI 将额度查询视为了对话轮次，已自动熔断保护额度' };
    }
    if (parsed.ok) {
      return { status: 'ok', source: `Antigravity CLI v${version}`, buckets: parsed.buckets, error: '', note: parsed.note };
    }
    const diag = parsed.error || String(stderr || '').trim().split(/\r?\n/).find((l) => /error|fail|mkdir|sign.?in|auth|login/i.test(l)) || '';
    const needLogin = /sign.?in|login|unauthenticated|credential/i.test(diag);
    return {
      status: needLogin ? 'login' : 'error',
      source: `Antigravity CLI v${version}`,
      buckets: [],
      error: needLogin ? '请先在设置中登录 Antigravity CLI' : '未返回有效额度数据',
      note: '',
    };
  } catch (e) {
    if (parseAntigravityUsageStdout(e.stdout).spentTurn || parseAntigravityUsageStdout(e.stderr).spentTurn) {
      agyUnsupportedRuntimes.add(bin);
      return { status: 'unsupported', source: 'Antigravity CLI', buckets: [], error: '', note: '查询消耗了对话轮次，已暂停后续查询' };
    }
    const combined = `${e.stderr || ''}\n${e.stdout || ''}\n${e.message || ''}`;
    if (/antigravity-cli.*Cannot create a file|mkdir.*antigravity-cli/i.test(combined)) {
      return {
        status: 'error',
        source: `Antigravity CLI v${version}`,
        buckets: [],
        error: '本机 .gemini\\antigravity-cli 目录路径异常（可能是迁移遗留的失效目录链接），修复后即可恢复查询',
        note: '',
      };
    }
    const needLogin = /sign.?in|login|unauthenticated|credential/i.test(combined);
    return {
      status: needLogin ? 'login' : 'error',
      source: `Antigravity CLI v${version}`,
      buckets: [],
      error: needLogin ? '请先登录 Antigravity CLI 后查看额度' : '额度查询失败，请检查本地 CLI 状态',
      note: '',
    };
  }
}

export async function readAntigravityUsage({ cwd = ROOT, bin = '' } = {}) {
  const res = await readAntigravityUsageDetail({ cwd, bin });
  return res.status === 'ok' ? res.buckets : [];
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
