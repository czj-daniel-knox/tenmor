import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { strategies } from '../../../policy.mjs';
import { baseName, isUnassignedThread, samePath, workspaceDirsOf } from '../../lib/helpers.ts';
import { AppBrandIcon, Avatar, Icon } from '../../lib/icons.tsx';
import { strategyOf } from '../../lib/policy-ui.tsx';
import { useStoreState, type StudioStore } from '../../store.ts';
import type { PopoverRect } from '../../types.ts';
import { ACTIVITY_GROUPS } from '../panels/ActivityPanel.tsx';
import { ModelEffortPopover } from './ModelEffortPopover.tsx';
import { PermissionPopover } from './PermissionPopover.tsx';

const GenericMenuPopover: React.FC<{
  store: StudioStore;
  name: string;
  anchorRect: PopoverRect;
  cls?: string;
  data?: any;
}> = ({ store, name, anchorRect, cls = '', data = {} }) => {
  const st = useStoreState(store);
  const ref = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState({ left: anchorRect.left, top: anchorRect.top });

  useLayoutEffect(() => {
    const menu = ref.current;
    if (!menu) return;
    const mw = menu.offsetWidth || 200;
    const mh = menu.offsetHeight || 160;
    const x = Math.max(8, Math.min(window.innerWidth - mw - 8, Math.min(anchorRect.left, anchorRect.right - mw / 5)));
    const above = anchorRect.top > window.innerHeight * 0.55 && anchorRect.top > mh;
    const y = Math.max(8, Math.min(window.innerHeight - mh - 8, above ? anchorRect.top - mh - 6 : anchorRect.bottom + 6));
    setPos({ left: x, top: y });
  }, [anchorRect, name, data]);

  const closeAnd = (fn: () => void | Promise<any>) => {
    store.closePopover();
    Promise.resolve(fn()).catch(store.fail);
  };

  const renderBody = (): React.ReactNode => {
    switch (name) {
      case 'workspace-menu': {
        const appWs = st.config?.app_workspace || '';
        const curUnassigned = isUnassignedThread(st.config, st.room?.thread);
        const blank = Boolean(store.id && !store.messages.length && !store.runs.length && !store.busy);
        const list = st.workspaces.filter((w) => !samePath(w.path, appWs));
        const savedProjs = st.projects.filter((p) => p.folders?.length);
        return (
          <>
            <h5>{blank ? '当前会话项目归属' : '切换项目（将新建会话）'}</h5>
            {!curUnassigned && store.id && (
              <>
                <button
                  type="button"
                  className="row"
                  data-a="project-edit-current"
                  onClick={() => {
                    store.closePopover();
                    const t = st.room?.thread;
                    if (!t || isUnassignedThread(st.config, t)) store.openProjectEditor({ mode: 'create' });
                    else store.openProjectEditor({ mode: 'edit-thread', id: t.project_id || '', name: t.project_name || '', folders: workspaceDirsOf(st.config, t), files: t.project_files || [] });
                  }}
                >
                  <Icon name="SlidersHorizontal" size={16} />
                  <span className="grow clip">管理当前项目…</span>
                </button>
                <hr />
              </>
            )}
            <button type="button" className="row" data-a="assign-unassigned" onClick={() => closeAnd(() => store.applyWorkspace('', true))}>
              <Icon name="Inbox" size={16} />
              <div className="grow clip">
                无项目归属<small className="clip">默认工作区 · workspace</small>
              </div>
              {curUnassigned && <Icon name="Check" size={16} className="accent" />}
            </button>
            <button
              type="button"
              className="row"
              data-a="project-new"
              onClick={() => { store.closePopover(); store.openProjectEditor({ mode: 'create' }); }}
            >
              <Icon name="FolderPlus" size={16} />
              <span className="grow clip">创建项目…</span>
            </button>
            {savedProjs.length > 0 && (
              <>
                <hr />
                <h5>已创建项目</h5>
                {savedProjs.slice(0, 8).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="row"
                    data-a="assign-project"
                    data-v={p.id}
                    onClick={() =>
                      closeAnd(() =>
                        store.applyWorkspace(p.folders[0], false, {
                          workspaces: p.folders,
                          project_id: p.id,
                          project_name: p.name,
                          project_files: p.files || [],
                        }),
                      )
                    }
                  >
                    <Icon name={p.folders.length > 1 ? 'Layers' : 'Folder'} size={16} />
                    <div className="grow clip">
                      {p.name}
                      <small className="clip">
                        {p.folders.length > 1 ? `${p.folders.length} 个目录 · ` : ''}
                        {p.folders.map(baseName).join(' / ')}
                      </small>
                    </div>
                    {!curUnassigned && st.room?.thread?.project_id === p.id && <Icon name="Check" size={16} className="accent" />}
                  </button>
                ))}
              </>
            )}
            {list.length > 0 && (
              <>
                <hr />
                <h5>最近文件夹</h5>
                {list.slice(0, 10).map((w) => (
                  <button
                    key={w.path}
                    type="button"
                    className="row"
                    data-a="assign-workspace"
                    data-v={w.path}
                    onClick={() => closeAnd(() => store.applyWorkspace(w.path, false))}
                  >
                    <Icon name="Folder" size={16} />
                    <div className="grow clip">
                      {w.name}
                      <small className="clip">{w.path}</small>
                    </div>
                    {!curUnassigned && !st.room?.thread?.project_id && samePath(w.path, st.room?.thread?.workspace) && (
                      <Icon name="Check" size={16} className="accent" />
                    )}
                  </button>
                ))}
              </>
            )}
          </>
        );
      }

      case 'strategy': {
        const cur = strategyOf(st);
        return (
          <>
            <h5>协作方式</h5>
            {(strategies as Array<[string, string, string]>).map(([k, n, d]) => (
              <button
                key={k}
                type="button"
                className="row"
                data-a="set-strategy"
                data-v={k}
                data-tip={d}
                onClick={() => closeAnd(() => store.setStrategy(k))}
              >
                <span className="grow">{n}</span>
                {cur === k && <Icon name="Check" size={16} className="accent" />}
              </button>
            ))}
          </>
        );
      }

      case 'add':
        return (
          <>
            <button type="button" className="row" data-a="upload" onClick={() => closeAnd(() => store.openFilePicker('compose'))}>
              <Icon name="Paperclip" size={16} /><span className="grow clip">添加文件或图片</span>
            </button>
            <button
              type="button"
              className="row"
              data-a="project-files"
              onClick={() => closeAnd(async () => { await store.ensureRoom(); store.openModal({ kind: 'file-search' }); })}
            >
              <Icon name="FolderOpen" size={16} /><span className="grow clip">从项目选择</span>
            </button>
            <button type="button" className="row" data-a="snippet" onClick={() => closeAnd(() => store.openModal({ kind: 'snippet' }))}>
              <Icon name="CodeXml" size={16} /><span className="grow clip">粘贴文本或 Diff</span>
            </button>
            <button type="button" className="row" data-a="diff" onClick={() => closeAnd(() => store.togglePanel('diff'))}>
              <Icon name="FileDiff" size={16} /><span className="grow clip">查看并附加变更</span>
            </button>
            <hr />
            <button
              type="button"
              className="row"
              data-a="skills"
              onClick={() =>
                closeAnd(async () => {
                  const skills = await store.api('skills');
                  store.setState({ skills: skills || [] });
                  store.openModal({ kind: 'skill-list' });
                })
              }
            >
              <Icon name="Sparkles" size={16} /><span className="grow clip">本地技能</span>
            </button>
            <button type="button" className="row" data-a="references" onClick={() => closeAnd(() => store.openModal({ kind: 'reference-threads' }))}>
              <Icon name="History" size={16} /><span className="grow clip">引用历史会话</span>
            </button>
            <button
              type="button"
              className="row"
              data-a="mention-menu"
              onClick={() =>
                closeAnd(async () => {
                  await store.ensureRoom();
                  store.openMenuPopover('mention', store.composerEl, { query: '' }, { triggerKey: 'mention:btn' });
                  store.composerEl?.focus();
                })
              }
            >
              <Icon name="AtSign" size={16} /><span className="grow clip">提及成员</span>
            </button>
            <hr />
            <button type="button" className="row" data-a="memo" onClick={() => closeAnd(store.toggleMemo)}>
              <Icon name="StickyNote" size={16} /><span className="grow clip">{st.memo ? '返回群聊' : '切换到备忘'}</span>
            </button>
          </>
        );

      case 'mention': {
        const q = String(data.query || '').toLowerCase();
        const filtered = store.members.filter((p) => p.name.toLowerCase().startsWith(q));
        return (
          <>
            <h5>直接发给</h5>
            {filtered.map((p, idx) => (
              <button
                key={p.id}
                type="button"
                className={`row${idx === 0 ? ' chosen' : ''}`}
                data-a="mention"
                data-v={p.id}
                onClick={() => {
                  store.closeAll();
                  const input = store.composerEl;
                  const val = store.state.composerText;
                  const caret = input?.selectionStart ?? val.length;
                  const match = val.slice(0, caret).match(/(?:^|\s)@([^@\n]*)$/);
                  if (match) {
                    const before = val.slice(0, caret - match[1].length - 1);
                    const after = val.slice(caret);
                    const next = `${before}@${p.name} ${after}`;
                    store.setComposerText(next);
                    requestAnimationFrame(() => {
                      const pos = before.length + p.name.length + 2;
                      input?.focus();
                      input?.setSelectionRange(pos, pos);
                    });
                  } else {
                    const next = `@${p.name} ${val}`;
                    store.setComposerText(next);
                    requestAnimationFrame(() => {
                      const pos = p.name.length + 2;
                      input?.focus();
                      input?.setSelectionRange(pos, pos);
                    });
                  }
                }}
              >
                <Avatar agent={p} size={20} members={store.members} connections={st.connections} />
                <span className="grow clip">{p.name}</span>
                <small>{p.kind === 'api' ? '仅审阅' : p.id === st.room?.thread?.lead_id ? '主 Agent' : '本地'}</small>
              </button>
            ))}
          </>
        );
      }

      case 'thread-menu': {
        const t = st.threads.find((x) => x.thread_id === data.threadId);
        if (!t) return null;
        return (
          <>
            <button
              type="button"
              className="row"
              data-a="rename-room"
              data-v={t.thread_id}
              onClick={() => closeAnd(() => store.renameDialog('重命名会话', t.title, (title) => store.patchThread(t.thread_id, { title })))}
            >
              <Icon name="Pencil" size={16} /><span className="grow clip">重命名</span>
            </button>
            <button
              type="button"
              className="row"
              data-a="pin"
              data-v={t.thread_id}
              onClick={() => closeAnd(() => store.patchThread(t.thread_id, { pinned: !t.pinned }))}
            >
              <Icon name={t.pinned ? 'PinOff' : 'Pin'} size={16} /><span className="grow clip">{t.pinned ? '取消置顶' : '置顶'}</span>
            </button>
            <button
              type="button"
              className="row"
              data-a="archive"
              data-v={t.thread_id}
              onClick={() => closeAnd(() => store.patchThread(t.thread_id, { archived: true }))}
            >
              <Icon name="Archive" size={16} /><span className="grow clip">归档</span>
            </button>
          </>
        );
      }

      case 'project-menu': {
        const raw = String(data.value || '');
        if (raw.startsWith('p:')) {
          const pid = raw.slice(2);
          const proj = st.projects.find((x) => x.id === pid);
          return (
            <>
              <button
                type="button"
                className="row"
                data-a="create-project"
                data-v={pid}
                onClick={() => closeAnd(() => proj && store.createRoom(proj.folders[0], { workspaces: proj.folders, project_id: proj.id, project_name: proj.name, project_files: proj.files || [] }))}
              >
                <Icon name="Plus" size={16} /><span className="grow clip">在此项目中新建会话</span>
              </button>
              <button
                type="button"
                className="row"
                data-a="project-edit-saved"
                data-v={pid}
                onClick={() => closeAnd(() => proj && store.openProjectEditor({ mode: 'edit-saved', id: proj.id, name: proj.name, folders: proj.folders, files: proj.files || [] }))}
              >
                <Icon name="SlidersHorizontal" size={16} /><span className="grow clip">管理源文件夹与名称</span>
              </button>
              <hr />
              <button
                type="button"
                className="row danger"
                data-a="project-del-saved"
                data-v={pid}
                onClick={() => closeAnd(() => store.removeSavedProject(pid))}
              >
                <Icon name="Trash2" size={16} /><span className="grow clip">从项目列表移除</span>
              </button>
            </>
          );
        }
        const dir = raw.slice(2);
        return (
          <>
            <button type="button" className="row" data-a="create" data-v={dir} onClick={() => closeAnd(() => store.createRoom(dir))}>
              <Icon name="Plus" size={16} /><span className="grow clip">在此目录新建会话</span>
            </button>
            <button
              type="button"
              className="row"
              data-a="project-promote-dir"
              data-v={dir}
              onClick={() => closeAnd(() => store.openProjectEditor({ mode: 'create', name: baseName(dir), folders: [dir] }))}
            >
              <Icon name="Layers" size={16} /><span className="grow clip">转为多文件夹项目…</span>
            </button>
          </>
        );
      }

      case 'add-member':
        return (
          <>
            <h5>添加成员</h5>
            {st.connections.filter((c) => !c.disabled).map((c) => (
              <button
                key={c.id}
                type="button"
                className="row"
                data-a="join"
                data-v={c.id}
                onClick={() => closeAnd(() => store.changeMember({ action: 'add', connection_id: c.id }))}
              >
                <Avatar agent={c} size={19} connections={st.connections} />
                <span className="grow clip">{c.name}</span>
                <small>{c.kind === 'api' ? 'API' : '本机'}</small>
                <Icon name="Plus" size={14} />
              </button>
            ))}
            <hr />
            <button type="button" className="row" data-a="connections" onClick={() => closeAnd(() => store.openSettings('connections'))}>
              <Icon name="Plug" size={16} /><span className="grow clip">管理连接</span>
            </button>
          </>
        );

      case 'member-more': {
        const p = store.members.find((m) => m.id === data.memberId);
        if (!p) return null;
        return (
          <>
            {p.kind !== 'api' && (p.id !== st.room?.thread?.lead_id || st.room?.thread?.pending_lead_id) && (
              <button type="button" className="row" data-a="lead" data-v={p.id} onClick={() => closeAnd(() => store.changeMember({ action: 'lead', member_id: p.id }))}>
                <Icon name="Check" size={16} /><span className="grow clip">设为主 Agent</span>
              </button>
            )}
            <button
              type="button"
              className="row"
              data-a="rename-member"
              data-v={p.id}
              onClick={() => closeAnd(() => store.renameDialog('修改会话内的称呼', p.name, (n) => store.changeMember({ action: 'update', member_id: p.id, name: n })))}
            >
              <Icon name="Pencil" size={16} /><span className="grow clip">修改称呼</span>
            </button>
            {p.kind === 'codex' && p.session_id && (
              <button type="button" className="row" data-a="open-codex" data-v={p.session_id} onClick={() => closeAnd(() => store.api('codex.open', { session_id: p.session_id }))}>
                <Icon name="ExternalLink" size={16} /><span className="grow clip">打开原会话</span>
              </button>
            )}
            {p.session_id && (
              <button
                type="button"
                className="row"
                data-a="reset-member"
                data-v={p.id}
                onClick={() => closeAnd(() => store.confirm('新建底层会话', '该成员将使用新的上下文，协作室记录会保留。', '继续', () => store.changeMember({ action: 'update', member_id: p.id, reset: true })))}
              >
                <Icon name="RotateCcw" size={16} /><span className="grow clip">新建底层会话</span>
              </button>
            )}
            {p.id !== st.room?.thread?.lead_id && (
              <button
                type="button"
                className="row danger"
                data-a="remove-member"
                data-v={p.id}
                onClick={() => closeAnd(() => store.confirm('移出成员', '该成员的历史任务和回复会保留。', '移出', () => store.changeMember({ action: 'remove', member_id: p.id })))}
              >
                <Icon name="Trash2" size={16} /><span className="grow clip">移出会话</span>
              </button>
            )}
          </>
        );
      }

      case 'default-lead':
        return (
          <>
            {st.connections.filter((c) => !c.disabled && c.kind !== 'api').map((c) => (
              <button
                key={c.id}
                type="button"
                className="row"
                data-a="save-lead"
                data-v={c.id}
                onClick={() => closeAnd(() => store.saveConfig({ lead_provider: c.id }))}
              >
                <span className="grow clip">{c.name}</span>
                {c.id === st.config.lead_provider && <Icon name="Check" size={16} className="accent" />}
              </button>
            ))}
          </>
        );

      case 'tool-rule': {
        const tc = st.localTools || { apps: [], rules: [] };
        const rule = tc.rules.find((r) => r.id === data.ruleId);
        if (!rule) return null;
        return (
          <>
            <h5>选择默认打开程序</h5>
            {tc.apps.map((a) => (
              <button
                key={a.id}
                type="button"
                className="row opener-menu-row"
                data-a="tool-rule-pick"
                data-v={`${rule.id}|${a.id}`}
                onClick={() =>
                  closeAnd(async () => {
                    const next = await store.api('tools.save', { overrides: { [rule.id]: a.id } });
                    store.setState({ localTools: next });
                    store.notice('已更新默认打开程序');
                  })
                }
              >
                <AppBrandIcon appId={a.id} size={15} />
                <span className="grow clip">{a.name}{a.id !== 'system' && !a.detected ? ' · 未检测' : ''}</span>
                {rule.preferredAppId === a.id && <Icon name="Check" size={16} className="accent" />}
              </button>
            ))}
          </>
        );
      }

      case 'opener-menu': {
        const openers: Array<{ id: string; name: string }> = data.openers?.length ? data.openers : [{ id: 'system', name: '系统默认关联程序' }];
        const isWb = data.scope === 'wb';
        const copyPath = isWb ? data.relative : (data.info?.path || data.info?.relative || '');
        return (
          <>
            <h5>选择本机软件打开</h5>
            {openers.map((a) => (
              <button
                key={a.id}
                type="button"
                className="row opener-menu-row"
                data-a={isWb ? 'wb-open-with' : 'viewer-open-with'}
                data-v={a.id}
                onClick={() =>
                  closeAnd(async () => {
                    if (isWb) {
                      const r = await store.api('tools.open', { id: store.id, relative: data.relative, root: data.root || '', app_id: a.id });
                      store.notice(`已使用 ${r.openedWith} 打开，保存后点「检测外部修改」同步`);
                    } else if (data.info) {
                      const info = data.info;
                      const r = await store.api('file.open', {
                        id: store.id,
                        relative: info.scope === 'project' ? info.relative : info.path,
                        reveal: false,
                        root: info.scope === 'project' ? info.root : '',
                        allow_external: info.scope === 'external',
                        app_id: a.id,
                      });
                      if (r?.openedWith) store.notice(`已使用 ${r.openedWith} 打开`);
                    }
                  })
                }
              >
                <AppBrandIcon appId={a.id} size={16} />
                <span className="grow clip">{a.name}</span>
                {a.id === data.openerId && <Icon name="Check" size={16} className="accent" />}
              </button>
            ))}
            {data.ruleId && !st.plugin && (
              <>
                <hr />
                <button type="button" className="row" data-a="prefs-tools" onClick={() => closeAnd(() => store.openSettings('tools'))}>
                  <Icon name="SlidersHorizontal" size={16} /><span className="grow clip">更改此类文件默认打开器</span>
                </button>
              </>
            )}
            <hr />
            <button
              type="button"
              className="row"
              data-a={isWb ? 'wb-locate-preview' : 'viewer-locate'}
              onClick={() =>
                closeAnd(() => {
                  if (isWb) return store.api('file.open', { id: store.id, relative: data.relative, root: data.root || '', reveal: true });
                  const info = data.info;
                  if (!info) return;
                  return store.api('file.open', {
                    id: store.id,
                    relative: info.scope === 'project' ? info.relative : info.path,
                    reveal: true,
                    root: info.scope === 'project' ? info.root : '',
                    allow_external: info.scope === 'external',
                  });
                })
              }
            >
              <Icon name="FolderOpen" size={16} /><span className="grow clip">在文件夹中定位</span>
            </button>
            {copyPath && (
              <button type="button" className="row" data-a="copy-path" data-v={copyPath} onClick={() => closeAnd(() => store.copy(copyPath))}>
                <Icon name="Copy" size={16} /><span className="grow clip">复制完整路径</span>
              </button>
            )}
            {isWb && (
              <button type="button" className="row" data-a="wb-refresh" onClick={() => closeAnd(store.refreshWorkbench)}>
                <Icon name="RefreshCw" size={16} /><span className="grow clip">检测外部修改</span>
              </button>
            )}
          </>
        );
      }

      case 'rounds':
        return (
          <>
            <button type="button" className="row" data-a="round" data-v="" onClick={() => closeAnd(() => store.setState({ runFilter: '' }))}>
              <Icon name="Activity" size={16} /><span className="grow clip">当前轮次</span>
              {!st.runFilter && <Icon name="Check" size={16} className="accent" />}
            </button>
            <button type="button" className="row" data-a="round" data-v="all" onClick={() => closeAnd(() => store.setState({ runFilter: 'all' }))}>
              <Icon name="History" size={16} /><span className="grow clip">全部轮次</span>
              {st.runFilter === 'all' && <Icon name="Check" size={16} className="accent" />}
            </button>
            {store.runs.length > 0 && <hr />}
            {store.runs.map((r, i) => (
              <button key={r.id} type="button" className="row" data-a="round" data-v={r.id} onClick={() => closeAnd(() => store.setState({ runFilter: r.id }))}>
                <span className="grow clip">第 {store.runs.length - i} 轮 · {r.title}</span>
                {st.runFilter === r.id && <Icon name="Check" size={16} className="accent" />}
              </button>
            ))}
          </>
        );

      case 'activity-filter': {
        const people = [
          ...new Map<string, string>([
            ...store.tasks().map((t): [string, string] => [t.member_id, t.name]),
            ...store.members.map((p): [string, string] => [p.id, p.name]),
          ]),
        ];
        return (
          <>
            <h5>成员</h5>
            <button type="button" className="row" data-a="filter-p" data-v="" onClick={() => closeAnd(() => store.setState({ personFilter: '' }))}>
              <span className="grow clip">所有成员</span>
              {!st.personFilter && <Icon name="Check" size={16} className="accent" />}
            </button>
            {people.map(([id, n]) => (
              <button key={id} type="button" className="row" data-a="filter-p" data-v={id} onClick={() => closeAnd(() => store.setState({ personFilter: id }))}>
                <span className="grow clip">{n}</span>
                {st.personFilter === id && <Icon name="Check" size={16} className="accent" />}
              </button>
            ))}
            <hr />
            <h5>状态</h5>
            <button type="button" className="row" data-a="filter-s" data-v="" onClick={() => closeAnd(() => store.setState({ statusFilter: '' }))}>
              <span className="grow clip">所有状态</span>
              {st.statusFilter === '' && <Icon name="Check" size={16} className="accent" />}
            </button>
            {ACTIVITY_GROUPS.map(([n], i) => (
              <button key={n} type="button" className="row" data-a="filter-s" data-v={String(i)} onClick={() => closeAnd(() => store.setState({ statusFilter: String(i) }))}>
                <span className="grow clip">{n}</span>
                {st.statusFilter === String(i) && <Icon name="Check" size={16} className="accent" />}
              </button>
            ))}
          </>
        );
      }

      case 'diff-scope': {
        const wts = st.room?.worktrees || [];
        const activeWt = st.activeWorktree || '';
        const dirs = workspaceDirsOf(st.config, st.room?.thread);
        const curRoot = st.activeRoot && dirs.includes(st.activeRoot) ? st.activeRoot : (dirs[0] || '');
        return (
          <>
            {dirs.length > 1 && (
              <>
                <h5>项目目录</h5>
                {dirs.map((dir, i) => (
                  <button
                    key={dir}
                    type="button"
                    className="row"
                    data-a="diff-pick-root"
                    data-v={dir}
                    onClick={() =>
                      closeAnd(() => {
                        store.setState({ annDraft: null, reviewTarget: '', diff: null, activeWorktree: '', activeRoot: dir });
                        return store.loadDiff();
                      })
                    }
                  >
                    <Icon name="Folder" size={16} />
                    <span className="grow clip">{(i === 0 ? '主目录 · ' : '') + baseName(dir)}</span>
                    {!activeWt && dir === curRoot && <Icon name="Check" size={16} className="accent" />}
                  </button>
                ))}
              </>
            )}
            {wts.length > 0 && (
              <>
                {dirs.length > 1 && <hr />}
                <h5>工作树</h5>
                <button
                  type="button"
                  className="row"
                  data-a="diff-pick-wt"
                  data-v=""
                  onClick={() =>
                    closeAnd(() => {
                      store.setState({ annDraft: null, reviewTarget: '', diff: null, activeWorktree: '' });
                      return store.loadDiff();
                    })
                  }
                >
                  <Icon name="Folder" size={16} /><span className="grow clip">主工作区</span>
                  {!activeWt && <Icon name="Check" size={16} className="accent" />}
                </button>
                {wts.map((w) => {
                  const m = store.members.find((p) => p.id === w.memberId);
                  return (
                    <button
                      key={w.id}
                      type="button"
                      className="row"
                      data-a="diff-pick-wt"
                      data-v={w.id}
                      onClick={() =>
                        closeAnd(() => {
                          store.setState({ annDraft: null, reviewTarget: '', diff: null, activeWorktree: w.id });
                          return store.loadDiff();
                        })
                      }
                    >
                      <Icon name="GitBranch" size={16} /><span className="grow clip">{m?.name || w.branch}</span>
                      {activeWt === w.id && <Icon name="Check" size={16} className="accent" />}
                    </button>
                  );
                })}
              </>
            )}
          </>
        );
      }

      case 'review-target':
        return (
          <>
            <h5>返工成员</h5>
            <button type="button" className="row" data-a="review-target-pick" data-v="" onClick={() => closeAnd(() => store.setState({ reviewTarget: '' }))}>
              <Icon name="Users" size={16} /><span className="grow clip">主 Agent 分工</span>
              {!st.reviewTarget && <Icon name="Check" size={16} className="accent" />}
            </button>
            {store.members.map((p) => (
              <button key={p.id} type="button" className="row" data-a="review-target-pick" data-v={p.id} onClick={() => closeAnd(() => store.setState({ reviewTarget: p.id }))}>
                <Avatar agent={p} size={18} members={store.members} connections={st.connections} />
                <span className="grow clip">{p.name}</span>
                {p.kind === 'api' && <small>API</small>}
                {st.reviewTarget === p.id && <Icon name="Check" size={16} className="accent" />}
              </button>
            ))}
          </>
        );

      case 'wb-man-target': {
        const cur = st.workbench?.target || '';
        return (
          <>
            <h5>派发给</h5>
            <button
              type="button"
              className="row"
              data-a="wb-man-target-pick"
              data-v=""
              onClick={() => closeAnd(() => { if (st.workbench) store.setState({ workbench: { ...st.workbench, target: '' } }); })}
            >
              <Icon name="Users" size={16} /><span className="grow clip">主 Agent 统筹</span>
              {!cur && <Icon name="Check" size={16} className="accent" />}
            </button>
            {store.members.map((p) => (
              <button
                key={p.id}
                type="button"
                className="row"
                data-a="wb-man-target-pick"
                data-v={p.id}
                onClick={() => closeAnd(() => { if (st.workbench) store.setState({ workbench: { ...st.workbench, target: p.id } }); })}
              >
                <Avatar agent={p} size={18} members={store.members} connections={st.connections} />
                <span className="grow clip">{p.name}</span>
                {p.kind === 'api' && <small>API</small>}
                {cur === p.id && <Icon name="Check" size={16} className="accent" />}
              </button>
            ))}
          </>
        );
      }

      case 'side-member': {
        const eligible = store.members.filter((p) => ['codex', 'pi', 'api'].includes(p.kind));
        const cur =
          st.sideChat?.member_id ||
          eligible.find((p) => p.id === st.room?.thread?.lead_id)?.id ||
          eligible[0]?.id ||
          '';
        return (
          <>
            <h5>侧边回答成员</h5>
            {eligible.map((p) => (
              <button
                key={p.id}
                type="button"
                className="row"
                data-a="side-member-pick"
                data-v={p.id}
                onClick={() =>
                  closeAnd(() =>
                    store.setState({
                      sideChat: { ...(st.sideChat || { items: [], selection: null, member_id: '' }), member_id: p.id },
                    }),
                  )
                }
              >
                <Avatar agent={p} size={18} members={store.members} connections={st.connections} />
                <span className="grow clip">{p.name}</span>
                {p.kind === 'api' && <small>API</small>}
                {cur === p.id && <Icon name="Check" size={16} className="accent" />}
              </button>
            ))}
          </>
        );
      }

      case 'more':
        return (
          <>
            <button type="button" className="row" data-a="new" onClick={() => closeAnd(() => store.openModal({ kind: 'projects' }))}>
              <Icon name="SquarePen" size={16} /><span className="grow clip">新建会话</span>
            </button>
            <button type="button" className="row" data-a="members" onClick={() => closeAnd(async () => { await store.ensureRoom(); store.openModal({ kind: 'members' }); })}>
              <Icon name="Users" size={16} /><span className="grow clip">本次成员</span>
            </button>
            <button type="button" className="row" data-a="diff" onClick={() => closeAnd(() => store.togglePanel('diff'))}>
              <Icon name="FileDiff" size={16} /><span className="grow clip">变更</span>
            </button>
            <button
              type="button"
              className="row"
              data-a="watch-add"
              onClick={() =>
                closeAnd(async () => {
                  await store.ensureRoom();
                  const sessions = await store.api('codex.sessions');
                  store.openModal({ kind: 'watch-list', sessions: sessions || [] });
                })
              }
            >
              <Icon name="ScanEye" size={16} /><span className="grow clip">跟踪 Codex</span>
            </button>
            <button type="button" className="row" data-a="memo" onClick={() => closeAnd(store.toggleMemo)}>
              <Icon name="StickyNote" size={16} /><span className="grow clip">{st.memo ? '返回群聊' : '记录备忘'}</span>
            </button>
            <hr />
            <button type="button" className="row" data-a="connections" onClick={() => closeAnd(() => store.openSettings('connections'))}>
              <Icon name="Plug" size={16} /><span className="grow clip">管理连接</span>
            </button>
            <button type="button" className="row" data-a="settings" onClick={() => closeAnd(() => store.openSettings('general'))}>
              <Icon name="Settings" size={16} /><span className="grow clip">打开设置</span>
            </button>
          </>
        );

      default:
        return null;
    }
  };

  return (
    <div ref={ref} className={`popover ${cls}`} role="dialog" style={{ left: `${pos.left}px`, top: `${pos.top}px` }}>
      {renderBody()}
    </div>
  );
};

export const PopoverLayer: React.FC<{ store: StudioStore }> = ({ store }) => {
  const st = useStoreState(store);
  const pop = st.popover;

  useEffect(() => {
    if (!pop) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('#menu-layer')) return;
      // 触发按钮自己带有 toggle 逻辑，避免 pointerdown 先关掉后 click 又重开
      const btn = target.closest<HTMLElement>('button[data-a]');
      if (btn) {
        const key = `${btn.dataset.a}:${btn.dataset.v || ''}`;
        if (key === pop.triggerKey) return;
      }
      store.closePopover();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [pop, store]);

  return (
    <div id="menu-layer">
      {pop?.kind === 'model' && (
        <ModelEffortPopover
          store={store}
          anchorRect={pop.anchorRect}
          participant={pop.participant}
          connection={pop.connection}
          isDefault={pop.isDefault}
          mode={pop.mode}
          model={pop.model}
        />
      )}
      {pop?.kind === 'permission' && <PermissionPopover store={store} anchorRect={pop.anchorRect} />}
      {pop?.kind === 'menu' && (
        <GenericMenuPopover store={store} name={pop.name} anchorRect={pop.anchorRect} cls={pop.cls} data={pop.data} />
      )}
    </div>
  );
};
