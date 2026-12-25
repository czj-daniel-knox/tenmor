import React, { useEffect, useMemo, useState } from 'react';
import { formatBytes, statusLabel, whenText } from '../../lib/helpers.ts';
import { Avatar, EmptyMini, Icon } from '../../lib/icons.tsx';
import { useStoreState, type StudioStore } from '../../store.ts';
import type { MaterialMeta, ProjectRuleFile, RoomData, WatchItem } from '../../types.ts';
import { buildOutlineEntries } from '../OutlineRail.tsx';

export const ConfirmModal: React.FC<{
  store: StudioStore;
  detail: string;
  yesLabel: string;
  onConfirm: () => Promise<void> | void;
}> = ({ store, detail, yesLabel, onConfirm }) => (
  <>
    <p>{detail}</p>
    <div className="buttons">
      <button type="button" className="outline with-label" data-a="close-dialog" onClick={store.closeModal}>
        <span>取消</span>
      </button>
      <button
        type="button"
        className="primary with-label"
        data-a="confirm"
        onClick={async () => {
          store.closeModal();
          try { await onConfirm(); } catch (e) { store.fail(e); }
        }}
      >
        <span>{yesLabel}</span>
      </button>
    </div>
  </>
);

export const RenameModal: React.FC<{
  store: StudioStore;
  title: string;
  initialValue: string;
  onSubmit: (val: string) => Promise<void> | void;
}> = ({ store, title, initialValue, onSubmit }) => {
  const [val, setVal] = useState(initialValue);
  return (
    <form
      id="rename-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const trimmed = val.trim();
        if (!trimmed) return;
        store.closeModal();
        try { await onSubmit(trimmed); } catch (err) { store.fail(err); }
      }}
    >
      <input
        id="rename"
        autoComplete="off"
        placeholder={title}
        aria-label={title}
        value={val}
        onChange={(e) => setVal(e.target.value)}
        autoFocus
      />
      <div className="buttons">
        <button type="submit" className="primary">保存</button>
      </div>
    </form>
  );
};

export const PendingCenterModal: React.FC<{ store: StudioStore }> = ({ store }) => {
  const st = useStoreState(store);
  const list = st.pending || [];
  if (!list.length) {
    return <EmptyMini icon="CircleCheck" title="所有协作项均已处理" note="当有权限审批、材料确认、受阻或限流项时，会集中显示在这里。" />;
  }
  return (
    <>
      {list.map((p) => (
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
          <Avatar agent={p} size={24} members={store.members} connections={st.connections} />
          <div className="grow">
            <div className="pending-card-head">
              <strong>{p.thread_title}</strong>
              <span className="member-chip">{p.member_name}</span>
              <span className={`status-pill ${p.status}`}>{statusLabel(p.status)}</span>
            </div>
            <small>{p.task_title}</small>
            {p.detail && <small className="warn">{p.detail}</small>}
          </div>
          <small>{whenText(p.updated_at)}</small>
        </button>
      ))}
    </>
  );
};

export const OutlineDialogModal: React.FC<{ store: StudioStore }> = ({ store }) => {
  const st = useStoreState(store);
  const [query, setQuery] = useState('');
  const [onlyMarked, setOnlyMarked] = useState(false);

  const messages = st.room?.messages || [];
  const bookmarks = st.room?.thread?.bookmarks || [];
  const rows = useMemo(() => buildOutlineEntries(messages, bookmarks), [messages, bookmarks]);

  const searchMap = useMemo(() => {
    const grouped = new Map<string, string[]>();
    let parent = '';
    for (const m of messages) {
      if (m.sender === 'user') parent = m.id;
      if (m.sender === 'system') continue;
      const value = String(m.summary || m.title || '');
      if (parent) {
        const arr = grouped.get(parent) || [];
        arr.push(value);
        grouped.set(parent, arr);
      }
      if (parent !== m.id && bookmarks.includes(m.id)) grouped.set(m.id, [value]);
    }
    return new Map(
      [...grouped].map(([id, parts]) => {
        const value = parts.join(' ');
        return [id, { value, match: value.toLowerCase() }];
      }),
    );
  }, [messages, bookmarks]);

  const q = query.trim().toLowerCase();
  const items = rows.flatMap((v) => {
    if (onlyMarked && !v.marked) return [];
    if (!q || `${v.title} ${v.preview}`.toLowerCase().includes(q)) return [v];
    const full = searchMap.get(v.id);
    const index = full ? full.match.indexOf(q) : -1;
    if (index >= 0 && full) {
      return [
        {
          ...v,
          preview: `${index > 32 ? '…' : ''}${full.value.slice(Math.max(0, index - 32), index + q.length + 96).replace(/\s+/g, ' ')}`,
        },
      ];
    }
    return [];
  });

  return (
    <>
      <div className="search-box">
        <Icon name="Search" size={16} />
        <input
          id="query"
          autoComplete="off"
          placeholder="查找本会话中的提问与答复"
          aria-label="查找本会话中的提问与答复"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoFocus
        />
      </div>
      <div className="outline-tabs">
        <button type="button" aria-pressed={!onlyMarked} onClick={() => setOnlyMarked(false)}>全部</button>
        <button type="button" aria-pressed={onlyMarked} onClick={() => setOnlyMarked(true)}>书签</button>
      </div>
      <div id="results">
        <div className="outline-list">
          {items.length > 0 ? (
            items.map((it) => (
              <button
                key={it.id}
                type="button"
                className="outline-entry"
                data-a="jump"
                data-v={it.id}
                onClick={() => {
                  store.closeAll();
                  store.highlightMessage(it.id);
                }}
              >
                <Icon name={it.marked ? 'BookmarkCheck' : 'MessageSquare'} size={15} className={it.marked ? 'accent' : ''} />
                <strong className="clip">{it.title}</strong>
                <time>{it.when}</time>
                <span className="clip">{it.preview}</span>
              </button>
            ))
          ) : (
            <p className="hint">没有匹配的消息</p>
          )}
        </div>
      </div>
    </>
  );
};

export const FileSearchModal: React.FC<{ store: StudioStore }> = ({ store }) => {
  const [query, setQuery] = useState('');
  const [files, setFiles] = useState<Array<{ path: string }>>([]);

  useEffect(() => {
    let cancelled = false;
    store.api('files', { id: store.id, query: query.trim() })
      .then((res) => { if (!cancelled) setFiles(res || []); })
      .catch(store.fail);
    return () => { cancelled = true; };
  }, [query, store]);

  return (
    <>
      <div className="search-box">
        <Icon name="Search" size={16} />
        <input id="query" autoComplete="off" placeholder="搜索文件名" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
      </div>
      <div id="results">
        {files.length > 0 ? (
          files.map((f) => (
            <button
              key={f.path}
              type="button"
              className="row"
              data-a="pick-file"
              data-v={f.path}
              onClick={async () => {
                try {
                  await store.addMaterial(undefined, f.path);
                  store.closeAll();
                  store.composerEl?.focus();
                } catch (e) { store.fail(e); }
              }}
            >
              <Icon name="File" size={16} />
              <span className="grow clip">{f.path}</span>
            </button>
          ))
        ) : (
          <EmptyMini icon="Search" title="没有匹配的结果" />
        )}
      </div>
    </>
  );
};

export const SkillListModal: React.FC<{ store: StudioStore }> = ({ store }) => {
  const st = useStoreState(store);
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const list = st.skills.filter((v) => `${v.name} ${v.description}`.toLowerCase().includes(q));
  return (
    <>
      <div className="search-box">
        <Icon name="Search" size={16} />
        <input id="query" autoComplete="off" placeholder="搜索技能" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
      </div>
      <div id="results">
        {list.length > 0 ? (
          list.map((v) => (
            <button
              key={v.id}
              type="button"
              className="row"
              data-a="skill"
              data-v={v.id}
              onClick={() => {
                store.closeAll();
                store.insertText(`使用 $${v.name} 技能，`);
              }}
            >
              <Icon name="Sparkles" size={16} />
              <span className="grow clip">{v.name}</span>
              <small className="clip">{v.source}</small>
            </button>
          ))
        ) : (
          <EmptyMini icon="Search" title="没有匹配的结果" />
        )}
      </div>
    </>
  );
};

export const ReferenceThreadsModal: React.FC<{ store: StudioStore }> = ({ store }) => {
  const st = useStoreState(store);
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const list = st.threads.filter((t) => t.thread_id !== store.id && t.title.toLowerCase().includes(q));
  return (
    <>
      <div className="search-box">
        <Icon name="Search" size={16} />
        <input id="query" autoComplete="off" placeholder="按会话标题搜索" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
      </div>
      <div id="results">
        {list.length > 0 ? (
          list.map((t) => (
            <button
              key={t.thread_id}
              type="button"
              className="row"
              data-a="reference"
              data-v={t.thread_id}
              onClick={() =>
                store.api('room', { id: t.thread_id })
                  .then((room) => store.openModal({ kind: 'reference-messages', room }))
                  .catch(store.fail)
              }
            >
              <Icon name="History" size={16} />
              <span className="grow clip">{t.title}</span>
            </button>
          ))
        ) : (
          <EmptyMini icon="Search" title="没有匹配的结果" />
        )}
      </div>
    </>
  );
};

export const ReferenceMessagesModal: React.FC<{ store: StudioStore; room: RoomData }> = ({ store, room }) => {
  const [picked, setPicked] = useState<number[]>([]);
  return (
    <>
      <p className="hint">仅将勾选的内容作为附件加入当前会话。</p>
      {(room.messages || []).map((m, i) => (
        <label className="history-select" key={m.id}>
          <input
            name="references"
            type="checkbox"
            checked={picked.includes(i)}
            onChange={(e) => setPicked((prev) => (e.target.checked ? [...prev, i] : prev.filter((x) => x !== i)))}
          />
          <div>
            <b>{m.display_name || m.sender}</b> · {whenText(m.timestamp)}
            <p>{m.summary}</p>
          </div>
        </label>
      ))}
      <div className="buttons">
        <button
          type="button"
          className="primary with-label"
          data-a="use-ref"
          onClick={async () => {
            if (!picked.length) { store.notice('请先选择需要引用的消息'); return; }
            const text = picked.sort((a, b) => a - b).map((idx) => room.messages[idx]?.summary || '').join('\n\n');
            await store.addMaterial({ kind: 'reference', name: `${room.thread.title}.txt`, text });
            store.closeAll();
          }}
        >
          <Icon name="Check" size={16} />
          <span>确定引用</span>
        </button>
      </div>
    </>
  );
};

export const SnippetModal: React.FC<{ store: StudioStore }> = ({ store }) => {
  const [text, setText] = useState('');
  return (
    <>
      <textarea id="snippet" rows={9} placeholder="仅粘贴要共享的内容" value={text} onChange={(e) => setText(e.target.value)} autoFocus />
      <div className="buttons">
        <button
          type="button"
          className="primary with-label"
          data-a="use-text"
          onClick={async () => {
            if (!text.trim()) return;
            const isDiff = /^(diff --git|@@|--- )/m.test(text);
            await store.addMaterial({ kind: isDiff ? 'diff' : 'text', name: isDiff ? '变更.diff' : '文本片段.txt', text });
            store.closeAll();
          }}
        >
          <Icon name="Plus" size={16} />
          <span>添加文本</span>
        </button>
      </div>
    </>
  );
};

export const AttachmentPreviewModal: React.FC<{ attachment: MaterialMeta }> = ({ attachment: a }) => (
  <>
    <p className="hint">{formatBytes(a.bytes)}</p>
    {a.kind === 'image' ? (
      <img alt="附件" src={`data:${a.mime};base64,${a.data}`} />
    ) : a.kind === 'pdf' ? (
      <p>PDF 将作为文件发送，请先在本地核对原件。</p>
    ) : (
      <pre>{a.text}</pre>
    )}
  </>
);

export const ToolAddModal: React.FC<{ store: StudioStore }> = ({ store }) => {
  const [name, setName] = useState('');
  const [exe, setExe] = useState('');
  return (
    <>
      <label>
        应用名称
        <input id="tool-name" autoComplete="off" placeholder="如：Photoshop / Audition / Typora" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
      </label>
      <label>
        可执行程序 (.exe)
        <div className="exe-pick-row">
          <input id="tool-exe" autoComplete="off" placeholder="本机应用完整路径" value={exe} onChange={(e) => setExe(e.target.value)} />
          <button
            type="button"
            className="outline compact with-label"
            data-a="pick-tool-exe"
            onClick={() =>
              store.pickLocalFiles({ multi: false, title: '选择本地专业应用 (.exe)' })
                .then((files) => files[0] && setExe(files[0]))
                .catch(store.fail)
            }
          >
            <Icon name="FolderOpen" size={16} />
            <span>浏览…</span>
          </button>
        </div>
      </label>
      <p className="hint">仅用于「外部打开」指定产物，不会赋予 Agent 任意命令执行权限。</p>
      <div className="buttons">
        <button type="button" className="outline with-label" data-a="close-dialog" onClick={store.closeModal}><span>取消</span></button>
        <button
          type="button"
          className="primary with-label"
          data-a="tool-save-custom"
          onClick={async () => {
            if (!name.trim() || !exe.trim()) { store.notice('请填写应用名称与程序路径'); return; }
            const cfg = await store.api('tools.save', { addApp: { name: name.trim(), executable: exe.trim() } });
            store.setState({ localTools: cfg });
            store.closeModal();
            store.notice(`已登记本地应用 ${name.trim()}`);
          }}
        >
          <Icon name="Check" size={16} />
          <span>保存应用</span>
        </button>
      </div>
    </>
  );
};

export const HandoffModal: React.FC<{ store: StudioStore; packet: any }> = ({ store, packet: pkt }) => {
  const candidates: Array<{ id: string; name: string; kind: string }> = pkt.candidates || [];
  const [target, setTarget] = useState(candidates[0]?.id || '');
  const [text, setText] = useState(pkt.text || '');

  return (
    <>
      <p className="hint">原任务：{pkt.title}（原成员：{pkt.from_member} · {statusLabel(pkt.status)}）</p>
      <label className="stack">
        接收成员
        <div className="wb-filters" style={{ marginTop: 4 }}>
          {candidates.map((c) => (
            <button
              key={c.id}
              type="button"
              className={`wb-chip ${target === c.id ? 'on' : ''}`}
              onClick={() => setTarget(c.id)}
            >
              {c.name}{c.kind === 'api' ? '（API · 需确认材料）' : ''}
            </button>
          ))}
        </div>
      </label>
      <label className="stack">
        交接内容（发送前可自由删改）
        <textarea id="handoff-text" rows={8} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
      </label>
      <div className="buttons">
        <button type="button" className="outline with-label" data-a="close-dialog" onClick={store.closeModal}><span>取消</span></button>
        <button
          type="button"
          className="primary with-label"
          data-a="handoff-send"
          onClick={async () => {
            if (!target || !text.trim()) { store.notice('请选择接收成员并填写交接内容'); return; }
            store.closeModal();
            await store.api('send', { id: store.id, target, text: text.trim(), ignore_mention: true });
            store.showPanel('activity');
            store.notice('已交接给替代成员执行');
          }}
        >
          <Icon name="ArrowUp" size={16} />
          <span>确认转交</span>
        </button>
      </div>
    </>
  );
};

export const WorktreeApplyModal: React.FC<{ store: StudioStore; worktreeId: string; preview: any }> = ({
  store,
  worktreeId,
  preview: prev,
}) => (
  <>
    {prev.overlap?.length ? (
      <div className="notice">主工作区以下文件有未提交改动，无法自动覆盖：{prev.overlap.join('、')}</div>
    ) : prev.error ? (
      <div className="notice">{prev.error}</div>
    ) : null}
    <p className="hint">
      涉及 {prev.files?.length || 0} 个文件。
      {prev.ok ? '已通过 git apply --check 预检。' : '预检未通过，未修改主工作区。'}
      {prev.truncated ? '仅显示补丁开头，请先复制完整 Patch 审阅。' : ''}
    </p>
    <pre>{prev.patch}</pre>
    <div className="buttons">
      <button type="button" className="outline with-label" data-a="close-dialog" onClick={store.closeModal}><span>取消</span></button>
      {prev.ok && (
        <button
          type="button"
          className="primary with-label"
          data-a="wt-apply"
          data-v={`${worktreeId}|${prev.revision}`}
          onClick={async () => {
            const id = store.id;
            store.closeModal();
            if (worktreeId !== store.state.activeWorktree) { store.notice('已切换工作树，请重新预检'); return; }
            const res = await store.api('worktree.apply', { id, worktree_id: worktreeId, revision: prev.revision });
            if (id !== store.id) return;
            store.notice(`已安全应用 ${res.appliedFiles} 个文件的变更到主工作区`);
            await store.loadDiff();
          }}
        >
          <Icon name="Check" size={16} />
          <span>确认应用</span>
        </button>
      )}
    </div>
  </>
);

export const RulePreviewModal: React.FC<{ rule: ProjectRuleFile }> = ({ rule }) => (
  <>
    <p className="hint">{rule.scope} · {rule.path}</p>
    <pre>{rule.preview}</pre>
  </>
);

export const WatchListModal: React.FC<{ store: StudioStore; sessions: any[] }> = ({ store, sessions }) => (
  <>
    <p className="hint">可查看原会话的执行状态，在下一次完成时同步答复或交给 Antigravity 继续。</p>
    {sessions.length > 0 ? (
      sessions.map((t) => (
        <button
          key={t.id}
          type="button"
          className="row"
          data-a="watch-pick"
          data-v={t.id}
          onClick={() => store.openModal({ kind: 'watch-pick', session: t })}
        >
          <Icon name="MessageSquare" size={16} />
          <span className="grow clip">{t.title}</span>
          <small>{whenText(t.updated_at)}</small>
        </button>
      ))
    ) : (
      <p>暂无可用的 Codex 会话</p>
    )}
  </>
);

export const WatchPickModal: React.FC<{ store: StudioStore; session: any }> = ({ store, session }) => {
  const [handoff, setHandoff] = useState(false);
  const [text, setText] = useState('');
  return (
    <>
      <p>{session.title}</p>
      <label className="radio">
        <input type="checkbox" id="handoff" checked={handoff} onChange={(e) => setHandoff(e.target.checked)} /> 完成后自动交给 Antigravity
      </label>
      <p className="hint">勾选后会在 Codex 下一次完成时发起实际任务，可能产生用量。</p>
      <textarea id="watch-text" placeholder="交接时附加的要求（可选）" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="buttons">
        <button
          type="button"
          className="primary with-label"
          data-a="watch-start"
          data-v={session.id}
          onClick={async () => {
            const watches = await store.api('watch.add', { id: store.id, session_id: session.id, handoff, text });
            store.setState({ watches: watches || [] });
            store.closeAll();
            store.showPanel('activity');
          }}
        >
          <Icon name="Check" size={16} />
          <span>开始跟踪</span>
        </button>
      </div>
    </>
  );
};

export const WatchDetailModal: React.FC<{ store: StudioStore; watch: WatchItem }> = ({ store, watch: initialWatch }) => {
  const st = useStoreState(store);
  const w = st.watches.find((x) => x.watch_id === initialWatch.watch_id) || initialWatch;
  const [text, setText] = useState('');
  return (
    <>
      <b>{w.codex_title}</b>
      <p>{statusLabel(w.last_codex_state)} · {w.mode === 'handoff' ? '完成后自动交棒' : '仅同步状态与答复'}</p>
      {(w.last_error || w.trigger_result) && <p>{w.last_error || w.trigger_result}</p>}
      <textarea id="watch-text" placeholder="给 Codex 补充要求…" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="buttons">
        <button
          type="button"
          className="primary with-label"
          data-a="watch-send"
          data-v={w.watch_id}
          onClick={async () => {
            await store.api('watch.send', { id: store.id, watch_id: w.watch_id, text });
            store.notice('已加入 Codex 队列');
            store.closeAll();
          }}
        >
          <Icon name="ArrowUp" size={16} />
          <span>发送补充</span>
        </button>
      </div>
      <button type="button" className="row" data-a="open-codex" data-v={w.codex_session_id} onClick={() => store.api('codex.open', { session_id: w.codex_session_id }).catch(store.fail)}>
        <Icon name="ExternalLink" size={16} /><span className="grow clip">打开原会话</span>
      </button>
      <button
        type="button"
        className="row"
        data-a="watch-check"
        data-v={w.watch_id}
        onClick={() => store.api('watch.check', { watch_id: w.watch_id }).then((ws) => store.setState({ watches: ws || [] })).catch(store.fail)}
      >
        <Icon name="RefreshCw" size={16} /><span className="grow clip">立即检查</span>
      </button>
      <button
        type="button"
        className="row"
        data-a="watch-stop"
        data-v={w.watch_id}
        onClick={async () => {
          const ws = await store.api('watch.cancel', { watch_id: w.watch_id });
          store.setState({ watches: ws || [] });
          store.closeAll();
        }}
      >
        <Icon name="Square" size={16} /><span className="grow clip">停止跟踪</span>
      </button>
    </>
  );
};
