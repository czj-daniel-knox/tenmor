import React from 'react';
import { baseName, isUnassignedThread, shortAge, workspaceDirsOf, workspaceLabelOf } from '../lib/helpers.ts';
import { Avatar, BrandLogo, Icon, MiniRing, NavWordmark } from '../lib/icons.tsx';
import { useStoreState, type StudioStore } from '../store.ts';
import type { Thread } from '../types.ts';

interface ProjectGroup {
  key: string;
  name: string;
  dirs: string[];
  projectId: string;
  sample: Thread | null;
  list: Thread[];
}

export const Sidebar: React.FC<{ store: StudioStore }> = ({ store }) => {
  const st = useStoreState(store);
  const threads = st.threads.filter((t) => !t.archived);
  const pendingCount = Math.max(
    st.pending.length,
    threads.filter((t) => st.attentionIds.has(t.thread_id) || ['attention', 'quota', 'failed', 'paused', 'partial'].includes(t.status)).length,
  );
  const runningCount = threads.filter((t) => t.status === 'running').length;
  const pinned = threads.filter((t) => t.pinned);

  const unassigned: Thread[] = [];
  const projects = new Map<string, ProjectGroup>();
  for (const p of st.projects || []) {
    if (!p?.id || !p.folders?.length) continue;
    const gKey = 'proj:' + p.id;
    projects.set(gKey, { key: gKey, name: p.name || baseName(p.folders[0]), dirs: p.folders, projectId: p.id, sample: null, list: [] });
  }
  for (const t of threads) {
    if (t.pinned) continue;
    if (isUnassignedThread(st.config, t)) {
      unassigned.push(t);
      continue;
    }
    const dirs = workspaceDirsOf(st.config, t);
    const gKey = t.project_id
      ? 'proj:' + t.project_id
      : dirs.length > 1
        ? 'multi:' + dirs.map((d) => d.toLowerCase()).join('|')
        : (t.workspace || st.config.default_workspace || '');
    if (!projects.has(gKey)) {
      projects.set(gKey, { key: gKey, name: workspaceLabelOf(st.config, t), dirs, projectId: t.project_id || '', sample: t, list: [] });
    }
    const entry = projects.get(gKey)!;
    if (!entry.sample) entry.sample = t;
    entry.list.push(t);
  }

  const byProv = new Map<string, { provider: string; left: number; name: string }>();
  for (const u of st.usage || []) {
    const k = u.provider || 'codex';
    const left = Math.max(0, Math.min(100, Math.round(100 - (Number(u.used) || 0))));
    const prev = byProv.get(k);
    if (!prev || left < prev.left) {
      byProv.set(k, { provider: k, left, name: k === 'antigravity' ? 'Antigravity' : 'Codex' });
    }
  }
  const quotaList = [...byProv.values()];
  const quotaTip = quotaList.map((q) => `${q.name} 剩余 ${q.left}%`).join(' · ');

  const openNewDialog = async () => {
    const [ws, projs] = await Promise.all([
      store.api('workspaces'),
      store.api('projects').catch(() => st.projects),
    ]);
    store.setState({ workspaces: ws || [], projects: projs || [] });
    store.openModal({ kind: 'projects' });
  };

  const openPendingCenter = async () => {
    const list = await store.api('pending.list').catch(() => st.pending);
    store.setState({ pending: list || [] });
    store.openModal({ kind: 'pending-center' });
  };

  const renderItem = (t: Thread) => {
    const isAttn = st.attentionIds.has(t.thread_id);
    const isRun = t.status === 'running';
    const age = shortAge(t.updated_at || t.created_at);
    return (
      <div className={`nav-row ${t.thread_id === store.id ? 'chosen' : ''}`} key={t.thread_id}>
        <button
          type="button"
          className="conversation"
          data-a="room"
          data-v={t.thread_id}
          data-thread-tip={t.thread_id}
          onClick={() => store.openRoom(t.thread_id).catch(store.fail)}
        >
          {isAttn ? (
            <i className="nav-dot attn" aria-hidden="true" />
          ) : isRun ? (
            <Icon name="LoaderCircle" size={13} className="spin" />
          ) : null}
          <span className="clip">{t.title}</span>
        </button>
        {age && <time className="nav-age">{age}</time>}
        <button
          type="button"
          className="tiny icon-btn"
          data-a="thread-menu"
          data-v={t.thread_id}
          aria-label="会话操作"
          data-tip="会话操作"
          onClick={(e) =>
            store.openMenuPopover('thread-menu', e.currentTarget, { threadId: t.thread_id }, { triggerKey: `thread-menu:${t.thread_id}` })
          }
        >
          <Icon name="Ellipsis" size={16} />
        </button>
      </div>
    );
  };

  const renderGroup = (opts: {
    key: string;
    name: string;
    list: Thread[];
    icon: string;
    allowAdd?: boolean;
    addAction?: string;
    addTitle?: string;
    addVal?: string;
    onAdd?: () => void;
    tip?: string;
    badge?: string;
    menuVal?: string;
  }) => {
    const closed = st.closedGroups.has(opts.key);
    return (
      <section key={opts.key}>
        <div className="group-head">
          <button
            type="button"
            data-a="group"
            data-v={opts.key}
            data-tip={opts.tip || opts.key}
            aria-expanded={!closed}
            onClick={() => store.toggleGroup(opts.key)}
          >
            <Icon name={closed ? 'ChevronRight' : 'ChevronDown'} size={12} />
            <Icon name={opts.icon} size={14} />
            <span className="clip">{opts.name}</span>
            {opts.badge && <small className="proj-badge">{opts.badge}</small>}
          </button>
          {opts.menuVal && (
            <button
              type="button"
              className="tiny icon-btn"
              data-a="project-menu"
              data-v={opts.menuVal}
              aria-label="管理项目"
              data-tip="管理项目"
              onClick={(e) =>
                store.openMenuPopover('project-menu', e.currentTarget, { value: opts.menuVal }, { triggerKey: `project-menu:${opts.menuVal}` })
              }
            >
              <Icon name="Ellipsis" size={13} />
            </button>
          )}
          {opts.allowAdd && (
            <button
              type="button"
              className="tiny icon-btn"
              data-a={opts.addAction || 'create'}
              data-v={opts.addVal || ''}
              aria-label={opts.addTitle || '在此项目中新建会话'}
              data-tip={opts.addTitle || '在此项目中新建会话'}
              onClick={() => opts.onAdd?.()}
            >
              <Icon name="Plus" size={16} />
            </button>
          )}
        </div>
        {!closed && opts.list.map(renderItem)}
      </section>
    );
  };

  return (
    <aside id="nav">
      <header className="brand-head">
        <BrandLogo size={30} />
        <div className="brand-copy">
          <NavWordmark />
          <span className="brand-sub">Agent 协作室</span>
        </div>
        <button
          type="button"
          className="icon-btn"
          data-a="nav"
          data-v=""
          aria-label="收起导航"
          data-tip="收起导航"
          onClick={store.toggleNav}
        >
          <Icon name="PanelLeft" size={16} />
        </button>
      </header>

      <div className="quick">
        <button
          type="button"
          className="row new"
          data-a="new"
          data-v=""
          onClick={() => openNewDialog().catch(store.fail)}
        >
          <Icon name="SquarePen" size={16} />
          <span className="grow clip">新建会话</span>
          <kbd>Ctrl N</kbd>
        </button>
        <div className="quick-strip">
          <button
            type="button"
            className="quick-pill"
            data-a="search"
            data-v=""
            data-tip="搜索会话、正文与命令"
            data-tip-kbd="Ctrl K"
            onClick={() => store.openModal({ kind: 'search' })}
          >
            <Icon name="Search" size={13} />
            <span>搜索</span>
          </button>
          <button
            type="button"
            className={`quick-pill ${pendingCount ? 'has-warn' : ''}`}
            data-a="pending-center"
            data-v=""
            data-tip="待我处理的审批与异常"
            onClick={() => openPendingCenter().catch(store.fail)}
          >
            <Icon name="Inbox" size={13} />
            <span>待处理</span>
            {pendingCount > 0 && <small className="number">{pendingCount}</small>}
          </button>
          <button
            type="button"
            className={`quick-pill ${runningCount ? 'has-count' : ''}`}
            data-a="search"
            data-v="running"
            data-tip="正在运行的协作会话"
            onClick={() => store.openModal({ kind: 'search', filter: 'running' })}
          >
            <Icon name="Activity" size={13} />
            <span>进行中</span>
            {runningCount > 0 && <small className="number">{runningCount}</small>}
          </button>
        </div>
      </div>

      <div className="scroll nav-list">
        {pinned.length > 0 && renderGroup({ key: '置顶', name: '置顶', list: pinned, icon: 'Pin' })}
        {unassigned.length > 0 &&
          renderGroup({
            key: '无项目归属',
            name: '无项目归属',
            list: unassigned,
            icon: 'Inbox',
            allowAdd: true,
            addAction: 'create-unassigned',
            addTitle: '新建无项目归属会话',
            onAdd: () => store.createRoom('', { unassigned: true }).catch(store.fail),
          })}
        <div className="group-label">
          项目<span className="grow" />
          <button
            type="button"
            className="tiny icon-btn"
            data-a="project-new"
            data-v=""
            aria-label="创建项目"
            data-tip="创建项目"
            onClick={() => store.openProjectEditor({ mode: 'create' })}
          >
            <Icon name="FolderPlus" size={16} />
          </button>
        </div>
        {[...projects.values()].map((g) => {
          const addAction = g.projectId ? 'create-project' : g.dirs.length > 1 ? 'create-from-thread' : 'create';
          const addVal = g.projectId || (g.dirs.length > 1 ? g.sample?.thread_id || '' : g.dirs[0] || '');
          const menuVal = g.projectId ? 'p:' + g.projectId : g.dirs[0] ? 'd:' + g.dirs[0] : '';
          return renderGroup({
            key: g.key,
            name: g.name,
            list: g.list,
            icon: g.dirs.length > 1 ? 'Layers' : 'Folder',
            allowAdd: true,
            addAction,
            addVal,
            tip: g.dirs.join('\n'),
            badge: g.dirs.length > 1 ? `${g.dirs.length} 目录` : '',
            menuVal,
            onAdd: () => {
              if (g.projectId) {
                const p = st.projects.find((x) => x.id === g.projectId);
                if (p) {
                  store.createRoom(p.folders[0], { workspaces: p.folders, project_id: p.id, project_name: p.name, project_files: p.files || [] }).catch(store.fail);
                }
              } else if (g.dirs.length > 1 && g.sample) {
                store.createRoom(g.dirs[0], { workspaces: g.dirs, project_id: g.sample.project_id || '', project_name: g.sample.project_name || '', project_files: g.sample.project_files || [] }).catch(store.fail);
              } else if (g.dirs[0]) {
                store.createRoom(g.dirs[0]).catch(store.fail);
              }
            },
          });
        })}
        {!projects.size && !unassigned.length && <div className="hint nav-tip">新会话会按项目显示在这里</div>}
      </div>

      <div className="nav-bottom">
        {quotaList.length > 0 && (
          <button
            type="button"
            className="nav-quota-bar"
            data-a="usage"
            data-v=""
            data-tip="多引擎实时剩余额度"
            data-tip-sub={quotaTip}
            onClick={store.openUsageModal}
          >
            <span className="nav-quota-label">余量</span>
            <span className="nav-quota-chips">
              {quotaList.map((q) => {
                const cls = q.left <= 10 ? 'danger' : q.left <= 25 ? 'low' : '';
                return (
                  <span className={`nav-q-chip ${cls}`} key={q.provider}>
                    <Avatar agent={q.provider} size={13} members={store.members} connections={st.connections} />
                    <MiniRing left={q.left} size={13} />
                    <span>{q.left}%</span>
                  </span>
                );
              })}
            </span>
          </button>
        )}
        <button
          type="button"
          className="row"
          data-a="settings"
          data-v=""
          onClick={() => store.openSettings('general')}
        >
          <Icon name="Settings" size={16} />
          <span className="grow clip">设置</span>
          <span className="muted status">
            <i className={`led ${st.online ? '' : 'off'}`} />
            {st.online ? '已连接' : '重连中'}
          </span>
        </button>
      </div>
    </aside>
  );
};
