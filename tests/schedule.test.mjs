import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {StudioStore} from '../studio/server/store.mjs';
import {Materials} from '../adapters/api.mjs';
let Scheduler;
try {({Scheduler}=await import('../studio/server/scheduler.mjs'));}catch(e){if(e.code!=='ERR_MODULE_NOT_FOUND') throw e;}
const until=async fn=>{for(let n=0;n<300;n++){if(fn())return fn();await delay(10);}assert.fail('超时，条件未满足');};
const catalog=['antigravity','codex','api'].map((kind,i)=>({id:kind,kind,name:['Antigravity','Codex','远程'][i],defaultModel:'a',models:['a','b'].map(id=>({id,levels:['low','high']}))}));
function setup(execute) {
  const d=fs.mkdtempSync(path.resolve(import.meta.dirname,'../temp/jobs-'));
  const store=new StudioStore(d), materials=new Materials(d), calls=[], events=[];
  const t=store.createConversation({workspace:d},catalog), id=t.thread_id;
  const second=store.member(id,{action:'add',connection_id:'codex',name:'小蓝'},catalog).participants.at(-1);
  const api=store.member(id,{action:'add',connection_id:'api'},catalog).participants.at(-1);
  const [lead,codex]=t.participants;
  const deps={store,materials,registry:{list:()=>catalog,get:id=>catalog.find(c=>c.id===id)},publish:(...e)=>events.push(e),
    execute:async ctx=>{calls.push(structuredClone({member:ctx.member,phase:ctx.phase,text:ctx.text,materials:ctx.materials,history:ctx.history,cwd:ctx.cwd}));
      ctx.bind({session_id:'session-'+ctx.member.id,driver:ctx.member.kind});
      return execute(ctx);}};
  const s=new Scheduler(deps);
  return {deps,store,materials,s,id,lead,codex,second,api,calls,events};
}
test('按计划逐项执行，同一引擎独立会话，主聊仅保留用户、分工和统一汇报，事件可恢复',async()=>{
  const {deps,s,id,store,codex,second,calls}=setup(async ctx=>{
    if(ctx.phase==='plan') return {text:JSON.stringify({dispatch:ctx.text.match(/"dispatch":"([a-f0-9]+)"/)?.[1],message:'先修复，再验证。',tasks:[
      {member_id:codex.id,title:'任务一',instruction:'改逻辑'},
      {member_id:second.id,title:'任务二',instruction:'看文档'},
      {member_id:codex.id,title:'任务三',instruction:'加测试'}
    ]})};
    if(ctx.phase==='verify') {assert.match(ctx.text,/3 份检查|已改逻辑/);return {text:'验证结果已汇总'};}
    ctx.event({kind:'tool',title:'执行命令',output:'npm test'});
    return {text:'已'+ctx.text,files:['src/test.js']};
  });
  const {run_id}=await s.send(id,{text:'请改好'});
  await s.settle(id);
  assert.deepEqual(calls.map(c=>c.phase),['plan','work','work','work','verify']);
  assert.equal(calls[3].member.session_id,'session-'+codex.id);
  assert.equal(calls[2].member.session_id,'');
  assert.deepEqual(store.getMessages(id).map(m=>m.summary),['请改好','先修复，再验证。','验证结果已汇总']);
  const restart=new Scheduler(deps);
  const run=restart.runs(id).find(r=>r.id===run_id);
  assert.equal(run.status,'completed');
  assert.equal(run.tasks.length,5);
  assert.ok(!JSON.stringify(run).includes('npm test'));
  assert.equal(restart.detail(id,run.tasks[1].id).events.find(e=>e.kind==='tool').output,'npm test');
  assert.equal(restart.detail(id,run.tasks[1].id).verification,'验证结果已汇总');
});
test('指定成员插话不串到另一实例，执行中换模型和主控只影响下轮，排队可编辑可撤回',async()=>{
  const gate=Promise.withResolvers(),received=[];
  const {s,id,store,lead,codex,second,calls}=setup(async ctx=>{
    if(ctx.member.id===second.id && calls.length===1) {
      ctx.control({steer:async text=>{received.push(text);return true;}});
      await gate.promise;
    }
    return {text:'答复'};
  });
  await s.send(id,{text:'@小蓝 请处理'});
  await until(()=>calls.length);
  const task=s.runs(id)[0].tasks[0];
  assert.equal(task.member_id,second.id);
  const delivered=await s.send(id,{text:'继续',task_id:task.id});
  assert.equal(delivered.status,'accepted');
  assert.deepEqual(received,['继续']);
  const a=await s.send(id,{text:'@Codex 另一个'});
  const b=await s.send(id,{text:'再来一条'});
  assert.equal(a.status,'queued');
  assert.equal(b.status,'queued');
  s.edit(id,a.id,{text:'换一个'});
  s.edit(id,b.id,{withdraw:true});
  store.member(id,{id:codex.id,action:'update',model:'b',effort:'high'},catalog,s.busy(id));
  store.member(id,{id:second.id,action:'lead'},catalog,s.busy(id));
  assert.equal(store.getThread(id).lead_id,lead.id);
  gate.resolve();
  await s.settle(id);
  assert.equal(store.getThread(id).lead_id,second.id);
  assert.equal(calls.length,2);
  assert.equal(calls[1].member.model,'b');
  assert.equal(calls[1].member.id,codex.id);
  assert.equal(calls[1].member.effort,'high');
  assert.ok(calls[1].text.includes('换一个'));
  assert.doesNotMatch(JSON.stringify(store.getMessages(id)),/继续|再来一条/);
  assert.equal(s.detail(id,task.id).followups[0].status,'accepted');
});
test('主控向 API 派单需确认确切正文和用户所选附件，拒绝后零外发，返回派单指令无效',async()=>{
  const {s,id,api,calls,materials}=setup(async ctx=>{
    if(ctx.phase==='plan') return {text:JSON.stringify({dispatch:ctx.text.match(/"dispatch":"([a-f0-9]+)"/)?.[1],message:'请远程审阅',tasks:[{member_id:api.id,title:'审阅',instruction:'建议',materials:['secret.txt']}]})};
    if(ctx.member.id===api.id) return {text:'{"tasks":[{"instruction":"禁止执行"}]}'};
    return {text:'已核对'};
  });
  const one=materials.put(id,{kind:'text',name:'1.txt',text:'仅此内容'});
  const two=materials.put(id,{kind:'text',name:'2.txt',text:'PRIVATE'});
  for(const allow of [false,true]) {
    await s.send(id,{text:'内部消息',attachments:[one.id,two.id]});
    const task=await until(()=>s.runs(id)[0].tasks.find(t=>t.status==='attention'));
    const req=s.detail(id,task.id).request;
    assert.equal(req.type,'materials');
    assert.equal(req.text,'建议');
    assert.deepEqual(req.wanted,['secret.txt']);
    assert.equal(calls.filter(c=>c.member.kind==='api').length,0);
    s.answer(id,task.id,{id:req.id,allow,text:'批准后的文字',attachments:[one.id]});
    await s.settle(id);
  }
  const sent=calls.filter(c=>c.member.kind==='api');
  assert.equal(sent.length,1);
  assert.equal(sent[0].text,'批准后的文字');
  assert.equal(sent[0].materials[0].text,'仅此内容');
  assert.doesNotMatch(JSON.stringify(sent[0]),/PRIVATE|内部消息|workspace|secret.txt/);
  assert.equal(calls.filter(c=>c.phase==='work').length,1);
});
test('缺失成员、配额、停止、重启均保留真实状态，不补造成功',async()=>{
  let mode='missing';
  const {s,id,deps,calls}=setup(async ctx=>{
    if(mode==='missing') return {text:JSON.stringify({dispatch:ctx.text.match(/"dispatch":"([a-f0-9]+)"/)?.[1],message:'计划',tasks:[{member_id:'unknown',instruction:'xxx'}]})};
    if(mode==='quota') throw Object.assign(new Error('HTTP 429'),{quota:true});
    return new Promise((resolve,reject)=>ctx.signal.addEventListener('abort',()=>reject(new Error('停止'))));
  });
  await s.send(id,{text:'检查'});await s.settle(id);
  assert.equal(s.runs(id)[0].status,'failed');assert.equal(calls.length,1);
  mode='quota';await s.send(id,{text:'@Codex 查'});await s.settle(id);
  assert.equal(s.runs(id)[0].status,'quota');
  mode='wait';await s.send(id,{text:'@Codex 再查'});await until(()=>calls.length===3);
  const fresh=new Scheduler(deps);
  fresh.recover();
  assert.equal(fresh.runs(id)[0].status,'paused');
  await s.stop(id);await s.settle(id);
  assert.equal(s.runs(id)[0].status,'cancelled');
});
