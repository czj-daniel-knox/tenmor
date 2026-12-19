import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeCodexJsonlEvent,buildCodexExecArgs} from '../plugin/server/runners.mjs';
let engine={};
try {engine=await import('../adapters/execute.mjs');}catch(e){if(e.code!=='ERR_MODULE_NOT_FOUND') throw e;}
test('旧 CLI 的公开进度不能暴露推理文本，恢复会话不得忽略只读模式',()=>{
 assert.equal(summarizeCodexJsonlEvent({type:'item.completed',item:{type:'reasoning',text:'private'}}),null);
 const args=buildCodexExecArgs({sessionId:'old',sandbox:'read-only'});
 assert.match(args.join(' '),/read-only/);
 assert.ok(!args.includes('--approve-for-me'));
});
test('已绑定的旧会话保留原通道，新会话优先 ACP，未就绪时仅允许已有的桌面连接',()=>{
 const choose=(kind,driver='',extra={})=>engine.choose({member:{kind,driver},connection:{kind,...extra},permission:'workspace-write'});
 assert.equal(choose('antigravity','desktop',{status:'ready'}),'desktop');
 assert.equal(choose('antigravity','',{status:'ready'}),'acp');
 assert.equal(choose('antigravity','',{status:'login',desktopReady:true}),'desktop');
 assert.equal(choose('codex','cli'),'cli');
 assert.equal(choose('codex'),'codex');
 assert.throws(()=>choose('antigravity','',{status:'login'}));
 assert.throws(()=>engine.choose({member:{kind:'api'},connection:{kind:'api'},phase:'plan'}));
});
