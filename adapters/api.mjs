import {usageOf} from './usage.mjs';
import path from 'node:path';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {ROOT,uid,check,validId,read,write} from '../shared/io.mjs';
const MAX=8*1024*1024;
export function endpoint(value) {
  let url;
  try {url=new URL(value);}catch{throw new Error('请输入有效的服务地址');}
  check(!url.username&&!url.password&&!url.search&&!url.hash,'服务地址不能包含密钥、查询参数或锚点');
  check(url.protocol==='https:' || (url.protocol==='http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname)),
    '远程地址需要使用 HTTPS，只有本机服务可以使用 HTTP');
  return url.href.replace(/\/+$/,'');
}
function signature(bytes) {return createHash('sha256').update(bytes).digest('hex');}
export function describe({id,name,kind,bytes,hash,mime}) {return {id,name,kind,bytes,hash,mime};}
export class Materials {
  constructor(dataDir){this.dir=path.join(dataDir,'materials');}
  file(t,id){return path.join(this.dir,validId(t),validId(id)+'.json');}
  put(t,material) {
    const {kind,text,data,mime}=material;
    const name=path.win32.basename(String(material.name||'文本')).replace(/[\p{Cc}\p{Cf}]/gu,'').slice(0,160);
    check(name && !material.path && !material.url,'只允许附加已选择的文件内容');
    let content,body;
    if(['text','diff','code','reference'].includes(kind)) {
      check(typeof text==='string' && !text.includes('\0') && Buffer.byteLength(text)<=1024*1024,'请选择不超过 1 MB 的 UTF-8 文本');
      content=Buffer.from(text); body={text};
    } else {
      check(typeof data==='string' && data.length<12*1024*1024 && /^[A-Za-z0-9+/]+=*$/.test(data),'附件已损坏或过大');
      content=Buffer.from(data,'base64');
      check(content.length<=MAX,'每个附件最大 8 MB');
      const h=content.subarray(0,12).toString('hex');
      const types={'image/jpeg':h.startsWith('ffd8ff'),'image/png':h.startsWith('89504e470d0a1a0a'),
        'image/webp':h.startsWith('52494646')&&h.endsWith('57454250'),'image/gif':h.startsWith('47494638'),
        'application/pdf':h.startsWith('255044462d')};
      check(Object.hasOwn(types,mime)&&types[mime] && (kind==='image'?mime.startsWith('image/'):kind==='pdf' && mime==='application/pdf'),'图片或 PDF 文件类型不符');
      body={mime,data:content.toString('base64')};
    }
    const id=uid('a');
    const item=write(this.file(t,id),{id,kind,name,bytes:content.length,hash:signature(content),...body});
    return describe(item);
  }
  get(t,id) {
    const obj=check(read(this.file(t,id),null),'附件不存在，请重新选择');
    check(obj.id===id && obj.hash===signature(obj.data?Buffer.from(obj.data,'base64'):Buffer.from(obj.text)),'附件已更改，请重新选择');
    return obj;
  }
  selected(t,ids=[]) {
    check(Array.isArray(ids)&&ids.length<=20,'最多选择 20 个附件');
    const all=[...new Set(ids)].map(id=>this.get(t,id));
    check(all.reduce((n,m)=>n+m.bytes,0)<=16*1024*1024,'本次材料总大小不能超过 16 MB');
    return all;
  }
  cloneFor(srcThread,dstThread,ids=[]) {
    const copied=[];
    for(const id of [...new Set(ids||[])]) {
      try {
        const srcFile=this.file(srcThread,id);
        if(!fs.existsSync(srcFile)) continue;
        const obj=read(srcFile,null);
        if(!obj) continue;
        write(this.file(dstThread,id),obj);
        copied.push(id);
      } catch {}
    }
    return copied;
  }
}
// Only the native helper can read an API key. Keys never appear in arguments or persisted application JSON.
export class Vault {
  constructor(helper=path.join(ROOT,'app','bin','AgentCollab.Vault.exe')) {this.helper=helper;}
  invoke(action,id,key='') {
    check(/^api-[a-z0-9-]+$/.test(id),'无效的服务 ID');
    return new Promise((resolve,reject)=>{
      const child=spawn(this.helper,[action,id],{shell:false,windowsHide:true,stdio:['pipe','pipe','ignore']});
      let value='';
      const fail=()=>reject(new Error('无法访问 Windows 凭据管理器，请检查应用安装和本机用户权限'));
      child.on('error',fail);
      child.stdout.setEncoding('utf8').on('data',s=>value+=s);
      child.stdin.on('error',fail);
      child.stdin.end(key);
      child.once('close',code=>code?fail():resolve(value));
    });
  }
  get(id){return this.invoke('get',id);}
  save(id,key){return this.invoke('save',id,key);}
  remove(id){return this.invoke('remove',id);}
}
async function request(c,vault,route,payload,signal) {
  const url=endpoint(c.url)+route;
  const key=await vault.get(c.id);
  const headers={Accept:'application/json'};
  if(key) headers.Authorization='Bearer '+key;
  if(payload) headers['Content-Type']='application/json';
  let res;
  try {
    res=await fetch(url,{headers,method:payload?'POST':'GET',redirect:'error',
      body:payload?JSON.stringify(payload):undefined,
      signal:AbortSignal.any([AbortSignal.timeout(payload?300000:20000),...(signal?[signal]:[])])});
  } catch(e) {
    if(signal?.aborted) throw new Error('已停止等待 API 回复');
    throw new Error(e.name==='TimeoutError'?'模型服务响应超时':'模型服务连接失败，请检查地址和网络。已禁止自动重定向。');
  }
  if(!res.ok) {
    await res.body?.cancel();
    const error=new Error('模型服务 HTTP '+res.status+({401:' · 请检查密钥',403:' · 无访问权限',429:' · 额度不足或请求过多',400:' · 请检查所选模型和附件格式'}[res.status]||''));
    if(res.status===429) error.quota=true;
    throw error;
  }
  let size=0;
  const chunks=[];
  for await(const chunk of res.body){size+=chunk.length;check(size<=12*1024*1024,'模型服务响应过大');chunks.push(chunk);}
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new Error('服务没有返回兼容的 JSON');}
}
export async function inspectApi(connection,vault) {
  const result=await request(connection,vault,'/models');
  const ids=[...new Set((result.data||[]).map(item=>item?.id).filter(id=>typeof id==='string' && id && id.length<300))].slice(0,2000);
  check(ids.length,'服务未返回可用模型，请确认地址包含版本路径');
  return {models:ids.map(id=>({id,name:id,levels:[]})),source:'模型服务',status:'ready'};
}
function content(text,materials) {
  const parts=[{type:'text',text}];
  for(const m of materials) {
    if(m.kind==='image') parts.push({type:'image_url',image_url:{url:'data:'+m.mime+';base64,'+m.data}});
    else if(m.kind==='pdf') parts.push({type:'file',file:{filename:m.name,file_data:'data:application/pdf;base64,'+m.data}});
    else parts.push({type:'text',text:'【'+m.name+'】\n'+m.text});
  }
  return parts.length===1?text:parts.every(p=>p.type==='text')?parts.map(p=>p.text).join('\n\n'):parts;
}
export async function runApi({connection,vault,member,text,materials=[],signal,approvedContext=[]}) {
  const model=check(member.model,'请先在成员面板选择 API 模型');
  const messages=[{role:'system',content:'仅就用户选定材料提供分析或审阅，不能操作本机、派单或授权。证据不足请指出。'}];
  for(const pair of approvedContext.slice(-6)) {
    messages.push({role:'user',content:pair.question},{role:'assistant',content:pair.answer});
  }
  messages.push({role:'user',content:content(text,materials)});
  const data=await request(connection,vault,'/chat/completions',{model,messages,stream:false},signal);
  const answer=data.choices?.[0]?.message?.content;
  check(typeof answer==='string' && answer.trim(),'模型服务没有返回文字回复，未执行任何工具请求');
  const usage=usageOf(data.usage);
  return {text:answer.slice(0,500000),actualModel:typeof data.model==='string'?data.model:'',usage};
}
