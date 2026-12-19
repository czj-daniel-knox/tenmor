import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import {StudioStore} from '../studio/server/store.mjs';
let Registry;try{({Registry}=await import('../adapters/connections.mjs'));}catch(e){if(e.code!=='ERR_MODULE_NOT_FOUND') throw e;}
function setup() {
 const d=fs.mkdtempSync(path.resolve(import.meta.dirname,'../temp/reg-'));
 const store=new StudioStore(d);
 const map=new Map(),vault={save:(k,v)=>map.set(k,v),get:k=>map.get(k),remove:k=>map.delete(k)};
 const registry=new Registry(store,{vault});return {registry,map,d,store};
}
test('连接配置不落密钥，只能更换密钥或重新添加另一个目标',async()=>{
 const {registry,map,d}=setup();
 const c=await registry.save({kind:'api',name:'Z',url:'https://example.org/v1',secret:'abc123456',hidden:'do not persist'});
 assert.equal(map.get(c.id),'abc123456');
 assert.ok(!JSON.stringify(registry.list()).includes('abc123456'));
 assert.doesNotMatch(fs.readFileSync(path.join(d,'connections.json'),'utf8'),/abc123456|do not persist/);
 await assert.rejects(registry.save({id:c.id,url:'https://other.example/v1'}));
 await registry.save({id:c.id,secret:'xyz'});
 assert.equal(map.get(c.id),'xyz');
 await registry.remove(c.id);
 assert.ok(!map.has(c.id));
 assert.ok(!registry.list().find(v=>v.id===c.id));
});
test('禁止注册 shell 作为 ACP 命令、拒绝实际不存在的引擎和未发布的默认模型',async()=>{
 const {registry}=setup();
 await assert.rejects(registry.save({kind:'acp',name:'shell',executable:'C:\\Windows\\System32\\cmd.exe',args:['/c','test']}));
 await assert.rejects(registry.save({kind:'acp',name:'x',executable:'missing.exe'}));
 await assert.rejects(registry.save({id:'codex',defaultModel:'random-model'}));
 assert.equal(registry.list().filter(c=>['antigravity','codex','pi'].includes(c.id)).length,3);
});
test('连接移除保留历史，停用内置引擎可以恢复',async()=>{
 const {registry,store}=setup();
 const t=store.createConversation({},registry.list());
 await registry.remove('pi');
 assert.ok(registry.list().find(c=>c.id==='pi').disabled);
 await registry.save({id:'pi',disabled:false});
 assert.ok(!registry.list().find(c=>c.id==='pi').disabled);
 await assert.rejects(registry.remove('antigravity'),/主 Agent/);
 assert.equal(store.getThread(t.thread_id).participants.length,2);
});
