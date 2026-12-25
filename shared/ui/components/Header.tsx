import React from 'react';
import { isUnassignedThread, workspaceDirsOf, workspaceLabelOf } from '../lib/helpers.ts';
import { Avatar, Icon } from '../lib/icons.tsx';
import { useStoreState, type StudioStore } from '../store.ts';

export const Header: React.FC<{ store: StudioStore }> = ({ store }) => {
  const st = useStoreState(store);
  const t = st.room?.thread || null;
  const members = t?.participants || [];
  const attnCount = store.tasks().filter((x) => x.status === 'attention').length;
  const dirs = workspaceDirsOf(st.config, t);
  const projTitle = isUnassignedThread(st.config, t)
    ? `无项目归属 · 默认工作区：${t?.workspace || st.config.app_workspace || st.config.default_workspace || ''}`
    : dirs.length > 1
      ? `${workspaceLabelOf(st.config, t)}（${dirs.length} 个文件夹）\n${dirs.join('\n')}`
      : (t?.workspace || '');

  const hasOutline = (st.room?.messages || []).some(
    (m) => m.sender === 'user' || (t?.bookmarks || []).includes(m.id),
  );

  const openWorkspaceMenu = async (el: HTMLElement) => {
    const [ws, projs] = await Promise.all([
      store.api('workspaces'),
      store.api('projects').catch(() => st.projects),
    ]);
    store.setState({ workspaces: ws || [], projects: projs || [] });
    store.openMenuPopover('workspace-menu', el, {}, { triggerKey: 'workspace-menu:' });
  };

  const openMembers = async () => {
    await store.ensureRoom();
    store.openModal({ kind: 'members' });
  };

  const openOutline = async () => {
    if (!st.expanded && store.messages.length >= 300) {
      await store.loadOlderMessages();
    }
    store.openModal({ kind: 'outline' });
  };

  return (
    <header id="header">
      <div className="crumbs">
        {st.plugin ? (
          <button type="button" className="icon-btn" data-a="nav" data-v="" aria-label="切换会话" data-tip="切换会话" onClick={store.toggleNav}>
            <Icon name="Menu" size={16} />
          </button>
        ) : !(st.navOpen && !st.small) ? (
          <button type="button" className="icon-btn" data-a="nav" data-v="" aria-label="打开导航" data-tip="打开导航" onClick={store.toggleNav}>
            <Icon name="PanelLeft" size={16} />
          </button>
        ) : null}
        <button
          type="button"
          className="crumb-project"
          data-a="workspace-menu"
          data-v=""
          data-tip={projTitle}
          onClick={(e) => openWorkspaceMenu(e.currentTarget).catch(store.fail)}
        >
          {workspaceLabelOf(st.config, t)}
        </button>
        <span className="slash">/</span>
        <button
          type="button"
          className="thread-title"
          data-a={st.plugin ? 'nav' : 'thread-menu'}
          data-v={store.id}
          data-tip="会话操作"
          onClick={(e) => {
            if (st.plugin) {
              store.toggleNav();
              return;
            }
            if (!store.id) {
              store.openModal({ kind: 'projects' });
              return;
            }
            store.openMenuPopover('thread-menu', e.currentTarget, { threadId: store.id }, { triggerKey: `thread-menu:${store.id}` });
          }}
        >
          <span className="clip">{t?.title || '新会话'}</span>
          <Icon name="ChevronDown" size={13} />
        </button>
      </div>

      <div className="head-tools">
        {!st.plugin && (
          <button
            type="button"
            className="people"
            data-a="members"
            data-v=""
            data-tip="管理本次会话成员"
            aria-label="本次会话成员"
            onClick={() => openMembers().catch(store.fail)}
          >
            {members.slice(0, 4).map((p) => (
              <Avatar key={p.id} agent={p} size={22} members={members} connections={st.connections} />
            ))}
            <span className="avatar more">{members.length > 4 ? `+${members.length - 4}` : <Icon name="Plus" size={13} />}</span>
          </button>
        )}

        <button
          type="button"
          className="outline-open icon-btn"
          data-a="outline"
          data-v=""
          hidden={!hasOutline}
          aria-label="会话目录与书签"
          data-tip="会话目录与书签"
          onClick={() => openOutline().catch(store.fail)}
        >
          <Icon name="History" size={16} />
        </button>

        {st.plugin ? (
          <>
            <button
              type="button"
              className={`head-tab icon-btn ${st.panel === 'activity' ? 'selected' : ''}`}
              data-a="activity"
              data-v=""
              aria-label="活动"
              data-tip="活动"
              onClick={() => store.togglePanel('activity')}
            >
              <Icon name="ListChecks" size={16} />
            </button>
            {attnCount > 0 && <span className="badge">{attnCount}</span>}
          </>
        ) : (
          <div className="head-seg" role="tablist" aria-label="右侧工作台视图">
            <button
              type="button"
              className={`head-tab with-label ${st.panel === 'activity' ? 'selected' : ''}`}
              data-a="activity"
              data-v=""
              aria-label="协作活动与交付验收"
              data-tip="协作活动与交付验收"
              onClick={() => store.togglePanel('activity')}
            >
              <Icon name="ListChecks" size={15} />
              <span>活动</span>
            </button>
            {attnCount > 0 && <span className="badge">{attnCount}</span>}
            <button
              type="button"
              className={`head-tab with-label ${st.panel === 'files' || st.panel === 'viewer' ? 'selected' : ''}`}
              data-a="files"
              data-v=""
              aria-label="产物工作台与多模态审阅"
              data-tip="产物工作台与多模态审阅"
              onClick={() => store.togglePanel('files')}
            >
              <Icon name="Layers" size={15} />
              <span>产物</span>
            </button>
            <button
              type="button"
              className={`head-tab with-label ${st.panel === 'diff' ? 'selected' : ''}`}
              data-a="diff"
              data-v=""
              aria-label="工作区变更与行级批注"
              data-tip="工作区变更与行级批注"
              onClick={() => store.togglePanel('diff')}
            >
              <Icon name="FileDiff" size={15} />
              <span>变更</span>
            </button>
          </div>
        )}

        {st.plugin ? (
          <>
            <button
              type="button"
              className="icon-btn"
              data-a="desktop"
              data-v=""
              aria-label="打开独立窗口"
              data-tip="打开独立窗口"
              onClick={() => store.api('desktop', { id: store.id }).catch(store.fail)}
            >
              <Icon name="ExternalLink" size={16} />
            </button>
            <button
              type="button"
              className="icon-btn"
              data-a="more"
              data-v=""
              aria-label="更多操作"
              data-tip="更多操作"
              onClick={(e) => store.openMenuPopover('more', e.currentTarget, {}, { triggerKey: 'more:' })}
            >
              <Icon name="Ellipsis" size={16} />
            </button>
          </>
        ) : (
          <button
            type="button"
            className="icon-btn"
            data-a="toggle-panel"
            data-v=""
            aria-label={st.panel ? '收起侧栏' : '打开侧栏'}
            data-tip={st.panel ? '收起侧栏' : '打开侧栏'}
            onClick={() => store.showPanel(st.panel ? '' : 'activity')}
          >
            <Icon name="PanelRight" size={16} />
          </button>
        )}
      </div>
    </header>
  );
};
