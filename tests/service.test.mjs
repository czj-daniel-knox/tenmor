import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
let server={};
try{server=await import('../studio/server/service.mjs');}catch(e){if(e.code!=='ERR_MODULE_NOT_FOUND') throw e;}
export async function start(t) {
  const dir=fs.mkdtempSync(path.resolve(import.meta.dirname,'../temp/http-'));
  fs.writeFileSync(path.join(dir,'connections.json'),JSON.stringify(['antigravity','codex','pi'].map((kind,i)=>({
    id:kind,kind,name:['Antigravity','Codex','Pi'][i],builtin:true,status:'ready',defaultModel:'mock-model',models:[{id:'mock-model',name:'Mock',levels:['low','high']}],
  }))));
  const service=await server.listen({port:0,dataDir:dir,background:false,execute:async ctx=>{ctx.event({kind:'step',title:'验证'});return {text:'已收到'};}});
  t.after(()=>service.close());
  const {url,token}=service;
  const headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
  const api=async(action,input={})=>{
    const r=await fetch(url+'/api/'+action,{method:'POST',headers,body:JSON.stringify(input)});
    const b=await r.json();
    if(!r.ok) throw new Error(b.error);return b;
  };
  return {dir,service,url,token,headers,api};
}
test('本机服务校验来源、令牌，禁止插件代理改密钥、注册程序、批准未授权任务或向模型泄露本机信息',async t=>{
  const {api,url,token,headers,service}=await start(t);
  assert.equal((await fetch(url+'/api/bootstrap',{method:'POST'})).status,401);
  assert.equal((await fetch(url+'/api/bootstrap',{method:'POST',headers:{...headers,Origin:'https://bad.example'}})).status,403);
  assert.equal((await fetch(url+'/api/events')).status,401);
  const init=await api('bootstrap');
  assert.ok(!JSON.stringify(init).includes(token));
  for(const action of ['connection.save','connection.remove','login','config','system.open','__proto__']) {
    await assert.rejects(service.invoke(action,{},'plugin'));
  }
  await assert.rejects(service.invoke('answer',{},'mcp'));
  await assert.rejects(service.invoke('bootstrap',{},'mcp'));
});
test('两端共用同一会话，SSE 按序号补发，活动增量不包含主聊副本',{timeout:12000},async t=>{
  const {service,url,headers,api}=await start(t);
  const {thread_id:id}=await api('create',{title:'同步'});
  const before=await api('bootstrap',{id});
  const ack=await service.invoke('send',{id,text:'@Codex 你好'},'plugin');
  assert.equal(ack.status,'running');
  await service.scheduler.settle(id);
  const room=await api('room',{id});
  assert.equal(room.messages.at(-1).summary,'已收到');
  assert.equal(room.runs[0].tasks.length,1);
  const {events}=await service.invoke('poll',{after:before.cursor},'plugin');
  assert.ok(events.find(e=>e.type==='message'));
  assert.ok(events.find(e=>e.type==='event'&&e.data.title==='验证'));
  assert.ok(!events.filter(e=>e.type==='run').some(e=>JSON.stringify(e).includes('已收到')));
  const controller=new AbortController();
  const resp=await fetch(url+'/api/events?after='+encodeURIComponent(before.cursor),{headers,signal:controller.signal});
  const r=resp.body.getReader();
  let s='';
  for(let i=0;i<6 && !s.includes('验证');i++) s+=new TextDecoder().decode((await r.read()).value);
  controller.abort();
  assert.match(s,/验证/);
  const delta=await api('poll',{after:events.at(-1).cursor});
  assert.ok(!delta.events.some(e=>e.cursor===events.at(-1).cursor));
});
test('未选中的用户目录、可执行程序与越界文件不通过只读附件接口',async t=>{
  const {api,dir}=await start(t);
  const created=await api('create');
  const id=created.thread_id;
  fs.writeFileSync(path.join(created.workspace,'ok.txt'),'选中');
  const meta=await api('attach',{id,relative:'ok.txt'});
  assert.equal((await api('preview',{id,attachment:meta.id})).text,'选中');
  await assert.rejects(api('attach',{id,relative:'../threads.json'}));
  await assert.rejects(api('attach',{id,relative:path.join(dir,'threads.json')}));
  await assert.rejects(api('file.open',{id,relative:'bad.exe'}));
  await assert.rejects(api('member',{id,action:'add',connection_id:'not-there'}));
});
test('通过同一服务动态查询成员和派单，MCP 必须显式指定本地目标',async t=>{
  const {service,api}=await start(t);
  const {thread_id:id}=await api('create');
  const data=await service.invoke('members',{id},'mcp');
  assert.ok(!JSON.stringify(data).includes('session_id'));
  await assert.rejects(service.invoke('dispatch',{id,text:'无目标'},'mcp'));
  await service.invoke('dispatch',{id,target:data.participants[1].id,text:'小任务'},'mcp');
  await service.scheduler.settle(id);
  assert.equal((await api('room',{id})).runs[0].tasks[0].member_id,data.participants[1].id);
});
test('桌面端版本校验动态读取 package.json 且与 shared/version.mjs 及 csproj 保持一致',()=>{
  const root=path.resolve(import.meta.dirname,'..');
  const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
  const verFile=fs.readFileSync(path.join(root,'shared/version.mjs'),'utf8');
  const csproj=fs.readFileSync(path.join(root,'app/Desktop/AgentCollab.csproj'),'utf8');
  const serviceCs=fs.readFileSync(path.join(root,'app/Desktop/Service.cs'),'utf8');
  assert.match(verFile,new RegExp(`APP_VERSION\\s*=\\s*['"]${pkg.version.replaceAll('.','\\.')}['"]`));
  assert.match(csproj,new RegExp(`<Version>${pkg.version.replaceAll('.','\\.')}</Version>`));
  assert.match(serviceCs,/package\.json/);
  assert.doesNotMatch(serviceCs,/info\.version\s*!=\s*"\d+\.\d+\.\d+"/);
});
