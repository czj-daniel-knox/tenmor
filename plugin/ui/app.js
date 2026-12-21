import {App} from '@modelcontextprotocol/ext-apps';
import {mount} from '../../shared/ui/studio.js';
const host=new App({name:'agent-collab',version:'2.1.0'},{});
let embedded,session='',theme='';
host.ontoolresult=r=>{
  const id=r?.structuredContent?.active_thread_id;
  if(id){session=id;embedded?.navigate({session:id});}
};
host.onhostcontextchanged=c=>{
  if(c.theme){theme=c.theme;embedded?.navigate({theme});}
};
async function api(action,payload={}) {
  const r=await host.callServerTool({name:'collab_workspace',arguments:{action,payload}});
  if(r.isError) throw new Error(r.content?.[0]?.text||'请重新加载插件');
  const output=r.structuredContent;
  if(!output)throw new Error('请在 Antigravity 中重新加载协作室插件');
  // Distinguish a wrapped array from objects with their own items (side chat, usage).
  if(output.tenmorArray===true&&Array.isArray(output.items))return output.items;
  const legacy=['skills','files','workspaces','codex.sessions','watch.list','watch.add','watch.cancel','watch.check','messages',
    'pending.list','worktree.list','review.list','projects','status','agent.discover'];
  return legacy.includes(action)&&Object.keys(output).length===1&&Array.isArray(output.items)?output.items:output;
}
async function watch(cursor,update,state) {
  const poll=async()=>{
    let ms=1500;
    try {
      const delta=await api('poll',{after:cursor});
      state(true);
      if(delta.reset) update({type:'reset',cursor:delta.cursor});
      else for(const e of delta.events) update(e);
      cursor=delta.cursor;
      if(delta.events?.length)ms=600;
    }catch(e){state(false);ms=3500;}
    setTimeout(poll,document.hidden?5000:ms);
  };poll();
}
try {
  await host.connect();
  theme=host.getHostContext()?.theme||theme;
  embedded=await mount({api,watch,plugin:true,session,theme,openLink:url=>host.openLink({url})});
}catch(e) {
  document.querySelector('#app').textContent='未能连接到插件宿主。请重新打开协作室。 '+e.message;
}
