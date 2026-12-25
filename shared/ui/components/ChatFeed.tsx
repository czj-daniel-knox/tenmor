import React, { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { elapsed, shortTime, statusLabel } from '../lib/helpers.ts';
import { Avatar, BrandLogo, Icon } from '../lib/icons.tsx';
import { renderProseHtml } from '../lib/markdown.ts';
import { FileLine } from '../lib/policy-ui.tsx';
import { useStoreState, type StudioStore } from '../store.ts';
import type { ChatMessage, Connection, Participant, RunOverview } from '../types.ts';
import { OutlineRail } from './OutlineRail.tsx';
import { SelectionOverlay } from './SelectionOverlay.tsx';

const ProseHtml = memo<{ html: string; className?: string }>(({ html, className = 'prose' }) => (
  <div className={className} dangerouslySetInnerHTML={{ __html: html }} />
));

const ProgressBlock = memo<{ store: StudioStore; run: RunOverview }>(({ store, run }) => {
  const work = run.tasks.filter((t) => t.phase === 'work');
  const pool = work.length ? work : run.tasks;
  const count = pool.filter((t) => t.status === 'completed').length;
  const current = run.tasks.find((t) => t.status === 'running' || t.status === 'attention');
  const waiting = run.status === 'attention';
  const active = ['running', 'attention'].includes(run.status);
  const ok = run.status === 'completed';
  const duration = elapsed(run.created_at, run.ended_at);
  const summary = waiting
    ? '待我处理' + (current ? ' · ' + current.name : '')
    : active
      ? (current ? `正在协作 · ${current.name} · ${current.title}` : '正在协作')
      : ok
        ? (run.evidence?.verified ? '交付已核验' : '协作完成')
        : statusLabel(run.status);
  const meta = pool.length > 1 ? ` · ${count}/${pool.length} 项完成` : ok && duration ? ` · ${duration}` : '';

  const openRun = () => {
    store.setState({ runFilter: run.id === store.runs[0]?.id ? '' : run.id });
    store.showPanel('activity');
  };

  return (
    <div className="run-block">
      <button
        type="button"
        className={`run-link ${!ok && !active ? 'warn' : ''}`}
        data-a="show-run"
        data-v={run.id}
        onClick={openRun}
      >
        {waiting ? (
          <Icon name="CircleHelp" size={15} className="warn" />
        ) : active ? (
          <Icon name="LoaderCircle" size={15} className="spin" />
        ) : (
          <Icon name={ok ? 'CircleCheck' : 'TriangleAlert'} size={15} />
        )}
        <span className="clip">{summary + meta}</span>
        <Icon name="ChevronRight" size={13} />
      </button>
      {work.length > 0 && (
        <div className="plan-steps">
          {work.slice(0, 5).map((t) => (
            <button
              key={t.id}
              type="button"
              className={`plan-step ${t.status}`}
              data-a="task"
              data-v={t.id}
              onClick={() => store.showPanel('activity', t.id)}
            >
              <Icon
                name={
                  t.status === 'running'
                    ? 'LoaderCircle'
                    : t.status === 'completed'
                      ? 'Check'
                      : t.status === 'failed' || t.status === 'attention'
                        ? 'TriangleAlert'
                        : 'Clock'
                }
                size={12}
                className={t.status === 'running' ? 'spin' : ''}
              />
              <b className="clip">{t.name}</b>
              <span className="clip">{t.title}</span>
              <small>{statusLabel(t.status)}</small>
            </button>
          ))}
          {work.length > 5 && (
            <button type="button" className="plan-step more" data-a="show-run" data-v={run.id} onClick={openRun}>
              <small>另有 {work.length - 5} 项任务，点击查看全部</small>
            </button>
          )}
        </div>
      )}
    </div>
  );
});

const MessageItem = memo<{
  store: StudioStore;
  msg: ChatMessage;
  prev?: ChatMessage;
  members: Participant[];
  connections: Connection[];
  marked: boolean;
  isRunningMine: boolean;
  isEditing: boolean;
  isLocated: boolean;
}>(({ store, msg: m, prev, members, connections, marked, isRunningMine, isEditing, isLocated }) => {
  const mine = m.sender === 'user';
  const memoMsg = m.kind === 'memo';
  const who =
    m.display_name ||
    ({ user: '你', antigravity: 'Antigravity', codex: 'Codex', system: '协作室' }[m.sender] || m.sender);
  const first = !mine && (prev?.sender !== m.sender || prev?.participant_id !== m.participant_id || prev?.run_id !== m.run_id);
  const kind = mine ? 'mine' : m.sender === 'system' ? 'system-msg' : 'agent';
  const canFork = m.sender !== 'system';
  const raw = m.summary || m.title || '';
  const isLong = !isEditing && (raw.length > 3200 || raw.split('\n').length > 68);
  const showTitleLine =
    !mine && !!m.title && !!m.summary && m.title.trim() !== m.summary.trim() && !m.summary.trim().startsWith('#');

  const [expandedLong, setExpandedLong] = useState(false);
  const [copied, setCopied] = useState(false);
  const [editValue, setEditValue] = useState(raw);
  const editRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (isEditing) {
      setEditValue(raw);
      requestAnimationFrame(() => {
        const el = editRef.current;
        if (el) {
          el.style.height = 'auto';
          el.style.height = `${Math.min(184, Math.max(42, el.scrollHeight))}px`;
          el.focus();
          el.setSelectionRange(el.value.length, el.value.length);
        }
      });
    }
  }, [isEditing, raw]);

  const proseHtml = useMemo(() => (mine ? '' : renderProseHtml(raw)), [mine, raw]);
  const verifyHtml = useMemo(() => (!mine && m.verification ? renderProseHtml(m.verification) : ''), [mine, m.verification]);
  const nextHtml = useMemo(() => (!mine && m.next_step ? renderProseHtml(m.next_step) : ''), [mine, m.next_step]);

  const handleCopy = async () => {
    await store.copy(m.summary || '');
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  const handleQuote = () => {
    const author = mine ? '你' : (m.display_name || m.sender);
    const plain = String(m.summary || '')
      .replace(/\[([^\]]+)\]\(file:\/\/\/[^)]+\)/g, '$1')
      .replace(/```[\s\S]*?```/g, '[代码片段]')
      .replace(/\s+/g, ' ')
      .trim();
    store.addQuote({ message_id: m.id, author, excerpt: plain.slice(0, 480), comment: '' });
    store.composerEl?.focus();
  };

  return (
    <div className={`msg-slot${isLocated ? ' located' : ''}`} data-key={m.id}>
      <article
        className={`message ${kind} ${memoMsg ? 'memo' : ''} ${isRunningMine ? 'running-mine' : ''} ${isEditing ? 'editing-mine' : ''} ${!mine && !first ? 'continued' : ''}`}
        data-msg={m.id}
      >
        {first && (
          <header>
            {m.sender === 'system' ? (
              <BrandLogo size={18} />
            ) : (
              <Avatar agent={m} size={21} members={members} connections={connections} />
            )}
            <b>{who}</b>
            {m.model && <span className="model-hint clip">{m.model}</span>}
          </header>
        )}

        {memoMsg && (
          <div className="memo-mark">
            <Icon name="StickyNote" size={13} /> 仅备忘
          </div>
        )}

        {Array.isArray(m.quotes) && m.quotes.length > 0 && (
          <div className="msg-quotes">
            {m.quotes.map((q) => (
              <details className="msg-quote-item" key={q.id || q.excerpt.slice(0, 24)}>
                <summary>
                  <Icon name="Quote" size={12} />
                  <span className="clip">
                    {(q.author ? `${q.author}：` : '') + String(q.excerpt || '').replace(/\s+/g, ' ').slice(0, 72)}
                  </span>
                  {q.comment && <em className="quote-has-note">含批注</em>}
                </summary>
                <div className="msg-quote-body">
                  <p>{q.excerpt}</p>
                  {q.comment && <small>批注：{q.comment}</small>}
                </div>
              </details>
            ))}
          </div>
        )}

        {Array.isArray(m.attachments) && m.attachments.length > 0 && (
          <div className="file-chips">
            {m.attachments.map((a) =>
              typeof a === 'object' && a?.id ? (
                <button
                  key={a.id}
                  type="button"
                  className="chip with-label"
                  data-a="preview"
                  data-v={a.id}
                  aria-label={a.name}
                  data-tip={a.name}
                  onClick={() =>
                    store.api('preview', { id: store.id, attachment: a.id })
                      .then((att) => store.openModal({ kind: 'preview', attachment: att }))
                      .catch(store.fail)
                  }
                >
                  <Icon name="FileText" size={16} />
                  <span>{a.name}</span>
                </button>
              ) : null,
            )}
          </div>
        )}

        {isEditing ? (
          <div className="msg-edit-box">
            <textarea
              id="msg-edit-input"
              ref={editRef}
              data-msg={m.id}
              rows={3}
              aria-label="编辑消息内容"
              value={editValue}
              onChange={(e) => {
                setEditValue(e.target.value);
                e.target.style.height = 'auto';
                e.target.style.height = `${Math.min(184, Math.max(42, e.target.scrollHeight))}px`;
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') { e.preventDefault(); store.cancelEditMessage(); }
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  store.saveEditMessage(m.id, editValue).catch(store.fail);
                }
              }}
            />
            <div className="msg-edit-foot">
              <span className="msg-edit-tip">{memoMsg ? '原地更新备忘' : '保存后将分支重发'}</span>
              <div className="msg-edit-acts">
                <button type="button" className="msg-edit-cancel" data-a="edit-msg-cancel" onClick={store.cancelEditMessage}>
                  取消
                </button>
                <button
                  type="button"
                  className="msg-edit-save"
                  data-a="edit-msg-save"
                  data-v={m.id}
                  onClick={() => store.saveEditMessage(m.id, editValue).catch(store.fail)}
                >
                  {memoMsg ? '保存备忘' : '重新发送'}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <>
            {showTitleLine && <div className="msg-title">{m.title}</div>}
            {mine ? (
              <div className={`bubble${isLong && !expandedLong ? ' long' : ''}`}>{raw}</div>
            ) : (
              <ProseHtml html={proseHtml} className={`prose${isLong && !expandedLong ? ' long' : ''}`} />
            )}
            {isLong && (
              <button
                type="button"
                className="text-link with-label"
                data-a="expand"
                data-v={m.id}
                onClick={() => setExpandedLong((v) => !v)}
              >
                <Icon name="ChevronDown" size={16} />
                <span>{expandedLong ? '收起' : '展开全文'}</span>
              </button>
            )}
          </>
        )}

        {!mine && (verifyHtml || nextHtml) && (
          <div className="msg-meta">
            {verifyHtml && (
              <div>
                <b>核验与变更</b>
                <ProseHtml html={verifyHtml} />
              </div>
            )}
            {nextHtml && (
              <div>
                <b>下一步</b>
                <ProseHtml html={nextHtml} />
              </div>
            )}
          </div>
        )}

        {!mine && (m.files || []).slice(0, 4).map((f) => <FileLine key={f} store={store} file={f} />)}

        {!isEditing && (
          <footer>
            <time>{shortTime(m.timestamp)}</time>
            {m.edited_at && <span className="msg-edited-tag">已编辑</span>}
            {mine ? (
              <>
                <button
                  type="button"
                  className={`msg-act icon-btn${copied ? ' copied' : ''}`}
                  data-a="copy"
                  data-v={m.id}
                  aria-label="复制消息"
                  data-tip="复制消息"
                  onClick={() => handleCopy().catch(store.fail)}
                >
                  <Icon name={copied ? 'Check' : 'CopyClean'} size={14} />
                </button>
                {isRunningMine ? (
                  <button
                    type="button"
                    className="msg-recall-btn"
                    data-a="recall-edit"
                    data-v={m.id}
                    data-tip="停止当前任务并撤回至输入框重新编辑"
                    onClick={() => store.recallMessage(m.id).catch(store.fail)}
                  >
                    <Icon name="RotateCcw" size={13} />
                    <span>撤回重编</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="msg-act icon-btn"
                    data-a="edit-msg"
                    data-v={m.id}
                    aria-label={memoMsg ? '编辑备忘' : '编辑并重新发送'}
                    data-tip={memoMsg ? '编辑备忘' : '编辑并重新发送'}
                    onClick={() => store.startEditMessage(m.id)}
                  >
                    <Icon name="Pencil" size={14} />
                  </button>
                )}
              </>
            ) : (
              <>
                <button
                  type="button"
                  className={`msg-act icon-btn${copied ? ' copied' : ''}`}
                  data-a="copy"
                  data-v={m.id}
                  aria-label="复制消息"
                  data-tip="复制消息"
                  onClick={() => handleCopy().catch(store.fail)}
                >
                  <Icon name={copied ? 'Check' : 'CopyClean'} size={14} />
                </button>
                {canFork && (
                  <button
                    type="button"
                    className="msg-act icon-btn"
                    data-a="fork"
                    data-v={m.id}
                    aria-label="从此处分支新会话"
                    data-tip="从此处分支新会话"
                    onClick={() => store.forkFromMessage(m.id).catch(store.fail)}
                  >
                    <Icon name="ForkBranch" size={14} />
                  </button>
                )}
                <button
                  type="button"
                  className="msg-act icon-btn"
                  data-a="quote"
                  data-v={m.id}
                  aria-label="引用回复"
                  data-tip="引用回复"
                  onClick={handleQuote}
                >
                  <Icon name="QuoteClean" size={14} />
                </button>
                <button
                  type="button"
                  className={`msg-act icon-btn ${marked ? 'accent' : ''}`}
                  data-a="bookmark"
                  data-v={m.id}
                  aria-label={marked ? '取消书签' : '添加书签'}
                  data-tip={marked ? '取消书签' : '添加书签'}
                  onClick={() => store.toggleBookmark(m.id).catch(store.fail)}
                >
                  <Icon name={marked ? 'BookmarkSolid' : 'Bookmark'} size={14} />
                </button>
                {m.task_id && (
                  <button
                    type="button"
                    className="msg-act icon-btn"
                    data-a="task"
                    data-v={m.task_id}
                    aria-label="查看活动详情"
                    data-tip="查看活动详情"
                    onClick={() => store.showPanel('activity', m.task_id!)}
                  >
                    <Icon name="ListChecks" size={14} />
                  </button>
                )}
              </>
            )}
          </footer>
        )}
      </article>
    </div>
  );
});

export const ChatFeed: React.FC<{ store: StudioStore }> = ({ store }) => {
  const st = useStoreState(store);
  const feedRef = useRef<HTMLDivElement | null>(null);
  const historyRef = useRef<HTMLDivElement | null>(null);
  const pinnedRef = useRef(true);
  const changingScrollRef = useRef(false);
  const savedScrollMap = useRef(new Map<string, number>());
  const lastThreadIdRef = useRef('');

  const messages = st.room?.messages || [];
  const runs = st.room?.runs || [];
  const thread = st.room?.thread || null;
  const members = thread?.participants || [];
  const bookmarks = new Set(thread?.bookmarks || []);
  const activeRun = runs.find((r) => ['running', 'attention'].includes(r.status)) || null;

  useEffect(() => {
    store.feedEl = feedRef.current;
    store.scrollToBottomHandler = () => {
      pinnedRef.current = true;
      changingScrollRef.current = false;
      store.setState({ pinnedScroll: true });
      requestAnimationFrame(() => {
        const el = feedRef.current;
        if (el && pinnedRef.current) el.scrollTop = el.scrollHeight;
      });
    };
    store.scrollToMessageHandler = (msgId: string) => {
      const feed = feedRef.current;
      const hist = historyRef.current;
      if (!feed || !hist) return;
      const el = hist.querySelector<HTMLElement>(`[data-key="${CSS.escape(msgId)}"]`);
      if (!el) return;
      changingScrollRef.current = true;
      pinnedRef.current = false;
      const fRect = feed.getBoundingClientRect();
      const desired = feed.scrollTop + el.getBoundingClientRect().top - fRect.top - 24;
      const far = Math.abs(desired - feed.scrollTop) > feed.clientHeight * 1.65;
      const instant = far || !!store.state.config.reduce_motion || matchMedia('(prefers-reduced-motion: reduce)').matches;
      feed.scrollTo({ top: Math.max(0, desired), behavior: instant ? 'instant' : 'smooth' });
      setTimeout(() => { changingScrollRef.current = false; }, 480);
    };
    return () => {
      store.feedEl = null;
      store.scrollToBottomHandler = null;
      store.scrollToMessageHandler = null;
    };
  }, [store]);

  // 会话切换或消息更新时维护滚动位置
  useLayoutEffect(() => {
    const feed = feedRef.current;
    if (!feed) return;
    const tid = thread?.thread_id || '';
    if (tid !== lastThreadIdRef.current) {
      if (lastThreadIdRef.current && !pinnedRef.current) {
        savedScrollMap.current.set(lastThreadIdRef.current, feed.scrollTop);
      } else if (lastThreadIdRef.current) {
        savedScrollMap.current.delete(lastThreadIdRef.current);
      }
      lastThreadIdRef.current = tid;
      const prevTop = tid ? savedScrollMap.current.get(tid) : undefined;
      if (prevTop != null) {
        pinnedRef.current = false;
        feed.scrollTop = prevTop;
      } else {
        pinnedRef.current = true;
        feed.scrollTop = feed.scrollHeight;
      }
      return;
    }
    if (pinnedRef.current && !changingScrollRef.current) {
      feed.scrollTop = feed.scrollHeight;
    }
  }, [thread?.thread_id, st.roomResetSeq, messages.length, runs.length]);

  const handleHistoryClick = async (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const copyBtn = target.closest<HTMLButtonElement>('.code-copy');
    if (copyBtn) {
      const code = copyBtn.closest('.fence')?.querySelector('code')?.textContent || '';
      await store.copy(code).catch(store.fail);
      const labelSpan = copyBtn.querySelector('span') || copyBtn;
      const oldText = labelSpan.textContent || '复制代码';
      copyBtn.classList.add('copied');
      labelSpan.textContent = '已复制';
      setTimeout(() => {
        copyBtn.classList.remove('copied');
        labelSpan.textContent = oldText;
      }, 1400);
      return;
    }
    const localRef = target.closest<HTMLButtonElement>('button.local-ref[data-a="open-ref"]');
    if (localRef && localRef.dataset.v) {
      e.preventDefault();
      store.openFileInSidebar(localRef.dataset.v).catch(store.fail);
      return;
    }
    const link = target.closest<HTMLAnchorElement>('.prose a');
    if (link && store.bridge.openLink) {
      e.preventDefault();
      if (/^https?:/.test(link.protocol)) await store.bridge.openLink(link.href);
    }
  };

  const runsMap = new Map(runs.map((r) => [r.id, r]));
  const planned = new Set(messages.filter((m) => m.kind === 'plan').map((m) => m.run_id));
  const seenRuns = new Set<string>();

  const nodes: React.ReactNode[] = [];
  if (thread?.forked_from?.thread_id) {
    const src = thread.forked_from;
    const exists = st.threads.some((x) => x.thread_id === src.thread_id);
    nodes.push(
      <div className="msg-slot" data-key="fork-origin" key="fork-origin">
        <div className="fork-banner">
          <Icon name="ForkBranch" size={13} className="thin" />
          <span>
            已从
            {exists ? (
              <button type="button" data-a="room" data-v={src.thread_id} onClick={() => store.openRoom(src.thread_id).catch(store.fail)}>
                「{src.title || '原会话'}」
              </button>
            ) : (
              `「${src.title || '原会话'}」`
            )}
            分支
          </span>
        </div>
      </div>,
    );
  }
  if (messages.length >= 300 && !st.expanded) {
    nodes.push(
      <div className="msg-slot" data-key="more" key="more">
        <button
          type="button"
          className="compact with-label"
          data-a="older"
          data-v=""
          onClick={() => store.loadOlderMessages().catch(store.fail)}
        >
          <Icon name="History" size={16} />
          <span>加载更早的消息</span>
        </button>
      </div>,
    );
  }

  for (let idx = 0; idx < messages.length; idx += 1) {
    const m = messages[idx];
    const run = m.run_id ? runsMap.get(m.run_id) : undefined;
    const mine = m.sender === 'user';
    const isRunningMine =
      mine &&
      m.kind !== 'memo' &&
      m.kind !== 'supplement' &&
      !!activeRun &&
      ['running', 'attention'].includes(activeRun.status) &&
      m.run_id === activeRun.id;

    nodes.push(
      <MessageItem
        key={m.id}
        store={store}
        msg={m}
        prev={messages[idx - 1]}
        members={members}
        connections={st.connections}
        marked={bookmarks.has(m.id)}
        isRunningMine={isRunningMine}
        isEditing={mine && st.editingMsgId === m.id}
        isLocated={st.locatedMsgId === m.id}
      />,
    );

    if (
      run &&
      run.status !== 'withdrawn' &&
      !seenRuns.has(run.id) &&
      !run.from_task &&
      !(run.status === 'completed' && run.tasks.length <= 1)
    ) {
      if (!planned.has(run.id) || m.kind === 'plan') {
        seenRuns.add(run.id);
        nodes.push(
          <div className="progress-slot" data-key={run.id} key={`run:${run.id}`}>
            <ProgressBlock store={store} run={run} />
          </div>,
        );
      }
    }
  }

  for (const r of [...runs].reverse()) {
    if (!seenRuns.has(r.id) && r.from_task && ['running', 'attention'].includes(r.status)) {
      nodes.push(
        <div className="progress-slot" data-key={r.id} key={`run:${r.id}`}>
          <ProgressBlock store={store} run={r} />
        </div>,
      );
    }
  }

  return (
    <>
      <div
        id="feed"
        ref={feedRef}
        className="scroll"
        onScroll={(e) => {
          const el = e.currentTarget;
          const atBottom = el.scrollHeight - el.clientHeight - el.scrollTop < 65;
          pinnedRef.current = atBottom;
          if (atBottom !== store.state.pinnedScroll) {
            store.setState({ pinnedScroll: atBottom });
          }
        }}
      >
        <div id="history" ref={historyRef} onClick={(e) => handleHistoryClick(e).catch(store.fail)}>
          {st.connectError && !messages.length ? (
            <div className="empty-mini">
              <Icon name="Unplug" size={26} />
              <b>未连接到协作室</b>
              <button
                type="button"
                className="outline with-label"
                data-a="reconnect"
                data-v=""
                onClick={() => location.reload()}
              >
                <Icon name="RefreshCw" size={16} />
                <span>重试</span>
              </button>
            </div>
          ) : (
            nodes
          )}
        </div>
      </div>
      <OutlineRail store={store} feedRef={feedRef} historyRef={historyRef} />
      <SelectionOverlay store={store} />
    </>
  );
};
