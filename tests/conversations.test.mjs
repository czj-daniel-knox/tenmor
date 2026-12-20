import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { StudioStore } from '../studio/server/store.mjs';
const tmp = () => fs.mkdtempSync(path.resolve(import.meta.dirname,'../temp/convo-'));
const catalog = [
  { id:'codex', kind:'codex', name:'Codex', models:[{id:'cx-a',levels:['low','high']},{id:'cx-b',levels:['high']}], defaultModel:'cx-a' },
  { id:'antigravity', kind:'antigravity', name:'Antigravity', models:[] },
  { id:'remote', kind:'api', name:'API 1', models:[{id:'chat',levels:[]}] }
];
function start() {
  const store = new StudioStore(tmp());
  const thread = store.createConversation({title:'任务',workspace:store.dataDir},catalog);
  return {store,id:thread.thread_id,thread};
}
test('迁移旧版带 BOM 的会话，保留原文件、真实主控与旧上下文',()=>{
  const d=tmp();
  fs.writeFileSync(path.join(d,'threads.json'),'\uFEFF'+JSON.stringify({old:{
    thread_id:'old',lead:'antigravity',team_config:{lead_provider:'codex'},codex_session_id:'legacy',
    antigravity_conversation_id:'legacy-ag',extra:19
  }}));
  fs.mkdirSync(path.join(d,'messages'));
  const f=path.join(d,'messages/old.jsonl');
  fs.writeFileSync(f,'\uFEFF{"summary":"之前的消息"}\n');
  const s=new StudioStore(d);
  s.migrate(catalog);
  const t=s.getThread('old');
  assert.equal(t.participants.length,2);
  const lead=t.participants.find(p=>p.id===t.lead_id);
  assert.equal(lead.session_id,'legacy');
  assert.equal(lead.connection_id,'codex');
  assert.equal(t.participants.find(p=>p.connection_id==='antigravity').session_id,'legacy-ag');
  assert.equal(s.getMessages('old')[0].summary,'之前的消息');
  s.migrate(catalog);
  assert.deepEqual(s.getThread('old'),t);
  assert.equal(t.extra,19);
  assert.equal(fs.readFileSync(f,'utf8')[0],'\uFEFF');
});
test('相同引擎的实例有独立称呼、模型、上下文，拒绝伪造的模型和推理强度',()=>{
  const {store,id,thread}=start();
  const first=thread.participants.find(p=>p.connection_id==='codex');
  store.bind(id,first.id,{session_id:'A',driver:'codex'});
  const t=store.member(id,{action:'add',connection_id:'codex'},catalog);
  const second=t.participants.at(-1);
  assert.equal(second.name,'Codex 2');
  assert.equal(second.session_id,'');
  assert.notEqual(second.id,first.id);
  assert.throws(()=>store.member(id,{action:'update',id:second.id,name:'codex'},catalog),/重名|使用/);
  assert.throws(()=>store.member(id,{action:'update',id:second.id,model:'cx-b',effort:'low'},catalog));
  assert.throws(()=>store.member(id,{action:'update',id:second.id,model:'fake'},catalog));
  store.member(id,{action:'update',id:second.id,name:'小蓝',model:'cx-b',effort:'high',session_id:'A',role:'test'},catalog);
  store.bind(id,second.id,{session_id:'B',driver:'codex'});
  const end=store.getThread(id);
  assert.deepEqual(end.participants.filter(p=>p.connection_id==='codex').map(p=>[p.name,p.model,p.session_id,p.role]),[['Codex','cx-a','A',undefined],['小蓝','cx-b','B',undefined]]);
  assert.equal(end.codex_session_id,'A');
});
test('主控仅本地可选，执行中冻结快照、延后切换并保护当前主控',()=>{
  const {store,id,thread}=start();
  const api=store.member(id,{action:'add',connection_id:'remote'},catalog).participants.at(-1);
  assert.throws(()=>store.member(id,{action:'lead',id:api.id},catalog),/本地/);
  assert.throws(()=>store.member(id,{action:'remove',id:thread.lead_id},catalog));
  const next=thread.participants.find(p=>p.id!==thread.lead_id);
  store.member(id,{action:'lead',id:next.id},catalog,true);
  assert.equal(store.getThread(id).lead_id,thread.lead_id);
  assert.equal(store.getThread(id).pending_lead_id,next.id);
  store.finishRound(id);
  assert.equal(store.getThread(id).lead_id,next.id);
  assert.equal(store.getThread(id).pending_lead_id,'');
});
test('损坏的索引不能在写入时被覆盖',()=>{
  const d=tmp(), f=path.join(d,'threads.json');
  fs.writeFileSync(f,'{ "old":');
  const s=new StudioStore(d);
  assert.throws(()=>s.upsertThread({title:'试写'}));
  assert.equal(fs.readFileSync(f,'utf8'),'{ "old":');
});
test('支持无项目归属会话按房间物理隔离落入 workspace/rooms 且支持空白原地切换项目归属',()=>{
  const d=tmp(), proj=path.join(d,'my-project');
  fs.mkdirSync(proj,{recursive:true});
  const s=new StudioStore(d);
  const t=s.createConversation({title:'闲聊',unassigned:true},catalog);
  const t2=s.createConversation({title:'闲聊2',unassigned:true},catalog);
  assert.equal(t.unassigned,true);
  assert.equal(path.resolve(t.workspace),path.resolve(path.join(s.defaultWorkspace,'rooms',t.thread_id)));
  assert.notEqual(path.resolve(t.workspace),path.resolve(t2.workspace));
  assert.equal(s.getStudioConfig().app_workspace,s.defaultWorkspace);
  assert.equal(s.getStudioConfig().recent_workspaces.length,0);
  const moved=s.patch(t.thread_id,{workspace:proj,unassigned:false});
  assert.equal(moved.unassigned,false);
  assert.equal(path.resolve(moved.workspace),path.resolve(proj));
  assert.equal(s.getStudioConfig().recent_workspaces.length,1);
  const back=s.patch(t.thread_id,{unassigned:true});
  assert.equal(back.unassigned,true);
  assert.equal(path.resolve(back.workspace),path.resolve(path.join(s.defaultWorkspace,'rooms',t.thread_id)));
});
