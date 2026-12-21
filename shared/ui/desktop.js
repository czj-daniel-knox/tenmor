import {mount} from './studio.js';
const query=new URLSearchParams(location.hash.slice(1));
let token=query.get('token')||sessionStorage.getItem('agent-key');
if(token)sessionStorage.setItem('agent-key',token);
history.replaceState(null,'',location.pathname);
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const headers=()=>({Authorization:'Bearer '+token,'Content-Type':'application/json'});
const api=async (name,payload={})=>{
  const r=await fetch('/api/'+name,{method:'POST',headers:headers(),body:JSON.stringify(payload),redirect:'error'});
  if(r.status===401) window.chrome?.webview?.postMessage({action:'reconnect'});
  const data=await r.json();
  if(!r.ok)throw Object.assign(new Error(data.error||'服务异常'),{status:r.status,code:data.code||'',meta:data.meta||null});
  return data;
};
async function watch(cursor,update,state) {
  let backoff=800;
  for(;;) {
    try {
      const r=await fetch('/api/events?after='+encodeURIComponent(cursor),{headers:headers(),redirect:'error'});
      if(!r.ok)throw Error('连接已断开');
      state(true);backoff=800;
      const reader=r.body.pipeThrough(new TextDecoderStream()).getReader();
      let tail='';
      for(;;) {
        const {done,value}=await reader.read();if(done) break;
        tail+=value;
        const lines=tail.split('\n');tail=lines.pop();
        for(const line of lines)if(line.startsWith('data: ')){
          const e=JSON.parse(line.slice(6));cursor=e.cursor;update(e);
        }
      }
    }catch{}
    state(false);
    if(backoff>=1600)window.chrome?.webview?.postMessage({action:'reconnect'});
    await wait(backoff);backoff=Math.min(10000,backoff*2);
  }
}
const hostPickers=new Map();
let hostPickSeq=0;
function hostPick(action,{multi=false,title=''}={}) {
  if(!window.chrome?.webview?.postMessage) return null;
  return new Promise(resolve=>{
    const id='pk-'+(++hostPickSeq);
    const timer=setTimeout(()=>{if(hostPickers.delete(id))resolve(null);},180000);
    hostPickers.set(id,paths=>{clearTimeout(timer);resolve(Array.isArray(paths)?paths:[]);});
    window.chrome.webview.postMessage({action,id,multi:!!multi,title:String(title||'')});
  });
}
const app=await mount({
  api,watch,plugin:false,session:query.get('session'),settings:query.get('settings'),
  hostPickFolders:window.chrome?.webview?(opts=>hostPick('pick-folders',opts)):null,
  hostPickFiles:window.chrome?.webview?(opts=>hostPick('pick-files',opts)):null,
});
window.chrome?.webview?.addEventListener('message',e=>{
  const d=e.data;
  if(d?.action==='pick-result'&&d.id&&hostPickers.has(d.id)) {
    const done=hostPickers.get(d.id);hostPickers.delete(d.id);done(d.paths||[]);return;
  }
  app?.navigate(d);
});
window.chrome?.webview?.postMessage({action:'ready'});
