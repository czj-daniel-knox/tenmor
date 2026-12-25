import {lab} from './lab.mjs';
import {chromium,click,screen} from './browser.mjs';
import {ROOT,write} from '../shared/io.mjs';
import path from 'node:path';
import fs from 'node:fs';
import {spawn,execFileSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import net from 'node:net';
const file=path.join(ROOT,'AgentCollab.exe');
assert.ok(fs.existsSync(file),'Windows 启动入口不存在');
assert.ok(!fs.existsSync(path.join(ROOT,'data','threads.json')),'只在独立的测试副本启动');
const labApp=await lab();
const rt=path.join(ROOT,'runtime','service.json');
write(rt,{pid:process.pid,url:labApp.url,token:labApp.token,version:'3.3.0'});
const server=net.createServer().listen(0,'127.0.0.1');
await once(server,'listening');const port=server.address().port;server.close();
const launch=(...args)=>spawn(file,args,{cwd:ROOT,env:{...process.env,WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-port='+port+' --remote-debugging-address=127.0.0.1 --disable-background-networking'},stdio:'ignore'});
const windowOp=(pid,action='query')=>JSON.parse(execFileSync('pwsh.exe',['-NoProfile','-File',path.join(ROOT,'tests/window.ps1'),'-WindowProcess',String(pid),'-Action',action],{encoding:'utf8',windowsHide:true}));
const first=launch('--session='+labApp.id);
let browser;
try{
  for(let i=0;i<100;i++){
    if(first.exitCode!=null)throw Error('window closed '+first.exitCode);
    try {browser=await chromium.connectOverCDP('http://127.0.0.1:'+port,{timeout:1000});break;}catch{await delay(250);}
  }
  assert.ok(browser,'WebView2 did not start');
  const page=browser.contexts()[0].pages()[0];
  await page.waitForSelector('#composer',{timeout:18000});
  await screen(page,'native');
  const a=windowOp(first.pid);
  assert.ok(a.visible&&a.handle);
  console.log('WebView2',a);
  windowOp(first.pid,'minimize');await delay(250);
  const second=launch('--settings=connections');
  const [code]=await once(second,'exit');assert.equal(code,0);
  await page.waitForSelector('.connection-head',{timeout:6500});
  const b=windowOp(first.pid);
  assert.equal(b.handle,a.handle);assert.equal(b.minimized,false);
  console.log('Reactivated',b);
  await page.keyboard.press('Escape');
  windowOp(first.pid,'move');
  await page.fill('#composer','请检查登录流程，并修复会话提前失效的问题。');
  await page.press('#composer','Enter');
  await page.waitForFunction(()=>document.querySelector('[data-a=stop]')!==null);
  console.log('Working viewport',await page.evaluate(()=>({width:innerWidth,height:innerHeight,panel:document.querySelector('#workspace').classList.contains('has-panel')})));
  if(!await page.locator('#inspect').isVisible()) await click(page,'activity');
  await page.waitForSelector('.task-item.running',{timeout:3500});
  await delay(680);await screen(page,'native-active');
  assert.ok(labApp.scheduler.busy(labApp.id));
  windowOp(first.pid,'close');await delay(350);
  const hidden=windowOp(first.pid);
  assert.equal(hidden.visible,false);
  await labApp.scheduler.settle(labApp.id);
  assert.equal(labApp.scheduler.runs(labApp.id)[0].status,'completed');
  const third=launch();await once(third,'exit');await delay(450);
  assert.ok(windowOp(first.pid).visible);
  await page.locator('.prose').getByText(/已修复登录状态/).waitFor();
  await screen(page,'native-done');
  assert.ok(fs.existsSync(path.join(ROOT,'cache/WebView2')));
  console.log('Close to tray, task survives, restore, D volume profile verified');
} finally {
  if(first.exitCode===null){const quit=launch('--quit');await Promise.race([once(quit,'exit'),delay(4000)]);}
  await browser?.close().catch(()=>{});
  labApp.close();
}
