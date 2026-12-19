// One source for the options shown before sending and the checks before launching a process.
// A comparison never launches another model. Use integer counts, not rounded UI percentages.
export const tokenTargetPercent=10;
export function tokenComparison(total,baseline) {
 if(!Number.isSafeInteger(total)||total<0||!Number.isSafeInteger(baseline)||baseline<=0)return;
 const limit=BigInt(baseline)*BigInt(100+tokenTargetPercent)/100n;
 return {baseline,targetPercent:tokenTargetPercent,difference:(total-baseline)/baseline*100,
   overTarget:BigInt(total)>limit};
}
export const modes=[
 ['workspace-write','按成员权限','本地成员遵循各自的工具权限与审批，模型服务只接收你选中的内容。'],
 ['read-only','只读','仅派给能限制写入的成员。其余本地成员暂停参加。'],
 ['worktree','独立工作树','只让支持独立 Git 工作树的本地成员执行。其他成员不会在原项目中动手。']
];
export const strategies=[
 ['auto','按需协作','主 Agent 能直接完成时就直接回答。只有派单后才核验汇总。'],
 ['solo','仅主 Agent','原文直达主 Agent，不附调度指令。仍可在开头 @ 特定成员。'],
 ['confirm','派单前确认','先看任务范围与参与者，再决定是否分派。']
];
export function capability(member,mode='workspace-write',connection={}) {
 const {kind,driver,session_id,isolated}=member||{};
 const no=reason=>({allowed:false,note:reason});
 const ok=note=>({allowed:true,note});
 if(connection.disabled)return no('连接已停用');
 if(kind==='api')return ok('仅接收明确选择的内容，不能操作本机');
 if(!modes.some(([k])=>k===mode))return no('不支持的执行权限');
 if(mode==='worktree'){
   if(kind!=='codex')return no('未提供隔离工作树支持');
   if(session_id&&(!isolated||driver!=='cli'))return no('已有上下文，请先新建底层会话再用独立工作树');
   return ok(session_id?'继续此成员的独立工作树':'将通过本地 CLI 新建独立 Git 工作树');
 }
 if(isolated&&session_id)return no('该上下文已绑定独立工作树，请切回或新建底层会话');
 if(mode==='read-only'){
   if(kind==='codex')return ok('只读沙箱，不允许写入');
   if(kind==='pi')return ok('仅开放读取、搜索与列目录，禁用扩展');
   return no('此连接不能强制只读，暂停派发');
 }
 if(kind==='codex')return ok('可写工作区，受沙箱与审批约束');
 if(kind==='pi')return ok('使用 Pi 已启用的工具与本机权限');
 if(kind==='antigravity'&&(driver==='desktop'||(!driver&&connection.transport==='desktop')))return ok('使用原桌面会话的权限与审批');
 if(kind==='antigravity'||kind==='acp')return ok('由此 Agent 控制工具权限，审批请求显示在活动中');
 return no('无法核实此成员的权限');
}
export function routingTarget(people,text) {
 const raw=text.trimStart();
 if(!raw.startsWith('@'))return null;
 for(const p of [...people].sort((a,b)=>b.name.length-a.name.length)){
   const tag='@'+p.name,after=raw.slice(tag.length);
   if(raw.slice(0,tag.length).toLowerCase()===tag.toLowerCase()&&/^(?:$|[\s，,:：。！？!])/u.test(after))
     return {target:p.id,text:after.replace(/^[，,:：]\s*/, '').trim()};
 }
 return null;
}
