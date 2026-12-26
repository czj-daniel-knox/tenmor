import React, { useEffect, useRef, useState } from 'react';
import { statusLabel, whenText } from '../../lib/helpers.ts';
import { Avatar, EmptyMini, Icon } from '../../lib/icons.tsx';
import { useStoreState, type StudioStore } from '../../store.ts';
import type { MessageSearchHit } from '../../types.ts';

function HighlightSnippet({ text, terms }: { text: string; terms: string[] }) {
  const cleanTerms = [...new Set(terms.filter(Boolean))].sort((a, b) => b.length - a.length);
  if (!cleanTerms.length || !text) return <>{text}</>;
  const escaped = cleanTerms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = text.split(re);
  return (
    <>
      {parts.map((part, idx) =>
        idx % 2 === 1 ? (
          <mark className="fts-mark" key={idx}>{part}</mark>
        ) : (
          <React.Fragment key={idx}>{part}</React.Fragment>
        ),
      )}
    </>
  );
}

const QUICK_CMDS = [
  { id: 'create-unassigned', icon: 'Inbox', name: '新建无项目归属会话', keys: 'new unassigned 自由 闲聊' },
  { id: 'diff', icon: 'FileDiff', name: '查看工作区变更与 Diff 批注', keys: 'diff git review 变更 批注' },
  { id: 'tab-context', icon: 'BookOpen', name: '打开共享状态卡与项目规则', keys: 'context rules agents 状态卡 规则' },
  { id: 'members', icon: 'Users', name: '管理本次会话成员与主 Agent', keys: 'members lead 成员 主控' },
  { id: 'usage', icon: 'Activity', name: '查看多引擎剩余额度', keys: 'usage quota 额度 用量' },
  { id: 'settings', icon: 'Settings', name: '打开协作室设置', keys: 'settings config 设置' },
];

export const SearchPaletteModal: React.FC<{ store: StudioStore; filter?: string }> = ({ store, filter }) => {
  const st = useStoreState(store);
  const [query, setQuery] = useState('');
  const [includeArchived, setIncludeArchived] = useState(filter === 'archive');
  const [ftsHits, setFtsHits] = useState<MessageSearchHit[]>([]);
  const [ftsLoading, setFtsLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const seqRef = useRef(0);

  useEffect(() => {
    inputRef.current?.focus();
    if (!filter) {
      store.api('pending.list').then((list) => store.setState({ pending: list || [] })).catch(() => {});
    }
  }, [filter, store]);

  // 防抖触发后端 SQLite FTS5 全文检索跨会话聊天正文
  useEffect(() => {
    if (filter) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setFtsHits([]);
      setFtsLoading(false);
      return;
    }
    const seq = ++seqRef.current;
    setFtsLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await store.searchMessages(trimmed, { limit: 24, includeArchived });
        if (seq !== seqRef.current) return;
        setFtsHits(res);
      } catch {
        if (seq === seqRef.current) setFtsHits([]);
      } finally {
        if (seq === seqRef.current) setFtsLoading(false);
      }
    }, 140);
    return () => clearTimeout(timer);
  }, [query, includeArchived, filter, store]);

  const q = query.trim().toLowerCase();

  const runQuickCmd = async (cmdId: string) => {
    store.closeAll();
    if (cmdId === 'create-unassigned') await store.createRoom('', { unassigned: true });
    else if (cmdId === 'diff') store.togglePanel('diff');
    else if (cmdId === 'tab-context') store.showPanel('context');
    else if (cmdId === 'members') { await store.ensureRoom(); store.openModal({ kind: 'members' }); }
    else if (cmdId === 'usage') store.openUsageModal();
    else if (cmdId === 'settings') store.openSettings('general');
  };

  if (filter) {
    const list = st.threads.filter(
      (t) =>
        !!t.archived === (filter === 'archive') &&
        (filter === 'attention'
          ? st.attentionIds.has(t.thread_id) || ['attention', 'quota', 'failed', 'partial', 'paused'].includes(t.status)
          : filter === 'running'
            ? t.status === 'running'
            : true) &&
        `${t.title} ${t.workspace}`.toLowerCase().includes(q),
    );
    return (
      <>
        <div className="search-box">
          <Icon name="Search" size={16} />
          <input
            id="query"
            ref={inputRef}
            autoComplete="off"
            placeholder="搜索会话标题或项目"
            aria-label="搜索会话标题或项目"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                document.querySelector<HTMLButtonElement>('#results button')?.click();
              }
            }}
          />
        </div>
        <div id="results">
          {list.length > 0 ? (
            list.map((t) => (
              <button
                key={t.thread_id}
                type="button"
                className="row"
                data-a={t.archived ? 'restore-room' : 'room'}
                data-v={t.thread_id}
                onClick={() =>
                  (t.archived ? store.patchThread(t.thread_id, { archived: false }) : store.openRoom(t.thread_id)).catch(store.fail)
                }
              >
                <Icon name={t.archived ? 'ArchiveRestore' : 'MessageSquare'} size={16} />
                <span className="grow clip">{t.title}</span>
                <small>{t.archived ? '恢复' : whenText(t.updated_at)}</small>
              </button>
            ))
          ) : (
            <EmptyMini icon="Search" title="没有匹配的结果" />
          )}
        </div>
      </>
    );
  }

  const pend = (st.pending || []).filter((p) => `${p.thread_title} ${p.task_title} ${p.member_name} ${p.detail || ''}`.toLowerCase().includes(q));
  const rooms = st.threads.filter((t) => (includeArchived || !t.archived) && `${t.title} ${t.workspace}`.toLowerCase().includes(q)).slice(0, 8);
  const mems = q ? store.members.filter((m) => m.name.toLowerCase().includes(q)) : [];
  const cmds = QUICK_CMDS.filter((c) => `${c.name} ${c.keys}`.toLowerCase().includes(q));
  const hasAnything = pend.length > 0 || rooms.length > 0 || mems.length > 0 || cmds.length > 0 || ftsHits.length > 0 || ftsLoading;

  return (
    <>
      <div className="search-box">
        <Icon name="Search" size={16} />
        <input
          id="query"
          ref={inputRef}
          autoComplete="off"
          placeholder="搜索会话、聊天正文全文（FTS5）、待处理项或操作…"
          aria-label="搜索会话、聊天正文或操作"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              document.querySelector<HTMLButtonElement>('#results button')?.click();
            }
          }}
        />
        {query.trim() && (
          <button
            type="button"
            className={`fts-arch-toggle${includeArchived ? ' on' : ''}`}
            data-tip="是否包含已归档会话"
            onClick={() => setIncludeArchived((v) => !v)}
          >
            <Icon name="Archive" size={12} />
            <span>含归档</span>
          </button>
        )}
      </div>

      <div id="results">
        {q && (
          <>
            <div className="palette-group">
              <span>跨会话聊天全文匹配</span>
              {ftsLoading ? <small className="fts-count">检索中…</small> : ftsHits.length > 0 ? <small className="fts-count">{ftsHits.length} 条</small> : null}
            </div>
            {ftsHits.map((hit) => (
              <button
                key={`${hit.thread_id}:${hit.message_id}`}
                type="button"
                className="fts-hit-row"
                data-a="fts-jump"
                data-v={`${hit.thread_id}:${hit.message_id}`}
                onClick={() => store.jumpToMessage(hit.thread_id, hit.message_id).catch(store.fail)}
              >
                <div className="fts-hit-head">
                  <Icon name={hit.kind === 'memo' ? 'StickyNote' : 'MessageSquare'} size={13} />
                  <strong className="clip">{hit.thread_title}</strong>
                  {hit.project_name && <span className="fts-proj-tag clip">{hit.project_name}</span>}
                  {hit.archived && <span className="fts-proj-tag">已归档</span>}
                  <span className="grow" />
                  <small>{whenText(hit.timestamp)}</small>
                </div>
                <div className="fts-hit-snippet">
                  <span className="fts-sender">{hit.sender === 'user' ? '你' : (hit.display_name || hit.sender)}：</span>
                  <HighlightSnippet text={hit.snippet} terms={hit.terms} />
                </div>
              </button>
            ))}
            {!ftsLoading && ftsHits.length === 0 && (
              <p className="hint fts-none">未在全部历史聊天正文中命中「{query.trim()}」</p>
            )}
          </>
        )}

        {pend.length > 0 && (
          <>
            <div className="palette-group">待我处理</div>
            {pend.slice(0, 5).map((p) => (
              <button
                key={`${p.thread_id}:${p.task_id}`}
                type="button"
                className="pending-card"
                data-a="jump-task"
                data-v={`${p.thread_id}:${p.task_id}`}
                onClick={async () => {
                  store.closeAll();
                  if (p.thread_id !== store.id) await store.openRoom(p.thread_id);
                  store.showPanel('activity', p.task_id);
                }}
              >
                <Avatar agent={p} size={22} members={store.members} connections={st.connections} />
                <div className="grow">
                  <strong>{p.thread_title} · {p.member_name}</strong>
                  <small>{p.task_title}{p.detail ? ` — ${p.detail}` : ''}</small>
                </div>
                <small className="warn">{statusLabel(p.status)}</small>
              </button>
            ))}
          </>
        )}

        {rooms.length > 0 && (
          <>
            <div className="palette-group">最近会话</div>
            {rooms.map((t) => (
              <button
                key={t.thread_id}
                type="button"
                className="row"
                data-a="room"
                data-v={t.thread_id}
                onClick={() => store.openRoom(t.thread_id).catch(store.fail)}
              >
                <Icon name="MessageSquare" size={16} />
                <span className="grow clip">{t.title}</span>
                <small>{whenText(t.updated_at)}</small>
              </button>
            ))}
          </>
        )}

        {mems.length > 0 && (
          <>
            <div className="palette-group">当前会话成员（点击 @ 提及）</div>
            {mems.map((m) => (
              <button
                key={m.id}
                type="button"
                className="row"
                data-a="mention"
                data-v={m.id}
                onClick={() => {
                  store.closeAll();
                  store.insertText(`@${m.name} `);
                }}
              >
                <Avatar agent={m} size={19} members={store.members} connections={st.connections} />
                <span className="grow clip">@{m.name}</span>
                <small>{m.kind === 'api' ? 'API 顾问' : '本地'}</small>
              </button>
            ))}
          </>
        )}

        {cmds.length > 0 && (
          <>
            <div className="palette-group">快捷操作</div>
            {cmds.map((c) => (
              <button key={c.id} type="button" className="row" data-a={c.id} onClick={() => runQuickCmd(c.id).catch(store.fail)}>
                <Icon name={c.icon} size={16} />
                <span className="grow clip">{c.name}</span>
              </button>
            ))}
          </>
        )}

        {!hasAnything && <EmptyMini icon="Search" title="没有匹配的结果" />}
      </div>
    </>
  );
};
