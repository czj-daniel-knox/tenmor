import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {ROOT,check} from '../../shared/io.mjs';
import {StudioStore,DEFAULT_DATA_DIR} from './store.mjs';
import {Events} from './events.mjs';
import {Scheduler} from './scheduler.mjs';
import {Registry} from '../../adapters/connections.mjs';
import {Materials} from '../../adapters/api.mjs';
import {executor} from '../../adapters/execute.mjs';
import {disposeSessions} from '../../adapters/local.mjs';
import {CodexWatchManager} from '../../plugin/server/codex-watcher.mjs';
import {operations} from './operations.mjs';

export const version='2.1.0';
const assets={'/':'index.html','/index.html':'index.html','/app.js':'app.js','/styles.css':'styles.css','/favicon.svg':'favicon.svg','/favicon.png':'favicon.png'};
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
  const token=randomBytes(32).toString('hex'),events=new Events();
  const registry=custom||new Registry(store,{notify:()=>events.publish('connections','',{connections:registry.list().map(({args,executable,...c})=>c)})});
  const materials=new Materials(dataDir),watcher=new CodexWatchManager(store,{pollIntervalMs:5000,codexHome});
  const scheduler=new Scheduler({store,registry,materials,execute:execute||executor(store,registry),publish:events.publish});
  watcher.relay=(...args)=>scheduler.captureWatch(...args);
  const invoke=operations({store,registry,scheduler,materials,events,watcher});
  let lastContact=Date.now(),url='';
  const server=http.createServer(async(req,res)=>{
    try {
      res.setHeader('Cache-Control','no-store');
      res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
      res.setHeader('X-Content-Type-Options','nosniff');
      res.setHeader('Referrer-Policy','no-referrer');
      check(req.headers.host===new URL(url).host && (!req.headers.origin||req.headers.origin===url),'无效来源',403);
      const route=new URL(req.url,url);
      if(req.method==='GET' && route.pathname==='/api/health') return json(res,200,{app:'AgentCollab',version,ok:true,pid:process.pid});
      if(req.method==='GET' && Object.hasOwn(assets,route.pathname)) {
        const file=assets[route.pathname];
        const content=fs.readFileSync(path.join(ROOT,'studio','web',file));
        const ext=path.extname(file);
        const type=({'.svg':'image/svg+xml','.png':'image/png','.html':'text/html','.css':'text/css','.js':'text/javascript'})[ext];
        res.writeHead(200,{'Content-Type':ext==='.png'?type:type+'; charset=utf-8'});res.end(content);return;
      }
      check(req.headers.authorization==='Bearer '+token,'连接已过期，请重新连接',401);
      lastContact=Date.now();
      if(req.method==='GET' && route.pathname==='/api/events') return events.stream(res,req.headers['last-event-id']||route.searchParams.get('after'));
      check(req.method==='POST'&&route.pathname.startsWith('/api/'),'找不到接口',404);
      const action=route.pathname.slice(5);
      if(action==='ping') return json(res,200,{ok:true,version,pid:process.pid,busy:scheduler.active.size,watching:store.listWatches({onlyActive:true}).length});
      const client=['plugin','mcp'].includes(req.headers['x-application'])?req.headers['x-application']:'desktop';
      return json(res,200,await invoke(action,await body(req),client));
    } catch(e) {
      if(!res.headersSent) json(res,e.status||400,{error:e instanceof SyntaxError?'请求格式错误':e.message?.slice(0,1200)||'服务异常'});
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
  } catch(e){server.close();events.close();throw e;}
  return {server,url,token,store,events,scheduler,registry,invoke,
    get idle(){return events.clients.size===0&&!scheduler.active.size&&!store.listWatches({onlyActive:true}).length?Date.now()-lastContact:0;},
    close(){clearInterval(monitor);watcher.stop();events.close();disposeSessions();server.closeAllConnections();server.close();}};
}
