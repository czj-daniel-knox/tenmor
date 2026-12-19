// Local, no network, no model, no real conversation data.
// Pass a trusted snapshot of this installation and the path to the o200k_base encoder.
import {pathToFileURL} from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {StudioStore} from '../studio/server/store.mjs';
import {Scheduler} from '../studio/server/scheduler.mjs';
import {Materials} from '../adapters/api.mjs';
const [snapshot,tokenizer]=process.argv.slice(2);
assert.ok(snapshot&&tokenizer,'缺少旧版备份目录或本地分词器路径');
const {encode}=await import(pathToFileURL(path.resolve(tokenizer)));
const {Scheduler:Before}=await import(pathToFileURL(path.resolve(snapshot,'studio/server/scheduler.mjs')));
const text='检查登录状态失效的原因，保留原有公开接口，修复后做回归验证，说明未实测的部分。';
const scope=['分析会话过期后的重试时序','检查刷新失败的状态清理','覆盖主动退出的并发边界','核对登录回归测试结果'];
const replies=['发现刷新过程中多个请求可能使用同一份过期凭据。','在会话续期失败时已清理登录状态并返回登录页。','主动退出时取消排队请求，新增了并发退出测试。','超时、退出和多标签页用例通过，尚未核对弱网场景。'];
const catalog=['antigravity','codex','pi'].map((kind,i)=>({id:kind,kind,defaultModel:['gemini-4-neon','codex-test','pi-test'][i],name:kind,models:[],status:'ready'}));
async function sample(ctor,mode) {
 const dir=fs.mkdtempSync(path.resolve(import.meta.dirname,'../temp/token-fixture-'));
 const store=new StudioStore(dir),materials=new Materials(dir);
 const t=store.createConversation({workspace:dir},catalog),id=t.thread_id;
 store.member(id,{action:'add',connection_id:'pi'},catalog);
 const people=store.getThread(id).participants;
 const calls=[];
 const engine=new ctor({store,materials,registry:{list:()=>catalog,get:k=>catalog.find(c=>c.id===k)},execute:async ctx=>{
   calls.push({phase:ctx.phase,tokens:encode(ctx.text).length});
   ctx.bind({session_id:'instance-'+ctx.member.id,driver:ctx.member.kind==='antigravity'?'acp':ctx.member.kind});
   if(ctx.phase==='plan'&&mode==='split') {
     const dispatch=ctx.text.match(/"dispatch":"([a-f0-9]+)"/)?.[1];
     return {text:JSON.stringify({dispatch,message:'分头核对并验证',constraints:'保留原有公开接口',tasks:scope.map((task,i)=>{
       const n=i%2+1;
       return {...(dispatch?{member:n+1}:{member_id:people[n].id}),instruction:task+'，保留原有公开接口'};
     })})};
   }
   if(ctx.phase==='work')return {text:replies[scope.findIndex(k=>ctx.text.startsWith(k))]};
   if(ctor===Scheduler&&['solo','mention'].includes(mode))assert.equal(ctx.text,text);
   return {text:'验证完成'};
 }});
 if(mode==='solo')store.patch(id,{strategy:'solo'});
 const r=await engine.send(id,{text:mode==='mention'?'@'+people[1].name+' '+text:text});
 await engine.settle(id);
 assert.equal(engine.getRun(id,r.run_id).status,'completed');
 assert.equal(calls.length,mode==='split'?6:1);
 return {count:calls.length,input:calls.reduce((n,v)=>n+v.tokens,0),parts:calls.map(v=>v.tokens)};
}
const output={encoder:'o200k_base',unit:'synthetic input text only',original:encode(text).length};
for(const mode of ['solo','mention','auto','split']){
 const after=await sample(Scheduler,mode);
 const before=mode==='solo'?{input:output.original}:await sample(Before,mode);
 output[mode]={before,after,deltaPercent:Number(((after.input/before.input-1)*100).toFixed(2))};
}
assert.equal(output.solo.deltaPercent,0);
assert.equal(output.mention.after.input,output.original);
assert.ok(output.split.after.input<output.split.before.input);
console.log(JSON.stringify(output,null,2));
