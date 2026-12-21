import {modes,approvals,strategies} from '../policy.mjs';
import {usageNote} from './controls.js';
import {act,h,avatar,checked,I,B,row,modelFull,bytes,ring,textInput,logo,brandName} from './kit.js';
export const settings=[['general','SlidersHorizontal','通用'],['appearance','Paintbrush','外观'],['connections','Plug','Agent 与模型'],['permissions','Shield','工作区与权限'],['usage','Activity','用量与额度'],['storage','HardDrive','存储与缓存'],['keys','Keyboard','快捷键'],['about','Info','关于']];
export const permissions=modes;
const setting=(title,hint,control)=>`<div class="setting"><div class="grow"><b>${h(title)}</b><small>${h(hint)}</small></div>${control}</div>`;
const key=(s,k)=>`<button ${act('switch',k)} role="switch" aria-checked="${!!s.config[k]}" class="switch"><i></i></button>`;
const stateLabel=c=>c.disabled?'已停用':({ready:'已连接',unknown:'待检测',detected:'已发现',missing:'未安装',error:'连接失败',login:'需登录'})[c.status]||'待配置';
function connectionItem(c,s) {
 return `<div class="connection">
  <div class="connection-head">${avatar(c,29)}
   <div class="grow clip"><strong>${h(c.name)}</strong>
    <small class="clip">${h(c.kind==='api'?c.url:c.source||'本地 Agent')}${c.hasKey?' · ••••••••':''}</small></div>
   <small class="conn-state ${!c.disabled&&c.status==='ready'?'ready':''}">${h(stateLabel(c))}</small>
   ${!c.disabled?B('refresh-model','RefreshCw','检测连接并刷新模型',c.id,s.refreshing===c.id?'spin':''):''}
   ${B(c.disabled?'restore-conn':'manage-conn',c.disabled?'Plug':'SlidersHorizontal',c.disabled?'恢复连接':'管理连接',c.id)}
  </div>
  ${!c.disabled?`<div class="conn-detail">
    ${c.models?.length?B('default-model','', '默认模型',c.id,'compact',modelFull({model:c.defaultModel,effort:c.defaultEffort},c)+'  ﹀'):''}
    <small>${c.models?.length||0} 个模型</small>
    ${c.id==='antigravity'&&c.status!=='ready'?B('login','ExternalLink','登录 CLI','','compact','登录 CLI'):''}
    ${c.desktopReady?'<small>桌面桥已连接</small>':''}</div>${c.error?'<div class="notice">'+h(c.error)+'</div>':''}`:''}
 </div>`;
}
function resetCountdown(ts) {
 if(!ts)return '';
 const diffSec=Math.max(0,Math.floor(ts-Date.now()/1000));
 const clock=new Date(ts*1000).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
 if(diffSec<60)return `即将重置（${clock}）`;
 const hrs=Math.floor(diffSec/3600),mins=Math.floor((diffSec%3600)/60),days=Math.floor(hrs/24);
 const span=days>=1?`${days} 天 ${hrs%24} 小时后重置`:hrs>=1?`${hrs} 小时 ${mins} 分后重置`:`${mins} 分钟后重置`;
 return `${span} · ${clock}`;
}
export function usage(s) {
 const items=s.usage||[];
 const grouped=new Map();
 for(const x of items){
   const key=x.provider||'codex';
   if(!grouped.has(key))grouped.set(key,[]);
   grouped.get(key).push(x);
 }
 const names={codex:'Codex',antigravity:'Antigravity',pi:'Pi'};
 return `<div class="usage"><div class="split"><b>多引擎真实剩余额度</b>${B('reload-usage','RefreshCw','刷新额度','',s.usageLoading?'spin':'')}</div>
  ${grouped.size?[...grouped].map(([prov,list])=>`<div class="usage-group"><h5>${avatar(prov,18)}<span>${h(names[prov]||prov)}</span><small style="margin-left:auto">${h(list[0]?.source||'')}</small></h5>${list.map(x=>{
    const pct=Math.max(0,Math.min(100,Math.round(100-x.used)));
    const period=x.minutes===10080?'每周窗口':x.minutes>=60?(x.minutes/60)+' 小时窗口':x.minutes?x.minutes+' 分钟窗口':x.label;
    return `<div class="usage-line ${pct<=20?'low':''}">${ring(pct,32)}<div class="grow"><b>${h(period)}</b><small>${h(resetCountdown(x.resets)||'实时配额窗口')}</small></div><strong class="${pct<=20?'warn':''}">${pct}%</strong></div>`;
  }).join('')}</div>`).join(''):s.usageLoading?'<p class="hint">正在查询各引擎实时配额窗口…</p>':'<p class="hint">尚未获取到引擎额度，点击右上角刷新查询（支持 Codex App Server 与 Antigravity CLI 1.5.22+）。</p>'}
  <p class="hint">此面板展示账号剩余配额窗口，与下方“本轮 Token 消耗”分开统计，互不混淆。</p></div>`;
}
function content(s,k) {
 const cfg=s.config;
 switch(k) {
 case 'general':return setting('新会话主 Agent','已有会话保留各自选择',B('default-lead','ChevronDown','新会话主 Agent','','outline',s.connections.find(c=>c.id===cfg.lead_provider)?.name||'选择本地成员'))+
  '<h4>新会话默认方式</h4><p class="hint">新建会话后可以直接发送任务。你也可以在输入框中临时切换本会话的协作方式。</p>'+strategies.map(([v,n,d])=>setting(n,d,B('default-strategy',(cfg.strategy||'auto')===v?'CircleCheck':'Network',n,v,(cfg.strategy||'auto')===v?'accent':''))).join('')+
  '<hr>'+setting('回车发送','Shift + Enter 换行。关闭后使用 Ctrl + Enter 发送。',key(s,'enter_send'))+setting('保存草稿','分别保留各会话上次未发送的内容',key(s,'save_drafts'))+
  setting('自动展开活动','开始协作时，在较宽的窗口打开右侧栏',key(s,'show_activity'))+
  setting('已归档会话','可恢复以前归档的协作记录',B('search','Archive','已归档会话','archive','outline','查看'));
 case 'appearance':return `<h4>主题</h4><div class="themes">${[['light','Sun','浅色'],['dark','Moon','深色'],['system','Monitor','跟随系统']].map(([id,icon,label])=>
   `<button class="theme-swatch ${id} ${cfg.theme===id?'on':''}" ${act('theme-'+id)}><div class="sample"><div></div><span></span><b></b></div><span>${I(icon)} ${label} ${checked(cfg.theme===id)}</span></button>`).join('')}</div>`+
   setting('减少动态效果','关闭浮层和侧栏的过渡动画',key(s,'reduce_motion'))+setting('侧栏宽度','导航栏 236 px，活动栏 380 px',B('restore-width','RotateCcw','恢复宽度','','outline','恢复默认'));
 case 'connections':return `<div class="split"><h4>本机 Agent</h4>${B('add-conn','Search','搜索并添加本地 Agent','acp','compact','搜索 / 添加本地 Agent')}</div>
  ${s.connections.filter(c=>c.kind!=='api').map(c=>connectionItem(c,s)).join('')}
  <div class="split"><h4>模型服务</h4>${B('add-conn','Plus','添加模型服务','api','compact','添加服务')}</div>
  ${s.connections.filter(c=>c.kind==='api').map(c=>connectionItem(c,s)).join('')||'<p class="hint">支持兼容 OpenAI 的远程或本地模型服务。模型只能读取你选择的材料，提供分析和审阅建议。</p>'}
  ${B('add-conn','Laptop','本地模型服务','local','subtle','添加本地模型服务')}`;
 case 'permissions':return setting('默认工作区',cfg.default_workspace,B('default-dir','FolderOpen','更改默认目录','','outline','更改'))+
  '<h4>新会话默认工作区模式</h4>'+permissions.map(([v,n,d])=>setting(n,d,B('default-permission',cfg.permission_mode===v?'CircleCheck':'Shield',n,v,cfg.permission_mode===v?'accent':''))).join('')+
  '<h4>新会话默认统一审批策略</h4>'+approvals.map(([v,n,d])=>setting(n,d,B('default-approval',(cfg.approval_policy||'ask')===v?'CircleCheck':'ShieldCheck',n,v,(cfg.approval_policy||'ask')===v?'accent':''))).join('')+
  '<p class="hint">可在主聊天输入框的权限菜单一键切换全部 Agent 的权限档位，也可针对单个成员单独覆写；触发审批时会直接在主页面与右下角弹出确认卡片。</p>';
 case 'usage':return usage(s)+usageNote(s.runs[0]?.accounting,true,s.runs[0]?.tasks)+'<h4>当前会话公开用量</h4>'+s.members.map(m=>{
   const totals=s.tasks().filter(t=>t.member_id===m.id&&t.usage?.totalTokens).map(t=>t.usage.totalTokens);
   return setting(m.name,'',totals.length?totals.reduce((a,b)=>a+b,0).toLocaleString()+' tokens':'<span class="hint">暂无数据</span>');
 }).join('')+'<p class="hint">仅统计引擎返回的用量。上下文占用、缓存折扣与计费口径可能不同。仅当同一项目、请求、附件、主模型及权限有历史直连记录，且双方数据完整时显示对比。上下文仍可能不同。</p>';
 case 'storage':return (s.storage||[]).map(x=>setting(({data:'设置、会话与活动',cache:'浏览器与构建缓存',logs:'运行日志',backups:'迁移备份'})[x.key],x.folder,B('open-storage','FolderOpen','打开目录',x.key,'compact',bytes(x.bytes)))).join('')||'<p>统计中…</p>';
 case 'keys':return [['新建会话','Ctrl + N'],['搜索会话','Ctrl + K'],['设置','Ctrl + ,'],['切换导航栏','Ctrl + B'],['切换活动栏','Ctrl + Shift + A'],['发送',cfg.enter_send?'Enter':'Ctrl + Enter'],['换行','Shift + Enter'],['选择成员','@'],['关闭浮层','Esc']].map(([n,k])=>setting(n,'','<kbd>'+h(k)+'</kbd>')).join('');
 case 'about':return `<div class="about">${logo(84)}<h2>${brandName}</h2><p class="muted">Agent 协作室 · Where Agents Work Together</p><p>3.0.1 · Windows x64</p><p>连接本地 Agent，分派任务，查看进度与成果。</p>${B('open-storage','Folder','打开安装目录','root','outline','安装目录')}</div>`;
 }
}
export function preferences(s,key) {
 const k=settings.find(([id])=>id===key)||settings[0];
 return `<div class="prefs"><div class="settings-nav"><h3>设置</h3>${settings.map(([id,icon,n])=>row('prefs-'+id,icon,n,'','',id===k[0]?'chosen':'')).join('')}</div><main>
  <header><h3>${k[2]}</h3>${B('close-dialog','X','关闭设置')}</header><section class="scroll">${content(s,k[0])}</section></main></div>`;
}
export function discoverResultsHtml(items=[],loading=false) {
 if(loading) return '<p class="hint" style="padding:16px 4px">正在扫描本机已安装的 Agent 与 Harness…</p>';
 if(!items.length) return '<p class="hint" style="padding:14px 4px">未匹配到已知 Agent，可展开下方「手动配置」直接选择本机可执行程序。</p>';
 const detected=items.filter(x=>x.detected);
 const catalog=items.filter(x=>!x.detected);
 const renderCard=item=>{
   const tag=item.detected
     ? (item.supported?'<span class="disc-tag ok">本机已发现</span>':'<span class="disc-tag warn">无 ACP 入口</span>')
     : '<span class="disc-tag">未安装</span>';
   const actionBtn=item.alreadyAdded
     ? `<button type="button" class="outline compact" ${act('manage-conn',item.connectionId)}>管理连接</button>`
     : item.connectionDisabled&&item.builtinId
       ? `<button type="button" class="primary compact" ${act('restore-conn',item.builtinId)}>恢复内置</button>`
       : item.detected&&item.supported&&item.kind==='acp'
         ? `<button type="button" class="primary compact" ${act('discover-connect',item.id)}>一键连接</button>`
         : item.kind==='unsupported'
           ? `<button type="button" class="outline compact" ${act('add-conn','api')}>改用 API</button>`
           : item.kind==='acp'
             ? `<button type="button" class="outline compact" ${act('discover-fill',item.id)}>填入模板</button>`
             : '';
   return `<div class="disc-card ${item.detected&&item.supported?'hit':''}">
     <div class="disc-head">
       ${avatar(item,20)}<strong>${h(item.name)}</strong>
       <span class="disc-proto">${h(item.protocol||'ACP')}</span>
       ${tag}
       <span class="grow"></span>
       ${actionBtn}
     </div>
     <p class="disc-desc">${h(item.summary||'')}</p>
     ${item.location?`<small class="disc-loc clip" title="${h(item.location)}">${I('Folder',12)} ${h(item.location)}</small>`:item.installHint?`<small class="disc-loc">${h(item.installHint)}</small>`:''}
   </div>`;
 };
 return `${detected.length?'<div class="disc-group">本机已发现</div>'+detected.map(renderCard).join(''):''}
   ${catalog.length?'<div class="disc-group">更多兼容 Agent / Harness</div>'+catalog.map(renderCard).join(''):''}`;
}
export function connForm(c,kind) {
 const api=kind==='api'||kind==='local',editing=!!c?.id;
 const choices=c?.kind==='codex'?[['auto','自动'],['codex','App Server'],['cli','CLI']]:c?.kind==='antigravity'?[['auto','优先使用 ACP'],['acp','仅使用 ACP'],['desktop','旧版桌面接口']]:[];
 const discoverSection=!api&&!editing&&kind==='acp'?`
  <div class="discover-box">
   <div class="search-box">${I('Search',16)}<input id="agent-discover-q" autocomplete="off" placeholder="输入名字自动匹配本机 Agent / Harness（如 DeepSeek、Claude、Gemini…）" aria-label="搜索本地 Agent">${B('discover-rescan','RefreshCw','重新扫描本机','','tiny','',14)}</div>
   <div class="disc-bar"><small class="muted">自动检索本机安装与常见目录，无需手填路径与启动参数</small>${B('discover-registry','Globe','包含官方 ACP 目录','','compact','加载官方目录',13)}</div>
   <div id="agent-discover-list" class="disc-list scroll">${discoverResultsHtml([],true)}</div>
  </div>`:'';
 const manualFields=!api&&!c?.builtin?`
  <label>连接名称${textInput('connection-name','本地 Agent 名称',c?.name)}</label>
  <label>ACP 程序<div class="exe-pick-row">${textInput('connection-exe','本机可执行程序的完整路径 (.exe)',c?.executable)}${B('pick-conn-exe','FolderOpen','浏览选择可执行程序','','outline compact','浏览…')}</div></label>
  <label>启动参数<textarea id="connection-args" placeholder="每行一个参数">${h(c?.args?.join('\n'))}</textarea></label>
  <label class="radio"><input type="checkbox" id="connection-electron-node" ${c?.env?.ELECTRON_RUN_AS_NODE==='1'?'checked':''}> 以 Node 模式启动 Electron 应用（<code>ELECTRON_RUN_AS_NODE=1</code>）</label>
  <p class="hint">只连接你信任的本机程序，它会以当前 Windows 用户身份运行。</p>`:'';
 return `<form id="connection-form" data-kind="${api?'api':h(kind)}" data-id="${h(c?.id)}">
 ${discoverSection}
 ${api?`<label>连接名称${textInput('connection-name','服务名称',c?.name)}</label>
 <label>服务地址<input id="connection-url" type="url" placeholder="https://example.com/v1" value="${h(c?.url||(kind==='local'?'http://127.0.0.1:11434/v1':''))}" ${editing?'readonly':''}></label>
 <label>API 密钥<input id="connection-key" type="password" autocomplete="new-password" placeholder="${c?.hasKey?'••••••••  留空保留原密钥':'本地服务可留空'}"></label><p class="hint">密钥保存在 Windows 凭据管理器。保存后点击检测按钮，获取模型列表。</p>`:
 !c?.builtin?(editing?manualFields:`<details id="manual-acp-box" class="manual-acp"><summary>高级：手动填写程序路径与参数</summary><div class="manual-acp-body">${manualFields}<div class="buttons"><button class="primary" type="submit">保存连接</button></div></div></details>`):''}
 ${choices.length?'<h4>新建底层会话时使用</h4>'+choices.map(([v,n])=>`<label class="radio"><input type="radio" name="transport" value="${v}" ${(c.transport||'auto')===v?'checked':''}> ${n}</label>`).join(''):''}
 ${c?.id==='antigravity'?B('login','ExternalLink','启动登录','','compact','登录官方 CLI'):''}
 ${c?.id==='pi'?'<p>使用本机安装的 Pi RPC。模型及登录状态由 Pi 管理。</p>':''}
 ${(api||editing||c?.builtin)?`<div class="buttons">${editing?B('remove-conn','Trash2','移除连接',c.id,'danger compact',c.builtin?'停用':'移除'):''}<button class="primary" type="submit">保存连接</button></div>`:''}</form>`;
}
