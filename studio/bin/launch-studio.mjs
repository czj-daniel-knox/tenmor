import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawn} from 'node:child_process';
import {setTimeout as wait} from 'node:timers/promises';
import {ROOT,read,check,validId} from '../../shared/io.mjs';
import {APP_VERSION} from '../../shared/version.mjs';
import {DEFAULT_DATA_DIR} from '../server/store.mjs';
import {showApp} from '../server/desktop.mjs';

const pending=new Map();
export function serviceInfo(dataDir=DEFAULT_DATA_DIR) {
  const dir=path.resolve(dataDir)===DEFAULT_DATA_DIR?path.join(ROOT,'runtime'):dataDir;
  const v=read(path.join(dir,'service.json'),null);
  if(!/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(v?.url)||!/^[a-f0-9]{64}$/.test(v?.token))return;
  return v;
}
async function ping(dataDir) {
  try{
    const info=serviceInfo(dataDir);
    if(!info) return;
    const r=await fetch(info.url+'/api/health',{signal:AbortSignal.timeout(1000),redirect:'error'});
    const h=await r.json();
    if(h.app==='AgentCollab'&&h.pid===info.pid&&h.version===APP_VERSION)return info;
  }catch{}
}
async function ensure(dataDir,port) {
  const info=await ping(dataDir);
  if(info)return info;
  const child=spawn(process.execPath,[path.join(ROOT,'studio/server/daemon.mjs'),'--data_dir='+dataDir,...(port?['--port='+port]:[])],
    {cwd:ROOT,stdio:'ignore',detached:true,windowsHide:true});
  let error;
  child.on('error',e=>error=e);
  child.unref();
  const until=Date.now()+18000;
  while(!error&&Date.now()<until) {
    await wait(250);
    const info=await ping(dataDir);
    if(info)return info;
  }
  throw error||new Error('后台启动失败，请检查本机端口或启动日志');
}
export async function connect(dataDir=DEFAULT_DATA_DIR,port) {
  if(!pending.has(dataDir))pending.set(dataDir,ensure(dataDir,port).finally(()=>pending.delete(dataDir)));
  return pending.get(dataDir);
}
export async function callService(dataDir,action,payload,client='plugin') {
  const info=await connect(dataDir);
  const bearer=client==='mcp'?(info.mcpToken||info.token):client==='plugin'?(info.pluginToken||info.token):info.token;
  const r=await fetch(info.url+'/api/'+encodeURIComponent(action),{method:'POST',redirect:'error',signal:AbortSignal.timeout(145000),
    headers:{Authorization:'Bearer '+bearer,'Content-Type':'application/json','X-Application':client},body:JSON.stringify(payload)});
  const result=await r.json();
  check(r.ok,result.error||'后台操作失败');
  return result;
}
export async function launchStudio({sessionId='',noWindow=false,dataDir=DEFAULT_DATA_DIR,dryRun=false,port,settings}={}) {
  if(dryRun) return {ok:true,dryRun:true,note:'仅检查启动参数，未启动任务'};
  try{
    if(sessionId)validId(sessionId);
    if(noWindow)await connect(dataDir,port);
    else await showApp(sessionId,settings);
    return {ok:true,note:noWindow?'后台已就绪':'已请求打开独立窗口'};
  }catch(e){return {ok:false,note:e.message};}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  const args=process.argv.slice(2);
  const get=k=>args.find(v=>v.startsWith('--'+k+'='))?.slice(k.length+3);
  const r=await launchStudio({sessionId:get('session'),dataDir:get('data_dir'),noWindow:args.includes('--no-window'),dryRun:args.includes('--dry-run'),port:get('port'),settings:get('settings')});
  console.log(r.note);if(!r.ok)process.exitCode=1;
}
