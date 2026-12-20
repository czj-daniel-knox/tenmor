import path from 'node:path';
import fs from 'node:fs';
import {ROOT,write} from '../../shared/io.mjs';
import {listen,version} from './service.mjs';
import {DEFAULT_DATA_DIR} from './store.mjs';

const param=k=>process.argv.slice(2).find(a=>a.startsWith('--'+k+'='))?.slice(k.length+3);
const dataDir=path.resolve(param('data_dir')||DEFAULT_DATA_DIR);
const port=Number(param('port')||(dataDir===DEFAULT_DATA_DIR?47821:0));
const runtime=dataDir===DEFAULT_DATA_DIR?path.join(ROOT,'runtime'):dataDir;
for(const folder of ['runtime','temp','logs','workspace','cache']) fs.mkdirSync(path.join(ROOT,folder),{recursive:true});
process.env.TMP=process.env.TEMP=path.join(ROOT,'temp');
process.chdir(ROOT);
try {
  const service=await listen({dataDir,port});
  write(path.join(runtime,'service.json'),{pid:process.pid,version,url:service.url,token:service.token,pluginToken:service.pluginToken,mcpToken:service.mcpToken});
  for(const c of service.registry.list()) {
    if(c.builtin&&!c.disabled && (!c.updated_at||Date.now()-Date.parse(c.updated_at)>86400000))
      service.registry.refresh(c.id).catch(()=>{});
  }
  process.on('SIGTERM',()=>{service.close();process.exit();});
  const idle=setInterval(()=>{if(service.idle>30*60*1000){service.close();process.exit();}},90000);
  idle.unref();
} catch(e) {
  if(e.code!=='EADDRINUSE') {
    fs.appendFileSync(path.join(ROOT,'logs','startup.log'),new Date().toISOString()+' · '+e.message+'\n');
    process.exitCode=1;
  }
}
