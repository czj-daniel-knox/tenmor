import {lab} from './lab.mjs';
import {chromium,click,screen} from './browser.mjs';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
const env=await lab();
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,ignoreDefaultArgs:['--hide-scrollbars'],args:['--disable-background-networking','--disable-extensions']});
const page=await browser.newPage({viewport:{width:1440,height:920}});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
page.setDefaultTimeout(4500);
await page.route('**/*',r=>r.request().url().startsWith(env.url+'/')?r.continue():r.abort());
try{
 const room=env.store.getThread(env.id);
 const folder=room.workspace;
 fs.writeFileSync(path.join(folder,'src/session.ts'),'// session\nexport const ok = true;\n');
 fs.writeFileSync(path.join(folder,'验证 记录.md'),'验收记录\n测试通过');
 const prompts=['梳理现有登录流程和刷新逻辑。','为什么偶尔会提前退出？','把修复方案按风险从低到高排一下。','把重试限定在幂等请求上。','列出需要修改的文件，保留现有接口。','先看异常恢复这一项。','请核对刷新失败时的用户提示。','看看测试覆盖还缺哪些边界。','补充登录回归测试，覆盖超时和退出。','汇总本次变更，附上验证记录和源码链接。'];
 const ids=[];
 for(const [i,summary] of prompts.entries()){
   const run_id='r-fixture-'+i;
   const m=env.store.appendMessage(env.id,{sender:'user',summary,kind:'request',run_id});
   ids.push(m.id);
   env.store.appendMessage(env.id,{sender:i%2?'codex':'antigravity',run_id,kind:'answer',summary:i===9?
    '**会话续期已修复。** 公开接口保持不变，刷新失败时会清除过期凭据并返回登录页。\n\n### 验证结果\n\n- 登录态保持、主动退出、刷新超时共 **3 项**回归测试通过。\n- 变更集中在 [会话模块](src/session.ts:2)，测试入口见 `src/session.ts`。\n\n未验证：弱网下的跨设备恢复仍需实机复测。\n\n[打开验证记录](<'+folder.replaceAll('\\','/')+'/验证 记录.md>)  ·  [测试框架文档](https://playwright.dev/docs/intro)':
    ['已梳理刷新与重试之间的调用顺序。登录状态会先从本地读取，再根据到期时间决定是否刷新。','并发请求可能同时触发刷新，较晚返回的响应覆盖新凭据。\n\n[危险](javascript:alert(1)) <script>bad()</script>','先合并重复刷新请求，再补充失败后的清理逻辑。','会保留接口语义，写操作发生网络异常时不自动重发。','主要涉及 `src/session.ts` 的续期逻辑和相应测试用例。','刷新超时后清空已失效的状态，并保留当前页面路径。','会直接提示重新登录，不再重复弹出对话框。','还需要覆盖用户主动退出时的并发刷新场景。','补充了 **3 个边界用例**，覆盖超时清理、手动退出与并发刷新。'][i]});
 }
 await page.goto(env.entry);await page.waitForSelector('#composer');
 await page.waitForSelector('.rail-tick');
 assert.equal(await page.locator('.rail-tick').count(),10);
 assert.equal(await page.locator('.prose a[href^="javascript"],.prose script,.prose [onclick]').count(),0);
 assert.ok(await page.locator('.prose a[href^="https"]').count());
 assert.ok(await page.locator('.prose strong').count()>=4);
 await page.getByRole('button',{name:'会话模块',exact:true}).click();
 await page.waitForSelector('#panel-body .viewer-code .line-selected');assert.match(await page.locator('.line-selected').innerText(),/const ok/);
 await screen(page,'source');await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'打开验证记录',exact:true}).click();
 await page.locator('#panel-body .viewer-md').filter({hasText:'测试通过'}).waitFor();await page.keyboard.press('Escape');
 const first=page.locator('.rail-tick').first();
 await page.locator('#composer').focus();await first.hover();await page.waitForSelector('#outline-card:not([hidden])');
 assert.ok((await page.locator('#outline-card').innerText()).includes('梳理现有登录'));
 await screen(page,'reading');
 await page.locator('#outline-card [data-a=bookmark]').click();
 await page.waitForFunction(()=>document.querySelector('.rail-tick').classList.contains('marked'));
 await first.click();await page.waitForFunction(()=>document.querySelector('#feed').scrollTop<7);
 const top=()=>page.locator('#feed').evaluate(e=>e.scrollTop);
 assert.ok(await top()<100);
 const initial=await top();
 env.events.publish('message',env.id,{message:{sender:'codex',id:'new-message',summary:'新的公开回复'}});
 await page.waitForTimeout(200);assert.ok(Math.abs(await top()-initial)<5);
 await page.reload();await page.waitForSelector('.rail-tick.marked');
 await page.locator('.rail-tick.marked').first().click();await page.waitForSelector('#to-bottom.show');await page.waitForFunction(()=>document.querySelector('#feed').scrollTop<7);
 await click(page,'end');await page.waitForTimeout(300);assert.ok(await top()>400);
 await click(page,'permission');await page.waitForSelector('.capability');
 await screen(page,'permissions');
 await page.locator('[data-a=set-permission-preset][data-v=read-only]').click();
 await page.locator('.perms.warn').filter({hasText:'只读审查'}).waitFor();
 await click(page,'permission');await page.locator('[data-a=set-permission-preset][data-v=standard]').click();
 await page.locator('.perms').filter({hasText:'请求批准'}).waitFor();
 await click(page,'strategy');
 await page.locator('[data-a=set-strategy][data-v=auto]').filter({hasText:'智能协作'}).waitFor();
 await screen(page,'strategy-options');
 await page.locator('[data-a=set-strategy][data-v=solo]').click();
 await page.waitForFunction(()=>document.querySelector('.strategy').textContent.includes('仅主'));
 await page.setViewportSize({width:360,height:800});await page.waitForTimeout(280);
 await click(page,'outline');await page.waitForSelector('.outline-list');await screen(page,'mobile-outline');
 await page.keyboard.press('Escape');await page.locator('#composer').focus();await page.waitForTimeout(120);await screen(page,'mobile-reading');
 assert.ok(await page.evaluate(()=>document.querySelector('#toolbar').scrollWidth<=document.querySelector('#composer-wrap').clientWidth));
 await page.setViewportSize({width:1350,height:860});await page.waitForTimeout(300);
 await env.invoke('config',{theme:'dark'});await page.waitForTimeout(300);await screen(page,'reading-dark');
 assert.deepEqual(errors,[]);
 console.log('通过 · 智能链接、行号、用户回合索引、悬停预览、书签及重载、滚动锚点、权限与协作方式、桌面和窄屏');
} catch(e){await screen(page,'reading-error');console.log(errors);throw e;}
finally{await browser.close();env.close();}
