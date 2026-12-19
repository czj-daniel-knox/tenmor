import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
let remote={};
try{remote=await import('../adapters/api.mjs');}catch(e){if(e.code!=='ERR_MODULE_NOT_FOUND') throw e;}
test('材料仅来自本会话明确选择的内容快照，禁止路径、伪造类型和跨会话拼接',()=>{
  const dir=fs.mkdtempSync(path.resolve(import.meta.dirname,'../temp/snap-'));
  const box=new remote.Materials(dir);
  const a=box.put('room1',{name:'d.patch',kind:'diff',text:'+ approved\n'});
  assert.equal(box.get('room1',a.id).text,'+ approved\n');
  assert.throws(()=>box.get('room2',a.id));
  assert.throws(()=>box.get('room1','../../threads.json'));
  assert.throws(()=>box.put('room1',{name:'read',kind:'file',path:'server/config'}));
  assert.throws(()=>box.put('room1',{name:'a.png',kind:'image',data:Buffer.from('fake').toString('base64'),mime:'image/png'}));
});
test('API 请求只含指定文本、Diff 和允许的附件，无本地工具、其他成员历史及文件路径',async t=>{
  const log=[];
  const server=http.createServer(async(req,res)=>{
    const body=[];for await(const chunk of req) body.push(chunk);
    log.push([req.url,req.headers.authorization,Buffer.concat(body).toString()]);
    res.setHeader('Content-Type','application/json');
    if(req.url==='/v1/models') res.end(JSON.stringify({data:[{id:'r1',api_key:'HIDDEN'}]}));
    else res.end(JSON.stringify({model:'r1',choices:[{message:{content:'review',tool_calls:[{name:'run_shell',arguments:'DO_NOT_RUN'}]}}]}));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const c={kind:'api',id:'api-test',url:'http://127.0.0.1:'+server.address().port+'/v1'};
  const vault={get:async()=> 'sensitive-key'};
  const probe=await remote.inspectApi(c,vault);
  assert.equal(probe.models[0].id,'r1');
  assert.ok(!JSON.stringify(probe).includes('HIDDEN'));
  const reply=await remote.runApi({connection:c,vault,member:{model:'r1'},history:'DO_NOT_SEND',cwd:'C:\\PRIVATE',text:'请审阅',materials:[{name:'a.diff',kind:'diff',text:'- x\n+ y',path:'PRIVATE'}]});
  assert.equal(reply.text,'review');
  assert.equal(log.length,2);
  assert.equal(log[1][0],'/v1/chat/completions');
  assert.equal(log[1][1],'Bearer sensitive-key');
  assert.ok(!/DO_NOT|PRIVATE|tools|sensitive-key/.test(log[1][2]+JSON.stringify(reply)));
  assert.match(log[1][2],/\+ y/);
  assert.equal(JSON.parse(log[1][2]).model,'r1');
});
test('凭据与目标绑定，非回环明文地址、嵌入密钥、重定向禁止外发',async t=>{
  for(const url of ['http://other.example/v1','https://name:pass@other.example/','https://other.example/?api_key=key','file:///c:/','http://localhost.evil/v1'])
    assert.throws(()=>remote.endpoint(url),/地址|密钥|HTTPS/);
  let n=0;
  const server=http.createServer((req,res)=>{n++;res.writeHead(302,{Location:'/upload'});res.end();});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());
  await assert.rejects(remote.inspectApi({id:'api-test',url:'http://localhost:'+server.address().port},{get:()=>''}));
  assert.equal(n,1);
});
