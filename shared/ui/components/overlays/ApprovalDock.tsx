import React from 'react';
import { Avatar, Icon } from '../../lib/icons.tsx';
import { useStoreState, type StudioStore } from '../../store.ts';

export const ApprovalDock: React.FC<{ store: StudioStore; rightOffset: number }> = ({ store, rightOffset }) => {
  const st = useStoreState(store);
  const others = (st.pending || []).filter(
    (p) => p.status === 'attention' && p.thread_id !== store.id && p.request?.id && !st.dismissedDock.has(p.request.id),
  );
  if (!others.length) return <div id="approval-dock" style={{ right: `${rightOffset}px` }} />;

  const p = others[0];
  const q = p.request!;
  const key = `${p.thread_id}|${p.task_id}|${q.id}`;
  const simplePerm = q.type === 'permission' || q.type === 'dispatch' || q.type === 'clarify';

  const answer = async (allow: boolean, remember = false) => {
    await store.api('answer', { id: p.thread_id, task_id: p.task_id, request_id: q.id, allow, remember });
    const list = await store.api('pending.list').catch(() => st.pending);
    store.setState({ pending: list || [] });
    store.notice(allow ? (remember ? '已允许，该会话同类操作自动放行' : '已允许该操作') : '已拒绝该操作');
  };

  const jumpTask = async () => {
    store.closeAll();
    if (p.thread_id !== store.id) await store.openRoom(p.thread_id);
    store.showPanel('activity', p.task_id);
  };

  return (
    <div id="approval-dock" style={{ right: `${rightOffset}px` }}>
      <div className="approval-dock" role="alertdialog" aria-label="待确认操作">
        <div className="dock-head">
          <Avatar agent={p} size={18} members={store.members} connections={st.connections} />
          <div className="grow clip">
            <strong>{p.member_name} 请求确认</strong>
            <small className="clip">
              {p.thread_title}
              {others.length > 1 ? ` · 另有 ${others.length - 1} 项` : ''}
            </small>
          </div>
          <button
            type="button"
            className="tiny icon-btn"
            data-a="dock-dismiss"
            data-v={q.id}
            data-tip="暂时收起"
            onClick={() => {
              const next = new Set(st.dismissedDock);
              next.add(q.id);
              store.setState({ dismissedDock: next });
            }}
          >
            <Icon name="X" size={13} />
          </button>
        </div>
        <div className="dock-body">
          <b>{q.title || p.detail || '需要确认操作'}</b>
          {q.command ? <pre className="dock-cmd">{q.command}</pre> : q.detail ? <p className="dock-detail">{q.detail}</p> : null}
        </div>
        <div className="dock-foot">
          <button type="button" className="compact with-label" data-a="jump-task" data-v={`${p.thread_id}:${p.task_id}`} onClick={() => jumpTask().catch(store.fail)}>
            <Icon name="ExternalLink" size={12} />
            <span>查看</span>
          </button>
          <span className="grow" />
          {simplePerm ? (
            <>
              <button type="button" className="outline compact with-label" data-a="dock-answer" data-v={`${key}|no|0`} onClick={() => answer(false, false).catch(store.fail)}>
                <span>拒绝</span>
              </button>
              {q.type === 'permission' && q.canRemember && (
                <button type="button" className="outline compact with-label" data-a="dock-answer" data-v={`${key}|yes|1`} onClick={() => answer(true, true).catch(store.fail)}>
                  <Icon name="CheckCheck" size={12} />
                  <span>同类允许</span>
                </button>
              )}
              <button type="button" className="primary compact with-label" data-a="dock-answer" data-v={`${key}|yes|0`} onClick={() => answer(true, false).catch(store.fail)}>
                <Icon name="Check" size={12} />
                <span>{q.type === 'dispatch' ? '开始分工' : q.type === 'clarify' ? '同意' : '允许'}</span>
              </button>
            </>
          ) : (
            <button type="button" className="primary compact with-label" data-a="jump-task" data-v={`${p.thread_id}:${p.task_id}`} onClick={() => jumpTask().catch(store.fail)}>
              <Icon name="ArrowRight" size={12} />
              <span>前往确认</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
