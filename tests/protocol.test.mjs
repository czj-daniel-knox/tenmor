import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
import * as legacy from '../studio/server/adapters/engines.mjs';
let protocol={};
try {protocol=await import('../adapters/local.mjs');} catch(e){if(e.code!=='ERR_MODULE_NOT_FOUND') throw e;}
function setup(kind,mode='ok') {
  const cwd=fs.mkdtempSync(path.resolve(import.meta.dirname,'../temp/adapter-')), file=path.join(cwd,'wire.log');
  const events=[],sessions=[], controller=new AbortController();
  const ctx={cwd,sessionDir:cwd,signal:controller.signal,command:{file:process.execPath,args:[path.join(import.meta.dirname,'fixture-agent.mjs'),kind,file,mode]},connection:{kind},
    member:{id:'p1',name:'成员',model:kind==='pi'?'test/b':'b',effort:'high'},text:'你好',permission:'workspace-write',title:'检查',
    event:e=>events.push(e),bind:b=>sessions.push(b),ask:async request=>request.command==='npm test',control:c=>Object.assign(ctx,c)};
  const wire=()=>fs.existsSync(file)?fs.readFileSync(file,'utf8').trim().split('\n').map(l=>JSON.parse(l)):[];
  return {ctx,wire,events,sessions,controller};
}
test('旧版 Antigravity 透传精确模型标识，禁止把不同模型折叠成 pro',()=>{
  assert.equal(legacy.mapAntigravityModel('gemini-4-neon').apiModel,'gemini-4-neon');
  assert.equal(legacy.mapAntigravityModel('claude-pro').apiModel,'claude-pro');
});
for(const [kind,expected] of [['codex','已处理'],['antigravity','ACP 好'],['pi','Pi 好']]) {
  test(kind+' 读取真实配置，不返回账户隐私',async()=>{
    const {ctx}=setup(kind);
    const data=await protocol.inspectLocal(ctx);
    assert.deepEqual(data.models.map(m=>m.id),kind==='pi'?['test/b']:kind==='codex'?['b']:['a','b']);
    assert.ok(data.models.at(-1).levels.includes('high'));
    assert.ok(!JSON.stringify(data).includes('PRIVATE'));
  });
  test(kind+' 在对应底层会话设定模型、插话并等待真正结束，不泄露思维内容',{timeout:8000},async()=>{
    const {ctx,wire,sessions,events}=setup(kind,'hold');
    if(kind!=='pi') ctx.member.session_id='old-session';
    const done=protocol.runLocal(ctx);
    for(let i=0;i<100&&!ctx.steer;i++) await Promise.race([done,wait(20)]);
    assert.ok(ctx.steer);
    assert.ok(await ctx.steer('补充条件'));
    const result=await done;
    assert.equal(result.text,expected);
    assert.equal(sessions.at(-1).session_id,kind==='pi'?path.join(ctx.cwd,'wire.log.jsonl'):'old-session');
    assert.ok(!JSON.stringify({events,result}).includes('PRIVATE'));
    if(kind==='codex') {
      const turn=wire().find(e=>e.method==='turn/start').params;
      assert.equal(turn.model,'b');
      assert.equal(turn.effort,'high');
      const steer=wire().find(e=>e.method==='turn/steer').params;
      assert.equal(steer.expectedTurnId,'turn-1');
      assert.equal(steer.threadId,'old-session');
      assert.ok(JSON.stringify(events).includes('npm test'));
    } else if(kind==='antigravity') {
      assert.deepEqual(wire().filter(e=>e.method==='session/set_config_option').map(e=>e.params.value),['b','high']);
      assert.deepEqual(wire().filter(e=>e.method==='session/prompt').map(e=>e.params.sessionId),['old-session','old-session']);
    } else {
      assert.equal(wire().find(e=>e.type==='set_model').modelId,'b');
      assert.equal(wire().find(e=>e.type==='set_thinking_level').level,'high');
      assert.equal(wire().find(e=>e.type==='steer').message,'补充条件');
    }
  });
}
test('ACP 无法确认模型切换时不擅自使用另一模型',async()=>{
  const {ctx,wire}=setup('acp','reject');
  await assert.rejects(protocol.runLocal(ctx),/模型/);
  assert.equal(wire().filter(e=>e.method==='session/prompt').length,0);
});
test('Codex 授权由实际用户决定，错误状态不能误报成功',{timeout:5000},async()=>{
  assert.equal((await protocol.runLocal(setup('codex','approval').ctx)).text,'已处理');
  await assert.rejects(protocol.runLocal(setup('codex','fail').ctx),/配额/);
});
