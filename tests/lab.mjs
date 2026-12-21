import {listen} from '../studio/server/service.mjs';
import {write,ROOT} from '../shared/io.mjs';
import {setTimeout as delay} from 'node:timers/promises';
import path from 'node:path';
import fs from 'node:fs';
const names=['agent-collab','studio','design'];
export async function lab({port=0}={}) {
 const dataDir=fs.mkdtempSync(path.join(ROOT,'temp/ui-'));
 const workspaces=['工作台','数据分析工具','设计文档'].map(n=>{
   const p=path.join(dataDir,n);
   fs.mkdirSync(p);return p;
 });
 const models=(ids)=>ids.map(([id,name,levels])=>({id,name,levels}));
 write(path.join(dataDir,'connections.json'),[
 {id:'antigravity',kind:'antigravity',name:'Antigravity',status:'ready',builtin:true,source:'ACP',defaultModel:'gemini-4-neon',defaultEffort:'high',models:models([
    ['gemini-4-neon','Gemini 4 Neon',['low','medium','high','xhigh']],['gemini-4-carbon','Gemini 4 Carbon',['low','medium','high','xhigh']],['gemini-4-hydrogen','Gemini 4 Hydrogen',['low','medium','high']],['opus','Claude Opus',['medium','high']]])},
 {id:'codex',kind:'codex',name:'Codex',status:'ready',builtin:true,source:'App Server',defaultModel:'gpt-6.3-astra',defaultEffort:'high',
  models:models([['gpt-6.3-astra','GPT-6.3 Astra',['low','medium','high','xhigh','max']],['gpt-6.2-sol','GPT-6.2 Sol',['low','medium','high','xhigh']]])},
 {id:'pi',kind:'pi',name:'Pi',status:'ready',builtin:true,models:models([['test/pi','Model Pi',['low','high']]])},
 {id:'deepseek-harness',kind:'acp',name:'DeepSeek Harness',status:'ready',defaultModel:'flash',models:models([['flash','DeepSeek-V4.1-Flash',[]]])},
 {id:'api-chat',kind:'api',name:'DeepSeek',status:'ready',url:'http://127.0.0.1:9/v1',defaultModel:'chat',models:models([['chat','DeepSeek Chat',[]]])}
 ]);
 const service=await listen({dataDir,port,background:false,execute:async ctx=>{
   const {phase,signal,member}=ctx;
   ctx.bind({session_id:'test-'+member.id,driver:member.kind});
   const extra=[];
   ctx.control({steer:async text=>{extra.push(text);return true;}});
   await delay(120,null,{signal});
   if(phase==='plan') {
     const th=service.store.listThreads().find(t=>t.participants.some(p=>p.id===member.id));
     const worker=th.participants.find(p=>p.kind==='codex');
     const api=th.participants.find(p=>p.kind==='api');
     return {text:JSON.stringify({dispatch:ctx.text.match(/"dispatch":"([a-f0-9]+)"/)?.[1],message:'我先核对现有登录流程，再请 Codex 修复会话续期并补上回归测试。最后我会检查文件变更和测试结果。',tasks:[
       {member_id:member.id,title:'梳理会话续期流程',instruction:'定位会话失效的原因，检查令牌刷新顺序。'},
       {member_id:worker.id,title:'修复登录状态失效',instruction:'修正刷新令牌过期后的重试逻辑，保留现有接口。',depends_on:[1]},
       {member_id:worker.id,title:'补充登录回归测试',instruction:'增加登录态保持、退出和过期边界用例。',depends_on:[2]},
       ...(ctx.text.includes('审阅材料')&&api?[{member_id:api.id,title:'审阅设计方案',instruction:'请审阅这份设计。',materials:['方案.md']}]:[])]})};
   }
   if(phase==='work') {
     ctx.event({kind:'tool',title:'读取会话模块',status:'done',files:['src/session.ts']});
     ctx.event({kind:'commandExecution',title:'npm test -- session',output:'PASS  session.spec.ts\n  ✓ refresh session\n  ✓ clear expired token\n\n2 passed',status:'done'});
     if(ctx.text.startsWith('修正')){
       ctx.event({kind:'fileChange',title:'正在修改 src/session.ts',status:'running',files:['src/session.ts']});
       await delay(5000,null,{signal});
     }
     if(ctx.text.includes('核验下列成员产物'))return {text:'已修复登录状态提前失效的问题。刷新请求现在会等待同一份续期结果，失败时会清理过期凭据。\n\n**验证结果**\n\n- 登录状态保持、退出和令牌过期用例均通过。\n- 保留了现有接口，调用方无需修改。\n\n具体变更可在右侧查看。',files:['登录流程验证.md'],actualModel:member.model};
     return {text:'已完成检查。'+extra.join(' · '),actualModel:member.model};
   }
   if(phase==='verify')return {text:'已修复登录状态提前失效的问题。刷新请求现在会等待同一份续期结果，失败时会清理过期凭据。\n\n**验证结果**\n\n- 登录状态保持、退出和令牌过期用例均通过。\n- 保留了现有接口，调用方无需修改。\n\n具体变更可在右侧查看。',files:['登录流程验证.md']};
   if(ctx.text.includes('长消息'))return {text:'## 检查结果\n\n| 模块 | 结果 |\n| --- | --- |\n| 登录 | 通过 |\n\n> 示例\n\n```js\nconst n = 1;\n```\n\n<img src=x onerror=alert(1)> [站点](https://example.org) [无效](javascript:alert)\n'+'段落\n\n'.repeat(240)};
   return {text:'已收到。'+extra.join(' · '),actualModel:member.model};
 }});
 const {store,registry}=service;
 store.updateStudioConfig({default_workspace:workspaces[0],theme:'light'});
 for(const [title,key,pinned] of [['测试用例清单',2],['调整报告排版',2],['核对导入数据字段',1],['图表对比功能',1],['优化设置界面',0],['工作台交互设计',0,true]]) {
   const th=store.createConversation({title,workspace:workspaces[key]},registry.list());
   if(pinned)store.patch(th.thread_id,{pinned:true});
 }
 for(const f of ['src/session.ts','登录流程验证.md','方案.md']) {
   const file=path.join(workspaces[0],f);
   fs.mkdirSync(path.dirname(file),{recursive:true});
   fs.writeFileSync(file,'本地验收文件\n');
 }
 const room=store.createConversation({title:'修复登录状态失效',workspace:workspaces[0]},registry.list());
 store.updateStudioConfig({last_thread:room.thread_id});
 return {...service,dataDir,id:room.thread_id,entry:service.url+'/#token='+service.token};
}
