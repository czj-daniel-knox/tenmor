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
  if(!r.ok)throw new Error(data.error||'服务异常');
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
const app=await mount({api,watch,plugin:false,session:query.get('session'),settings:query.get('settings')});
window.chrome?.webview?.addEventListener('message',e=>app?.navigate(e.data));
window.chrome?.webview?.postMessage({action:'ready'});
