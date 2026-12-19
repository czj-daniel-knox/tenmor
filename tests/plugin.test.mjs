import {Client} from '../plugin/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js';
import {StdioClientTransport} from '../plugin/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {listen} from '../studio/server/service.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {ROOT,write} from '../shared/io.mjs';
test('实际 MCP stdio 客户端调用共享后台，保留旧工具，成员查询、派发与侧栏增量同步',{timeout:18000},async t=>{
  const dataDir=fs.mkdtempSync(path.join(ROOT,'temp/mcp-'));
  write(path.join(dataDir,'connections.json'),['antigravity','codex','pi'].map((kind,i)=>({
    id:kind,kind,name:['Antigravity','Codex','Pi'][i],builtin:true,status:'ready',defaultModel:'mock-model',models:[{id:'mock-model',name:'Mock',levels:['low','high']}],
  })));
  const service=await listen({dataDir,port:0,background:false,execute:async()=>({text:'来自模拟成员的实际回执'})});
  t.after(()=>service.close());
  write(path.join(dataDir,'service.json'),{url:service.url,token:service.token,pid:process.pid});
  const client=new Client({name:'test-host',version:'2.0'});
  const transport=new StdioClientTransport({command:process.execPath,args:[path.join(ROOT,'plugin/server/index.mjs'),'--client=antigravity','--data_dir='+dataDir],stderr:'pipe'});
  t.after(()=>client.close());
  await client.connect(transport);
  const names=(await client.listTools()).tools.map(t=>t.name);
  for(const name of ['collab_open_chat','collab_ui_state','collab_ui_action','collab_dispatch_codex','collab_dispatch_antigravity','collab_watch_codex','collab_open_studio','collab_context','collab_negotiate','collab_review_codex','collab_post_summary','collab_list_codex_sessions','collab_members','collab_dispatch_member','collab_workspace'])
    assert.ok(names.includes(name),name);
  const call=async(name,args)=>(await client.callTool({name,arguments:args})).structuredContent;
  const {thread_id}=await call('collab_workspace',{action:'create',payload:{title:'MCP 测试'}});
  const {participants}=await call('collab_members',{thread_id});
  const r=await call('collab_dispatch_member',{thread_id,member_id:participants[1].id,task:'处理'});
  assert.equal(r.status,'running');
  await service.scheduler.settle(thread_id);
  const room=await call('collab_workspace',{action:'room',payload:{id:thread_id}});
  assert.equal(room.messages.at(-1).summary,'来自模拟成员的实际回执');
  assert.ok(!JSON.stringify(room).includes(service.token));
  const html=(await client.readResource({uri:'ui://agent-collab/chat.html'})).contents[0].text;
  assert.ok(html.includes('collab_workspace'));
  const file=path.join(dataDir,'external.jsonl');
  fs.writeFileSync(file,JSON.stringify({type:'event_msg',payload:{type:'task_complete',turn_id:'third',last_agent_message:'仅测试'}})+'\n');
  const w=service.store.upsertWatch({thread_id,rollout_path:file,codex_session_id:'other',mode:'sync_only',status:'watching'});
  const before=service.store.getWatch(w.watch_id);
  const dry=await client.callTool({name:'collab_watch_codex',arguments:{action:'check_now',watch_id:w.watch_id,dry_run:true}});
  assert.ok(!dry.isError);
  assert.deepEqual(service.store.getWatch(w.watch_id),before);
  const real=await client.callTool({name:'collab_watch_codex',arguments:{action:'check_now',watch_id:w.watch_id}});
  assert.ok(!real.isError);
  assert.equal(service.scheduler.runs(thread_id)[0].external,true);
  assert.equal(service.store.getMessages(thread_id).length,2);
  // Revisit an earlier plan without contacting an engine or using the user's sessions.
  const prior=service.store.upsertThread({title:'交接复验',workspace:dataDir,status:'active',negotiation_rounds:1,rework_rounds:2});
  const args={thread_id:prior.thread_id,workspace:dataDir,dry_run:true};
  const proposal=await client.callTool({name:'collab_negotiate',arguments:{...args,title:'新分工',task_brief:'新增验收要求'}});
  assert.ok(!proposal.isError);
  assert.match(proposal.content[0].text,/协商完成/);
  const rework=await client.callTool({name:'collab_dispatch_codex',arguments:{...args,is_rework:true,objective:'根据新增证据修订'}});
  assert.ok(!rework.isError);
  assert.doesNotMatch(rework.content[0].text,/熔断|返工上限/);
  const thread=service.store.getThread(prior.thread_id);
  assert.equal(thread.negotiation_rounds,1);assert.equal(thread.rework_rounds,2);
});
