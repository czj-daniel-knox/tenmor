import path from 'node:path';
import {codexTurn} from './usage.mjs';
import {codexMcpDisableConfig} from './mcp-guard.mjs';
import {check} from '../shared/io.mjs';
import {deferred,safeText} from './stdio.mjs';

async function init(w) {
  await w.call('initialize',{clientInfo:{name:'agent_collab',title:'Agent 协作室',version:'2.1.0'},capabilities:{experimentalApi:true}});
  w.send({method:'initialized'});
}
export async function inspectCodex(w) {
  await init(w);
  const account=await w.call('account/read',{refreshToken:false}).catch(()=>null);
  const models=[];
  let cursor;
  do {
    const page=await w.call('model/list',{cursor,includeHidden:false});
    for(const m of page.data||[]) if(!m.hidden) models.push({id:m.model||m.id,name:m.displayName||m.model||m.id,
      levels:(m.supportedReasoningEfforts||[]).map(e=>e.reasoningEffort).filter(Boolean),
      defaultLevel:m.defaultReasoningEffort||'',default:!!m.isDefault});
    cursor=page.nextCursor;
  } while(cursor && models.length<500);
  return {models,status:account?.account||account?.requiresOpenaiAuth===false?'ready':account?'login':'unknown',source:'App Server'};
}
export async function codexUsage(w) {
  await init(w);
  const data=await w.call('account/rateLimits/read',{},12000);
  const result=[];
  for(const [id,limit] of Object.entries(data.rateLimitsByLimitId||{codex:data.rateLimits})) {
    for(const name of ['primary','secondary']) {
      const slot=limit?.[name];
      if(Number.isFinite(slot?.usedPercent)) result.push({id,label:limit.limitName||id,used:slot.usedPercent,minutes:slot.windowDurationMins,resets:slot.resetsAt});
    }
  }
  return result;
}
function progress(item,done) {
  const {type}=item;
  const status=!done?'running':item.status==='failed'||item.exitCode?'failed':'done';
  const meta={kind:type,status,ref:item.id||''};
  if(type==='commandExecution') return {...meta,title:safeText(item.command||'执行命令',800),output:safeText(item.aggregatedOutput),exit:item.exitCode,duration:item.durationMs};
  if(type==='fileChange') return {...meta,title:'修改文件',files:(item.changes||[]).map(c=>c.path),output:safeText((item.changes||[]).map(c=>c.diff||'').join('\n'),60000)};
  if(type==='mcpToolCall') return {...meta,title:[item.server,item.tool].filter(Boolean).join(' / '),output:safeText(item.error?.message)};
  if(type==='webSearch') return {...meta,title:'搜索 '+safeText(item.query,400)};
  if(type==='dynamicToolCall') return {...meta,title:safeText(item.tool,200)};
  if(type==='plan' && item.text) return {...meta,title:'执行计划',output:safeText(item.text)};
  if(type==='agentMessage' && item.phase==='commentary') return {...meta,title:safeText(item.text,600)};
}
const input=text=>[{type:'text',text,text_elements:[]}];
function isInsideDirs(targetPath,dirs=[]) {
  if(!targetPath||!dirs.length) return false;
  const resolved=path.resolve(targetPath).replace(/[\\/]+$/,'').toLowerCase();
  return dirs.some(d=>{
    const base=path.resolve(d).replace(/[\\/]+$/,'').toLowerCase();
    return resolved===base||resolved.startsWith(base+path.sep);
  });
}
export async function runCodex(w,ctx) {
  const {member:m,cwd,signal,event,permission,approval='ask',allowedDirs=[]}=ctx;
  await init(w);
  const effectivePolicy=approval==='full-auto'?'never':'on-request';
  const policy={approvalPolicy:effectivePolicy,approvalsReviewer:'user'};
  const mcpDisable=codexMcpDisableConfig();
  const setup={cwd,...policy,sandbox:permission==='read-only'?'read-only':'workspace-write',
    ...(m.model?{model:m.model}:{}),...(Object.keys(mcpDisable).length?{config:mcpDisable}:{})};
  // The orchestrator is the only dispatcher. Managed workers must not recursively call the MCP bridge.
  let start;
  try {
    start=m.session_id?await w.call('thread/resume',{...setup,threadId:m.session_id,excludeTurns:true}):
      await w.call('thread/start',{...setup,threadSource:'vscode',ephemeral:false});
  } catch(e) {
    if(m.session_id&&/not.?found|unknown thread|missing|corrupt|invalid thread|找不到|不存在/i.test(e.message||'')){
      throw Object.assign(new Error('原 Codex 底层会话已损坏或不存在，请在成员操作中「新建底层会话」后重试（未自动重跑以防重复修改文件）'),{code:'session_corrupt',recoverable:true,cause:e});
    }
    throw e;
  }
  const threadId=check(start.thread?.id,'Codex 未返回会话 ID');
  check(!m.session_id || m.session_id===threadId,'Codex 恢复的会话与成员不匹配');
  ctx.bind({session_id:threadId,driver:'codex'});
  if(!m.session_id) await w.call('thread/name/set',{threadId,name:ctx.title.slice(0,90)},4000).catch(()=>{});
  const done=deferred(),buffer=[];
  let answer='',turnId='',diff='',actualModel=start.model||'',lastError='';
  const meter=codexTurn();
  w.exit=e=>done.reject(e);
  w.request=async (method,p)=>{
    if(p.threadId!==threadId || (turnId && p.turnId && p.turnId!==turnId)) return;
    if(['item/commandExecution/requestApproval','item/fileChange/requestApproval'].includes(method)) {
      const isFileChange=method.includes('fileChange');
      const command=safeText(p.command||p.grantRoot||'允许文件更改',5000);
      if(isFileChange&&approval==='auto-edit') {
        const grantRoot=p.grantRoot||p.cwd||cwd;
        if(!p.grantRoot||isInsideDirs(grantRoot,[cwd,...allowedDirs])) {
          event({kind:'info',title:'已按「工作区自动放行」批准文件更改'});
          return {decision:'accept'};
        }
      }
      const scopeKey=isFileChange?'codex:fileChange':'codex:cmd:'+String(p.command||'').trim().split(/\s+/)[0].slice(0,48);
      const ok=await ctx.ask({type:'permission',command,title:isFileChange?'允许文件更改？':'允许执行命令？',detail:safeText(p.reason||p.cwd),scopeKey,canRemember:true});
      return {decision:ok?'accept':'decline'};
    }
    if(method==='item/permissions/requestApproval') return {permissions:{},scope:'turn'};
    if(method==='item/tool/requestUserInput') {
      const answers={};
      for(const q of p.questions||[]) {
        const value=await ctx.ask({type:'question',title:q.header,detail:q.question,options:q.options});
        answers[q.id]={answers:value?[String(value)]:[]};
      }
      return {answers};
    }
  };
  w.notify=(method,p)=>{
    if(p.threadId!==threadId) return;
    if(!turnId) {buffer.push([method,p]);return;}
    if((p.turnId||p.turn?.id) && (p.turnId||p.turn.id)!==turnId) return;
    if(method==='item/started'||method==='item/completed') {
      const item=p.item||{};
      const e=progress(item,method==='item/completed');
      if(e) event(e);
      if(method==='item/completed'&&item.type==='agentMessage'&&item.phase!=='commentary') answer=item.text||answer;
    } else if(method==='turn/diff/updated') diff=String(p.diff||'').slice(0,500000);
    else if(method==='thread/tokenUsage/updated') {meter.add(p.tokenUsage);ctx.reportUsage?.(meter.value());}
    else if(method==='model/rerouted') {actualModel=p.toModel;event({kind:'model',title:'引擎已切换到 '+actualModel});}
    else if(method==='error') {
      lastError=safeText(p.error?.message||'Codex 执行异常',1500);
      event({kind:'error',title:lastError,status:p.willRetry?'running':'failed'});
    } else if(method==='turn/completed') {
      if(p.turn.status!=='completed') return done.reject(new Error(safeText(p.turn.error?.message||lastError||'Codex 任务已中断')));
      const reply=answer||p.turn.items?.findLast(i=>i.type==='agentMessage'&&i.phase!=='commentary')?.text;
      if(!reply) return done.reject(new Error('Codex 未返回最终消息'));
      done.resolve({text:reply,diff,actualModel,usage:meter.value()});
    }
  };
  signal.throwIfAborted();
  const turn=await w.call('turn/start',{threadId,input:input(ctx.text),...policy,...(m.model?{model:m.model}:{}),...(m.effort?{effort:m.effort}:{})});
  turnId=check(turn.turn?.id,'Codex 未返回轮次 ID');
  ctx.control({
    steer:async text=>{await w.call('turn/steer',{threadId,expectedTurnId:turnId,input:input(text)});return true;},
    stop:()=>w.call('turn/interrupt',{threadId,turnId},4000)
  });
  for(const [method,p] of buffer) w.notify(method,p);
  return done.promise;
}
