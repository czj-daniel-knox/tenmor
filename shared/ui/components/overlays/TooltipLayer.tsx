import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { formatCardTime, isUnassignedThread, statusLabel, workspaceLabelOf } from '../../lib/helpers.ts';
import { Icon } from '../../lib/icons.tsx';
import type { StudioStore } from '../../store.ts';
import type { Thread } from '../../types.ts';

type TipState =
  | { kind: 'simple'; text: string; sub: string; kbd: string; rect: DOMRect; pref: string }
  | { kind: 'thread'; thread: Thread; rect: DOMRect };

export const TooltipLayer: React.FC<{ store: StudioStore }> = ({ store }) => {
  const [tip, setTip] = useState<TipState | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: -9999, top: -9999 });
  const boxRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const currentElRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const clear = () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      currentElRef.current = null;
      setTip(null);
    };

    const harvestTitle = (el: HTMLElement | null) => {
      let cur: HTMLElement | null = el;
      while (cur && cur !== document.body) {
        if (cur.hasAttribute('title') && !cur.classList.contains('local-marker')) {
          const raw = cur.getAttribute('title') || '';
          if (raw.trim()) cur.dataset.tip = raw;
          cur.removeAttribute('title');
        }
        cur = cur.parentElement;
      }
    };

    const findTarget = (node: EventTarget | null): HTMLElement | null => {
      if (!node || (node as Node).nodeType !== 1) return null;
      const el = node as HTMLElement;
      harvestTitle(el);
      const hit = el.closest<HTMLElement>('[data-tip],[data-thread-tip]');
      if (!hit) return null;
      if ((hit as HTMLButtonElement).disabled && !hit.dataset.tipAlways) return null;
      return hit;
    };

    const onPointerOver = (e: PointerEvent) => {
      if (e.pointerType && e.pointerType !== 'mouse') return;
      const target = findTarget(e.target);
      if (target === currentElRef.current) return;
      if (timerRef.current) clearTimeout(timerRef.current);
      if (!target) { clear(); return; }
      currentElRef.current = target;
      const isThread = Boolean(target.dataset.threadTip && !target.dataset.tip);
      const delay = tip ? 90 : isThread ? 300 : 240;
      timerRef.current = window.setTimeout(() => {
        if (currentElRef.current !== target || !target.isConnected) return;
        if (isThread) {
          const tid = target.dataset.threadTip || '';
          const t = store.state.threads.find((x) => x.thread_id === tid);
          if (!t) { clear(); return; }
          setTip({ kind: 'thread', thread: t, rect: target.getBoundingClientRect() });
        } else {
          const text = (target.dataset.tip || '').trim();
          const sub = (target.dataset.tipSub || '').trim();
          const kbd = (target.dataset.tipKbd || '').trim();
          if (!text && !sub) { clear(); return; }
          setTip({ kind: 'simple', text, sub, kbd, rect: target.getBoundingClientRect(), pref: target.dataset.tipPos || 'top' });
        }
      }, delay);
    };

    const onPointerOut = (e: PointerEvent) => {
      if (!currentElRef.current) return;
      const rel = e.relatedTarget as Node | null;
      if (rel && currentElRef.current.contains(rel)) return;
      if (rel && findTarget(rel) === currentElRef.current) return;
      clear();
    };

    document.addEventListener('pointerover', onPointerOver, true);
    document.addEventListener('pointerout', onPointerOut, true);
    document.addEventListener('pointerdown', clear, true);
    document.addEventListener('keydown', clear, true);
    document.addEventListener('scroll', clear, true);
    window.addEventListener('blur', clear);

    return () => {
      clear();
      document.removeEventListener('pointerover', onPointerOver, true);
      document.removeEventListener('pointerout', onPointerOut, true);
      document.removeEventListener('pointerdown', clear, true);
      document.removeEventListener('keydown', clear, true);
      document.removeEventListener('scroll', clear, true);
      window.removeEventListener('blur', clear);
    };
  }, [store]);

  useLayoutEffect(() => {
    if (!tip || !boxRef.current) return;
    const box = boxRef.current;
    const pad = 10;
    const gap = 8;
    const bw = box.offsetWidth || 160;
    const bh = box.offsetHeight || 32;
    const rect = tip.rect;
    let x = 0;
    let y = 0;
    if (tip.kind === 'thread') {
      const navRect = document.querySelector('#nav')?.getBoundingClientRect();
      const anchorRight = navRect ? Math.max(rect.right, navRect.right - 2) : rect.right;
      x = anchorRight + gap;
      if (x + bw > window.innerWidth - pad) x = Math.max(pad, rect.left - bw - gap);
      y = Math.max(pad, Math.min(window.innerHeight - bh - pad, rect.top - 6));
    } else {
      x = Math.max(pad, Math.min(window.innerWidth - bw - pad, rect.left + rect.width / 2 - bw / 2));
      const canTop = rect.top - bh - gap >= pad;
      const canBottom = rect.bottom + bh + gap <= window.innerHeight - pad;
      if (tip.pref === 'bottom' && canBottom) y = rect.bottom + gap;
      else if (canTop) y = rect.top - bh - gap;
      else y = Math.max(pad, Math.min(window.innerHeight - bh - pad, rect.bottom + gap));
    }
    setPos({ left: Math.round(x), top: Math.round(y) });
  }, [tip]);

  const renderLines = (str: string) =>
    str.split('\n').map((line, i) => (
      <React.Fragment key={i}>
        {i > 0 && <br />}
        {line}
      </React.Fragment>
    ));

  return createPortal(
    <div id="tooltip-layer" aria-hidden="true">
      {tip?.kind === 'simple' && (
        <div
          ref={boxRef}
          className={`tm-tip${tip.text.includes('\n') || tip.text.length > 28 || tip.sub ? ' multiline' : ''}`}
          role="tooltip"
          style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
        >
          <div className="tm-tip-main">
            <span>{renderLines(tip.text)}</span>
            {tip.kbd && <kbd>{tip.kbd}</kbd>}
          </div>
          {tip.sub && <div className="tm-tip-sub">{renderLines(tip.sub)}</div>}
        </div>
      )}
      {tip?.kind === 'thread' && (() => {
        const t = tip.thread;
        const unassigned = isUnassignedThread(store.state.config, t);
        const proj = workspaceLabelOf(store.state.config, t);
        const forkedTitle = t.forked_from?.title || '';
        const updated = formatCardTime(t.updated_at || t.created_at);
        const st = store.state.attentionIds.has(t.thread_id) ? 'attention' : t.status;
        const stText = st && st !== 'idle' ? statusLabel(st) : '';
        return (
          <div ref={boxRef} className="tm-thread-card" role="tooltip" style={{ left: `${pos.left}px`, top: `${pos.top}px` }}>
            <div className="tm-tc-title">{t.title || '新会话'}</div>
            <div className="tm-tc-meta">
              <div className="tm-tc-row">
                <Icon name={unassigned ? 'Inbox' : 'Folder'} size={13} />
                <span className="clip">{proj}</span>
              </div>
              {forkedTitle && (
                <div className="tm-tc-row">
                  <Icon name="ForkBranch" size={13} />
                  <span className="clip">分支自 {forkedTitle}</span>
                </div>
              )}
              {stText && (
                <div className={`tm-tc-row ${st === 'attention' ? 'warn' : st === 'running' ? 'accent' : ''}`}>
                  <Icon name={st === 'running' ? 'LoaderCircle' : st === 'attention' ? 'CircleHelp' : 'Activity'} size={13} className={st === 'running' ? 'spin' : ''} />
                  <span>{stText}</span>
                </div>
              )}
              {updated && (
                <div className="tm-tc-row">
                  <Icon name="Clock" size={13} />
                  <span>更新于 {updated}</span>
                </div>
              )}
            </div>
          </div>
        );
      })()}
    </div>,
    document.body,
  );
};
