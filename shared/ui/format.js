import {localReference} from '../references.mjs';
const plainLabels=/^(\s*(?:结论|关键结论|问题原因|原因|修复内容|已完成|完成情况|依据|验证|验证结果|测试结果|注意|风险|风险与限制|未验证|待确认|下一步|建议|要点|处理结果|当前状态|相关文件|修改文件|限制|影响范围|仍需确认|阻塞项|结果)[：:])/;
const filename=/(?:^|[\s（(“「，、：])((?:[a-zA-Z]:[\\/]|\.{1}\/)?(?:[\w\u4e00-\u9fff.@-]+[\\/])*[\w\u4e00-\u9fff@.-]+\.(?:m?[jt]sx?|cjs|py|rb|rs|go|c|cpp|h|cs|java|css|less|html|md|txt|csv|log|json|yml|yaml|toml|tsx|sql|pdf|docx|xlsx|pptx|png|webp|jpe?g|vue|sh|ps1)(?::\d+(?::\d+)?|#L\d+)?)(?=$|[，。、；：！)\]）\s])/gi;
export function beautify(html,refs,icons,fileIcon){
 const temp=document.createElement('template');
 temp.innerHTML=html;
 const root=temp.content;
 function makeRef(raw,title){
   const button=document.createElement('button');
   button.type='button';button.className='local-ref';button.dataset.a='open-ref';button.dataset.v=raw;
   button.dataset.tip=raw;button.setAttribute('aria-label',title);
   button.innerHTML=fileIcon?fileIcon(raw,14):icons('FileText',15);
   const span=document.createElement('span');span.textContent=title;button.append(span);
   return button;
 }
 for(const link of root.querySelectorAll('a')){
   link.target='_blank';link.rel='noopener noreferrer';
   const tip=link.getAttribute('title');
   if(tip){link.dataset.tip=tip;link.removeAttribute('title');}
   if(!link.getAttribute('href'))link.replaceWith(link.textContent);
 }
 for(const ref of root.querySelectorAll('.local-marker')){
   const target=refs[Number(ref.getAttribute('title'))];
   if(target)ref.replaceWith(makeRef(target,ref.textContent.trim()||target));
 }
 for(const code of root.querySelectorAll(':not(pre)>code')){
   if(code.closest('pre, a, button'))continue;
   const name=code.textContent.trim();
   if(localReference(name)&&(/\.[a-z]{1,10}(?=$|:|#L)/i.test(name))&&(/[\\/]/.test(name)||/\.(?:m?[jt]sx?|py|rs|md|txt|css|html|json|csv|pdf|docx|xlsx|pptx|png|svg|log|yml|toml|cs|ps1|go|sh)(?:$|:|#L)/i.test(name)))code.replaceWith(makeRef(name,name));
 }
 for(const line of root.querySelectorAll('p, li')){
   if(line.firstChild?.nodeType!==3)continue;
   const start=line.firstChild,match=start.data.match(plainLabels);
   if(match){
     const lead=document.createElement('strong');lead.textContent=match[1];
     start.deleteData(0,match[1].length);line.prepend(lead);
   }
 }
 const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
 const nodes=[];
 while(walker.nextNode()){
   const n=walker.currentNode;
   if(!n.parentElement?.closest('code,pre,a,button,script,style')&&n.data.includes('.')&&n.length<8192)nodes.push(n);
 }
 for(const text of nodes){
   let start=0,frag=document.createDocumentFragment();
   for(const match of text.data.matchAll(filename)){
     if(!localReference(match[1]))continue;
     const index=match.index+match[0].length-match[1].length;
     frag.append(text.data.slice(start,index),makeRef(match[1],match[1]));start=index+match[1].length;
   }
   if(start){frag.append(text.data.slice(start));text.replaceWith(frag);}
 }
 return temp.innerHTML;
}
