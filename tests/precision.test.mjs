import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {StudioStore} from '../studio/server/store.mjs';
import {Scheduler} from '../studio/server/scheduler.mjs';
import {Materials} from '../adapters/api.mjs';
import {choose,forLocal} from '../adapters/execute.mjs';
import {runAcp} from '../adapters/acp.mjs';
const catalog=['antigravity','codex','pi','api','acp'].map((kind,i)=>({id:kind,name:['Antigravity','Codex','Pi','外部','ACP'][i],kind,models:[{id:'m'}],defaultModel:'m',status:'ready'}));
const until=async check=>{for(let n=0;n<200;n++){const r=check();if(r)return r;await delay(10);}assert.fail('未出现预期状态');};
function make(fn) {
 const dir=fs.mkdtempSync(path.resolve(import.meta.dirname,'../temp/precise-'));
 const store=new StudioStore(dir),materials=new Materials(dir);
 const t=store.createConversation({workspace:dir},catalog),id=t.thread_id;
 const add=connection_id=>store.member(id,{action:'add',connection_id},catalog).participants.at(-1);
 const [a,b]=t.participants,c=add('pi'),remote=add('api'),calls=[];
 const registry={list:()=>catalog,get:id=>catalog.find(c=>c.id===id)};
 const s=new Scheduler({store,materials,registry,execute:async ctx=>{
   calls.push({text:ctx.text,phase:ctx.phase,who:ctx.member.id,assets:ctx.materials.map(m=>m.name),permission:ctx.permission});
   if(!ctx.member.session_id)ctx.bind({session_id:'own-'+ctx.member.id,driver:ctx.member.kind==='antigravity'?'acp':ctx.member.kind});
   const answer=(await fn?.(ctx,{a,b,c,remote,calls}))||{text:'答复',usage:{totalTokens:200}};
   if(ctx.phase==='plan'&&answer.plan)answer.text=JSON.stringify({dispatch:ctx.text.match(/"dispatch":"([a-f0-9]+)"/)?.[1],...JSON.parse(answer.text)});
   return answer;
 }});
 const send=async(text,opts={})=>{const res=await s.send(id,{text,...opts});await s.settle(id);return s.getRun(id,res.run_id);};
 return {a,b,c,remote,id,s,store,materials,calls,send};
}
const plan=tasks=>({plan:true,text:JSON.stringify({message:'分工如下',tasks}),usage:{totalTokens:100}});
test('只有用户明确不派单时直连，短题与普通需求仍由主 Agent 判断',async()=>{
 const {calls,send}=make();
 for(const t of ['本轮不派单，完成后说明','只回复 OK','123 + 7 等于多少？','检查登录','1+2，请二人分别核验','他说“不派单”，请分析'])await send(t);
 assert.deepEqual(calls.map(c=>c.phase),['direct','plan','plan','plan','plan','plan']);
 assert.equal(calls[0].text,'本轮不派单，完成后说明');
});
test('主控单项自派在原会话内一并核验，工具报错则保留独立检查',async()=>{
 for(const fail of [false,true]){
  const {send,calls}=make((ctx,{a})=>{
   if(ctx.phase==='plan')return plan([{member_id:a.id,instruction:'核对 A'}]);
   if(fail&&ctx.phase==='work')ctx.event({kind:'tool',status:'failed',title:'校验错误'});
  });
  const run=await send('检查 A 的表现');
  assert.equal(run.accounting.integratedReview,!fail);
  assert.deepEqual(calls.map(c=>c.phase),fail?['plan','work','verify']:['plan','work']);
  assert.match(calls[1].text,/核验/);
  if(fail)assert.match(calls[2].text,/校验错误/);
 }
});
test('有历史直连记录时，分工前后用量无论多高或缺失都不会弹出确认或跳过任务',async()=>{
 for(const reported of [0,15000,1500000,null]){
  const {s,id,store,calls,send}=make((ctx,{b,c})=>{
   const usage=reported===null?undefined:{totalTokens:reported};
   if(ctx.phase==='direct')return {text:'样本',usage:{totalTokens:12000}};
   if(ctx.phase==='plan')return {...plan([{member_id:b.id,instruction:'核验 A'},{member_id:c.id,instruction:'独立核查 B'}]),usage};
   return {text:'验证证据',usage:{totalTokens:51000}};
  });
  store.patch(id,{strategy:'solo'});await send('核对两个数据源');
  store.patch(id,{strategy:'auto'});const pending=send('核对两个数据源');
  assert.equal(await until(()=>s.runs(id)[0]?.status==='attention'?'ask':!s.busy(id)&&'done'),'done');
  const run=await pending;
  assert.deepEqual(calls.map(c=>c.phase),['direct','plan','work','work','verify']);
  assert.equal(run.status,'completed');
  assert.equal(run.accounting.complete,reported!==null);
  assert.doesNotMatch(calls[1].text,/默认自行完成|省额度|增幅|目标阈值/);
  assert.match(calls[1].text,/组织协作/);assert.match(calls[1].text,/工具权限|沙箱/);
 }
});
test('同一成员只复用本轮同名唯一材料与自身依赖，其他成员仍收原文，失败重试也保留完整材料',async()=>{
 const sent=[],body='原文标记'.repeat(300),raw='上游原始证据'.repeat(105);
 let failed=false;
 const {id,materials,send,s}=make((ctx,{b,c})=>{
  if(ctx.phase==='plan')return plan([{member_id:b.id,instruction:'甲',attachments:[1]},{member_id:b.id,instruction:'乙',depends_on:[1],attachments:[1]},{member_id:c.id,instruction:'丙',depends_on:[1],attachments:[1]}]);
  if(ctx.phase==='work'){
   sent.push(forLocal(ctx));
   if(ctx.text.startsWith('乙')&&!failed){failed=true;throw Error('失败一次');}
   return {text:raw,usage:{totalTokens:80}};
  }
 });
 const a=materials.put(id,{kind:'text',name:'材料 A',text:body});
 const run=await send('依据所选材料检查',{attachments:[a.id]});
 assert.ok(sent[0].includes(body)&&!sent[1].includes(body)&&sent[2].includes(body));
 assert.ok(!sent[1].includes(raw)&&sent[2].includes(raw));
 assert.equal(run.accounting.reusedChars,body.length);
 await s.retry(id,run.tasks.find(t=>t.status==='failed').id);await s.settle(id);
 assert.ok(sent[3].includes(body)&&sent[3].includes(raw));
});
test('独立复核不因相同输入合并，只对完全相同的长答复去重，保留每项结果与失败证据',async()=>{
 const long='相同的结论，不等于已实测。'.repeat(20);
 const {send,calls}=make((ctx,{b,c})=>{
  if(ctx.phase==='plan')return plan([{member_id:b.id,instruction:'对照检查'},{member_id:c.id,instruction:'对照检查'}]);
  if(ctx.phase==='work'){
   if(ctx.member.id===c.id)ctx.event({kind:'tool',title:'仍有错误',status:'failed'});
   return {text:long};
  }
 });
 await send('请独立复核');
 assert.equal(calls.filter(c=>c.phase==='work').length,2);
 const verify=calls.at(-1).text;
 assert.match(verify,/仍有错误/);assert.match(verify,/"sameReplyAs":1/);
 assert.equal(verify.split(long).length,2);
});
test('不能续接的 ACP 恢复完整附件与依赖正文，原会话内使用引用',async()=>{
 let sent;
 const wire={call:async (m,p)=>{
  if(m==='initialize')return {protocolVersion:1,agentCapabilities:{}};
  if(m==='session/new')return {sessionId:'fresh'};
  if(m==='session/prompt'){
   sent=p.prompt[0].text;
   wire.notify('session/update',{sessionId:p.sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'收到'}}});
   return {stopReason:'end_turn'};
  }
 }};
 const ctx={member:{session_id:'old'},connection:{kind:'acp'},signal:new AbortController().signal,
  event(){},control(){},bind(){},materials:[{name:'选中的文档',text:'完整正文',reuse:true}],text:'使用引用',recoverText:()=>'先前的依赖原文'};
 ctx.text=forLocal(ctx);ctx.restorePrompt=()=>forLocal(ctx,true);
 assert.doesNotMatch(ctx.text,/完整正文/);
 await runAcp(wire,ctx);
 assert.match(sent,/完整正文/);assert.match(sent,/依赖原文/);
});
test('点名与主 Agent 直连不加模板，提及正文不能意外外发，标题与昵称不进入派单协议',async()=>{
 const {a,b,c,remote,calls,send,store,id}=make();
 await send('@Codex 只回答 YES');
 assert.equal(calls[0].text,'只回答 YES');
 await send('讨论 @外部 能否参与，先别发送');
 assert.equal(calls.at(-1).who,a.id);
 store.patch(id,{strategy:'solo'});
 await send('返回 `!`，不要附加别的文本');
 assert.equal(calls.at(-1).text,'返回 `!`，不要附加别的文本');
 assert.equal(calls.length,3);
 await send('@外部 只看本句');
 assert.equal(calls.at(-1).who,remote.id);
 assert.equal(calls.at(-1).text,'只看本句');
 assert.ok(!calls.at(-1).assets.length);
});
test('不同任务只接收点名的依赖和材料，成员回执完整到主控，任务正文没有固定格式',async()=>{
 const first='独占的上游结果 A',second='独占的上游结果 B';
 const {id,s,materials,calls,send}=make((ctx,{b,c})=>{
   if(ctx.phase==='plan')return plan([{member_id:b.id,instruction:'检查 A',attachments:[1]},{member_id:c.id,instruction:'检查 B'},{member_id:c.id,instruction:'复核 A',depends_on:[1]}]);
   if(ctx.phase==='work')return {text:ctx.text.startsWith('检查 A')?first:second,usage:{totalTokens:110}};
 });
 const doc=materials.put(id,{name:'说明.txt',kind:'text',text:'材料'});
 const run=await send('原始约束不变',{attachments:[doc.id]});
 assert.equal(run.status,'completed');assert.equal(calls.length,5);
 assert.deepEqual(calls.map(c=>c.assets.length),[1,1,0,0,0]);
 assert.match(calls[1].text,/^检查 A[\s\S]*后续任务 #3/);assert.equal(calls[2].text,'检查 B');
 assert.ok(calls[3].text.includes(first)&&!calls[3].text.includes(second));
 assert.ok(calls[4].text.includes(first)&&calls[4].text.includes(second));
 assert.ok(!calls.some(c=>c.text.includes('回执格式')));
 assert.equal(s.runs(id)[0].accounting.totalTokens,630);
});
test('主控传递公共约束，合并完全重复的派单，跳过依赖失败的任务，保留故障依据',async()=>{
 const {calls,send}=make((ctx,{b,c})=>{
  if(ctx.phase==='plan'){const task={member_id:b.id,instruction:'检查文件'};return {plan:true,text:JSON.stringify({constraints:'严禁上线',tasks:[task,{...task},{member_id:c.id,instruction:'使用结果',depends_on:[2]}]})};}
  if(ctx.phase==='work')throw Error('文件被锁定');
 });
 const r=await send('检查文件，严禁上线');
 assert.equal(calls.filter(i=>i.phase==='work').length,1);
 assert.match(calls[1].text,/严禁上线/);assert.match(calls.at(-1).text,/文件被锁定/);
 assert.equal(r.status,'partial');assert.equal(r.tasks.find(t=>t.instruction==='使用结果').status,'blocked');
});
test('长回执尾部的风险不应被静默裁掉，主 Agent 不能把省略部分算作已核验',async()=>{
 const {calls,send}=make((ctx,{b})=>ctx.phase==='plan'?plan([{member_id:b.id,instruction:'检查'}]):ctx.phase==='work'?{text:'x'.repeat(36000)+'最末尾阻塞原因'}:null);
 await send('审查并汇报');
 assert.match(calls.at(-1).text,/最末尾阻塞原因/);
 assert.match(calls.at(-1).text,/省略/);
});
test('请求重投去重且内容变更时拒绝复用同一标识，保留原始任务',async()=>{
 const {calls,send,s,id}=make();
 const client_id='retry-111';
 const a=await send('@Codex 请执行',{client_id}),b=await send('@Codex 请执行',{client_id});
 assert.equal(a.id,b.id);assert.equal(calls.length,1);
 await assert.rejects(s.send(id,{client_id,text:'改过的内容'}),/已用于/);
});
test('权限在请求前生效，不能强制限制的连接不得继续在原始项目中执行',async()=>{
 const {s,id,store,a,c,b,calls,send}=make();
 store.patch(id,{permission_mode:'read-only'});
 await assert.rejects(s.send(id,{text:'请分析'}),/只读/);
 assert.equal(calls.length,0);
 await send('@Pi 查看');
 assert.equal(calls[0].permission,'read-only');
 store.patch(id,{permission_mode:'worktree'});
 await assert.rejects(s.send(id,{text:'@Pi 验证'}),/工作树/);
 assert.throws(()=>choose({member:{...a,driver:'desktop'},connection:catalog[0],permission:'worktree'}),/工作树/);
 assert.throws(()=>choose({member:{...b,driver:'cli',session_id:'prev'},connection:catalog[1],permission:'worktree'}),/工作树/);
});
test('等待主控核验的整体插话允许修改和撤回，合并到待执行核验，不再启动一轮',async()=>{
 const gate=Promise.withResolvers();
 const {s,id,send,calls}=make(async(ctx,{b})=>{
   if(ctx.phase==='plan')return plan([{member_id:b.id,instruction:'检查'}]);
   if(ctx.phase==='work')await gate.promise;
 });
 const result=send('核对项目');await until(()=>calls.length===2);
 const a=await s.send(id,{text:'第一条'}),b=await s.send(id,{text:'可撤回'});
 s.edit(id,a.id,{text:'更新约束'});s.edit(id,b.id,{withdraw:true});
 gate.resolve();await result;
 assert.equal(calls.length,3);
 assert.match(calls[2].text,/更新约束/);assert.doesNotMatch(calls[2].text,/可撤回/);
 assert.equal(s.runs(id).length,1);
});
test('回执声称完成，命令失败仍传给主控。拒绝补问时绝不虚报通过',async()=>{
 const {s,id,send,calls,store}=make((ctx,{b})=>{
   if(ctx.phase==='plan')return plan([{member_id:b.id,instruction:'检查'}]);
   if(ctx.phase==='work'){
     ctx.event({kind:'commandExecution',status:'failed',title:'npm test',exit:1});
     return {text:'全部完成'};
   }
   return {text:'{"clarify":1,"question":"请解释测试失败"}'};
 });
 const promise=send('核验');
 const t=await until(()=>s.runs(id)[0]?.tasks.find(t=>t.status==='attention'));
 assert.match(calls.at(-1).text,/npm test.*失败/);
 const req=s.detail(id,t.id).request;
 assert.equal(req.type,'clarify');
 s.answer(id,t.id,{id:req.id,allow:false});
 const run=await promise;
 assert.equal(run.status,'partial');assert.equal(calls.length,3);
 assert.match(store.getMessages(id).at(-1).summary,/尚未核实/);
});
test('先确认策略不自动消耗成员额度，同意后仅对原实例补问一次',async()=>{
 const {s,id,send,calls,store,b}=make((ctx,{b,calls})=>{
  if(ctx.phase==='plan')return plan([{member_id:b.id,instruction:'核验'}]);
  if(ctx.phase==='verify'&&calls.filter(c=>c.phase==='verify').length===1)return {text:'{"clarify":1,"question":"核对超时原因"}'};
  return {text:'结论'};
 });
 store.patch(id,{strategy:'confirm'});
 const pending=send('执行');
 for(const type of ['dispatch','clarify']){
   const t=await until(()=>s.runs(id)[0]?.tasks.find(t=>t.status==='attention'&&t.attention===type));
   const req=s.detail(id,t.id).request;
   if(type==='dispatch')assert.equal(calls.length,1);
   s.answer(id,t.id,{id:req.id,allow:true});
 }
 assert.equal((await pending).status,'completed');
 assert.equal(calls[3].who,b.id);assert.equal(calls[3].text,'核对超时原因');
 assert.equal(calls.length,5);
});
test('依赖指向后序任务时原子拒绝，不执行任何成员任务',async()=>{
 const {calls,send}=make((ctx,{b})=>plan([{member_id:b.id,instruction:'a',depends_on:[2]},{member_id:b.id,instruction:'b'}]));
 assert.equal((await send('测试')).status,'failed');
 assert.equal(calls.length,1);
});

test('返回示例 JSON 或旧轮次派单时不会误执行，当前轮前缀与模型编号可用',async()=>{
 let mode=0;
 const {calls,send,b}=make(ctx=>{
   if(ctx.phase!=='plan')return;
   const reply={tasks:[{member:2,instruction:'查看记录'}]};
   if(mode===1)reply.dispatch='stale';
   if(mode===2)reply.dispatch=ctx.text.match(/"dispatch":"([a-f0-9]+)"/)?.[1];
   return {text:JSON.stringify(reply)};
 });
 await send('请输出带 tasks 的示例 JSON');assert.equal(calls.length,1);
 mode=1;await send('查看前一轮分工');assert.equal(calls.length,2);
 mode=2;await send('执行检查');assert.equal(calls.length,5);assert.equal(calls[3].who,b.id);
});
test('原任务重试保留硬约束、指定依赖和材料范围，不重跑已通过的前序，也不绕过被阻塞的依赖',async()=>{
 let n=0;
 const {id,s,materials,calls,send}=make((ctx,{b,c})=>{
   if(ctx.phase==='plan')return {plan:true,text:JSON.stringify({constraints:'禁止发布',tasks:[
     {member_id:b.id,instruction:'审查 A'},
     {member_id:c.id,instruction:'审查 B',depends_on:[1],attachments:[2]},
     {member_id:b.id,instruction:'汇总工件',depends_on:[2]}]})};
   if(ctx.phase==='work'&&++n===1)return {text:'A 的证据'};
   if(n===2&&ctx.phase==='work')throw Error('测试中断');
 });
 const files=['隐私.txt','公开.txt'].map(name=>materials.put(id,{name,kind:'text',text:name}).id);
 const run=await send('按所选范围检查',{attachments:files});
 const [,a,b,c]=run.tasks;
 assert.equal(a.status,'completed');assert.equal(b.status,'failed');assert.equal(c.status,'blocked');
 await assert.rejects(s.retry(id,c.id),/前置/);
 await s.retry(id,b.id);await s.settle(id);
 assert.equal(calls.filter(v=>v.text.startsWith('审查 A')).length,1);
 const again=calls.filter(v=>v.text.startsWith('审查 B')).at(-1);
 assert.deepEqual(again.assets,['公开.txt']);assert.match(again.text,/禁止发布/);assert.match(again.text,/A 的证据/);
 assert.equal(calls.filter(v=>v.text.startsWith('审查 B')).length,2);
});
test('只重试核验时携带证据，用户消息不混入内部调度提示',async()=>{
 let n=0;
 const {id,s,calls,send,store}=make((ctx,{b})=>{
   if(ctx.phase==='plan')return plan([{member_id:b.id,instruction:'检查模块'}]);
   if(ctx.phase==='work')return {text:'证据来自测试 A'};
   if(ctx.phase==='verify'&&!n++)throw Error('主 Agent 断线');
   return {text:'已完成核验'};
 });
 const run=await send('请检查并核验');
 await s.retry(id,run.tasks.at(-1).id);await s.settle(id);
 assert.equal(calls.length,4);assert.match(calls.at(-1).text,/证据来自测试 A/);
 assert.equal(calls.at(-1).phase,'verify');
 assert.ok(!store.getMessages(id).some(m=>m.sender==='user'&&m.summary.includes('核对原始约束')));
});
test('确认模式列出真实执行顺序、原任务号和依赖，拒绝后无人收到任务',async()=>{
 const {s,id,store,send,calls}=make((ctx,{a,b,c})=>plan([
  {member_id:a.id,instruction:'检查文档'},{member_id:b.id,instruction:'产出清单'},{member_id:c.id,instruction:'核对清单',depends_on:[2]}]));
 store.patch(id,{strategy:'confirm'});const pending=send('请分工');
 const t=await until(()=>s.runs(id)[0]?.tasks.find(t=>t.attention==='dispatch'));
 const ticket=s.detail(id,t.id).request;
 assert.match(ticket.detail,/1\. Codex · 任务 #2[\s\S]*依赖 #2 Codex[\s\S]*任务 #1 · 含最终核验/);
 assert.doesNotMatch(ticket.detail,/增幅|tokens/);
 s.answer(id,t.id,{id:ticket.id,allow:false});
 assert.equal((await pending).status,'declined');assert.equal(calls.length,1);
});
test('独立主控任务后移，补问仍按原编号发给正确成员并保留交接记录',async()=>{
 const {s,id,send,calls,b}=make((ctx,{a,b,c})=>{
  if(ctx.phase==='plan')return plan([{member_id:a.id,instruction:'核验主流程'},{member_id:b.id,instruction:'检查 B'},{member_id:c.id,instruction:'检查 C'}]);
  if(ctx.phase==='work'&&ctx.member.id===a.id)return {text:'{"clarify":2,"question":"B 的依据？"}'};
 });
 const pending=send('分别检查');
 const state=await until(()=>s.runs(id)[0]?.tasks.find(t=>t.attention==='clarify'));
 const ticket=s.detail(id,state.id).request;
 assert.match(ticket.title,/Codex.*#2/);assert.match(ticket.detail,/检查 B/);
 s.answer(id,state.id,{id:ticket.id,allow:true});
 const run=await pending;
 const source=run.tasks.find(t=>t.number===2),lead=run.tasks.find(t=>t.number===1),question=run.tasks.find(t=>t.phase==='clarify');
 assert.equal(question.member_id,b.id);assert.equal(question.parent_task_id,source.id);
 assert.match(calls[3].text,/"n":2/);
 assert.equal(lead.clarification.task_id,source.id);assert.match(lead.result,/"clarify":2/);
 assert.equal(s.detail(id,source.id).handoff.questions[0].id,question.id);
 assert.equal(s.detail(id,question.id).handoff.source.id,source.id);
 assert.equal(s.detail(id,question.id).handoff.review.id,run.tasks.at(-1).id);
});
test('越界补问或指向主控自身时不误发，控制 JSON 不作为最终答复',async()=>{
 for(const n of [3,1]){
  const {s,id,send,calls,store}=make((ctx,{a,b})=>{
   if(ctx.phase==='plan')return plan([{member_id:a.id,instruction:'定义 A'},{member_id:b.id,instruction:'核对 A',depends_on:[1]}]);
   if(ctx.phase==='verify')return {text:JSON.stringify({clarify:n,question:'证据？'})};
  });
  const pending=send('协作核对');
  await until(()=>!s.busy(id)||s.runs(id)[0]?.status==='attention');assert.equal(s.busy(id),false);
  const run=await pending;
  assert.equal(run.status,'partial');assert.equal(calls.length,4);
  const msg=store.getMessages(id).at(-1).summary;assert.doesNotMatch(msg,/clarify/);assert.match(msg,/尚未核实/);
 }
});
test('同一成员切换会话后，不把原任务补问发到新上下文',async()=>{
 const {s,id,send,calls}=make((ctx,{b})=>{
  if(ctx.phase==='plan')return plan([{member_id:b.id,instruction:'检查 A'},{member_id:b.id,instruction:'检查 B'}]);
  if(ctx.phase==='work'&&ctx.text==='检查 B')ctx.bind({session_id:'replaced-'+b.id,driver:'codex'});
  if(ctx.phase==='verify')return {text:'{"clarify":1,"question":"A 的依据？"}'};
 });
 const pending=send('分开检查');
 await until(()=>!s.busy(id)||s.runs(id)[0]?.status==='attention');assert.equal(s.busy(id),false);
 const run=await pending;
 assert.equal(run.status,'partial');assert.equal(calls.some(c=>c.phase==='clarify'),false);
 assert.equal(s.detail(id,run.tasks.at(-1).id).unresolvedQuestion,'A 的依据？');
});
test('一次补问的授权不可复用，后续疑点留在详情，主聊天不输出控制指令',async()=>{
 const {s,id,send,calls,store}=make((ctx,{b,calls})=>{
  if(ctx.phase==='plan')return plan([{member_id:b.id,instruction:'检查 A'}]);
  if(ctx.phase==='verify')return {text:JSON.stringify({clarify:1,question:calls.some(c=>c.phase==='clarify')?'还缺哪个样本？':'请补充来源'})};
 });
 const pending=send('核实样本');
 const state=await until(()=>s.runs(id)[0]?.tasks.find(t=>t.attention==='clarify'));
 s.answer(id,state.id,{id:s.detail(id,state.id).request.id,allow:true});
 const run=await pending;
 assert.equal(run.status,'partial');assert.equal(calls.filter(c=>c.phase==='clarify').length,1);
 assert.equal(s.detail(id,run.tasks.at(-1).id).unresolvedQuestion,'还缺哪个样本？');
 assert.doesNotMatch(store.getMessages(id).at(-1).summary,/clarify/);
});
test('成员标记受阻后，依赖链暂停，其他任务照常工作，主控可见证据和原任务编号',async()=>{
 const {s,id,send,calls}=make((ctx,{b,c})=>{
  if(ctx.phase==='plan')return plan([{member_id:b.id,instruction:'取样'},{member_id:c.id,instruction:'处理样本',depends_on:[1]},{member_id:c.id,instruction:'独立审阅'}]);
  if(ctx.text.startsWith('取样'))return {text:'【受阻】缺少样本清单',usage:{totalTokens:203}};
 });
 const run=await send('处理样本与独立审阅');
 const [up,down,free]=run.tasks.filter(t=>t.phase==='work');
 assert.equal(run.status,'partial');assert.equal(up.status,'blocked');assert.equal(down.status,'blocked');assert.equal(free.status,'completed');
 assert.equal(calls.length,4);assert.ok(!calls.some(c=>c.text.startsWith('处理样本')));
 assert.match(calls.at(-1).text,/缺少样本清单/);assert.match(down.error,/#1 Codex/);
 assert.equal(s.detail(id,up.id).handoff.next[0].id,down.id);
 assert.equal(s.detail(id,down.id).handoff.inputs[0].id,up.id);
});
test('编辑后按新收件人投递，主聊天删除本地 @ 回到主控，任务插话禁止改投',async()=>{
 const hold=Promise.withResolvers();
 const {s,id,calls,b,remote,a,store}=make(async(ctx,{calls})=>{if(calls.length===1)await hold.promise;});
 store.patch(id,{strategy:'solo'});
 await s.send(id,{text:'@Pi 保持当前轮'});await until(()=>calls.length);
 const tid=s.runs(id)[0].tasks[0].id;
 const first=await s.send(id,{text:'@外部 原文'});
 const one=s.edit(id,first.id,{text:'@Codex 仅本地',resolveMention:true});
 assert.equal(one.target,b.id);assert.equal(one.body,'仅本地');
 const plain=await s.send(id,{text:'@Codex 旧目标'});
 const two=s.edit(id,plain.id,{text:'变为主控',resolveMention:true});
 assert.equal(two.target,'');
 const bound=await s.send(id,{text:'本任务',task_id:tid});
 assert.throws(()=>s.edit(id,bound.id,{text:'@外部 交接'}),/绑定原任务/);
 s.edit(id,bound.id,{withdraw:true});
 const actual=await s.send(id,{text:'@外部 旧文'});
 assert.equal(s.edit(id,actual.id,{text:'移除外部名称',resolveMention:true}).status,'paused');
 hold.resolve();await s.settle(id);
 assert.deepEqual(calls.slice(1).map(v=>[v.who,v.text]),[[b.id,'仅本地'],[a.id,'变为主控']]);
 assert.ok(calls.every(v=>v.who!==remote.id));
});
test('本地改投 API 必须重新确认，拒绝时不发送，允许时仅发送选中的正文和材料',async()=>{
 for(const allow of [false,true]){
  const hold=Promise.withResolvers();
  const {s,id,calls,remote,materials}=make(async(ctx,{calls})=>{if(calls.length===1)await hold.promise;});
  const text=materials.put(id,{name:'original.txt',kind:'text',text:'不应自动转交'});
  const approved=materials.put(id,{name:'approved.txt',kind:'text',text:'已明确选择'});
  await s.send(id,{text:'@Pi 占用'});await until(()=>calls.length);
  const msg=await s.send(id,{text:'@Codex 默认材料',attachments:[text.id,approved.id],includeContext:true});
  const edit=s.edit(id,msg.id,{text:'@外部 改为审阅',resolveMention:true});
  assert.equal(edit.status,'paused');assert.equal(edit.includeContext,false);
  hold.resolve();await s.settle(id);assert.equal(calls.length,1);
  await s.resend(id,msg.id);
  const t=await until(()=>s.runs(id)[0]?.tasks.find(item=>item.status==='attention'));
  assert.equal(calls.length,1);
  const request=s.detail(id,t.id).request;assert.equal(request.type,'materials');
  assert.equal(request.text,'改为审阅');
  s.answer(id,t.id,{id:request.id,allow,text:'只审阅确认版',attachments:[approved.id]});
  await s.settle(id);
  const seen=calls.filter(c=>c.who===remote.id);
  assert.equal(seen.length,Number(allow));
  if(allow){assert.deepEqual(seen[0].assets,['approved.txt']);assert.equal(seen[0].text,'只审阅确认版');}
 }
});
test('停止后拒收的插话不跟随其他任务，双端同时重发只允许一次',async()=>{
 const release=Promise.withResolvers(),late=Promise.withResolvers(),seen=Promise.withResolvers();
 const {s,id,calls}=make(async(ctx,{calls})=>{
  if(calls.length===1){ctx.control({steer:()=>{seen.resolve();return late.promise;}});await release.promise;}
 });
 await s.send(id,{text:'@Codex 甲'});await until(()=>calls.length);
 const receipt=s.send(id,{text:'@Codex 旧补充'});
 await seen.promise;s.stop(id);release.resolve();await s.settle(id);late.resolve(false);
 const f=await receipt;assert.equal(f.status,'paused');
 await s.send(id,{text:'@Pi 乙'});await s.settle(id);assert.equal(calls.length,2);
 const responses=await Promise.allSettled([s.resend(id,f.id),s.resend(id,f.id)]);
 await s.settle(id);
 assert.equal(responses.filter(v=>v.status==='fulfilled').length,1);
 assert.deepEqual(calls.map(v=>v.text),['甲','乙','旧补充']);
});
test('状态卡使用字段版本合并，拒绝覆盖另一端对同字段的修改',()=>{
 const {store,id}=make();
 const edit=(fields,expected)=>store.updateContext(id,fields,{replace:true,expected});
 edit({goal:'第一版'},{goal:''});edit({goal:'第二版'},{goal:'第一版'});
 edit({todos:['本端事项']},{todos:[]});
 assert.throws(()=>edit({goal:'还在编辑的第一版'},{goal:'第一版'}),/同一字段/);
 assert.equal(store.getContext(id).goal,'第二版');
 assert.deepEqual(store.getContext(id).todos,['本端事项']);
});
test('同一成员重置底层会话后，不继承原上下文的直连基线',async()=>{
 const {s,id,store,send,a}=make((ctx,{b})=>ctx.phase==='plan'?plan([{member_id:b.id,instruction:'复核'}]):undefined);
 store.patch(id,{strategy:'solo'});await send('核对这条数据');
 store.member(id,{id:a.id,action:'update',reset:true},catalog);
 store.patch(id,{strategy:'auto'});await send('核对这条数据');
 assert.equal(s.runs(id)[0].accounting.baseline,undefined);
});
test('定向实时补充只在显式勾选时同步，多条补充合并核验一次',async()=>{
 for(const sync of [false,true]){
  const hold=Promise.withResolvers();
  const {s,id,calls,a}=make(async(ctx,{calls})=>{if(calls.length===1){ctx.control({steer:async()=>true});await hold.promise;}});
  await s.send(id,{text:'@Codex 检查'});await until(()=>calls.length);
  const task_id=s.runs(id)[0].tasks[0].id;
  for(const text of ['补充一','补充二'])await s.send(id,{task_id,text,sync});
  hold.resolve();await s.settle(id);
  const notices=calls.filter(v=>v.who===a.id);
  assert.equal(notices.length,Number(sync));
  if(sync)assert.match(notices[0].text,/补充一.*补充二/);
 }
});
test('双人无依赖分工自动后置主控任务并合并终审，省去独立 verify 轮次',async()=>{
 const {send,calls,a,b}=make((ctx,{a,b})=>{
  if(ctx.phase==='plan')return plan([{member_id:a.id,instruction:'完成模块 A'},{member_id:b.id,instruction:'完成模块 B'}]);
  if(ctx.phase==='work'&&ctx.member.id===b.id)return {text:'模块 B 已通过测试',usage:{totalTokens:120}};
  if(ctx.phase==='work'&&ctx.member.id===a.id)return {text:'模块 A 与汇总均已完成',usage:{totalTokens:150}};
 });
 const run=await send('双人分工完成 A 和 B');
 assert.equal(run.status,'completed');
 assert.equal(run.accounting.integratedReview,true);
 assert.deepEqual(calls.map(c=>c.phase),['plan','work','work']);
 assert.match(calls[0].text,/实作也列入 tasks.*无需另派纯汇总任务.*独立复核可单列/);
 assert.equal(calls[1].who,b.id);
 assert.equal(calls[2].who,a.id);
 assert.equal(calls[1].text,'完成模块 B');
 assert.match(calls[2].text,/模块 B 已通过测试/);
 assert.match(calls[2].text,/核验下列成员产物/);
 assert.equal(run.tasks[1].verification_id,run.tasks[2].id);
});
test('收尾实作依赖的证据只发送一份，保留编号、文件、分歧及 ACP 恢复时的用户原文',async()=>{
 const evidence='独特样本明细'.repeat(360);
 let restored;
 const {send,calls}=make((ctx,{a,b})=>{
  if(ctx.phase==='plan')return plan([{member_id:b.id,instruction:'整理样本'},{member_id:a.id,instruction:'据样本改进流程',depends_on:[1]}]);
  if(ctx.member.id===b.id){
   ctx.event({kind:'tool',title:'第 3 个样本失败',status:'failed'});
   return {text:evidence,files:['samples.txt']};
  }
  if(ctx.phase==='work')restored=ctx.recoverText();
 });
 const run=await send('按原始需求迭代');
 assert.equal(run.status,'completed');assert.equal(run.accounting.integratedReview,true);
 assert.deepEqual(calls.map(c=>c.phase),['plan','work','work']);
 for(const prompt of [calls[2].text,restored]){
  assert.equal(prompt.split(evidence).length,2);
  assert.match(prompt,/本项依赖下方回报 #1/);assert.match(prompt,/第 3 个样本失败/);assert.match(prompt,/samples\.txt/);
 }
 assert.match(restored,/按原始需求迭代/);
});
test('主控任务被其他成员依赖时不重排，保留原拓扑顺序与独立 verify',async()=>{
 const {send,calls,a,b}=make((ctx,{a,b})=>{
  if(ctx.phase==='plan')return plan([{member_id:a.id,instruction:'产出接口 A'},{member_id:b.id,instruction:'基于接口 A 实现 B',depends_on:[1]}]);
  if(ctx.phase==='work')return {text:ctx.member.id===a.id?'接口 A 就绪':'模块 B 就绪',usage:{totalTokens:100}};
 });
 const run=await send('按顺序完成 A 和 B');
 assert.equal(run.status,'completed');
 assert.equal(run.accounting.integratedReview,false);
 assert.deepEqual(calls.map(c=>c.phase),['plan','work','work','verify']);
 assert.equal(calls[1].who,a.id);
 assert.equal(calls[2].who,b.id);
 assert.match(calls[2].text,/接口 A 就绪/);
});
test('合并终审时若主控出现工具报错则自动回退独立 verify，前序失败证据完整传递',async()=>{
 const {send,calls,a,b}=make((ctx,{a,b})=>{
  if(ctx.phase==='plan')return plan([{member_id:a.id,instruction:'完成模块 A'},{member_id:b.id,instruction:'完成模块 B'}]);
  if(ctx.phase==='work'&&ctx.member.id===b.id){
   ctx.event({kind:'tool',title:'npm test B',status:'failed',exit:1});
   return {text:'B 声称完成',usage:{totalTokens:100}};
  }
  if(ctx.phase==='work'&&ctx.member.id===a.id){
   ctx.event({kind:'tool',title:'npm test A',status:'failed',exit:1});
   return {text:'A 完成',usage:{totalTokens:100}};
  }
  return {text:'已核验两项失败证据',usage:{totalTokens:80}};
 });
 const run=await send('双人分工并核验');
 assert.equal(run.status,'completed');
 assert.equal(run.accounting.integratedReview,false);
 assert.deepEqual(calls.map(c=>c.phase),['plan','work','work','verify']);
 assert.match(calls[2].text,/npm test B.*失败/);
 assert.match(calls[3].text,/npm test A.*失败/);
 assert.match(calls[3].text,/npm test B.*失败/);
});
