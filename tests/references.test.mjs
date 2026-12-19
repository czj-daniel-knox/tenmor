import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {ROOT} from '../shared/io.mjs';
import {listen} from '../studio/server/service.mjs';
test('文件引用只读预览当前项目，识别中文空格与行号，路径穿越和可执行文件不自动打开；收藏双端同步',async t=>{
 const dataDir=fs.mkdtempSync(path.join(ROOT,'temp/links-'));
 const service=await listen({dataDir,background:false,port:0,execute:async()=>{throw Error('不应调用模型')}});
 t.after(()=>service.close());
 const {store,invoke}=service;
 const {thread_id:id,workspace}=await invoke('create',{});
 const file=path.join(workspace,'笔记 1.md');
 fs.writeFileSync(file,'一\n二\n三');
 const preview=ref=>invoke('reference',{id,ref},'plugin');
 for(const input of [file+':2:1',file.replaceAll('\\','/')+'#L2','笔记%201.md:2','file:///'+file.replaceAll('\\','/')+'#L2']){
   const r=await preview(input);
   assert.equal(r.line,2);assert.equal(r.text,'一\n二\n三');
 }
 for(const input of ['..\\threads.json','%2e%2e%2fthreads.json','file://other/home/x.txt','\\\\server\\data\\app.ts','D:\\Windows\\a.js','javascript:evil()','a:evil.cmd','x.exe']){
   await assert.rejects(preview(input));
 }
 const m=store.appendMessage(id,{sender:'user',summary:'内容'});
 await invoke('bookmark',{id,message:m.id,value:true},'plugin');
 assert.deepEqual((await invoke('room',{id})).thread.bookmarks,[m.id]);
 await invoke('bookmark',{id,message:m.id,value:false});
 assert.deepEqual((await invoke('room',{id},'plugin')).thread.bookmarks,[]);
 await assert.rejects(invoke('bookmark',{id,message:'absent',value:true}));
 assert.equal(store.getMessages(id).length,1);
});
