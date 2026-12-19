import {inspectLocal,readUsage} from '../adapters/local.mjs';
import path from 'node:path';
const cwd=path.resolve(import.meta.dirname,'../workspace');
for(const kind of ['codex','pi','antigravity']) {
  const ctx={cwd,connection:{kind}};
  try {
    const r=await inspectLocal(ctx);
    console.log(kind, r.status, r.models.length, 'models', r.models.slice(0,2).map(m=>[m.id,m.levels]));
    if(kind==='codex') {
      const usage=await readUsage(ctx);
      console.log('quota windows:',usage.length);
    }
  } catch(e) {console.log(kind,e.login?'login':'error',e.code||'',e.message.slice(0,220));}
}
