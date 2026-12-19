import {createInterface} from 'node:readline';
import fs from 'node:fs';
const [kind,file,mode]=process.argv.slice(2);
const send=value=>process.stdout.write(JSON.stringify(value)+'\n');
let finish,session='sess-1',model='a',level='low';
function cfg() {
  return {configOptions:[
    {id:'m',type:'select',category:'model',currentValue:model,options:[{group:'all',name:'全部',options:[{value:'a',name:'A'},{value:'b',name:'B'}]}]},
    {id:'l',type:'select',category:'thought_level',currentValue:level,options:[{value:'low',name:'Low'},{value:'high',name:'High'}]}
  ]};
}
for await(const line of createInterface({input:process.stdin})) {
  const msg=JSON.parse(line), {method,id,params:p,type}=msg;
  fs.appendFileSync(file,line+'\n');
  const result=r=>send({jsonrpc:'2.0',id,result:r});
  const notify=(method,params)=>send({jsonrpc:'2.0',method,params});
  const pi=data=>send({type:'response',id,command:type,success:true,data});
  if(kind==='pi') {
    if(type==='get_available_models') pi({models:[{id:'b',provider:'test',name:'B',reasoning:true,thinkingLevelMap:{low:'low',high:'high'}}]});
    else if(type==='get_state') pi({sessionFile:file+'.jsonl',sessionId:session,model:{provider:'test',id:model},thinkingLevel:level});
    else if(type==='prompt') {
      pi();send({type:'agent_end',messages:[]});
      finish=()=>{send({type:'message_end',message:{role:'assistant',content:[{type:'thinking',thinking:'PRIVATE'},{type:'text',text:'Pi 好'}]}});
        send({type:'agent_settled'});};
      if(mode!=='hold') setTimeout(finish,25);
    } else {
      if(type==='set_model') model=msg.modelId;
      if(type==='set_thinking_level') level=msg.level;
      pi();
      if(type==='steer') finish();
    }
    continue;
  }
  if(method==='initialize') result({protocolVersion:1,agentCapabilities:{loadSession:true}});
  if(method==='account/read') result({account:{type:'chatgpt',email:'PRIVATE'}});
  if(method==='model/list') result({data:[{id:'b',model:'b',displayName:'B',isDefault:true,supportedReasoningEfforts:[{reasoningEffort:'high'}]},{id:'secret',hidden:true}]});
  if(method==='thread/start'||method==='thread/resume') {
    session=p.threadId||session;
    result({thread:{id:session},model:p.model||'a'});
  }
  if(method==='thread/name/set') result({});
  if(method==='turn/start') {
    result({turn:{id:'turn-1'}});
    const meta={threadId:session,turnId:'turn-1'};
    notify('item/completed',{...meta,item:{type:'reasoning',text:'PRIVATE'}});
    notify('item/completed',{...meta,item:{type:'commandExecution',command:'npm test',aggregatedOutput:'ok',exitCode:0}});
    notify('item/completed',{...meta,threadId:'another',item:{type:'agentMessage',text:'PRIVATE'}});
    finish=()=>{
      notify('item/completed',{...meta,item:{type:'agentMessage',text:'已处理',phase:'final_answer'}});
      notify('turn/completed',{...meta,turn:{id:'turn-1',status:mode==='fail'?'failed':'completed',error:mode==='fail'?{message:'配额不足'}:null}});
    };
    if(mode==='approval') send({id:555,method:'item/commandExecution/requestApproval',params:{...meta,command:'npm test'}});
    else if(mode!=='hold') setTimeout(finish,15);
  }
  if(id===555 && msg.result?.decision==='accept') finish();
  if(method==='turn/steer') {result({turnId:p.expectedTurnId});finish();}
  if(method==='turn/interrupt') { result({});notify('turn/completed',{threadId:session,turn:{id:p.turnId,status:'interrupted'}}); }
  if(method==='session/new'||method==='session/load') {
    session=p.sessionId||session;
    result({sessionId:session,...cfg()});
  }
  if(method==='session/set_config_option') {
    if(p.configId==='m'&&mode!=='reject') model=p.value;
    if(p.configId==='l') level=p.value;
    result(cfg());
  }
  if(method==='session/prompt') {
    if(finish) { result({stopReason:'end_turn'});finish();continue; }
    notify('session/update',{sessionId:session,update:{sessionUpdate:'agent_thought_chunk',content:{type:'text',text:'PRIVATE'}}});
    notify('session/update',{sessionId:session,update:{sessionUpdate:'tool_call',toolCallId:'read',title:'read app.js',kind:'read'}});
    finish=()=>{
      notify('session/update',{sessionId:session,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'ACP 好'}}});
      result({stopReason:'end_turn'});
    };
    if(mode!=='hold') setTimeout(finish,10);
  }
}
