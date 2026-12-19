import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {Vault} from '../adapters/api.mjs';
test('Windows 凭据由当前用户隔离存取，仅删除这次随机生成的测试凭据',async()=>{
 const v=new Vault(),id='api-test-'+crypto.randomUUID(),secret='fixture-'+crypto.randomUUID();
 assert.throws(()=>v.get('not-ours'));
 assert.equal(await v.get(id),'');
 try {
   await v.save(id,secret);
   assert.ok(await v.get(id)===secret);
 }finally{await v.remove(id);}
 assert.equal(await v.get(id),'');
});
