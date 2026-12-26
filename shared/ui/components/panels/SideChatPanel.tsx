import React, { useState } from 'react';
import { Avatar, DuotoneIcon, Icon } from '../../lib/icons.tsx';
import { renderProseHtml } from '../../lib/markdown.ts';
import { useStoreState, type StudioStore } from '../../store.ts';

export const SideChatBody: React.FC<{ store: StudioStore }> = ({ store }) => {
  const st = useStoreState(store);
  const sc = st.sideChat || { items: [], selection: null, member_id: '' };
  const sel = sc.selection;
  const items = sc.items || [];
  const isEmpty = !items.length && !sel && !st.sideAsking;

  return (
    <div className={`side-chat-wrap ${isEmpty ? 'is-empty' : ''}`}>
      {sel && (
        <div className="side-context-card">
          <div className="side-context-head">
            <span>
              <Icon name="Quote" size={12} /> 选中片段{sel.author ? ` · ${sel.author}` : ''}
            </span>
            <button
              type="button"
              className="tiny icon-btn"
              data-a="side-drop-sel"
              data-tip="移除引用"
              onClick={() => {
                if (st.sideChat) store.setState({ sideChat: { ...st.sideChat, selection: null } });
              }}
            >
              <Icon name="X" size={12} />
            </button>
          </div>
          <div className="side-context-body">{sel.excerpt}</div>
          {sel.comment && <div className="side-context-note">批注：{sel.comment}</div>}
        </div>
      )}

      {isEmpty ? (
        <div className="side-empty">
          <div className="side-empty-ico">
            <DuotoneIcon name="MessageCircle" size={22} />
          </div>
          <b>侧边聊天</b>
          <span>独立追问，不写入主对话</span>
        </div>
      ) : (
        <div className="side-messages">
          {items.map((it) =>
            it.role === 'user' ? (
              <div className="side-msg user" key={it.id}>
                <div className="side-bubble">{it.text}</div>
              </div>
            ) : (
              <div className="side-msg bot" key={it.id}>
                <div className="side-msg-head">
                  <Avatar agent={it} size={18} members={store.members} connections={st.connections} />
                  <b>{it.member_name || 'Agent'}</b>
                  {it.model && <small className="clip">{it.model}</small>}
                </div>
                <div className="prose side-prose" dangerouslySetInnerHTML={{ __html: renderProseHtml(it.text) }} />
                <div className="side-msg-actions">
                  <button
                    type="button"
                    className="tiny icon-btn"
                    data-a="side-copy"
                    data-v={it.id}
                    data-tip="复制回答"
                    onClick={() => store.copy(it.text).catch(store.fail)}
                  >
                    <Icon name="CopyClean" size={13} />
                  </button>
                  <button
                    type="button"
                    className="compact with-label"
                    data-a="side-to-main"
                    data-v={it.id}
                    data-tip="引用到主对话"
                    onClick={(e) => {
                      e.stopPropagation();
                      store.addQuote({
                        message_id: '',
                        author: `${it.member_name || '侧边追问'}（侧边结论）`,
                        excerpt: it.text.slice(0, 1200),
                        comment: '',
                      });
                      store.notice('已引用到主对话输入框');
                      store.composerEl?.focus();
                    }}
                  >
                    <Icon name="QuoteClean" size={13} />
                    <span>引用到主对话</span>
                  </button>
                </div>
              </div>
            ),
          )}
          {st.sideAsking && (
            <div className="side-msg bot">
              <div className="side-loading">
                <Icon name="LoaderCircle" size={14} className="spin" />
                <span>思考中…</span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const SideChatFooter: React.FC<{ store: StudioStore }> = ({ store }) => {
  const st = useStoreState(store);
  const [text, setText] = useState('');
  const sc = st.sideChat || { items: [], selection: null, member_id: '' };
  const eligible = store.members.filter((p) => ['codex', 'pi', 'api'].includes(p.kind));
  const active =
    eligible.find((p) => p.id === sc.member_id) ||
    eligible.find((p) => p.id === st.room?.thread?.lead_id) ||
    eligible[0] ||
    null;
  const hasAny = Boolean(sc.items?.length || sc.selection);

  const send = async () => {
    const ok = await store.askSideChat(text);
    if (ok) setText('');
  };

  return (
    <div className="task-box side-box">
      <textarea
        id="side-input"
        rows={2}
        placeholder="继续提问…"
        disabled={st.sideAsking}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            send().catch(store.fail);
          }
        }}
      />
      <div className="side-box-bar">
        {hasAny ? (
          <button
            type="button"
            className="tiny icon-btn"
            data-a="side-clear"
            data-tip="清空侧边聊天"
            onClick={() => store.clearSideChat().catch(store.fail)}
          >
            <Icon name="Trash2" size={14} />
          </button>
        ) : (
          <span />
        )}
        <div className="inline">
          <button
            type="button"
            className="side-member-btn"
            data-a="side-member-menu"
            data-tip="切换侧边回答成员"
            disabled={!eligible.length}
            onClick={(e) => store.openMenuPopover('side-member', e.currentTarget, {}, { triggerKey: 'side-member:' })}
          >
            {active ? <Avatar agent={active} size={16} members={store.members} connections={st.connections} /> : <Icon name="Users" size={14} />}
            <span className="clip">{active ? active.name : '无可用成员'}</span>
            <Icon name="ChevronDown" size={12} />
          </button>
          <button
            type="button"
            className="send icon-btn"
            data-a="side-send"
            data-tip="发送"
            disabled={st.sideAsking || !text.trim()}
            onClick={() => send().catch(store.fail)}
          >
            <Icon name="ArrowUp" size={16} />
          </button>
        </div>
      </div>
    </div>
  );
};
