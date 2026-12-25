import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { baseName, shortTime } from '../lib/helpers.ts';
import { Icon } from '../lib/icons.tsx';
import { useStoreState, type StudioStore } from '../store.ts';
import type { ChatMessage } from '../types.ts';

export interface OutlineEntry {
  id: string;
  title: string;
  preview: string;
  files: string[];
  marked: boolean;
  when: string;
}

function summarize(m?: ChatMessage, n = 116): string {
  return String(m?.summary || m?.title || '')
    .slice(0, 2200)
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/(^|\s)#{1,6}\s+|[*`_>|~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, n);
}

export function buildOutlineEntries(messages: ChatMessage[], bookmarks: string[] = []): OutlineEntry[] {
  const result: OutlineEntry[] = [];
  const marks = new Set(bookmarks);
  for (let i = 0; i < messages.length; i += 1) {
    const m = messages[i];
    if (m.sender !== 'user' && !marks.has(m.id)) continue;
    let reply: ChatMessage | undefined;
    const files: string[] = [];
    if (m.sender === 'user') {
      for (let j = i + 1; j < messages.length; j += 1) {
        const a = messages[j];
        if (a.sender === 'user') break;
        if (a.sender !== 'system' && a.kind !== 'plan') reply = a;
        else if (a.kind === 'plan' && !reply) reply = a;
        for (const f of a.files || []) if (f && !files.includes(f)) files.push(f);
      }
    } else {
      for (const f of m.files || []) if (f && !files.includes(f)) files.push(f);
    }
    const title = summarize(m, 160) || '已附加的材料';
    result.push({
      id: m.id,
      title,
      preview: summarize(reply, 205),
      files: files.slice(0, 2),
      marked: marks.has(m.id),
      when: shortTime(m.timestamp),
    });
  }
  return result;
}

export const OutlineRail: React.FC<{
  store: StudioStore;
  feedRef: React.RefObject<HTMLDivElement | null>;
  historyRef: React.RefObject<HTMLDivElement | null>;
}> = ({ store, feedRef, historyRef }) => {
  const st = useStoreState(store);
  const messages = st.room?.messages || [];
  const bookmarks = st.room?.thread?.bookmarks || [];
  const rows = useMemo(() => buildOutlineEntries(messages, bookmarks), [messages, bookmarks]);

  const navRef = useRef<HTMLElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);

  const [visible, setVisible] = useState(false);
  const [railStyle, setRailStyle] = useState<React.CSSProperties>({});
  const [activeId, setActiveId] = useState('');
  const [focusIdx, setFocusIdx] = useState(0);
  const [hoverIdx, setHoverIdx] = useState(-1);
  const [cardState, setCardState] = useState<{
    entry: OutlineEntry;
    left: number;
    top: number;
    maxWidth: number;
  } | null>(null);

  const clearHideTimer = () => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  };

  const hideCard = () => {
    clearHideTimer();
    setCardState(null);
    setHoverIdx(-1);
  };

  const scheduleHide = () => {
    clearHideTimer();
    hideTimerRef.current = window.setTimeout(() => {
      const card = cardRef.current;
      const nav = navRef.current;
      if (card?.matches(':hover') || nav?.matches(':hover') || (card && card.contains(document.activeElement))) return;
      hideCard();
    }, 160);
  };

  useEffect(() => {
    if (focusIdx >= rows.length) setFocusIdx(0);
  }, [rows.length, focusIdx]);

  // 当书签变化且卡片正展示当前条时刷新卡片内容
  useEffect(() => {
    if (!cardState) return;
    const fresh = rows.find((r) => r.id === cardState.entry.id);
    if (!fresh) hideCard();
    else if (fresh.marked !== cardState.entry.marked) setCardState((prev) => (prev ? { ...prev, entry: fresh } : null));
  }, [rows, cardState]);

  useEffect(() => {
    const feed = feedRef.current;
    const history = historyRef.current;
    if (!feed || !history) return;
    let raf = 0;

    const recompute = () => {
      raf = 0;
      const f = feed.getBoundingClientRect();
      const count = rows.length;
      const overflow = feed.scrollHeight > feed.clientHeight + 18;
      const show = count > 0 && overflow && f.width >= 540;
      setVisible(show);
      if (!show) {
        hideCard();
        return;
      }
      const maxH = Math.min(440, Math.max(80, f.height - 48));
      const tick = Math.max(8, Math.min(13, Math.floor(maxH / Math.min(48, Math.max(count, 1)))));
      setRailStyle({
        maxHeight: `${maxH}px`,
        top: `${Math.round(feed.offsetTop + f.height / 2)}px`,
        ['--tick' as any]: `${tick}px`,
      });

      let lo = 0;
      let hi = count;
      const threshold = f.top + Math.min(92, f.height * 0.22);
      while (lo < hi) {
        const mi = (lo + hi) >> 1;
        const el = history.querySelector(`[data-key="${CSS.escape(rows[mi].id)}"]`);
        const y = el?.getBoundingClientRect().top;
        if (y != null && y > threshold) hi = mi;
        else lo = mi + 1;
      }
      const k = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 8 ? count - 1 : Math.max(0, lo - 1);
      const nextActive = rows[k]?.id || '';
      setActiveId((prev) => (prev === nextActive ? prev : nextActive));
    };

    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(recompute);
    };
    schedule();

    const onScroll = () => {
      schedule();
      if (!navRef.current?.matches(':hover') && !cardRef.current?.matches(':hover')) hideCard();
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!cardRef.current?.contains(target) && !navRef.current?.contains(target)) hideCard();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hideCard();
    };

    feed.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    const roFeed = new ResizeObserver(schedule);
    const roHist = new ResizeObserver(schedule);
    roFeed.observe(feed);
    roHist.observe(history);

    return () => {
      if (raf) cancelAnimationFrame(raf);
      clearHideTimer();
      feed.removeEventListener('scroll', onScroll);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      roFeed.disconnect();
      roHist.disconnect();
    };
  }, [rows, feedRef, historyRef]);

  const reveal = (index: number, button: HTMLButtonElement) => {
    clearHideTimer();
    const entry = rows[index];
    const feed = feedRef.current;
    if (!entry || !feed) return;
    setHoverIdx(index);
    const b = button.getBoundingClientRect();
    const f = feed.getBoundingClientRect();
    const maxWidth = Math.min(396, Math.max(200, f.width - 70));
    const estWidth = Math.min(maxWidth, 320);
    const estHeight = entry.preview ? 116 : 64;
    const left = Math.min(window.innerWidth - estWidth - 12, b.right + 8);
    const top = Math.min(window.innerHeight - estHeight - 12, Math.max(12, b.top + b.height / 2 - estHeight / 2));
    setCardState({ entry, left, top, maxWidth });
  };

  const handleNavKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Escape') { hideCard(); return; }
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const target = e.target as HTMLElement;
    const cur = Number(target.dataset.n ?? focusIdx);
    const next = Math.min(
      rows.length - 1,
      Math.max(0, e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : cur + (e.key === 'ArrowUp' ? -1 : 1)),
    );
    setFocusIdx(next);
    const btn = navRef.current?.querySelector<HTMLButtonElement>(`button[data-n="${next}"]`);
    btn?.focus();
  };

  return (
    <>
      <nav
        id="outline-rail"
        ref={navRef}
        aria-label="会话阅读导航"
        hidden={!visible}
        style={railStyle}
        onPointerEnter={clearHideTimer}
        onPointerLeave={scheduleHide}
        onFocusCapture={(e) => {
          const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('.rail-tick');
          if (btn && btn.dataset.n != null) reveal(Number(btn.dataset.n), btn);
        }}
        onBlur={scheduleHide}
        onKeyDown={handleNavKeyDown}
      >
        {rows.map((m, i) => {
          const dist = hoverIdx < 0 ? 99 : Math.abs(i - hoverIdx);
          return (
            <button
              key={m.id}
              type="button"
              tabIndex={i === focusIdx ? 0 : -1}
              data-n={i}
              data-dist={dist <= 2 ? String(dist) : undefined}
              className={`rail-tick${m.marked ? ' marked' : ''}`}
              aria-current={activeId === m.id ? 'location' : undefined}
              aria-label={`跳到第 ${i + 1} 条 · ${m.title.slice(0, 52)}`}
              data-a="jump"
              data-v={m.id}
              onPointerEnter={(e) => reveal(i, e.currentTarget)}
              onClick={() => {
                hideCard();
                store.highlightMessage(m.id);
              }}
            >
              <i />
            </button>
          );
        })}
      </nav>

      {createPortal(
        <div
          id="outline-card"
          ref={cardRef}
          role="group"
          aria-label="消息预览"
          hidden={!cardState}
          style={
            cardState
              ? { left: `${cardState.left}px`, top: `${cardState.top}px`, maxWidth: `${cardState.maxWidth}px` }
              : undefined
          }
          onPointerEnter={clearHideTimer}
          onPointerLeave={scheduleHide}
          onBlur={scheduleHide}
        >
          {cardState && (
            <>
              <div className="split peek-head">
                <button
                  type="button"
                  className="peek-title"
                  data-a="jump"
                  data-v={cardState.entry.id}
                  onClick={() => {
                    hideCard();
                    store.highlightMessage(cardState.entry.id);
                  }}
                >
                  {cardState.entry.title}
                </button>
                <button
                  type="button"
                  className={`peek-mark icon-btn ${cardState.entry.marked ? 'marked' : ''}`}
                  data-a="bookmark"
                  data-v={cardState.entry.id}
                  aria-label={cardState.entry.marked ? '取消书签' : '添加书签'}
                  data-tip={cardState.entry.marked ? '取消书签' : '添加书签'}
                  onClick={() => store.toggleBookmark(cardState.entry.id).catch(store.fail)}
                >
                  <Icon name={cardState.entry.marked ? 'BookmarkSolid' : 'Bookmark'} size={14} />
                </button>
              </div>
              {cardState.entry.preview && (
                <button
                  type="button"
                  className="peek-desc"
                  data-a="jump"
                  data-v={cardState.entry.id}
                  onClick={() => {
                    hideCard();
                    store.highlightMessage(cardState.entry.id);
                  }}
                >
                  {cardState.entry.preview}
                </button>
              )}
              {cardState.entry.files.length > 0 && (
                <div className="peek-files">
                  {cardState.entry.files.map((f) => {
                    const isDoc = /\.(docx?|md|pdf|txt|xlsx|pptx)$/i.test(f);
                    return (
                      <button
                        key={f}
                        type="button"
                        className="peek-file"
                        data-a={isDoc ? 'open-file' : 'diff-file'}
                        data-v={f}
                        data-tip={f}
                        onClick={() => {
                          hideCard();
                          if (isDoc) store.openFileInSidebar(f).catch(store.fail);
                          else {
                            if (store.state.panel !== 'diff') store.showPanel('diff');
                            store.loadDiff(f).catch(store.fail);
                          }
                        }}
                      >
                        <Icon name="FileText" size={13} className="thin" />
                        <span className="clip">{baseName(f)}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>,
        document.body,
      )}
    </>
  );
};
