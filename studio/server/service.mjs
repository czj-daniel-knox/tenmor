import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {ROOT,check} from '../../shared/io.mjs';
import {StudioStore,DEFAULT_DATA_DIR} from './store.mjs';
import {Events} from './events.mjs';
import {Scheduler} from './scheduler.mjs';
import {ReviewStore} from './review.mjs';
import {WorktreeManager} from './worktree.mjs';
import {ArtifactStore} from './artifacts.mjs';
import {MediaStreamHub} from './media.mjs';
import {LocalToolsStore} from './local-tools.mjs';
import {TenmorDatabase} from './db.mjs';
import {UsageLedger} from './usage-ledger.mjs';
import {PlaybookStore} from './playbooks.mjs';
import {APP_VERSION} from '../../shared/version.mjs';
import {Registry} from '../../adapters/connections.mjs';
import {Materials} from '../../adapters/api.mjs';
import {executor} from '../../adapters/execute.mjs';
import {disposeSessions} from '../../adapters/local.mjs';
import {CodexWatchManager} from '../../plugin/server/codex-watcher.mjs';
import {operations} from './operations.mjs';

export const version=APP_VERSION;
const assets={'/':'index.html','/index.html':'index.html','/app.js':'app.js','/styles.css':'styles.css','/favicon.svg':'favicon.svg','/favicon.png':'favicon.png','/fonts/geist.woff2':'fonts/geist.woff2','/fonts/geist-mono.woff2':'fonts/geist-mono.woff2'};
function json(res,status,value) {
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
  res.end(JSON.stringify(value??{}));
}
async function body(req) {
  const chunks=[];
  let bytes=0;
  for await(const c of req){bytes+=c.length;check(bytes<=13000000,'请求过大',413);chunks.push(c);}
  const value=JSON.parse(Buffer.concat(chunks).toString()||'{}');
  check(value&&typeof value==='object'&&!Array.isArray(value),'请求格式不正确');
  return value;
}
export async function listen({port=47821,dataDir=DEFAULT_DATA_DIR,execute,registry:custom,background=true,codexHome}={}) {
  const store=new StudioStore(dataDir);
  const db=new TenmorDatabase(dataDir);
  store.attachDatabase(db);
  const token=randomBytes(32).toString('hex');
  const pluginToken=randomBytes(32).toString('hex');
  const mcpToken=randomBytes(32).toString('hex');
  const events=new Events();
  const registry=custom||new Registry(store,{notify:()=>events.publish('connections','',{connections:registry.list().map(({args,executable,env,...c})=>c)})});
  const materials=new Materials(dataDir),reviews=new ReviewStore(dataDir),worktrees=new WorktreeManager(dataDir),watcher=new CodexWatchManager(store,{pollIntervalMs:5000,codexHome});
  const artifacts=new ArtifactStore(dataDir),media=new MediaStreamHub(),localTools=new LocalToolsStore(dataDir),usageLedger=new UsageLedger(dataDir,{db}),playbooks=new PlaybookStore(dataDir);
  const scheduler=new Scheduler({store,registry,materials,reviews,worktrees,artifacts,usageLedger,execute:execute||executor(store,registry),publish:events.publish});
  watcher.relay=(...args)=>scheduler.captureWatch(...args);
  const invoke=operations({store,registry,scheduler,materials,reviews,worktrees,artifacts,media,localTools,usageLedger,playbooks,events,watcher});
  let lastContact=Date.now(),url='';
  const server=http.createServer(async(req,res)=>{
    try {
      res.setHeader('Cache-Control','no-store');
      res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; connect-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; frame-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
      res.setHeader('X-Content-Type-Options','nosniff');
      res.setHeader('Referrer-Policy','no-referrer');
      check(req.headers.host===new URL(url).host && (!req.headers.origin||req.headers.origin===url),'无效来源',403);
      const route=new URL(req.url,url);
      if((req.method==='GET'||req.method==='HEAD') && route.pathname.startsWith('/api/media/')) {
        const grantToken=route.pathname.slice('/api/media/'.length);
        if(!/^[a-f0-9]{48}$/.test(grantToken)) return json(res,404,{error:'无效预览凭证'});
        lastContact=Date.now();
        return media.serve(req,res,grantToken);
      }
      if(req.method==='GET' && route.pathname==='/api/health') return json(res,200,{app:'AgentCollab',version,ok:true,pid:process.pid});
      if(req.method==='GET' && Object.hasOwn(assets,route.pathname)) {
        const file=assets[route.pathname];
        const abs=path.join(ROOT,'studio','web',file);
        if(!fs.existsSync(abs)) return json(res,404,{error:'资源不存在'});
        const content=fs.readFileSync(abs);
        const ext=path.extname(file);
        const type=({'.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.html':'text/html','.css':'text/css','.js':'text/javascript'})[ext];
        const binary=ext==='.png'||ext==='.woff2';
        res.writeHead(200,{'Content-Type':binary?type:type+'; charset=utf-8'});res.end(content);return;
      }
      const auth=String(req.headers.authorization||'');
      const role=auth==='Bearer '+token?'desktop':auth==='Bearer '+pluginToken?'plugin':auth==='Bearer '+mcpToken?'mcp':'';
      check(role,'连接已过期，请重新连接',401);
      lastContact=Date.now();
      if(req.method==='GET' && route.pathname==='/api/events') {
        check(role!=='mcp','此接口仅提供给用户界面',403);
        return events.stream(res,req.headers['last-event-id']||route.searchParams.get('after'));
      }
      check(req.method==='POST'&&route.pathname.startsWith('/api/'),'找不到接口',404);
      const action=route.pathname.slice(5);
      if(action==='ping') return json(res,200,{ok:true,version,pid:process.pid,busy:scheduler.active.size,watching:store.listWatches({onlyActive:true}).length});
      // 能力令牌强绑定权限上限：mcpToken 不可提权，pluginToken 不可提权到 desktop；主 token 仍兼容 X-Application 降权
      const headerRole=['plugin','mcp'].includes(req.headers['x-application'])?req.headers['x-application']:'desktop';
      const client=role==='mcp'?'mcp':role==='plugin'?(headerRole==='mcp'?'mcp':'plugin'):headerRole;
      return json(res,200,await invoke(action,await body(req),client));
    } catch(e) {
      if(!res.headersSent) json(res,e.status||400,{error:e instanceof SyntaxError?'请求格式错误':e.message?.slice(0,1200)||'服务异常',...(e.code?{code:e.code}:{}),...(e.meta?{meta:e.meta}:{})});
      else res.end();
    }
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen({port,host:'127.0.0.1',exclusive:true},resolve);});
  url='http://127.0.0.1:'+server.address().port;
  let monitor;
  try {
    store.migrate(registry.list());
    scheduler.recover();
    if(background) {
      watcher.start();
      // Legacy MCP processes use the same store. Only invalidate their changed records.
      let latest=[],previousWatches='';
      const tick=()=>{
        const next=store.listThreads({includeArchived:true});
        for(const t of next) {
          const old=latest.find(o=>o.thread_id===t.thread_id);
          if(!old||old.updated_at!==t.updated_at) {
            if(!t.participants?.length) store.migrate(registry.list());
            if(!scheduler.busy(t.thread_id)) events.publish('external',t.thread_id,{});
          }
        }
        latest=next;
        const watches=JSON.stringify(store.listWatches().map(({rollout_path,...w})=>w));
        if(previousWatches!==watches) events.publish('watches','',{watches:JSON.parse(watches)});
        previousWatches=watches;
      };
      tick();monitor=setInterval(()=>{try {tick();} catch{}},2400);monitor.unref();
    }
  } catch(e){server.close();events.close();db.close();throw e;}
  return {server,url,token,pluginToken,mcpToken,store,db,events,scheduler,registry,worktrees,artifacts,media,localTools,usageLedger,playbooks,invoke,
    get idle(){return events.clients.size===0&&!scheduler.active.size&&!store.listWatches({onlyActive:true}).length?Date.now()-lastContact:0;},
    close(){clearInterval(monitor);scheduler.flushPending();watcher.stop();events.close();disposeSessions();db.close();server.closeAllConnections();server.close();}};
}
