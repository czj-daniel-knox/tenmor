import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {ROOT} from '../shared/io.mjs';
import {WorktreeManager} from '../studio/server/worktree.mjs';
import {getWorkspaceDiffAsync,parsePorcelainV2Z} from '../studio/server/workspace-index.mjs';

function fixture(){
  const dir=fs.mkdtempSync(path.join(ROOT,'temp/integrity-'));
  const git=(cwd,...args)=>execFileSync('git',args,{cwd,encoding:'utf8',windowsHide:true});
  git(dir,'init','-q');
  git(dir,'config','core.autocrlf','false');
  const write=(root,name,body)=>fs.writeFileSync(path.join(root,name),body);
  write(dir,'orders.txt','old\nend\n\n');
  write(dir,'check.txt','test\n');
  git(dir,'add','.');
  git(dir,'-c','user.name=Demo','-c','user.email=demo@example.com','commit','-qm','base');
  const dataDir=fs.mkdtempSync(path.join(ROOT,'temp/registry-'));
  const mgr=new WorktreeManager(dataDir);
  const create=(memberId,m=mgr)=>m.ensure({memberId,threadId:'room',projectRoot:dir});
  return {dir,git,mgr,create,write,dataDir};
}

test('cold parallel worktrees retain every member and concurrent inspections retain both states',async()=>{
  const {mgr,create,write,dataDir}=fixture();
  const [a,b]=await Promise.all([create('codex'),create('dsh',new WorktreeManager(dataDir))]);
  assert.equal(mgr.list('room').length,2);
  write(a.worktreePath,'orders.txt','v2');
  write(b.worktreePath,'check.txt','tests');
  await Promise.all([mgr.inspect(a.id),mgr.inspect(b.id)]);
  assert.equal(mgr.get(a.id).state,'dirty');
  assert.equal(mgr.get(b.id).state,'dirty');
});
test('two concurrent requests for the same binding reuse one worktree',async()=>{
  const {mgr,create}=fixture();
  const [a,b]=await Promise.all([create('same'),create('same')]);
  assert.equal(a.id,b.id);
  assert.equal(mgr.list().length,1);
});
test('exact patch bytes including empty context lines, trailing spaces and CRLF survive preview and apply',async()=>{
  const {dir,git,mgr,create,write}=fixture();
  const {worktreePath:wt,id}=await create('codex');
  write(wt,'orders.txt','new\nend\n\n');
  write(wt,'check.txt','test\r\ntext  ');
  const diff=await getWorkspaceDiffAsync(wt,'orders.txt',{full:true});
  assert.equal(diff.diff,git(wt,'diff','HEAD','--','orders.txt'));
  const preview=await mgr.previewApply(id);
  assert.equal(preview.ok,true,preview.error);
  await mgr.applyToMain(id,preview.revision);
  for(const name of ['orders.txt','check.txt'])assert.deepEqual(fs.readFileSync(path.join(dir,name)),fs.readFileSync(path.join(wt,name)));
});
test('a changed patch cannot replace what the user reviewed',async()=>{
  const {dir,mgr,create,write}=fixture();
  const {id,worktreePath:wt}=await create('codex');
  write(wt,'check.txt','reviewed\n');
  const preview=await mgr.previewApply(id);
  write(wt,'check.txt','not reviewed\n');
  await assert.rejects(()=>mgr.applyToMain(id,preview.revision),/重新预检/);
  assert.equal(fs.readFileSync(path.join(dir,'check.txt'),'utf8'),'test\n');
});
test('patch includes new binary files, empty files and committed changes, preserves original bytes',async()=>{
  const {dir,git,mgr,create,write}=fixture();
  const {id,worktreePath:wt}=await create('codex');
  write(wt,'check.txt','committed\n');
  git(wt,'-c','user.name=Demo','-c','user.email=demo@example.com','commit','-qam','update');
  write(wt,'二进制.bin',Buffer.from([0,248,8,0,216]));
  write(wt,'empty.txt','');
  const preview=await mgr.previewApply(id);
  assert.equal(preview.ok,true,preview.error);
  assert.equal(preview.files.length,3);
  const applied=await mgr.applyToMain(id,preview.revision);
  assert.equal(applied.appliedFiles,3);
  for(const f of ['二进制.bin','empty.txt','check.txt'])assert.deepEqual(fs.readFileSync(path.join(dir,f)),fs.readFileSync(path.join(wt,f)));
});
test('status parser preserves filename whitespace',()=>{
  assert.equal(parsePorcelainV2Z('1 .M N... 100644 100644 100644 a b  space.txt\0')[0].path,' space.txt');
});
