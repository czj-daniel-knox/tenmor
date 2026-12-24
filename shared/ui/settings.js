import {modes,approvals,strategies} from '../policy.mjs';
import {usageNote} from './controls.js';
import {act,h,avatar,checked,I,B,row,modelFull,bytes,ring,donutRing,textInput,logo,brandName,empty} from './kit.js';
import {appBrandIcon} from './workbench.js';
export const settings=[['general','SlidersHorizontal','通用'],['appearance','Paintbrush','外观'],['connections','Plug','Agent 与模型'],['playbooks','BookOpen','协作剧本'],['tools','Laptop','本地工具'],['permissions','Shield','工作区与权限'],['usage','Activity','用量与额度'],['storage','HardDrive','存储与缓存'],['keys','Keyboard','快捷键'],['about','Info','关于']];
export const permissions=modes;
const setting=(title,hint,control)=>`<div class="setting"><div class="grow"><b>${h(title)}</b>${hint?`<small>${h(hint)}</small>`:''}</div>${control}</div>`;
const groupCard=inner=>`<div class="settings-group">${inner}</div>`;
const secHead=(title,extra='')=>`<div class="settings-sec-head"><h4>${h(title)}</h4>${extra}</div>`;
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
function resetCountdown(ts, compact=false) {
 if(!ts)return '';
 const diffSec=Math.max(0,Math.floor(ts-Date.now()/1000));
 const clock=new Date(ts*1000).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
 if(diffSec<60)return compact?'即将重置':`即将重置（${clock}）`;
 const hrs=Math.floor(diffSec/3600),mins=Math.floor((diffSec%3600)/60),days=Math.floor(hrs/24);
 const span=days>=1?`${days}天${hrs%24}时后重置`:hrs>=1?`${hrs}时${mins}分后重置`:`${mins}分钟后重置`;
 return compact?span:`${span} · ${clock}`;
}
function bucketLabels(x, cardName='') {
 const win=x.minutes===10080?'每周窗口':x.minutes>=60?(x.minutes/60)+' 小时窗口':x.minutes?x.minutes+' 分钟窗口':'';
 const raw=String(x.label||'').trim();
 const full=raw&&!/^(codex|antigravity)$/i.test(raw)
   ? (win&&!raw.includes('窗口')&&!raw.includes('小时')&&!raw.includes('周')?`${raw} · ${win}`:raw)
   : (win||raw||cardName||'配额窗口');
 let short=full
   .replace(/Claude and GPT models/i,'Claude / GPT')
   .replace(/Gemini Models/i,'Gemini')
   .replace(/\s*·\s*5\s*小时窗口/,' · 5h')
   .replace(/\s*·\s*每周窗口/,' · 每周')
   .replace(/5\s*小时窗口/,'5 小时窗口');
 return {full,short};
}
function fmtCosts(costs, kind = 'api') {
 const entries=Object.entries(costs||{}).filter(([,v])=>v>0);
 if(!entries.length) return kind&&kind!=='api'?'<span class="ledger-muted">订阅制</span>':'<span class="ledger-muted">未配置单价</span>';
 return h(entries.map(([c,v])=>`${c==='CNY'?'¥':c==='USD'?'$':c+' '}${v.toFixed(v<0.0001?8:v<0.01?4:2)}`).join(' + '));
}
export function usage(s) {
 const tab=s.usageTab||'quotas';
 const range=s.ledgerRange||'week';
 const providers=s.usageDetail?.providers||[];
 const items=s.usage||[];
 const ledger=s.ledger;
 const curBucket=ledger?.totals?.[range]||{calls:0,input:0,output:0,cached:0,total:0,costs:{}};

 // 若尚未拿到新版 providers 结构则兼容旧版 items 分组展示
 const cards=providers.length?providers:(()=>{
   const grouped=new Map();
   for(const x of items){const k=x.provider||'codex';if(!grouped.has(k))grouped.set(k,[]);grouped.get(k).push(x);}
   return [...grouped].map(([prov,buckets])=>({provider:prov,name:prov==='antigravity'?'Antigravity':'Codex',kind:prov,status:'ok',source:buckets[0]?.source||'',buckets}));
 })();

 const subCards=cards.filter(c=>(c.buckets?.length>0)||!!c.error);
 const balanceCards=cards.filter(c=>!(c.buckets?.length>0)&&!c.error&&(c.balance?.entries?.length>0));
 const localOnlyCards=cards.filter(c=>!(c.buckets?.length>0)&&!(c.balance?.entries?.length>0)&&!c.error);
 const renderCard=card=>{
   const buckets=card.buckets||[];
   const bal=card.balance;
   const connObj=s.connections?.find(c=>c.id===card.provider)||card;
   return `<div class="quota-card">
     <div class="quota-card-head">${avatar(connObj,20)}<strong class="clip">${h(card.name||card.provider)}</strong><small class="clip">${h(card.source||'')}</small></div>
     ${buckets.length?`<div class="quota-ring-list">${buckets.map(x=>{
       const used=Math.max(0,Math.min(100,Math.round(Number(x.used)||0)));
       const pct=Math.max(0,Math.min(100,100-used));
       const {full,short}=bucketLabels(x,card.name||card.provider);
       const pctCls=pct<=10?'danger':pct<=25?'warn':'';
       const resetShort=resetCountdown(x.resets,true)||'实时配额';
       const resetFull=resetCountdown(x.resets,false)||'实时配额';
       const tipSub=`剩余 ${pct}%（已用 ${used}%）· ${resetFull}`;
       return `<div class="quota-ring-item" data-tip="${h(full)}" data-tip-sub="${h(tipSub)}">
         <div class="quota-ring-meta">
           <span class="quota-ring-tag">${h(short)}</span>
           <span class="quota-ring-reset">${h(resetShort)}</span>
         </div>
         <div class="quota-ring-stat">
           <span class="quota-ring-pct ${pctCls}">剩余 ${pct}%</span>
           ${donutRing(pct,26)}
         </div>
       </div>`;
     }).join('')}</div>`:''}
     ${bal?.entries?.length?`<div class="quota-bar-row"><div class="quota-bar-top"><span>账户余额</span><strong>${bal.entries.map(e=>`${h(e.currency)} ${Number(e.total||0).toFixed(2)}`).join(' · ')}</strong></div></div>`:''}
     ${card.error?`<div class="quota-err">${h(card.error)}</div>`:''}
   </div>`;
 };
 const renderBalanceBar=card=>{
   const connObj=s.connections?.find(c=>c.id===card.provider)||card;
   const balText=(card.balance?.entries||[]).map(e=>`${h(e.currency)} ${Number(e.total||0).toFixed(2)}`).join(' · ');
   return `<div class="quota-card quota-balance-bar">
     ${avatar(connObj,20)}
     <div class="grow clip"><strong>${h(card.name||card.provider)}</strong><small>${h(card.source||'账户余额')}</small></div>
     <strong class="quota-balance-val">${balText}</strong>
   </div>`;
 };

 const gridCls=subCards.length===1?'quota-grid single':'quota-grid';
 const quotaBody=(subCards.length||balanceCards.length||localOnlyCards.length)
   ? `${subCards.length?`<div class="${gridCls}">${subCards.map(renderCard).join('')}</div>`:''}
      ${balanceCards.length?`<div class="quota-balance-list">${balanceCards.map(renderBalanceBar).join('')}</div>`:''}
      ${localOnlyCards.length?`<div class="quota-local-strip"><small>无远端订阅额度</small>${localOnlyCards.map(c=>{
        const connObj=s.connections?.find(x=>x.id===c.provider)||c;
        return `<span class="quota-local-pill" data-tip="${h(c.name||c.provider)}" data-tip-sub="${h(c.note||'无远端订阅额度查询，Token 消耗见「API 与 Token 消耗」')}">${avatar(connObj,15)}<span>${h(c.name||c.provider)}</span></span>`;
      }).join('')}</div>`:''}`
   : `<div class="ledger-empty">${I(s.usageLoading?'LoaderCircle':'Activity',20,s.usageLoading?'spin':'')}<span>${s.usageLoading?'正在获取实时额度…':'暂无可展示的订阅额度'}</span></div>`;

 const cacheRate=curBucket.input>0?Math.round((curBucket.cached/curBucket.input)*100):0;
 const connKindMap=new Map((ledger?.byConnection||[]).map(c=>[c.connection_id,c.kind]));
 const rangeStrip=`<div class="ledger-ranges">${[['today','今日'],['week','近 7 天'],['month','近 30 天'],['all','全部']].map(([k,n])=>`<button type="button" class="wb-chip ${range===k?'on':''}" ${act('ledger-range',k)}>${n}</button>`).join('')}</div>`;
 const ledgerBody=`<div class="ledger-kpis">
     <div class="ledger-kpi"><small>调用次数</small><strong>${curBucket.calls.toLocaleString()}</strong></div>
     <div class="ledger-kpi"><small>Token 总量</small><strong>${curBucket.total.toLocaleString()}</strong>${curBucket.total?`<span class="kpi-sub">缓存命中 ${cacheRate}%</span>`:''}</div>
     <div class="ledger-kpi"><small>API 估算费用</small><strong>${fmtCosts(curBucket.costs,'api')}</strong></div>
   </div>
   ${ledger?.byConnection?.length?`<div class="ledger-section"><h4>按服务汇总</h4><table class="ledger-table"><thead><tr><th>服务</th><th class="num">调用</th><th class="num">输入 / 缓存</th><th class="num">输出</th><th class="num">估算费用</th></tr></thead><tbody>${ledger.byConnection.map(r=>`<tr><td>${h(r.name)}</td><td class="num">${r.calls}</td><td class="num">${r.input.toLocaleString()} / ${r.cached.toLocaleString()}</td><td class="num">${r.output.toLocaleString()}</td><td class="num">${fmtCosts(r.costs,r.kind)}</td></tr>`).join('')}</tbody></table></div>`:`<div class="ledger-empty">${I('Activity',18)}<span>所选时段暂无调用记录</span></div>`}
   ${ledger?.byModel?.length?`<div class="ledger-section"><h4>按模型明细</h4><table class="ledger-table"><thead><tr><th>模型</th><th>来源</th><th class="num">总 Token</th><th class="num">估算费用</th></tr></thead><tbody>${ledger.byModel.slice(0,12).map(r=>`<tr><td>${h(r.model)}</td><td>${h(r.connection_name)}</td><td class="num">${r.total.toLocaleString()}</td><td class="num">${fmtCosts(r.costs,connKindMap.get(r.connection_id)||'api')}</td></tr>`).join('')}</tbody></table></div>`:''}`;

 const syncBadge=s.usageLoading?'<span class="usage-sync"><i class="led pulse"></i>同步中</span>':'';
 return `<div class="usage">
   <div class="usage-bar">
     <div class="usage-tabs">
       <button type="button" class="usage-tab ${tab==='quotas'?'on':''}" ${act('usage-tab','quotas')}>订阅额度总览</button>
       <button type="button" class="usage-tab ${tab==='ledger'?'on':''}" ${act('usage-tab','ledger')}>API 与 Token 消耗</button>
     </div>
     <span class="grow"></span>
     ${tab==='ledger'?rangeStrip:syncBadge}
   </div>
   ${tab==='quotas'?quotaBody:ledgerBody}
 </div>`;
}
function content(s,k) {
 const cfg=s.config;
 switch(k) {
 case 'general':{
  const leadConn=s.connections.find(c=>c.id===cfg.lead_provider);
  return groupCard(
   setting('新会话主 Agent','',`<button type="button" class="pill-select-btn" ${act('default-lead')}>${leadConn?avatar(leadConn,15):''}<span class="clip">${h(leadConn?.name||'选择成员')}</span>${I('ChevronDown',12)}</button>`)+
   setting('回车发送','Shift + Enter 换行',key(s,'enter_send'))+
   setting('保存草稿','',key(s,'save_drafts'))+
   setting('自动展开活动','宽屏协作时自动打开右侧栏',key(s,'show_activity'))+
   setting('已归档会话','',B('search','Archive','已归档会话','archive','outline','查看'))
  )+
  secHead('默认协作方式')+
  groupCard(strategies.map(([v,n,d])=>setting(n,d,B('default-strategy',(cfg.strategy||'auto')===v?'CircleCheck':'Network',n,v,(cfg.strategy||'auto')===v?'accent':''))).join(''));
 }
 case 'appearance':return secHead('主题')+`<div class="themes">${[['light','Sun','浅色'],['dark','Moon','深色'],['system','Monitor','跟随系统']].map(([id,icon,label])=>
   `<button class="theme-swatch ${id} ${cfg.theme===id?'on':''}" ${act('theme-'+id)}><div class="sample"><div></div><span></span><b></b></div><span>${I(icon)} ${label} ${checked(cfg.theme===id)}</span></button>`).join('')}</div>`+
   groupCard(setting('减少动态效果','',key(s,'reduce_motion'))+setting('侧栏宽度','恢复默认布局比例',B('restore-width','RotateCcw','恢复宽度','','outline','恢复默认')));
 case 'connections':return secHead('本地 Agent',B('add-conn','Search','搜索并添加本地 Agent','acp','compact','搜索 / 添加'))+
  s.connections.filter(c=>c.kind!=='api').map(c=>connectionItem(c,s)).join('')+
  secHead('模型 API 服务',`<div class="inline">${B('add-conn','Laptop','添加本地模型服务','local','compact','本地服务')}${B('add-conn','Plus','添加模型 API 服务','api','compact','添加服务')}</div>`)+
  (s.connections.filter(c=>c.kind==='api').map(c=>connectionItem(c,s)).join('')||'<p class="hint">暂无 API 服务，点击右上角添加</p>');
 case 'playbooks':{
   const list=s.playbooks||[];
   const catNames={research:'调研',media:'音视频',document:'文档',code:'开发',custom:'自定义'};
   const hasHiddenOrMod=list.filter(x=>x.builtin&&!x.modified).length<4;
   return secHead(`全部剧本 (${list.length})`,`<div class="inline">${hasHiddenOrMod?B('pb-restore','RotateCcw','恢复默认内置剧本','','compact','恢复默认',13):''}${B('pb-new','Plus','新建协作剧本','','primary compact','新建剧本',13)}</div>`)+
     (list.length?list.map(pb=>`<div class="pb-card">
       <div class="pb-card-head"><strong>${h(pb.name)}</strong><span class="pb-tag ${pb.builtin&&!pb.modified?'':'custom'}">${h(pb.builtin&&!pb.modified?(catNames[pb.category]||'内置'):'自定义')}</span><span class="grow"></span>
         ${B('pb-edit','Pencil','编辑剧本',pb.id,'tiny','',13)}
         ${B('pb-del','Trash2','删除剧本',pb.id,'tiny','',13)}</div>
       ${pb.description&&!pb.description.includes('→')?`<p>${h(pb.description)}</p>`:''}
       <div class="pb-steps-mini">${(pb.steps||[]).map((st,i)=>`<span>${i+1}. ${h(st.title)}</span>`).join('')}</div>
     </div>`).join(''):empty('BookOpen','暂无协作剧本','点击右上角新建，或恢复默认剧本'));
 }
 case 'tools':{
   const tc=s.localTools||{apps:[],rules:[]};
   const apps=tc.apps||[];
   const appOf=id=>apps.find(a=>a.id===id)||{id:'system',name:'系统默认关联程序'};
   return secHead('文件打开方式')+
    groupCard((tc.rules||[]).map(r=>{
      const cur=appOf(r.preferredAppId);
      return `<div class="tool-rule-row">
        <div class="grow"><b>${h(r.label)}</b><small>${h(r.extensions.slice(0,8).join(' '))}${r.extensions.length>8?' …':''}</small></div>
        <button type="button" class="pill-select-btn" ${act('tool-rule-menu',r.id)} data-tool-rule="${h(r.id)}" data-value="${h(r.preferredAppId)}" aria-label="${h(r.label)}打开程序">
          ${appBrandIcon(cur.id,14)}<span class="clip">${h(cur.name)}</span>${I('ChevronDown',12)}
        </button>
      </div>`;
    }).join(''))+
    secHead('已探测与自定义应用',B('tool-add','Plus','添加自定义本地应用','','compact','添加应用'))+
    groupCard(apps.filter(a=>a.id!=='system').map(a=>setting(a.name+(a.detected?' · 已就绪':' · 未安装'),a.executable||'未检测到安装路径',!a.builtin?B('tool-del','Trash2','移除应用',a.id,'tiny'):'')).join(''));
 }
 case 'permissions':{
   const apShort={ask:['请求批准','写入或执行命令前先确认'],'auto-edit':['常规自主','工作区内自动放行，越界仍询问'],'full-auto':['完全自主','全程自动执行，不再逐次确认']};
   return groupCard(setting('默认工作区',cfg.default_workspace,B('default-dir','FolderOpen','更改默认目录','','outline','更改')))+
    secHead('默认工作区模式')+
    groupCard(permissions.map(([v,n,d])=>setting(n,d,B('default-permission',cfg.permission_mode===v?'CircleCheck':'Shield',n,v,cfg.permission_mode===v?'accent':''))).join(''))+
    secHead('默认审批策略')+
    groupCard(approvals.map(([v,n,d])=>{
      const [lbl,desc]=apShort[v]||[n,d];
      return setting(lbl,desc,B('default-approval',(cfg.approval_policy||'ask')===v?'CircleCheck':'ShieldCheck',lbl,v,(cfg.approval_policy||'ask')===v?'accent':''));
    }).join(''));
 }
 case 'usage':return usage(s)+usageNote(s.runs[0]?.accounting,true,s.runs[0]?.tasks)+secHead('当前会话公开用量')+groupCard(s.members.map(m=>{
   const totals=s.tasks().filter(t=>t.member_id===m.id&&t.usage?.totalTokens).map(t=>t.usage.totalTokens);
   return setting(m.name,'',totals.length?totals.reduce((a,b)=>a+b,0).toLocaleString()+' tokens':'<span class="hint">暂无数据</span>');
 }).join(''));
 case 'storage':return groupCard((s.storage||[]).map(x=>setting(({data:'设置、会话与活动',cache:'浏览器与构建缓存',logs:'运行日志',backups:'迁移备份'})[x.key],x.folder,B('open-storage','FolderOpen','打开目录',x.key,'compact',bytes(x.bytes)))).join('')||'<div class="setting"><span class="hint">统计中…</span></div>');
 case 'keys':return groupCard([['新建会话','Ctrl + N'],['搜索会话','Ctrl + K'],['选择模型与推理强度','Ctrl + Shift + M'],['设置','Ctrl + ,'],['切换导航栏','Ctrl + B'],['切换活动栏','Ctrl + Shift + A'],['发送',cfg.enter_send?'Enter':'Ctrl + Enter'],['换行','Shift + Enter'],['选择成员','@'],['关闭浮层','Esc']].map(([n,k])=>setting(n,'','<kbd>'+h(k)+'</kbd>')).join(''));
 case 'about':return `<div class="about">${logo(64)}<h2>${brandName}</h2><p class="muted">Agent 协作室 · Where Agents Work Together</p><p>3.1.0 · Windows x64</p>${B('open-storage','Folder','打开安装目录','root','outline','安装目录')}</div>`;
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
 <label>API 密钥<input id="connection-key" type="password" autocomplete="new-password" placeholder="${c?.hasKey?'••••••••  留空保留原密钥':'本地服务可留空'}"></label>
 <div class="pricing-grid">
   <label>输入单价 / 百万 Token<input id="connection-price-in" type="number" step="0.01" min="0" placeholder="可选，如 2.0" value="${h(c?.pricing?.inputPer1M??'')}"></label>
   <label>输出单价 / 百万 Token<input id="connection-price-out" type="number" step="0.01" min="0" placeholder="可选，如 8.0" value="${h(c?.pricing?.outputPer1M??'')}"></label>
   <label>缓存单价 / 百万 Token<input id="connection-price-cache" type="number" step="0.01" min="0" placeholder="可选，默认同输入" value="${h(c?.pricing?.cachePer1M??'')}"></label>
   <label>计价币种<input type="hidden" id="connection-price-cur" value="${h(c?.pricing?.currency||'CNY')}"><div class="seg-switch"><button type="button" class="${(c?.pricing?.currency||'CNY')==='CNY'?'on':''}" ${act('conn-price-cur','CNY')}>CNY ¥</button><button type="button" class="${c?.pricing?.currency==='USD'?'on':''}" ${act('conn-price-cur','USD')}>USD $</button></div></label>
 </div>
 <p class="hint">密钥保存在 Windows 凭据管理器。</p>`:
 !c?.builtin?(editing?manualFields:`<details id="manual-acp-box" class="manual-acp"><summary>高级：手动填写程序路径与参数</summary><div class="manual-acp-body">${manualFields}<div class="buttons"><button class="primary" type="submit">保存连接</button></div></div></details>`):''}
 ${choices.length?'<h4>新建底层会话时使用</h4>'+choices.map(([v,n])=>`<label class="radio"><input type="radio" name="transport" value="${v}" ${(c.transport||'auto')===v?'checked':''}> ${n}</label>`).join(''):''}
 ${c?.id==='antigravity'?B('login','ExternalLink','启动登录','','compact','登录官方 CLI'):''}
 ${c?.id==='pi'?'<p>使用本机安装的 Pi RPC。模型及登录状态由 Pi 管理。</p>':''}
 ${(api||editing||c?.builtin)?`<div class="buttons">${editing?B('remove-conn','Trash2','移除连接',c.id,'danger compact',c.builtin?'停用':'移除'):''}<button class="primary" type="submit">保存连接</button></div>`:''}</form>`;
}
