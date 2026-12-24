import {h,I,isUnassigned,workspaceLabel,label} from './kit.js';

function formatCardTime(iso) {
  if(!iso) return '';
  const d=new Date(iso);
  if(Number.isNaN(d.getTime())) return '';
  const m=d.getMonth()+1, day=d.getDate();
  const hh=String(d.getHours()).padStart(2,'0'), mm=String(d.getMinutes()).padStart(2,'0');
  return `${m}月${day}日, ${hh}:${mm}`;
}

/**
 * 全局主题化 Tooltip 与左侧会话富信息悬停卡（对齐 Antigravity 质感）：
 * - 自动接管全应用原生 `title` 属性，彻底杜绝 WebView2 白底黑字直角框；
 * - 支持短胶囊提示、多行说明、快捷键徽章、环形额度详情以及左侧会话预览卡。
 */
export function mountTooltips(s) {
  const layer=document.createElement('div');
  layer.id='tooltip-layer';
  layer.setAttribute('aria-hidden','true');
  document.body.appendChild(layer);

  let timer=null, currentEl=null, mode='';

  const hide=()=>{
    clearTimeout(timer);
    timer=null;
    currentEl=null;
    mode='';
    layer.replaceChildren();
  };

  /** 将节点（及必要祖先）的原生 title 无缝迁移到 data-tip，防止浏览器弹出原生白框 */
  const harvestTitle=el=>{
    let cur=el;
    while(cur && cur!==document.body) {
      if(cur.hasAttribute?.('title') && !cur.classList?.contains('local-marker')) {
        const raw=cur.getAttribute('title')||'';
        if(raw.trim()) cur.dataset.tip=raw;
        cur.removeAttribute('title');
      }
      cur=cur.parentElement;
    }
  };

  const place=(box, rect, pref='top')=>{
    const pad=10, gap=8;
    const bw=box.offsetWidth||160, bh=box.offsetHeight||32;
    let x, y;
    if(pref==='right') {
      const navRect=document.querySelector('#nav')?.getBoundingClientRect();
      const anchorRight=navRect?Math.max(rect.right, navRect.right - 2):rect.right;
      x=anchorRight + gap;
      if(x + bw > innerWidth - pad) x=Math.max(pad, rect.left - bw - gap);
      y=Math.max(pad, Math.min(innerHeight - bh - pad, rect.top - 6));
    } else {
      x=rect.left + rect.width/2 - bw/2;
      x=Math.max(pad, Math.min(innerWidth - bw - pad, x));
      const canTop=rect.top - bh - gap >= pad;
      const canBottom=rect.bottom + bh + gap <= innerHeight - pad;
      if(pref==='bottom' && canBottom) y=rect.bottom + gap;
      else if(canTop) y=rect.top - bh - gap;
      else y=Math.max(pad, Math.min(innerHeight - bh - pad, rect.bottom + gap));
    }
    box.style.left=Math.round(x)+'px';
    box.style.top=Math.round(y)+'px';
  };

  const showSimple=(el)=>{
    if(!el?.isConnected) return hide();
    const text=(el.dataset.tip||'').trim();
    const sub=(el.dataset.tipSub||'').trim();
    const kbd=(el.dataset.tipKbd||'').trim();
    if(!text && !sub) return hide();
    const multiline=text.includes('\n') || text.length>28 || !!sub;
    const box=document.createElement('div');
    box.className=`tm-tip ${multiline?'multiline':''}`;
    box.setAttribute('role','tooltip');
    box.innerHTML=`<div class="tm-tip-main"><span>${h(text).replace(/\n/g,'<br>')}</span>${kbd?`<kbd>${h(kbd)}</kbd>`:''}</div>${sub?`<div class="tm-tip-sub">${h(sub).replace(/\n/g,'<br>')}</div>`:''}`;
    layer.replaceChildren(box);
    place(box, el.getBoundingClientRect(), el.dataset.tipPos||'top');
    mode='tip';
  };

  const showThreadCard=(el)=>{
    if(!el?.isConnected) return hide();
    const tid=el.dataset.threadTip;
    const t=s.threads?.find(x=>x.thread_id===tid);
    if(!t) return hide();
    const unassigned=isUnassigned(s,t);
    const proj=workspaceLabel(s,t);
    const forkedTitle=t.forked_from?.title||'';
    const updated=formatCardTime(t.updated_at||t.created_at);
    const st=s.attention?.has(tid)?'attention':t.status;
    const stText=st&&st!=='idle'?label(st):'';
    const box=document.createElement('div');
    box.className='tm-thread-card';
    box.setAttribute('role','tooltip');
    box.innerHTML=`
      <div class="tm-tc-title">${h(t.title||'新会话')}</div>
      <div class="tm-tc-meta">
        <div class="tm-tc-row">${I(unassigned?'Inbox':'Folder',13)}<span class="clip">${h(proj)}</span></div>
        ${forkedTitle?`<div class="tm-tc-row">${I('ForkBranch',13)}<span class="clip">分支自 ${h(forkedTitle)}</span></div>`:''}
        ${stText?`<div class="tm-tc-row ${st==='attention'?'warn':st==='running'?'accent':''}">${I(st==='running'?'LoaderCircle':st==='attention'?'CircleHelp':'Activity',13,st==='running'?'spin':'')}<span>${h(stText)}</span></div>`:''}
        ${updated?`<div class="tm-tc-row">${I('Clock',13)}<span>更新于 ${h(updated)}</span></div>`:''}
      </div>`;
    layer.replaceChildren(box);
    place(box, el.getBoundingClientRect(), 'right');
    mode='thread';
  };

  const findTarget=node=>{
    if(!node || node.nodeType!==1) return null;
    harvestTitle(node);
    const hit=node.closest?.('[data-tip],[data-thread-tip]');
    if(!hit) return null;
    if(hit.disabled && !hit.dataset.tipAlways) return null;
    return hit;
  };

  document.addEventListener('pointerover',e=>{
    if(e.pointerType && e.pointerType!=='mouse') return;
    const target=findTarget(e.target);
    if(target===currentEl) return;
    clearTimeout(timer);
    if(!target) { hide(); return; }
    currentEl=target;
    const isThread=!!target.dataset.threadTip && !target.dataset.tip;
    const delay=layer.children.length ? 90 : (isThread ? 300 : 240);
    timer=setTimeout(()=>{
      if(currentEl!==target || !target.isConnected) return;
      if(isThread) showThreadCard(target);
      else showSimple(target);
    }, delay);
  }, true);

  document.addEventListener('pointerout',e=>{
    if(!currentEl) return;
    const rel=e.relatedTarget;
    if(rel && currentEl.contains(rel)) return;
    if(rel && findTarget(rel)===currentEl) return;
    hide();
  }, true);

  document.addEventListener('pointerdown', hide, true);
  document.addEventListener('keydown', hide, true);
  document.addEventListener('scroll', hide, true);
  window.addEventListener('blur', hide);

  s.hideTooltip=hide;
}
