import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../lib/icons.tsx';
import type { StudioStore } from '../store.ts';

interface SelectionInfo {
  message_id: string;
  author: string;
  excerpt: string;
  rect: { left: number; top: number; right: number; bottom: number; width: number; height: number };
}

interface CommentPopState {
  quoteId: string;
  text: string;
  left: number;
  top: number;
}

export const SelectionOverlay: React.FC<{ store: StudioStore }> = ({ store }) => {
  const [bar, setBar] = useState<SelectionInfo | null>(null);
  const [commentPop, setCommentPop] = useState<CommentPopState | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
  const commentRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const openCommentForQuote = (quoteId: string, rect?: { left: number; top: number; bottom: number }) => {
    const q = store.state.quotes.find((item) => item.id === quoteId);
    if (!q) return;
    const cw = 310;
    const ch = 112;
    const anchor = rect || store.composerEl?.closest('#composer-wrap')?.getBoundingClientRect() || {
      left: window.innerWidth / 2 - cw / 2,
      top: window.innerHeight / 2,
      bottom: window.innerHeight / 2 + 40,
    };
    const left = Math.max(12, Math.min(window.innerWidth - cw - 12, anchor.left));
    const top = Math.max(
      12,
      Math.min(window.innerHeight - ch - 12, anchor.top > ch + 20 ? anchor.top - ch - 10 : anchor.bottom + 10),
    );
    setCommentPop({ quoteId: q.id, text: q.comment || '', left, top });
    setTimeout(() => textareaRef.current?.focus(), 10);
  };

  useEffect(() => {
    store.editQuoteHandler = (quoteId, anchorEl) => {
      openCommentForQuote(quoteId, anchorEl?.getBoundingClientRect());
    };
    return () => {
      store.editQuoteHandler = null;
    };
  }, [store]);

  useEffect(() => {
    const readSelection = (): SelectionInfo | null => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
      const text = sel.toString().replace(/\r\n/g, '\n').trim();
      if (text.length < 2) return null;
      const range = sel.getRangeAt(0);
      const common = range.commonAncestorContainer;
      const el = (common.nodeType === 1 ? common : common.parentElement) as HTMLElement | null;
      if (!el) return null;
      const msgEl = el.closest<HTMLElement>('#history .message');
      if (!msgEl) return null;
      const bodyEl = el.closest('.prose, .bubble');
      if (!bodyEl || !msgEl.contains(bodyEl)) return null;
      const r = range.getBoundingClientRect();
      if (!r || (!r.width && !r.height)) return null;
      const msgId = msgEl.dataset.msg || '';
      const msg = store.messages.find((m) => m.id === msgId);
      const author = msg ? (msg.sender === 'user' ? '你' : (msg.display_name || msg.sender)) : '';
      return {
        message_id: msgId,
        author,
        excerpt: text.slice(0, 1400),
        rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height },
      };
    };

    const onMouseUp = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('#selection-bar, #inline-comment-pop')) return;
      setTimeout(() => {
        const info = readSelection();
        setBar(info);
      }, 10);
    };

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (barRef.current && target && !barRef.current.contains(target)) setBar(null);
      if (commentRef.current && target && !commentRef.current.contains(target) && !target.closest('.quote-chip')) {
        setCommentPop(null);
      }
    };

    const onScroll = () => setBar(null);

    document.addEventListener('mouseup', onMouseUp);
    document.addEventListener('pointerdown', onPointerDown);
    const feed = store.feedEl;
    feed?.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      document.removeEventListener('mouseup', onMouseUp);
      document.removeEventListener('pointerdown', onPointerDown);
      feed?.removeEventListener('scroll', onScroll);
    };
  }, [store]);

  const handleQuote = () => {
    if (!bar) return;
    const info = bar;
    setBar(null);
    window.getSelection()?.removeAllRanges();
    const q = store.addQuote({ message_id: info.message_id, author: info.author, excerpt: info.excerpt, comment: '' });
    if (q) openCommentForQuote(q.id, info.rect);
  };

  const handleSide = () => {
    if (!bar) return;
    const info = bar;
    setBar(null);
    window.getSelection()?.removeAllRanges();
    store.openSideChat({ message_id: info.message_id, author: info.author, excerpt: info.excerpt, comment: '' }).catch(store.fail);
  };

  const handleSaveComment = () => {
    if (!commentPop) return;
    store.updateQuoteComment(commentPop.quoteId, commentPop.text);
    setCommentPop(null);
    store.composerEl?.focus();
  };

  const barPos = bar
    ? (() => {
        const bw = 236;
        const bh = 38;
        const cx = bar.rect.left + bar.rect.width / 2 - bw / 2;
        const left = Math.max(10, Math.min(window.innerWidth - bw - 10, cx));
        const above = bar.rect.top > bh + 16;
        const top = above ? bar.rect.top - bh - 10 : Math.min(window.innerHeight - bh - 10, bar.rect.bottom + 10);
        return { left: `${left}px`, top: `${top}px` };
      })()
    : null;

  return createPortal(
    <>
      {bar && barPos && (
        <div id="selection-bar" ref={barRef} className="selection-bar" role="toolbar" style={barPos}>
          <button type="button" className="sel-btn" data-sel-act="quote" onClick={handleQuote}>
            添加到对话
          </button>
          <span className="sel-sep" aria-hidden="true" />
          <button type="button" className="sel-btn" data-sel-act="side" onClick={handleSide}>
            在侧边聊天中提问
          </button>
        </div>
      )}
      {commentPop && (
        <div
          id="inline-comment-pop"
          ref={commentRef}
          className="inline-comment-pop"
          style={{ left: `${commentPop.left}px`, top: `${commentPop.top}px` }}
        >
          <textarea
            id="inline-comment-input"
            ref={textareaRef}
            rows={2}
            placeholder="添加可选评论…"
            value={commentPop.text}
            onChange={(e) => setCommentPop((p) => (p ? { ...p, text: e.target.value } : null))}
            onKeyDown={(e) => {
              if (e.key === 'Escape') { e.preventDefault(); setCommentPop(null); }
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                handleSaveComment();
              }
            }}
          />
          <div className="inline-comment-foot">
            <button
              type="button"
              className="icon-btn tiny"
              data-comment-act="delete"
              data-tip="移除此引用"
              onClick={() => {
                store.removeQuote(commentPop.quoteId);
                setCommentPop(null);
              }}
            >
              <Icon name="Trash2" size={14} className="thin" />
            </button>
            <span className="grow" />
            <button type="button" className="sel-cancel" data-comment-act="cancel" onClick={() => setCommentPop(null)}>
              取消
            </button>
            <button type="button" className="sel-save" data-comment-act="save" onClick={handleSaveComment}>
              保存
            </button>
          </div>
        </div>
      )}
    </>,
    document.body,
  );
};
