import test from 'node:test';
import assert from 'node:assert/strict';
import {account} from '../studio/server/accounting.mjs';
import {codexTurn,usageOf,accumulate} from '../adapters/usage.mjs';
test('ACP 的缓存读取与推理计数保留分项，避免在引擎总量上再加一次',()=>{
 const u=usageOf({inputTokens:2147,outputTokens:2039,cachedReadTokens:17057,totalTokens:21243,thoughtTokens:1580});
 assert.equal(u.cachedInputTokens,17057);assert.equal(u.totalTokens,21243);
 assert.equal(u.thoughtTokens,1580);
 const two=accumulate(u,u);
 assert.equal(two.totalTokens,42486);assert.equal(two.cachedInputTokens,34114);assert.equal(two.thoughtTokens,3160);
});
test('Codex 合并同轮多次生成，排除上一轮累计，重复事件不计第二次',()=>{
 const u=n=>({totalTokens:n,inputTokens:n-20,outputTokens:20});
 let acc=codexTurn();
 const report=(n,t)=>acc.add({total:u(n),last:u(t)});
 report(500,150);report(720,220);report(720,220);
 assert.equal(acc.value().totalTokens,370);
 acc=codexTurn();acc.add({last:u(10)});
 assert.equal(acc.value().partial,true);
});
test('Pi 不丢失工具调用之间的多段用量，ACP 不把上下文占用计为消耗',()=>{
 const one=usageOf({input:7,output:2,cacheRead:3,cacheWrite:4},'pi');
 assert.equal(one.totalTokens,16);assert.equal(accumulate(one,one).totalTokens,32);
 assert.equal(usageOf({used:600,size:5000}),undefined);
 assert.equal(usageOf({input_tokens:300,output_tokens:20,cached_input_tokens:100}).totalTokens,320);
 assert.equal(usageOf({prompt_tokens:50,completion_tokens:2,total_tokens:52}).totalTokens,52);
});
test('相对单 Agent 增幅不超过 10% 即达标，无基线、缺数据或任务不同时不判断',()=>{
 const task=n=>({invoked:true,usage:n==null?undefined:{totalTokens:n}});
 const current={run:{status:'completed',id:'new',key:'one',tasks:[task(200),task(20)]}};
 assert.equal(account(current,[]).overTarget,undefined);
 const past=[{id:'old',accounting:{referenceKey:'one',solo:true,totalTokens:200}}];
 assert.equal(account(current,past).overTarget,false);
 assert.equal(account(current,past).targetPercent,10);
 current.run.tasks[1]=task(21);assert.equal(account(current,past).overTarget,true);
 current.run.tasks.push(task(null));assert.equal(account(current,past).complete,false);
 assert.equal(account(current,past).overTarget,undefined);
 current.run.tasks.pop();current.run.key='two';assert.equal(account(current,past).overTarget,undefined);
});
test('单 Agent 基线不可整除时只取可用的整数 token，不按显示百分比舍入',()=>{
 const past=[{id:'solo',accounting:{referenceKey:'sample',solo:true,totalTokens:17207}}];
 const result=totalTokens=>account({run:{id:'pair',status:'completed',key:'sample',tasks:[{invoked:true,usage:{totalTokens}}]}},past);
 assert.equal(result(18927).overTarget,false);
 assert.equal(result(18928).overTarget,true);
 assert.equal(result(53004).overTarget,true);
 assert.equal(result(17207).difference,0);
});
