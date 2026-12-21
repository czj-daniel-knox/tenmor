// One source for the options shown before sending and the checks before launching a process.
export const modes=[
 ['workspace-write','工作区可写','允许在当前项目目录内读写与执行，按审批策略确认操作。'],
 ['read-only','只读审查','禁止修改项目文件，仅派给能强制限制写入的成员。'],
 ['worktree','独立工作树','只让支持独立 Git 工作树的本地成员执行，改动与主工作区隔离。']
];
export const approvals=[
 ['ask','标准审批','执行命令或修改文件前在主页面即时询问，可勾选本会话记住同类操作（推荐）。'],
 ['auto-edit','工作区自动放行','自动批准当前项目目录内的常规编辑，高风险命令或越界操作仍询问。'],
 ['full-auto','完全自主','自动批准全部本地工具与命令请求，无需逐次点击确认（请谨慎开启）。']
];
export const permissionPresets=[
 {id:'read-only',mode:'read-only',approval:'ask',label:'只读审查',brief:'仅阅读与分析，禁止写入项目文件'},
 {id:'standard',mode:'workspace-write',approval:'ask',label:'标准审批',brief:'工作区可写，敏感操作主页面即时询问（默认）'},
 {id:'auto-edit',mode:'workspace-write',approval:'auto-edit',label:'工作区自动放行',brief:'项目内编辑自动允许，命令与其他操作询问'},
 {id:'full-auto',mode:'workspace-write',approval:'full-auto',label:'完全自主',brief:'跳过工具审批，本地 Agent 自动执行（谨慎）'},
 {id:'worktree',mode:'worktree',approval:'auto-edit',label:'独立工作树',brief:'在独立 Git 工作树中隔离改动，不影响主目录'}
];
export const strategies=[
 ['auto','智能协作','直接说目标。主 Agent 按成员能力分工，衔接各环节并核验交付。'],
 ['solo','仅主 Agent','交给主 Agent 独立完成。仍可在开头 @ 其他成员。'],
 ['confirm','派单前确认','先看每位成员的任务、依赖和交付要求，确认后再派发。']
];
export function validApproval(value) {
 return approvals.some(([k])=>k===value)?value:'ask';
}
export function effectiveApproval(member,thread,config) {
 const m=member?.approval_policy;
 if(m&&m!=='inherit'&&approvals.some(([k])=>k===m)) return m;
 const t=thread?.approval_policy;
 if(t&&approvals.some(([k])=>k===t)) return t;
 const c=config?.approval_policy;
 if(c&&approvals.some(([k])=>k===c)) return c;
 return 'ask';
}
export function currentPreset(mode='workspace-write',approval='ask') {
 if(mode==='read-only') return permissionPresets[0];
 if(mode==='worktree') return permissionPresets[4];
 if(approval==='full-auto') return permissionPresets[3];
 if(approval==='auto-edit') return permissionPresets[2];
 return permissionPresets[1];
}
export function capability(member,mode='workspace-write',connection={},approval='ask') {
 const {kind,driver,session_id,isolated}=member||{};
 const ap=validApproval(approval);
 const no=reason=>({allowed:false,note:reason});
 const ok=note=>({allowed:true,note});
 if(connection.disabled)return no('连接已停用');
 if(kind==='api')return ok('仅接收明确确认的外发材料，不能操作本机');
 if(!modes.some(([k])=>k===mode))return no('不支持的执行权限');
 if(mode==='worktree'){
   if(!['codex','antigravity','pi','acp'].includes(kind))return no('未提供隔离工作树支持');
   if(kind==='antigravity'&&(driver==='desktop'||(!driver&&connection.transport==='desktop')))return no('旧版桌面接口不支持独立工作树，请改用 ACP');
   if(session_id&&!isolated)return no('已有原项目上下文，请先新建底层会话再用独立工作树');
   return ok(session_id?'继续此成员的独立 Git 工作树':'由调度层创建独立 Git 工作树，改动与主目录隔离');
 }
 if(isolated&&session_id)return no('该上下文已绑定独立工作树，请切回或新建底层会话');
 if(mode==='read-only'){
   if(kind==='codex')return ok('只读沙箱，不允许写入');
   if(kind==='pi')return ok('仅开放读取、搜索与列目录，禁用扩展');
   return no('此连接不能强制只读，暂停派发');
 }
 if(kind==='codex'){
   if(ap==='full-auto')return ok('工作区沙箱，自动批准命令与编辑');
   if(ap==='auto-edit')return ok('工作区沙箱，项目内编辑自动放行，命令仍询问');
   return ok('工作区沙箱，命令与文件修改前在主页面询问');
 }
 if(kind==='pi'){
   if(ap==='full-auto')return ok('工作区工具全自动放行');
   if(ap==='auto-edit')return ok('使用 Pi 工具，工作区操作自动放行');
   return ok('使用 Pi 工具，需确认操作在主页面询问');
 }
 if(kind==='antigravity'&&(driver==='desktop'||(!driver&&connection.transport==='desktop')))return ok('旧版桌面接口由原应用控制权限（建议改用 ACP 以统一控制）');
 if(kind==='antigravity'||kind==='acp'){
   if(ap==='full-auto')return ok('已启用完全自主：自动批准该 Agent 的全部工具请求');
   if(ap==='auto-edit')return ok('项目内文件编辑自动放行，命令与越界操作即时询问');
   return ok('每次工具权限请求均在主页面即时弹窗确认');
 }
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
