import {act,B,h,I,$,$$,shortTime,base} from './kit.js';

function summary(m,n=116){
 return String(m?.summary||m?.title||'').slice(0,2200)
  .replace(/!\[([^\]]*)\]\([^)]+\)/g,'$1').replace(/\[([^\]]+)\]\([^)]+\)/g,'$1')
  .replace(/(^|\s)#{1,6}\s+|[*`_>|~]/g,' ').replace(/\s+/g,' ').trim().slice(0,n);
}
function outlineItems(s){
 const result=[],marks=new Set(s.thread?.bookmarks||[]);
 for(const [i,m] of s.messages.entries()){
  if(m.sender!=='user'&&!marks.has(m.id))continue;
  let reply;
  const files=[];
  if(m.sender==='user')for(let j=i+1;j<s.messages.length;j++){
    const a=s.messages[j];
    if(a.sender==='user')break;
    if(a.sender!=='system'&&a.kind!=='plan')reply=a;
    else if(a.kind==='plan'&&!reply)reply=a;
    for(const f of a.files||[]) if(f&&!files.includes(f)) files.push(f);
  } else {
    for(const f of m.files||[]) if(f&&!files.includes(f)) files.push(f);
  }
  const title=summary(m,160)||'已附加的材料';
  result.push({id:m.id,title,preview:summary(reply,205),files:files.slice(0,2),marked:marks.has(m.id),when:shortTime(m.timestamp)});
 }
 return result;
}
export function mountOutline(s){
 const feed=$('#feed'),history=$('#history');
 const nav=document.createElement('nav');
 nav.id='outline-rail';nav.setAttribute('aria-label','会话阅读导航');feed.after(nav);
 const card=document.createElement('div');
 card.id='outline-card';card.hidden=true;card.setAttribute('role','group');card.setAttribute('aria-label','消息预览');
 document.body.appendChild(card);
 let rows=[],nodes=[],timer,focusIndex=0,active='',selected='',last='',frame=0,rebuild=false,hoverIdx=-1;
 const rect=()=>feed.getBoundingClientRect();
 const setWave=(idx)=>{
   hoverIdx=idx;
   for(let i=0;i<nodes.length;i++){
     const d=idx<0?99:Math.abs(i-idx);
     if(d<=2)nodes[i].dataset.dist=String(d);
     else delete nodes[i].dataset.dist;
   }
 };
 const hide=()=>{clearTimeout(timer);card.hidden=true;selected='';setWave(-1);};
 const pending=()=>{clearTimeout(timer);timer=setTimeout(()=>{if(!card.matches(':hover')&&!nav.matches(':hover')&&!card.contains(document.activeElement))hide();},160);};
 const reveal=(index,button)=>{
   clearTimeout(timer);
   const entry=rows[index];if(!entry)return;
   selected=entry.id;
   setWave(index);
   const fileLinks=entry.files?.length?`<div class="peek-files">${entry.files.map(f=>`<button type="button" class="peek-file" ${act(/\.(docx?|md|pdf|txt|xlsx|pptx)$/i.test(f)?'open-file':'diff-file',f)} title="${h(f)}">${I('FileText',13,'thin')}<span class="clip">${h(base(f))}</span></button>`).join('')}</div>`:'';
   card.innerHTML=`<div class="split peek-head"><button class="peek-title" ${act('jump',entry.id)}>${h(entry.title)}</button>${B('bookmark',entry.marked?'BookmarkSolid':'Bookmark',entry.marked?'取消书签':'添加书签',entry.id,'peek-mark '+(entry.marked?'marked':''),'',14)}</div>${entry.preview?'<button class="peek-desc" '+act('jump',entry.id)+'>'+h(entry.preview)+'</button>':''}${fileLinks}`;
   const b=button.getBoundingClientRect(),f=rect();
   card.hidden=false;card.style.maxWidth=Math.min(396,Math.max(200,f.width-70))+'px';
   card.style.left=Math.min(innerWidth-card.offsetWidth-12,b.right+8)+'px';
   card.style.top=Math.min(innerHeight-card.offsetHeight-12,Math.max(12,b.top+b.height/2-card.offsetHeight/2))+'px';
 };
 const update=()=>{
   frame=0;
   const f=rect(),count=rows.length;
   const overflow=feed.scrollHeight>feed.clientHeight+18;
   nav.hidden=!count||!overflow||f.width<540;
   const shortcut=$('[data-a="outline"]',$('#header'));
   if(shortcut)shortcut.hidden=!count;
   if(rebuild){
     rebuild=false;
     const max=Math.min(440,Math.max(80,f.height-48));
     nav.style.maxHeight=max+'px';
     nav.style.top=Math.round(feed.offsetTop+f.height/2)+'px';
     nav.style.setProperty('--tick',Math.max(8,Math.min(13,Math.floor(max/Math.min(48,Math.max(count,1)))))+'px');
     nav.innerHTML=rows.map((m,i)=>`<button type="button" tabindex="${i===focusIndex?0:-1}" data-n="${i}" class="rail-tick${m.marked?' marked':''}" aria-label="跳到第 ${i+1} 条 · ${h(m.title.slice(0,52))}" ${act('jump',m.id)}><i></i></button>`).join('');
     nodes=Array.from(nav.children);active='';if(hoverIdx>=0&&hoverIdx<nodes.length)setWave(hoverIdx);
   }
   if(nav.hidden){hide();return;}
   let lo=0,hi=count;
   while(lo<hi){
    const mi=(lo+hi)>>1,y=s.rendered.get(rows[mi].id)?.getBoundingClientRect().top;
    if(y!=null&&y>f.top+Math.min(92,f.height*.22))hi=mi;else lo=mi+1;
   }
   const k=feed.scrollHeight-feed.scrollTop-feed.clientHeight<8?count-1:Math.max(0,lo-1);
   if(active!==rows[k].id){
     nav.querySelector('[aria-current]')?.removeAttribute('aria-current');
     nodes[k]?.setAttribute('aria-current','location');
     active=rows[k].id;
     if(!nav.matches(':hover')&&!nav.contains(document.activeElement)&&nodes[k]&&nav.scrollHeight>nav.clientHeight)nav.scrollTop=nodes[k].offsetTop-nav.clientHeight/2;
   }
 };
 const schedule=(force=false)=>{if(force)rebuild=true;if(!frame)frame=requestAnimationFrame(update);};
 const redraw=()=>{
   const key=[s.id,s.messages.length,s.messages.at(-1)?.id,s.thread?.bookmarks?.join(',')].join('|');
   if(key===last){schedule();return;}
   last=key;
   rows=outlineItems(s);
   if(focusIndex>=rows.length)focusIndex=0;
   for(const b of $$('footer [data-a="bookmark"]',history)){
    const marked=s.thread?.bookmarks?.includes(b.dataset.v)||false;
    if(b.classList.contains('accent')!==marked){
      b.classList.toggle('accent',marked);
      b.innerHTML=I(marked?'BookmarkSolid':'Bookmark',14,'thin');
      b.title=marked?'取消书签':'添加书签';b.setAttribute('aria-label',b.title);
    }
   }
   schedule(true);
 };
 nav.addEventListener('pointerover',e=>{
  const tick=e.target.closest('.rail-tick');if(tick&&tick.dataset.v!==selected)reveal(+tick.dataset.n,tick);
 });
 nav.addEventListener('focusin',e=>{if(e.target.dataset.n!=null)reveal(+e.target.dataset.n,e.target);});
 nav.addEventListener('keydown',e=>{
   if(e.key==='Escape'){hide();return;}
   if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return;
   e.preventDefault();const n=Number(e.target.dataset.n);
   focusIndex=Math.min(rows.length-1,Math.max(0,e.key==='Home'?0:e.key==='End'?rows.length-1:n+(e.key==='ArrowUp'?-1:1)));
   for(const [i,b] of nodes.entries())b.tabIndex=i===focusIndex?0:-1;
   nodes[focusIndex]?.focus();
 });
 for(const el of [card,nav]){
  el.addEventListener('pointerenter',()=>clearTimeout(timer));el.addEventListener('pointerleave',pending);
  el.addEventListener('focusout',pending);
 }
 feed.addEventListener('scroll',()=>{schedule();if(!nav.matches(':hover')&&!card.matches(':hover'))hide();},{passive:true});
 document.addEventListener('pointerdown',e=>{if(!card.contains(e.target)&&!nav.contains(e.target))hide();});
 document.addEventListener('keydown',e=>{if(e.key==='Escape')hide();});
 new ResizeObserver(()=>{schedule(true);$('#to-bottom').style.bottom=Math.max(46,$('#bottom').offsetHeight+24)+'px';if(s.pinnedScroll&&!s.changingScroll)feed.scrollTop=feed.scrollHeight;}).observe(feed);
 new ResizeObserver(()=>{schedule();if(s.pinnedScroll&&!s.changingScroll)feed.scrollTop=feed.scrollHeight;}).observe(history);
 s.redrawOutline=redraw;
 s.readAnchor=()=>{
   const f=rect();
   if(s.pinnedScroll)return;
   const node=document.elementFromPoint(f.left+f.width/2,f.top+26)?.closest('#history>div');
   const anchor=node||[...history.children].find(v=>v.getBoundingClientRect().bottom>f.top+1);
   if(anchor)return {key:anchor.dataset.key,delta:anchor.getBoundingClientRect().top-f.top,top:feed.scrollTop};
 };
 s.restoreAnchor=(a)=>{
   if(!a||!feed.clientHeight)return;
   const el=s.rendered.get(a.key);
   feed.scrollTop=el?feed.scrollTop+el.getBoundingClientRect().top-rect().top-a.delta:a.top;
 };
 s.a.jump=id=>{
   s.closeAll();hide();
   const el=s.rendered.get(id);if(!el)return;
   s.changingScroll=true;s.pinnedScroll=false;
   const desired=feed.scrollTop+el.getBoundingClientRect().top-rect().top-24;
   const far=Math.abs(desired-feed.scrollTop)>feed.clientHeight*1.65;
   feed.scrollTo({top:Math.max(0,desired),behavior:far||s.config.reduce_motion||matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
   el.classList.add('located');
   clearTimeout(s.jumpTimer);s.jumpTimer=setTimeout(()=>{s.changingScroll=false;},480);
   setTimeout(()=>el.classList.remove('located'),1450);
 };
 s.a.bookmark=async id=>{
   const thread=s.id,add=!s.thread.bookmarks?.includes(id);
   const result=await s.api('bookmark',{id:thread,message:id,value:add});
   if(thread!==s.id)return;
   s.refreshThreads(result);redraw();
   if(selected===id){
    const i=rows.findIndex(v=>v.id===id);if(i>=0&&nodes[i])reveal(i,nodes[i]);else hide();
   }
   s.notice(add?'已添加书签':'已取消书签');
 };
 s.a.outline=async()=>{
   if(!s.expanded&&s.messages.length>=300)await s.a.older();
   redraw();
   let only=false;
   // Build the text map only when the search panel opens. Keep short rail previews unchanged.
   const grouped=new Map();
   let parent;
   for(const m of s.messages){
     if(m.sender==='user')parent=m.id;
     if(m.sender==='system')continue;
     const value=String(m.summary||m.title||'');
     if(parent){
       if(!grouped.has(parent))grouped.set(parent,[]);
       grouped.get(parent).push(value);
     }
     if(parent!==m.id&&s.thread?.bookmarks?.includes(m.id))grouped.set(m.id,[value]);
   }
   const search=new Map([...grouped].map(([id,parts])=>{
     const value=parts.join(' ');
     return [id,{value,match:value.toLowerCase()}];
   }));
   const list=document.createElement('div');
   const draw=q=>{
     const items=[];
     for(const v of rows){
       if(only&&!v.marked)continue;
       if(!q||(v.title+' '+v.preview).toLowerCase().includes(q)){items.push(v);continue;}
       const full=search.get(v.id),index=full?.match.indexOf(q)??-1;
       if(index>=0)items.push({...v,preview:(index>32?'…':'')+full.value.slice(Math.max(0,index-32),index+q.length+96).replace(/\s+/g,' ')});
     }
     return `<div class="outline-list">${items.map(it=>`<button class="outline-entry" ${act('jump',it.id)}>${I(it.marked?'BookmarkCheck':'MessageSquare',15,it.marked?'accent':'')}<strong class="clip">${h(it.title)}</strong><time>${it.when}</time><span class="clip">${h(it.preview)}</span></button>`).join('')||'<p class="hint">没有匹配的消息</p>'}</div>`;
   };
   s.listDialog('outline','会话目录','查找本会话中的提问与答复',draw);
   list.className='outline-tabs';list.innerHTML='<button type="button" aria-pressed="true">全部</button><button type="button" aria-pressed="false">书签</button>';
   $('#results').before(list);
   list.onclick=e=>{
    if(e.target.tagName!=='BUTTON')return;
    only=e.target===list.lastElementChild;
    for(const item of list.children)item.setAttribute('aria-pressed',String(e.target===item));
    $('#results').innerHTML=draw($('#query').value.trim().toLowerCase());
   };
 };
}
