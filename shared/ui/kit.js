import {beautify} from './format.js';
import {localReference,webReference} from '../references.mjs';
import codexDark from './agents/codex-unplated.png';
import codexLight from './agents/codex-lightunplated.png';
import antigravityIcon from './agents/antigravity.png';
import piIcon from './agents/pi.svg';
import deepseekIcon from './agents/deepseek.svg';
import brandIcon from './brand-icon.png';
import {Bookmark,BookmarkCheck,ChevronsUpDown,PanelLeft,PanelRight,Search,ChevronDown,ChevronRight,ChevronLeft,ChevronUp,Plus,SquarePen,ArrowUp,Square,X,
  FolderOpen,Folder,Settings,Users,UserPlus,Check,CircleCheck,Archive,ArchiveRestore,Clipboard,Copy,Quote,Ellipsis,
  FileText,FileCode,Paperclip,History,TriangleAlert,File,Pin,PinOff,ExternalLink,LoaderCircle,MessageSquare,MessagesSquare,
  ListFilter,ListChecks,Inbox,Activity,FileDiff,RefreshCw,Clock,ShieldCheck,Shield,AtSign,CircleHelp,Sun,Moon,Monitor,KeyRound,
  SlidersHorizontal,Database,Keyboard,Info,HardDrive,Paintbrush,Box,BrainCircuit,Network,Plug,Globe,Terminal,CodeXml,Eye,EyeOff,
  Trash2,Pencil,ArrowDown,ArrowRight,ArrowLeft,ArrowUpRight,RotateCcw,LayoutGrid,Bot,Sparkles,BookOpen,StickyNote,Pause,CheckCheck,
  Laptop,Cloud,Lock,Unplug,FolderPlus,Command,GitBranch,FilePlus2,Link2,Menu,Layers,ScrollText,Timer,ScanEye,LocateFixed,ZoomIn,Zap,Infinity as InfinityIcon,MessageCircle} from 'lucide';
import {Marked} from 'marked';
import DOMPurify from 'dompurify';
import hljs from 'highlight.js/lib/core';
import js from 'highlight.js/lib/languages/javascript';
import ts from 'highlight.js/lib/languages/typescript';
import python from 'highlight.js/lib/languages/python';
import shell from 'highlight.js/lib/languages/bash';
import html from 'highlight.js/lib/languages/xml';
import sql from 'highlight.js/lib/languages/sql';
import cs from 'highlight.js/lib/languages/csharp';
import css from 'highlight.js/lib/languages/css';
import json from 'highlight.js/lib/languages/json';
import diff from 'highlight.js/lib/languages/diff';
import ps from 'highlight.js/lib/languages/powershell';
for(const [lang,syntax] of Object.entries({javascript:js,typescript:ts,python,bash:shell,xml:html,sql,csharp:cs,css,json,diff,powershell:ps})) hljs.registerLanguage(lang,syntax);
const customIcons={
  CopyClean:[['rect',{x:'8.5',y:'3.75',width:'11',height:'13.5',rx:'2.2'}],['path',{d:'M5.5 8.5v9.2A2.3 2.3 0 0 0 7.8 20h7.7'}]],
  ForkBranch:[['path',{d:'M14.5 20V5'}],['path',{d:'M11 8.5 14.5 5 18 8.5'}],['path',{d:'M14.5 16c0-2.9-2.1-4.5-5.7-4.5H5.5'}],['path',{d:'M8.5 8.5 5.5 11.5l3 3'}]],
  QuoteClean:[['path',{d:'M9 14 4 9l5-5'}],['path',{d:'M20 19v-6a4 4 0 0 0-4-4H4'}]],
  BookmarkSolid:[['path',{d:'m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z',fill:'currentColor'}]],
};
const icons={...customIcons,Bookmark,BookmarkCheck,ChevronsUpDown,PanelLeft,PanelRight,Search,ChevronDown,ChevronRight,ChevronLeft,ChevronUp,Plus,SquarePen,ArrowUp,Square,X,
  FolderOpen,Folder,Settings,Users,UserPlus,Check,CircleCheck,Archive,ArchiveRestore,Clipboard,Copy,Quote,Ellipsis,
  FileText,FileCode,Paperclip,History,TriangleAlert,File,Pin,PinOff,ExternalLink,LoaderCircle,MessageSquare,MessagesSquare,
  ListFilter,ListChecks,Inbox,Activity,FileDiff,RefreshCw,Clock,ShieldCheck,Shield,AtSign,CircleHelp,Sun,Moon,Monitor,KeyRound,
  SlidersHorizontal,Database,Keyboard,Info,HardDrive,Paintbrush,Box,BrainCircuit,Network,Plug,Globe,Terminal,CodeXml,Eye,EyeOff,
  Trash2,Pencil,ArrowDown,ArrowRight,ArrowLeft,ArrowUpRight,RotateCcw,LayoutGrid,Bot,Sparkles,BookOpen,StickyNote,Pause,CheckCheck,
  Laptop,Cloud,Lock,Unplug,FolderPlus,Command,GitBranch,FilePlus2,Link2,Menu,Layers,ScrollText,Timer,ScanEye,LocateFixed,ZoomIn,Zap,Infinity:InfinityIcon,MessageCircle};
export const $=(s,scope=document)=>scope.querySelector(s);
export const $$=(s,scope=document)=>Array.from(scope.querySelectorAll(s));
export const h=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const base=s=>String(s||'').split(/[\\/]/).filter(Boolean).pop()||'工作区';
export const samePath=(a,b)=>!!a&&!!b&&String(a).replace(/\\/g,'/').replace(/\/+$/,'').toLowerCase()===String(b).replace(/\\/g,'/').replace(/\/+$/,'').toLowerCase();
export function isUnassigned(s,thread=s?.thread) {
  if(!thread) return true;
  if(typeof thread.unassigned==='boolean') return thread.unassigned;
  const appWs=s?.config?.app_workspace;
  if(!appWs||!thread.workspace) return false;
  if(samePath(thread.workspace,appWs)) return true;
  const norm=p=>String(p).replace(/\\/g,'/').replace(/\/+$/,'').toLowerCase();
  return norm(thread.workspace).startsWith(norm(appWs)+'/rooms/');
}
export function workspaceLabel(s,thread=s?.thread) {
  if(isUnassigned(s,thread)) return '无项目归属';
  if(thread?.project_name) return thread.project_name;
  const dirs=Array.isArray(thread?.workspaces)&&thread.workspaces.length?thread.workspaces:(thread?.workspace?[thread.workspace]:[]);
  if(dirs.length>1) return `${base(dirs[0])} +${dirs.length-1}`;
  return base(dirs[0]||s?.config?.default_workspace);
}
export function workspaceDirs(s,thread=s?.thread) {
  if(isUnassigned(s,thread)) return [];
  const raw=Array.isArray(thread?.workspaces)&&thread.workspaces.length?thread.workspaces:(thread?.workspace?[thread.workspace]:[]);
  return raw.filter(Boolean);
}
export function I(name,size=16,cls='') {
  const body=icons[name]||icons.Info;
  const sw=cls.includes('bold')?'2':cls.includes('thin')?'1.45':'1.55';
  return `<svg class="ico ${cls}" aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${body.map(([tag,a])=>'<'+tag+' '+Object.entries(a).map(([k,v])=>k+'="'+h(v)+'"').join(' ')+'/>').join('')}</svg>`;
}
export const act=(a,v='')=>`data-a="${h(a)}" data-v="${h(v)}"`;
export function B(a,icon,title,v='',cls='',label='',size=16) {
  return `<button type="button" class="${cls} ${label?'with-label':'icon-btn'}" ${act(a,v)} aria-label="${h(title)}" data-tip="${h(title)}">${icon?I(icon,size):''}${label?'<span>'+h(label)+'</span>':''}</button>`;
}
export const row=(a,icon,name,v='',trailing='',cls='')=>`<button type="button" class="row ${cls}" ${act(a,v)}>${icon?I(icon):''}<span class="grow clip">${h(name)}</span>${trailing}</button>`;
export const checked=yes=>yes?I('Check',16,'accent'):'';
export const logo=(size=26)=>`<img class="brand" width="${size}" height="${size}" src="${brandIcon}" alt="" aria-hidden="true" draggable="false">`;
export const brandName='榫合 <span class="brand-divider" aria-hidden="true">|</span> Tenmor';
export const navWordmark='<strong class="brand-wordmark" aria-label="榫合 | Tenmor"><span class="bw-zh">榫合</span><span class="bw-bar" aria-hidden="true"></span><span class="bw-en">Tenmor</span></strong>';
export const greetingLockup=`<div class="greeting-brand"><h1 class="sr-only">榫合 | Tenmor</h1><svg class="greeting-lockup" viewBox="0 0 600 124" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="榫合 | Tenmor — Agent 协作室 · Where Agents Work Together"><defs><linearGradient id="tenmor-g-zh" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stop-color="var(--brand-zh-a,#4b44e0)"/><stop offset="55%" stop-color="var(--brand-zh-b,#7f52d6)"/><stop offset="100%" stop-color="var(--brand-zh-c,#be5aa8)"/></linearGradient><linearGradient id="tenmor-g-bar" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#F6B97A"/><stop offset="50%" stop-color="#E484A0"/><stop offset="100%" stop-color="#9B7BE8"/></linearGradient><linearGradient id="tenmor-g-en" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stop-color="#F6934B"/><stop offset="28%" stop-color="#EE5E86"/><stop offset="62%" stop-color="#8075F0"/><stop offset="100%" stop-color="#1EC2B0"/></linearGradient><linearGradient id="tenmor-sheen-grad" x1="0%" y1="0%" x2="100%" y2="28%"><stop offset="0%" stop-color="#ffffff" stop-opacity="0"/><stop offset="36%" stop-color="#ffffff" stop-opacity="0"/><stop offset="50%" stop-color="#ffffff" stop-opacity="0.72"/><stop offset="64%" stop-color="#ffffff" stop-opacity="0"/><stop offset="100%" stop-color="#ffffff" stop-opacity="0"/></linearGradient><mask id="tenmor-word-mask"><text x="122" y="61" font-family="'Microsoft YaHei UI','PingFang SC',sans-serif" font-size="48" font-weight="800" fill="#fff" letter-spacing="2">榫合</text><rect x="239" y="25" width="3" height="39" rx="1.5" fill="#fff"/><text x="256" y="63" font-family="'Segoe Script','Brush Script MT','Lucida Handwriting',cursive" font-size="53" font-weight="700" font-style="italic" fill="#fff" letter-spacing="-0.8">Tenmor</text></mask></defs><g class="brand-word-group"><text x="122" y="61" font-family="'Microsoft YaHei UI','PingFang SC',sans-serif" font-size="48" font-weight="800" fill="url(#tenmor-g-zh)" letter-spacing="2">榫合</text><rect x="239" y="25" width="3" height="39" rx="1.5" fill="url(#tenmor-g-bar)"/><text x="256" y="63" font-family="'Segoe Script','Brush Script MT','Lucida Handwriting',cursive" font-size="53" font-weight="700" font-style="italic" fill="url(#tenmor-g-en)" letter-spacing="-0.8">Tenmor</text></g><g mask="url(#tenmor-word-mask)" class="brand-sheen-wrap"><rect class="brand-sheen" x="-260" y="6" width="240" height="76" fill="url(#tenmor-sheen-grad)"/></g><g transform="translate(46,87)"><path class="spark spark-a" d="M12 0 L14.8 9.2 L24 12 L14.8 14.8 L12 24 L9.2 14.8 L0 12 L9.2 9.2 Z" fill="#A78BFA"/><path class="spark spark-b" d="M27 -4 L28.4 0.6 L33 2 L28.4 3.4 L27 8 L25.6 3.4 L21 2 L25.6 0.6 Z" fill="#FDBA74"/><circle class="spark spark-c" cx="24" cy="20" r="2.2" fill="#5EEAD4"/></g><text x="300" y="104" text-anchor="middle" font-family="'Microsoft YaHei UI','Segoe UI',sans-serif" font-size="18.5" font-weight="500" fill="currentColor" letter-spacing="0.4">Agent 协作室 · Where Agents Work Together</text><g transform="translate(522,85)"><path class="spark spark-d" d="M18 2 L20.8 11.2 L30 14 L20.8 16.8 L18 26 L15.2 16.8 L6 14 L15.2 11.2 Z" fill="#FDBA74"/><path class="spark spark-e" d="M5 -2 L6.3 2.2 L10.5 3.5 L6.3 4.8 L5 9 L3.7 4.8 L-0.5 3.5 L3.7 2.2 Z" fill="#A78BFA"/><path class="spark spark-f" d="M6 19 L7.1 22.6 L10.6 23.7 L7.1 24.8 L6 28.4 L4.9 24.8 L1.4 23.7 L4.9 22.6 Z" fill="#5EEAD4"/></g></svg></div>`;
export function avatar(agent,size=24,s) {
  // Look up the connection, not the editable nickname or a model used by another engine.
  const kind=typeof agent==='string'?agent:agent?.sender||agent?.member_kind||agent?.kind;
  const id=agent?.member_id||agent?.participant_id;
  const participant=id?s?.members.find(p=>p.id===id):agent;
  const conn=s?.conn(participant)||agent;
  const brand=[conn?.id,conn?.name,conn?.member_name,conn?.source,conn?.executable?.split(/[\\/]/).pop()].join(' ');
  if((kind==='acp'||kind==='api')&&/\b(?:deepseek|dsh)\b/i.test(brand))
    return `<span class="avatar installed deepseek" style="--sz:${size}px" aria-hidden="true"><img src="${h(deepseekIcon)}" alt=""></span>`;
  const icon=kind==='codex'?`<img class="for-light" src="${h(codexLight)}" alt=""><img class="for-dark" src="${h(codexDark)}" alt="">`:
    kind==='antigravity'||kind==='pi'?`<img src="${h(kind==='pi'?piIcon:antigravityIcon)}" alt="">`:'';
  if(icon)return `<span class="avatar installed ${h(kind)}" style="--sz:${size}px" aria-hidden="true">${icon}</span>`;
  return `<span class="avatar ${kind==='api'?'api':'acp'}" style="--sz:${size}px" aria-hidden="true">${I(kind==='api'?'Globe':'Bot',Math.floor(size*.68))}</span>`;
}
let refs=[];
const md=new Marked({breaks:true,gfm:true,renderer:{
 html({text}){return h(text);},
 link({href,tokens,text}){
   const target=webReference(href);
   if(target)return '<a href="'+h(target)+'" title="'+h(target)+'">'+this.parser.parseInline(tokens)+'</a>';
   if(localReference(href)){
     const index=refs.push(href)-1;
     return '<span class="local-marker" title="'+index+'">'+this.parser.parseInline(tokens)+'</span>';
   }
   return this.parser.parseInline(tokens);
 },
 image({text,href}){return '附件 · '+h(text||base(href));},
 code({text,lang}) {
   const name=String(lang||'').split(/\s/)[0].slice(0,30);
   let code=h(text);
   if(text.length<65000 && name && hljs.getLanguage(name))try{code=hljs.highlight(text,{language:name,ignoreIllegals:true}).value;}catch{}
   return `<div class="fence"><div><span>${h(name||'text')}</span><button type="button" class="code-copy"><span>复制代码</span></button></div><pre><code>${code}</code></pre></div>`;
 },
}});
// Parse only short, unambiguous CJK labels at token boundaries. Let Marked own code spans and escapes.
md.use({extensions:[{
 name:'cjkLabel',level:'inline',
 start(src){return src.indexOf('**');},
 tokenizer(src){
   const hit=/^\*\*([\p{Script=Han}A-Za-z0-9][\p{Script=Han}A-Za-z0-9 ·（）()、/－-]{0,47}[：:])\*\*(?=[\p{Script=Han}A-Za-z0-9])/u.exec(src);
   if(hit&&/\p{Script=Han}/u.test(hit[1]))return {type:'cjkLabel',raw:hit[0],text:hit[1]};
 },
 renderer(token){return '<strong>'+h(token.text)+'</strong>';}
}]});
export function highlightCode(text,lang='') {
  const raw=String(text||'');
  if(raw.length<80000&&lang&&hljs.getLanguage(lang)) {
    try{return hljs.highlight(raw,{language:lang,ignoreIllegals:true}).value;}catch{}
  }
  return h(raw);
}
export function prose(text) {
  let html='';
  refs=[];
  try{html=md.parse(String(text||'').replace(/\r\n?/g,'\n'));}catch{html=h(text);}
  html=html.replace(/<input\b[^>]*type=["']?checkbox["']?[^>]*>/gi,tag=>/\bchecked\b/i.test(tag)?'<span class="todo-box done" aria-hidden="true">✓</span>':'<span class="todo-box open" aria-hidden="true"></span>');
  const clean=DOMPurify.sanitize(html,{ALLOWED_TAGS:['h1','h2','h3','h4','h5','h6','p','div','span','br','table','thead','tbody','tr','th','td','strong','s','del','em','blockquote','hr','ol','ul','li','pre','code','a','button'],
    ALLOWED_ATTR:['class','href','start','title','type','aria-hidden'],ALLOWED_URI_REGEXP:/^https?:\/\//i,ALLOW_DATA_ATTR:false});
  return beautify(clean.replaceAll('<table>','<div class="table-wrap"><table>').replaceAll('</table>','</table></div>').replaceAll('<a href=','<a target="_blank" rel="noopener noreferrer" href=').replaceAll('<button type="button" class="code-copy"><span>复制代码</span></button>','<button type="button" class="code-copy">'+I('Copy',13)+'<span>复制代码</span></button>').replace(/<li([^>]*)>\s*<span class="todo-box/g,'<li$1 class="todo-item"><span class="todo-box'),refs,I);
}
export function elapsed(start,end) {
  if(!start) return '';
  const n=Math.max(0,Math.floor((new Date(end||Date.now())-new Date(start))/1000));
  return n<60?n+' 秒':n<3600?Math.floor(n/60)+' 分 '+n%60+' 秒':Math.floor(n/3600)+' 时 '+Math.floor(n/60)%60+' 分';
}
export const shortTime=d=>d?new Date(d).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false}):'';
export function when(d) {
  if(!d)return '';
  const n=Math.floor((Date.now()-new Date(d))/60000);
  return n<1?'刚刚':n<60?n+' 分钟前':n<1440?Math.floor(n/60)+' 小时前':new Date(d).toLocaleDateString('zh-CN',{month:'numeric',day:'numeric'});
}
export function shortAge(d) {
  if(!d)return '';
  const mins=Math.max(0,Math.floor((Date.now()-new Date(d))/60000));
  if(mins<1)return '刚刚';
  if(mins<60)return mins+'m';
  const hrs=Math.floor(mins/60);
  if(hrs<24)return hrs+'h';
  const days=Math.floor(hrs/24);
  if(days<14)return days+'d';
  const dt=new Date(d);
  return (dt.getMonth()+1)+'/'+dt.getDate();
}
export function bytes(n){return n>=1048576?(n/1048576).toFixed(1)+' MB':n>=1024?Math.round(n/1024)+' KB':n+' B';}
export const label=s=>({blocked:'前置未完成',queued:'等待执行',running:'执行中',attention:'待我处理',quota:'等待额度',completed:'已完成',partial:'部分完成',paused:'已暂停',accepted:'当前轮已接收',sending:'正在投递',delivered:'已发起下一轮',failed:'失败',declined:'未授权',cancelled:'已停止',withdrawn:'已撤回',engine_queue:'已在引擎排队',resent:'已重新发送',idle:'空闲',watching:'跟踪中',triggered:'已交棒'})[s]||s;
export const levelName=l=>({low:'Low',medium:'Medium',high:'High',xhigh:'Extra High',max:'Max',ultra:'Ultra',persistent:'Persistent',minimal:'Minimal',off:'Off',none:'None'})[l]||l;
export const effortShort=l=>({low:'Low',medium:'Med',high:'High',xhigh:'XHigh',max:'Max',ultra:'Ultra',persistent:'Max+',minimal:'Min',off:'Off',none:'None'})[l]||levelName(l);
export const effortDesc=l=>({
  none:'关闭扩展思考，直接生成答复',
  off:'关闭深度思考，响应最快',
  minimal:'极简思考，适合简单问答',
  low:'低强度推理，响应迅速省额度',
  medium:'均衡推理，速度与质量兼顾',
  high:'高强度推理，适合复杂编码与分析',
  xhigh:'超高强度推理，深入推演疑难问题',
  max:'最大推理深度，适合关键架构决策',
  ultra:'旗舰极限思考，全面核验边界细节',
  persistent:'持续深度思考，适合超长复杂任务',
})[l]||'拖动滑块或点击刻度选择推理强度';
export const isTopEffort=(m,v)=>{
  if(!v)return false;
  if(['ultra','persistent','max'].includes(v))return true;
  const lv=m?.levels||[];
  return lv.length>=4&&lv.at(-1)===v;
};
export const effortLabel=(m,v)=>m?.levelNames?.[v]||levelName(v);
export function effectiveEffort(p,c) {
  const m=c?.models?.find(x=>x.id===p?.model);
  if(!m?.levels?.length) return '';
  return m.levels.includes(p?.effort)?p.effort:(m.defaultLevel&&m.levels.includes(m.defaultLevel)?m.defaultLevel:m.levels[0]);
}
export const modelName=(p,c)=>c?.models?.find(m=>m.id===p?.model)?.name||p?.model||'未选模型';
export const modelFull=(p,c)=>{const m=c?.models?.find(x=>x.id===p?.model),e=effectiveEffort(p,c);return modelName(p,c)+(e?' · '+effortLabel(m,e):'');};
export const textInput=(id,hint,value='')=>`<input id="${id}" autocomplete="off" placeholder="${h(hint)}" aria-label="${h(hint)}" value="${h(value)}">`;
export const empty=(icon,title,note='')=>`<div class="empty-mini">${I(icon,24)}<b>${h(title)}</b><span>${h(note)}</span></div>`;
export const ring=(left,size=16)=>{
  const v=Math.min(100,Math.max(Math.round(left||0),0));
  const stroke=v<=10?'#ef5858':v<=25?'#e59938':'#52b35e';
  return `<svg class="ring" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" opacity=".2" stroke-width="3"/><circle cx="12" cy="12" r="9" pathLength="100" stroke-dasharray="${v} 100" fill="none" stroke="${stroke}" stroke-width="3" stroke-linecap="round" transform="rotate(-90,12,12)"/></svg>`;
};
export const donutRing=(left,size=26)=>{
  const v=Math.min(100,Math.max(Math.round(left||0),0));
  const stroke=v<=10?'#ef5858':v<=25?'#e59938':'#56b359';
  return `<svg class="quota-donut" width="${size}" height="${size}" viewBox="0 0 28 28" aria-hidden="true"><circle class="qd-track" cx="14" cy="14" r="10.5" fill="none" stroke-width="3.2"/><circle class="qd-arc" cx="14" cy="14" r="10.5" pathLength="100" stroke-dasharray="${v} 100" fill="none" stroke="${stroke}" stroke-width="3.2" stroke-linecap="round" transform="rotate(-90,14,14)"/></svg>`;
};
