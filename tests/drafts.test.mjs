import {test} from 'node:test';
import assert from 'node:assert/strict';
import {listen} from '../studio/server/service.mjs';
import {ROOT} from '../shared/io.mjs';
import path from 'node:path';
import fs from 'node:fs';

test('嵌入式插件没有浏览器存储权限时仍能恢复各会话草稿，模型工具无法访问',async t=>{
 const dataDir=fs.mkdtempSync(path.join(ROOT,'temp/drafts-'));
 const srv=await listen({dataDir,port:0,background:false});
 t.after(()=>srv.close());
 const run=(op,b)=>srv.invoke(op,b,'plugin');
 const a=await run('create',{}),b=await run('create',{});
 const id=a.thread_id;
 await run('draft.save',{id,text:'本地草稿',attachments:[],memo:false});
 assert.equal((await run('draft.get',{id})).text,'本地草稿');
 assert.ok(!(await run('draft.get',{id:b.thread_id})).text);
 await assert.rejects(srv.invoke('draft.get',{id},'mcp'));
 await srv.invoke('config',{save_drafts:false});
 assert.ok(!(await run('draft.get',{id})).text);
});
