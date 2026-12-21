import { $, act, h, I, B } from './kit.js';

/**
 * 聊天正文划词交互模块：
 * - 在消息正文内选中文字后，上方浮现极简双按钮操作条（「添加到对话」|「在侧边聊天中提问」）
 * - 点击「添加到对话」将选区加入输入框顶部的引用胶囊，并弹出可选行内批注气泡
 * - 点击「在侧边聊天中提问」立即打开右侧边栏独立追问面板，不污染主会话
 */
export function mountSelection(s) {
  let barEl = null;
  let commentEl = null;
  let activeSelection = null;
  let activeQuoteId = '';

  const removeBar = () => {
    if (barEl) { barEl.remove(); barEl = null; }
  };
  const removeComment = () => {
    if (commentEl) { commentEl.remove(); commentEl = null; }
    activeQuoteId = '';
  };

  s.clearSelectionUi = () => {
    removeBar();
    removeComment();
    activeSelection = null;
  };

  function readSelection() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    const text = sel.toString().replace(/\r\n/g, '\n').trim();
    if (text.length < 2) return null;
    const range = sel.getRangeAt(0);
    const common = range.commonAncestorContainer;
    const el = common.nodeType === 1 ? common : common.parentElement;
    if (!el) return null;
    const msgEl = el.closest('#history .message');
    if (!msgEl) return null;
    const bodyEl = el.closest('.prose, .bubble');
    if (!bodyEl || !msgEl.contains(bodyEl)) return null;
    const rect = range.getBoundingClientRect();
    if (!rect || (!rect.width && !rect.height)) return null;
    const msgId = msgEl.dataset.msg || '';
    const msg = s.messages.find((m) => m.id === msgId);
    const author = msg
      ? (msg.sender === 'user' ? '你' : (msg.display_name || msg.sender))
      : '';
    return {
      message_id: msgId,
      author,
      excerpt: text.slice(0, 1400),
      rect,
    };
  }

  function showBar(info) {
    removeBar();
    activeSelection = info;
    barEl = document.createElement('div');
    barEl.id = 'selection-bar';
    barEl.className = 'selection-bar';
    barEl.setAttribute('role', 'toolbar');
    barEl.innerHTML = `
      <button type="button" class="sel-btn" data-sel-act="quote">添加到对话</button>
      <span class="sel-sep" aria-hidden="true"></span>
      <button type="button" class="sel-btn" data-sel-act="side">在侧边聊天中提问</button>
    `;
    document.body.appendChild(barEl);
    const bw = barEl.offsetWidth || 236;
    const bh = barEl.offsetHeight || 38;
    const cx = info.rect.left + info.rect.width / 2 - bw / 2;
    const x = Math.max(10, Math.min(innerWidth - bw - 10, cx));
    const above = info.rect.top > bh + 16;
    const y = above ? info.rect.top - bh - 10 : Math.min(innerHeight - bh - 10, info.rect.bottom + 10);
    Object.assign(barEl.style, { left: `${x}px`, top: `${y}px` });
  }

  function showCommentPop(quote, rect) {
    removeComment();
    activeQuoteId = quote.id;
    commentEl = document.createElement('div');
    commentEl.id = 'inline-comment-pop';
    commentEl.className = 'inline-comment-pop';
    commentEl.innerHTML = `
      <textarea id="inline-comment-input" rows="2" placeholder="添加可选评论…">${h(quote.comment || '')}</textarea>
      <div class="inline-comment-foot">
        <button type="button" class="icon-btn tiny" data-comment-act="delete" title="移除此引用">${I('Trash2', 14, 'thin')}</button>
        <span class="grow"></span>
        <button type="button" class="sel-cancel" data-comment-act="cancel">取消</button>
        <button type="button" class="sel-save" data-comment-act="save">保存</button>
      </div>
    `;
    document.body.appendChild(commentEl);
    const cw = commentEl.offsetWidth || 310;
    const ch = commentEl.offsetHeight || 112;
    const anchor = rect || $('#composer-wrap')?.getBoundingClientRect() || { left: innerWidth / 2 - cw / 2, top: innerHeight / 2 };
    const x = Math.max(12, Math.min(innerWidth - cw - 12, anchor.left));
    const y = Math.max(12, Math.min(innerHeight - ch - 12, anchor.top > ch + 20 ? anchor.top - ch - 10 : anchor.bottom + 10));
    Object.assign(commentEl.style, { left: `${x}px`, top: `${y}px` });
    const ta = $('#inline-comment-input', commentEl);
    ta?.focus();
    ta?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') { ev.preventDefault(); removeComment(); }
      if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
        ev.preventDefault();
        saveInlineComment();
      }
    });
  }

  function saveInlineComment() {
    if (!commentEl || !activeQuoteId) return;
    const val = ($('#inline-comment-input', commentEl)?.value || '').trim().slice(0, 600);
    const q = (s.quotes || []).find((item) => item.id === activeQuoteId);
    if (q) {
      q.comment = val;
      s.compose();
      s.draft();
    }
    removeComment();
    $('#composer')?.focus();
  }

  s.editQuoteComment = (quoteId, anchorEl) => {
    const q = (s.quotes || []).find((item) => item.id === quoteId);
    if (!q) return;
    showCommentPop(q, anchorEl?.getBoundingClientRect());
  };

  document.addEventListener('pointerdown', (e) => {
    if (barEl && !barEl.contains(e.target)) removeBar();
    if (commentEl && !commentEl.contains(e.target) && !e.target.closest('.quote-chip')) removeComment();
  });

  document.addEventListener('mouseup', (e) => {
    if (e.target.closest('#selection-bar, #inline-comment-pop')) return;
    setTimeout(() => {
      const info = readSelection();
      if (info) showBar(info);
      else removeBar();
    }, 10);
  });

  document.addEventListener('click', (e) => {
    const selBtn = e.target.closest('[data-sel-act]');
    if (selBtn && activeSelection) {
      e.preventDefault();
      e.stopPropagation();
      const info = activeSelection;
      const actName = selBtn.dataset.selAct;
      removeBar();
      window.getSelection()?.removeAllRanges();
      if (actName === 'quote') {
        const q = s.addQuote({
          message_id: info.message_id,
          author: info.author,
          excerpt: info.excerpt,
          comment: '',
        });
        if (q) showCommentPop(q, info.rect);
      } else if (actName === 'side') {
        s.openSideChat({
          message_id: info.message_id,
          author: info.author,
          excerpt: info.excerpt,
          comment: '',
        });
      }
      return;
    }

    const cBtn = e.target.closest('[data-comment-act]');
    if (cBtn) {
      e.preventDefault();
      e.stopPropagation();
      const op = cBtn.dataset.commentAct;
      if (op === 'save') saveInlineComment();
      else if (op === 'delete') {
        if (activeQuoteId) s.removeQuote(activeQuoteId);
        removeComment();
      } else {
        removeComment();
      }
    }
  });

  $('#feed')?.addEventListener('scroll', () => {
    if (barEl) removeBar();
  }, { passive: true });
}
