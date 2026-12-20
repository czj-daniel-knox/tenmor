import {usageOf,accumulate} from './usage.mjs';
import {check} from '../shared/io.mjs';
import {safeText} from './stdio.mjs';
const option=(s,key)=>s.configOptions?.find(o=>o.type==='select' && (o.category===key||o.id===key));
const values=o=>(o?.options||[]).flatMap(v=>v.options||[v]).filter(v=>typeof v.value==='string');
function models(s) {
  const model=option(s,'model'), thought=option(s,'thought_level');
  if(!model) return (s.models?.availableModels||[]).map(m=>({id:m.modelId,name:m.name||m.modelId,levels:[],default:s.models.currentModelId===m.modelId}));
  return values(model).map(m=>({id:m.value,name:m.name||m.value,default:m.value===model.currentValue,
    levels:values(thought).map(v=>v.value),levelNames:Object.fromEntries(values(thought).map(v=>[v.value,v.name||v.value])),
    defaultLevel:thought?.currentValue||''}));
}
async function connect(w,{cwd,member,connection},probe=false) {
  if(w.acp) return w.acp;
  const init=await w.call('initialize',{protocolVersion:1,clientInfo:{name:'agent-collab',title:'Agent 协作室',version:'2.0'},
    clientCapabilities:{fs:{readTextFile:false,writeTextFile:false},terminal:false}});
  check(init.protocolVersion===1,'不兼容的 ACP 协议版本');
  const id=!probe && member?.session_id;
  const load=init.agentCapabilities?.loadSession;
  const resume=init.agentCapabilities?.sessionCapabilities?.resume;
  const opts={cwd,mcpServers:[]};
  let s;
  try {
    s=id && (load||resume) ? await w.call(load?'session/load':'session/resume',{sessionId:id,...opts}) : await w.call('session/new',opts,30000);
  } catch(e) {
    if(e.code===-32000 || /auth required|unauthenticated|login required|sign in|log in|not authenticated|credentials|需要登录/i.test(e.message))
      throw Object.assign(new Error(connection.kind==='antigravity'?'请先在设置中登录 Antigravity CLI':'请先在本地完成此 Agent 的登录'),{login:true});
    if(id&&(load||resume)&&/not.?found|unknown session|expired|corrupt|invalid session|不存在/i.test(e.message||''))
      throw Object.assign(new Error('原 ACP 底层会话已过期或损坏，请在成员操作中「新建底层会话」后重试（未自动重跑）'),{code:'session_corrupt',recoverable:true,cause:e});
    throw e;
  }
  s.sessionId=check(s.sessionId||(id && (load||resume)?id:''),'ACP 没有返回会话 ID');
  if(id && (load||resume)) check(id===s.sessionId,'ACP 恢复了其他会话');
  w.keep=!load&&!resume&&!probe;
  w.acp=s;
  return s;
}
export async function inspectAcp(w,ctx) {
  const s=await connect(w,ctx,true);
  return {models:models(s),source:'ACP',status:'ready'};
}
async function setOption(w,s,key,value) {
  if(!value) return;
  const o=option(s,key);
  const name=key==='model'?'模型':'推理强度';
  if(!o && key==='model' && s.models?.availableModels?.some(m=>m.modelId===value)) {
    if(s.models.currentModelId!==value) await w.call('session/set_model',{sessionId:s.sessionId,modelId:value});
    s.models.currentModelId=value;
    return;
  }
  check(o && values(o).some(v=>v.value===value),'当前 ACP 会话不支持该'+name+'，请刷新模型');
  if(o.currentValue===value) return;
  const x=await w.call('session/set_config_option',{sessionId:s.sessionId,configId:o.id,value});
  if(x.configOptions) s.configOptions=x.configOptions;
  check(option(s,key)?.currentValue===value,'无法确认 ACP '+name+'切换成功');
}
export async function runAcp(w,ctx) {
  const {member:m,signal,event,connection}=ctx;
  const s=await connect(w,ctx);
  const {sessionId}=s;
  let text='',sent=false;
  w.notify=(method,p)=>{
    if(method!=='session/update'||p.sessionId!==sessionId) return;
    const u=p.update||{};
    switch(u.sessionUpdate) {
      case 'config_option_update': s.configOptions=u.configOptions; break;
      case 'agent_message_chunk': if(sent && u.content?.type==='text') text+=u.content.text; break;
      case 'tool_call':case 'tool_call_update': {
        const output=(u.content||[]).map(c=>c.type==='content'&&c.content?.type==='text'?c.content.text:c.type==='diff'?c.newText:'').filter(Boolean).join('\n');
        event({kind:'tool',ref:u.toolCallId,title:safeText(u.title||u.kind||'工具执行',500),status:u.status||'running',
          output:safeText(output),files:(u.locations||[]).map(l=>l.path).filter(Boolean)});break;
      }
      case 'plan': if(u.entries?.length) event({kind:'plan',title:'任务清单',output:safeText(u.entries.map(e=>e.content).join('\n'))}); break;
      case 'usage_update': if(Number.isFinite(u.used)) event({kind:'usage',title:'上下文用量',used:u.used,size:u.size});break;
    }
  };
  w.request=async(method,p)=>{
    if(p.sessionId!==sessionId||method!=='session/request_permission') return;
    const opt=p.options?.find(o=>o.kind==='allow_once');
    const cmd=p.toolCall?.rawInput?.command||p.toolCall?.title;
    const ok=opt && await ctx.ask({type:'permission',title:safeText(p.toolCall?.title||'允许本次操作？',500),
      command:safeText(typeof cmd==='string'?cmd:JSON.stringify(cmd),8000),detail:safeText(p.toolCall?.locations?.map(f=>f.path).join('\n'))});
    const chosen=ok?opt:p.options?.find(o=>o.kind==='reject_once');
    return {outcome:chosen?{outcome:'selected',optionId:chosen.optionId}:{outcome:'cancelled'}};
  };
  await setOption(w,s,'model',m.model);
  await setOption(w,s,'thought_level',m.effort);
  ctx.bind({session_id:sessionId,driver:'acp'});
  signal.throwIfAborted();
  let usage,missing=false;
  const prompt=async text=>{
    const res=await w.call('session/prompt',{sessionId,prompt:[{type:'text',text}]},0);
    const reported=usageOf(res.usage);
    if(!reported)missing=true;
    usage=accumulate(usage,reported);
    if(usage&&missing)usage.partial=true;
    ctx.reportUsage?.(usage);return res;
  };
  let message=ctx.text;
  if(m.session_id && m.session_id!==sessionId) {
    ctx.onRecover?.();
    if(ctx.restorePrompt)message=ctx.restorePrompt();
    event({kind:'context',title:'此连接不能恢复旧会话，已转入新会话并附上此前公开回复'});
    if(ctx.history) message='先前会话记录（仅供参考）\n'+ctx.history+'\n\n'+message;
  }
  sent=true;
  const pending=prompt(message);
  ctx.control({stop:async()=>w.send({method:'session/cancel',params:{sessionId}}),
    ...(connection.kind==='antigravity'?{steer:async text=>{ const r=await prompt(text);check(!r.stopReason||r.stopReason==='end_turn','Agent 未接收插话');return true; }}:{})});
  const result=await pending;
  check(result.stopReason==='end_turn','ACP 未完成任务 · '+String(result.stopReason||'未知状态'));
  check(text.trim(),'ACP 没有返回公开回复');
  return {text,usage,actualModel:option(s,'model')?.currentValue||s.models?.currentModelId||'',actualEffort:option(s,'thought_level')?.currentValue||''};
}
