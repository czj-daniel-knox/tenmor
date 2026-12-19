import {lab} from './lab.mjs';
import {chromium,click,screen} from './browser.mjs';
import {ROOT,write} from '../shared/io.mjs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {Client} from '../plugin/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js';
import {StdioClientTransport} from '../plugin/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js';
const test=await lab();
write(path.join(test.dataDir,'service.json'),{url:test.url,token:test.token,pid:process.pid});
const client=new Client({name:'desktop-lab',version:'2.0'});
const transport=new StdioClientTransport({command:process.execPath,args:[path.join(ROOT,'plugin/server/index.mjs'),'--client=antigravity','--data_dir='+test.dataDir],stderr:'pipe'});
const browser=await chromium.launch({...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{}),headless:true});
const page=await browser.newPage({viewport:{width:360,height:770}});
const failures=[];
page.on('pageerror',e=>failures.push(e.message));
page.setDefaultTimeout(6000);
try {
 await client.connect(transport);
 const html=(await client.readResource({uri:'ui://agent-collab/chat.html'})).contents[0].text;
 await page.exposeFunction('tool',args=>client.callTool(args));
 await page.route(test.url+'/test-embed',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><style>*{border:0;margin:0}html,body,iframe{width:100%;height:100%;display:block}</style><iframe sandbox="allow-scripts" title="pane"></iframe>'}));
 await page.goto(test.url+'/test-embed');
 await page.evaluate(source=>{
   const frame=document.querySelector('iframe');
   addEventListener('message',async({data:m,source})=>{
     if(source!==frame.contentWindow||m.id===undefined)return;
     let result={};
     if(m.method==='ui/initialize') result={protocolVersion:m.params.protocolVersion,hostInfo:{name:'test-host',version:'1.0'},hostContext:{theme:'light',displayMode:'inline'},hostCapabilities:{serverTools:{}}};
     if(m.method==='tools/call')result=await window.tool(m.params);
     source.postMessage({jsonrpc:'2.0',id:m.id,result},'*');
   });
   frame.srcdoc=source;
 },html);
 const pane=page.frameLocator('iframe');
 const composer=pane.locator('#composer');
 await composer.waitFor();
 assert.ok(html.includes('<title>榫合 | Tenmor · Agent 协作室</title>'));
 assert.match(await pane.locator('.strategy').textContent(),/智能协作/);
 await composer.fill('请检查登录问题并修复。');await composer.press('Enter');
 await pane.locator('.run-link').waitFor();
 assert.equal(test.scheduler.busy(test.id),true);
 await click(pane,'activity');
 const working=pane.locator('.task-item.running').filter({hasText:'修复登录状态失效'});
 await working.waitFor();await screen(page,'sidebar-active');
 await working.click();
 await pane.locator('#task-input').fill('请补充过期测试');
 await pane.locator('#task-input').press('Enter');
 await pane.getByText('当前轮已接收',{exact:true}).first().waitFor();
 await screen(page,'sidebar-task');
 await test.scheduler.settle(test.id);
 await pane.locator('.handoff-task').filter({hasText:'后续 #3'}).click();
 await pane.locator('.detail-wrap h3').filter({hasText:'补充登录回归测试'}).waitFor();
 await pane.locator('.handoff-task').filter({hasText:'依赖 #2'}).click();
 await pane.locator('.detail-wrap h3').filter({hasText:'修复登录状态失效'}).waitFor();
 assert.ok(await pane.locator('.detail-wrap').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
 await screen(page,'sidebar-handoff');
 await click(pane,'close-panel');
 await pane.locator('#history .prose').getByText(/已修复登录状态/).waitFor();
 for(const width of [320,360,480]){
   await page.setViewportSize({width,height:780});await page.waitForTimeout(240);
   const out=await pane.locator('body').evaluate(el=>[...el.querySelectorAll('#header button,#toolbar button')].filter(e=>{
    const r=e.getBoundingClientRect();return r.width>0&&(r.left<-1||r.right>window.innerWidth+1);
   }).map(e=>e.title));
   assert.deepEqual(out,[],'overflow '+width);
   await screen(page,'sidebar-'+width);
 }
 await click(pane,'members');await click(pane,'add-member');
 await pane.locator('[data-a=join][data-v=codex]').click();await pane.getByText('Codex 2',{exact:true}).waitFor();
 await pane.locator('[data-a=member-model]').last().click();
 await pane.locator('[data-a=model-item]').last().click();
 assert.equal(await pane.locator('.scale').count(),0);
 assert.equal(await pane.locator('.popover').getByText('引擎默认').count(),0);
 await pane.locator('.popover [data-a=level][data-v=medium]').click();
 await pane.locator('.member-model').last().filter({hasText:'Medium'}).waitFor();
 await pane.locator('[data-a=close-dialog]').last().click();
 await composer.fill('@Codex 2 直接答复');await composer.press('Enter');
 await pane.locator('.prose').getByText('已收到。',{exact:true}).waitFor();
 assert.equal(test.store.getThread(test.id).participants.at(-1).model,'gpt-6.2-sol');
 await click(pane,'add');await click(pane,'memo');await composer.fill('明天处理');await composer.press('Enter');
 await pane.getByText('仅备忘').waitFor();
 assert.equal(test.scheduler.runs(test.id).length,2);
 await composer.fill('待发草稿');await page.waitForTimeout(850);
 await page.evaluate(()=>{const f=document.querySelector('iframe');f.srcdoc=f.srcdoc;});
 await page.waitForTimeout(850);
 assert.equal(await composer.inputValue(),'待发草稿');
 assert.deepEqual(failures,[]);
 console.log('Actual MCP stdio, embedded plugin, 320/360/480 px, task-specific follow-up, duplicate members, memo and drafts passed');
} catch(e) {console.log(failures,e.message?.slice(0,480));await screen(page,'sidebar-error').catch(()=>{});throw e;}
finally{await browser.close();await client.close();test.close();}
