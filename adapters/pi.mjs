import {usageOf,accumulate} from './usage.mjs';
import {check} from '../shared/io.mjs';
import {deferred,safeText} from './stdio.mjs';
const modelId=m=>m?.provider&&m.id?m.provider+'/'+m.id:'';
export async function inspectPi(w) {
  const result=await w.call('get_available_models');
  const state=await w.call('get_state');
  const current=(await w.call('get_available_thinking_levels').catch(()=>({}))).levels;
  return {status:result.models?.length?'ready':'login',source:'Pi RPC',models:(result.models||[]).map(m=>{
    const id=modelId(m),isDefault=modelId(state.model)===id;
    const levels=m.reasoning?Object.entries(m.thinkingLevelMap||{}).filter(([,v])=>v!=null && v!==false).map(([k])=>k):[];
    return {id,name:m.name||m.id,provider:m.provider,levels:(isDefault&&current?.length?current:levels),default:isDefault};
  })};
}
const publicText=m=>(m?.content||[]).filter(c=>c.type==='text').map(c=>c.text).join('');
export async function runPi(w,ctx) {
  const {member:m,event}=ctx;
  if(m.model) {
    const [provider,...parts]=m.model.split('/');
    await w.call('set_model',{provider,modelId:parts.join('/')});
  }
  if(m.effort) await w.call('set_thinking_level',{level:m.effort});
  const state=await w.call('get_state');
  check(!m.model||modelId(state.model)===m.model,'Pi 未确认所选模型');
  check(!m.effort||state.thinkingLevel===m.effort,'Pi 不支持该推理强度');
  if(state.sessionFile) ctx.bind({session_id:state.sessionFile,driver:'pi'});
  const done=deferred();
  let text='',error='',usage,missing=false;
  w.exit=e=>done.reject(e);
  w.notify=(type,p)=>{
    if(type==='message_end' && p.message?.role==='assistant') {
      text=publicText(p.message)||text;
      error=p.message.stopReason==='error'||p.message.stopReason==='aborted'?safeText(p.message.errorMessage||'Pi 任务中断'):'';
      const reported=usageOf(p.message.usage,'pi');
      if(!reported)missing=true;
      usage=accumulate(usage,reported);
      if(usage&&missing)usage.partial=true;
      ctx.reportUsage?.(usage);
    } else if(type==='tool_execution_start'||type==='tool_execution_end') {
      const end=type.endsWith('_end');
      event({kind:'tool',title:safeText([p.toolName,p.args?.command||p.args?.path].filter(Boolean).join(' · '),500),
        ref:p.toolCallId,status:p.isError?'failed':end?'done':'running',files:p.args?.path?[p.args.path]:[],output:safeText(publicText(p.result)),duration:p.durationMs});
    } else if(type==='extension_ui_request') {
      if(['confirm','select','input'].includes(p.method)) {
        ctx.ask({type:p.method==='confirm'?'permission':'question',title:p.title||'Pi',detail:safeText(p.message),options:p.options})
          .then(v=>w.send({type:'extension_ui_response',id:p.id,...(p.method==='confirm'?{confirmed:!!v}:v?{value:v}:{cancelled:true})})).catch(()=>{});
      } else if(p.method==='notify') event({kind:'info',title:safeText(p.message)});
    } else if(type==='agent_settled') {
      if(!text||error) done.reject(new Error(error||'Pi 没有返回最终回复'));
      else done.resolve({text,usage,actualModel:modelId(state.model),actualEffort:state.thinkingLevel});
    }
  };
  ctx.signal.throwIfAborted();
  await w.call('prompt',{message:ctx.text});
  ctx.control({steer:async message=>{await w.call('steer',{message});return true;},stop:()=>w.call('abort')});
  const reply=await done.promise;
  if(!state.sessionFile) {
    const after=await w.call('get_state');
    if(after.sessionFile) ctx.bind({session_id:after.sessionFile,driver:'pi'});
  }
  return reply;
}
