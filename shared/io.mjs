import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

export const ROOT = path.resolve(import.meta.dirname,'..');
export const uid = prefix => prefix+'-'+randomUUID();
export const now = () => new Date().toISOString();
export function check(value, message, status=400) {
  if (!value) throw Object.assign(new Error(message),{status});
  return value;
}
export function validId(id) {
  check(typeof id==='string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(id) && !Object.hasOwn(Object.prototype,id),'标识无效');
  return id;
}
export function read(file, fallback) {
  try {
    const value=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
    check(value && typeof value==='object' && Array.isArray(value)===Array.isArray(fallback),'结构异常');
    return value;
  } catch(e) {
    if(e.code==='ENOENT') return fallback;
    throw new Error('无法读取 '+path.basename(file)+'，已保留原文件。请检查文件或从备份恢复。',{cause:e});
  }
}
const pause = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms);
export function write(file, value) {
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const temp=file+'.'+randomUUID()+'.tmp';
  fs.writeFileSync(temp,JSON.stringify(value,null,2),{encoding:'utf8',flag:'wx',flush:true});
  for(let retry=0;;retry++) {
    try { fs.renameSync(temp,file); return value; }
    catch(e) { if(!['EPERM','EBUSY','EACCES'].includes(e.code)||retry>=8) throw e; pause(10+retry*10); }
  }
}
// Shared by the daemon and the pre-existing MCP tools. Never hold the lock across an await.
const held=new Set();
export function locked(file,fn) {
  const key=file+'.lock';
  if(held.has(key)) return fn();
  const until=Date.now()+4000;
  for(;;) {
    try {fs.writeFileSync(key,String(process.pid),{flag:'wx'});break;}
    catch(e) {
      if(e.code!=='EEXIST'||Date.now()>until) throw new Error('数据正在写入，请稍后重试。',{cause:e});
      try {
        const pid=Number(fs.readFileSync(key,'utf8'));
        if(pid>0) {try {process.kill(pid,0);} catch(err) {if(err.code==='ESRCH') fs.unlinkSync(key);}}
        else if(Date.now()-fs.statSync(key).mtimeMs>30000) fs.unlinkSync(key);
      } catch {}
      pause(12);
    }
  }
  held.add(key);
  try {return fn();} finally {held.delete(key);fs.unlinkSync(key);}
}
export function lines(file,limit=0) {
  if(!fs.existsSync(file)) return [];
  const raw=fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'').split(/\r?\n/).filter(Boolean);
  return raw.slice(-limit).flatMap(l=>{try {return [JSON.parse(l)];}catch{return [];}});
}
export function append(file,value) {
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.appendFileSync(file,JSON.stringify(value)+'\n','utf8');
  return value;
}
