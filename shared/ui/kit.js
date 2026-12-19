import {beautify} from './format.js';
import {localReference,webReference} from '../references.mjs';
import codexDark from './agents/codex-unplated.png';
import codexLight from './agents/codex-lightunplated.png';
import antigravityIcon from './agents/antigravity.png';
import piIcon from './agents/pi.svg';
import brandIcon from './brand-icon.png';
import {Bookmark,BookmarkCheck,ChevronsUpDown,PanelLeft,PanelRight,Search,ChevronDown,ChevronRight,ChevronLeft,ChevronUp,Plus,SquarePen,ArrowUp,Square,X,
  FolderOpen,Folder,Settings,Users,UserPlus,Check,CircleCheck,Archive,ArchiveRestore,Clipboard,Copy,Quote,Ellipsis,
  FileText,FileCode,Paperclip,History,TriangleAlert,File,Pin,PinOff,ExternalLink,LoaderCircle,MessageSquare,MessagesSquare,
  ListFilter,ListChecks,Inbox,Activity,FileDiff,RefreshCw,Clock,ShieldCheck,Shield,AtSign,CircleHelp,Sun,Moon,Monitor,KeyRound,
  SlidersHorizontal,Database,Keyboard,Info,HardDrive,Paintbrush,Box,BrainCircuit,Network,Plug,Globe,Terminal,CodeXml,Eye,EyeOff,
  Trash2,Pencil,ArrowDown,ArrowRight,ArrowLeft,ArrowUpRight,RotateCcw,LayoutGrid,Bot,Sparkles,BookOpen,StickyNote,Pause,CheckCheck,
  Laptop,Cloud,Lock,Unplug,FolderPlus,Command,GitBranch,FilePlus2,Link2,Menu,Layers,ScrollText,Timer,ScanEye,LocateFixed,ZoomIn} from 'lucide';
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
const icons={Bookmark,BookmarkCheck,ChevronsUpDown,PanelLeft,PanelRight,Search,ChevronDown,ChevronRight,ChevronLeft,ChevronUp,Plus,SquarePen,ArrowUp,Square,X,
  FolderOpen,Folder,Settings,Users,UserPlus,Check,CircleCheck,Archive,ArchiveRestore,Clipboard,Copy,Quote,Ellipsis,
  FileText,FileCode,Paperclip,History,TriangleAlert,File,Pin,PinOff,ExternalLink,LoaderCircle,MessageSquare,MessagesSquare,
  ListFilter,ListChecks,Inbox,Activity,FileDiff,RefreshCw,Clock,ShieldCheck,Shield,AtSign,CircleHelp,Sun,Moon,Monitor,KeyRound,
  SlidersHorizontal,Database,Keyboard,Info,HardDrive,Paintbrush,Box,BrainCircuit,Network,Plug,Globe,Terminal,CodeXml,Eye,EyeOff,
  Trash2,Pencil,ArrowDown,ArrowRight,ArrowLeft,ArrowUpRight,RotateCcw,LayoutGrid,Bot,Sparkles,BookOpen,StickyNote,Pause,CheckCheck,
  Laptop,Cloud,Lock,Unplug,FolderPlus,Command,GitBranch,FilePlus2,Link2,Menu,Layers,ScrollText,Timer,ScanEye,LocateFixed,ZoomIn};
export const $=(s,scope=document)=>scope.querySelector(s);
export const $$=(s,scope=document)=>Array.from(scope.querySelectorAll(s));
export const h=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const base=s=>String(s||'').split(/[\\/]/).filter(Boolean).pop()||'工作区';
export function I(name,size=16,cls='') {
  const body=icons[name]||icons.Info;
  return `<svg class="ico ${cls}" aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${body.map(([tag,a])=>'<'+tag+' '+Object.entries(a).map(([k,v])=>k+'="'+h(v)+'"').join(' ')+'/>').join('')}</svg>`;
}
export const act=(a,v='')=>`data-a="${h(a)}" data-v="${h(v)}"`;
export function B(a,icon,title,v='',cls='',label='',size=16) {
  return `<button type="button" class="${cls} ${label?'with-label':'icon-btn'}" ${act(a,v)} aria-label="${h(title)}" title="${h(title)}">${icon?I(icon,size):''}${label?'<span>'+h(label)+'</span>':''}</button>`;
}
export const row=(a,icon,name,v='',trailing='',cls='')=>`<button type="button" class="row ${cls}" ${act(a,v)}>${icon?I(icon):''}<span class="grow clip">${h(name)}</span>${trailing}</button>`;
export const checked=yes=>yes?I('Check',16,'accent'):'';
export const logo=(size=26)=>`<img class="brand" width="${size}" height="${size}" src="${brandIcon}" alt="" aria-hidden="true" draggable="false">`;
export function avatar(kind,size=24) {
  const icon=kind==='codex'?`<img class="for-light" src="${codexLight}" alt=""><img class="for-dark" src="${codexDark}" alt="">`:
    kind==='antigravity'||kind==='pi'?`<img src="${kind==='pi'?piIcon:antigravityIcon}" alt="">`:'';
  if(icon)return `<span class="avatar installed ${kind}" style="--sz:${size}px" aria-hidden="true">${icon}</span>`;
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
export function bytes(n){return n>=1048576?(n/1048576).toFixed(1)+' MB':n>=1024?Math.round(n/1024)+' KB':n+' B';}
export const label=s=>({blocked:'前置未完成',queued:'等待执行',running:'执行中',attention:'待我处理',quota:'等待额度',completed:'已完成',partial:'部分完成',paused:'已暂停',accepted:'当前轮已接收',sending:'正在投递',delivered:'已发起下一轮',failed:'失败',declined:'未授权',cancelled:'已停止',withdrawn:'已撤回',engine_queue:'已在引擎排队',resent:'已重新发送',idle:'空闲',watching:'跟踪中',triggered:'已交棒'})[s]||s;
export const levelName=l=>({low:'Low',medium:'Medium',high:'High',xhigh:'Extra High',max:'Max',ultra:'Ultra',persistent:'Persistent',minimal:'Minimal',off:'Off',none:'None'})[l]||l;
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
export const ring=(left,size=16)=>`<svg class="ring" width="${size}" height="${size}" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.5" fill="none" stroke="currentColor" opacity=".22" stroke-width="2.6"/><circle cx="10" cy="10" r="7.5" pathLength="100" stroke-dasharray="${Math.min(100,Math.max(left,0))} 100" fill="none" stroke="${left<15?'#db7a43':'#33aa80'}" stroke-width="2.6" transform="rotate(-90,10,10)"/></svg>`;
