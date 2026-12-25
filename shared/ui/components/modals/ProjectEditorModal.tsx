import React, { useState } from 'react';
import { baseName, dedupPaths, isUnassignedThread, parentDirOf, samePath } from '../../lib/helpers.ts';
import { EmptyMini, Icon } from '../../lib/icons.tsx';
import { useStoreState, type StudioStore } from '../../store.ts';

export const ProjectEditorModal: React.FC<{
  store: StudioStore;
  initialDraft: { id: string; mode: 'create' | 'edit-saved' | 'edit-thread'; name: string; folders: string[]; files: string[]; showManual: boolean };
}> = ({ store, initialDraft }) => {
  const [name, setName] = useState(initialDraft.name);
  const [folders, setFolders] = useState<string[]>(initialDraft.folders);
  const [files, setFiles] = useState<string[]>(initialDraft.files);
  const [showManual, setShowManual] = useState(initialDraft.showManual);
  const [manualPath, setManualPath] = useState('');

  const btnText = initialDraft.mode === 'edit-thread' ? '保存修改' : initialDraft.mode === 'edit-saved' ? '保存项目' : '创建项目';
  const canSubmit = folders.length > 0 || files.length > 0;

  const pickDirs = async () => {
    const dirs = await store.pickLocalFolders({ multi: true, title: '选择要加入项目的文件夹（可多选）' });
    if (dirs.length) setFolders((prev) => dedupPaths([...prev, ...dirs]));
  };

  const pickFiles = async () => {
    const picked = await store.pickLocalFiles({ multi: true, title: '选择本地文件加入项目' });
    if (!picked.length) return;
    setFiles((prev) => dedupPaths([...prev, ...picked]));
    setFolders((prev) => dedupPaths([...prev, ...picked.map(parentDirOf)]));
  };

  const addManual = () => {
    const raw = manualPath.trim().replace(/^["']|["']$/g, '');
    if (!raw) { store.notice('请先粘贴本机文件夹或文件路径'); return; }
    if (/\.[a-z0-9]{1,8}$/i.test(raw) && parentDirOf(raw)) {
      setFiles((prev) => dedupPaths([...prev, raw]));
      setFolders((prev) => dedupPaths([...prev, parentDirOf(raw)]));
    } else {
      setFolders((prev) => dedupPaths([...prev, raw]));
    }
    setManualPath('');
  };

  return (
    <>
      <div className="proj-name-bar">
        <span className="proj-name-ico">
          <Icon name={folders.length > 1 ? 'Layers' : 'Folder'} size={17} className="thin" />
        </span>
        <input
          id="proj-name"
          autoComplete="off"
          placeholder="项目名称"
          aria-label="项目名称"
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoFocus={!showManual}
        />
      </div>

      <div className="proj-sec-head">
        <span>源文件夹</span>
        <div className="proj-sec-tools">
          <button type="button" className="with-label" data-a="proj-pick-files" onClick={() => pickFiles().catch(store.fail)}>
            <Icon name="FilePlus2" size={13} />
            <span>添加本地文件</span>
          </button>
          <button type="button" className="with-label" data-a="proj-toggle-manual" onClick={() => setShowManual((v) => !v)}>
            <Icon name="Link2" size={13} />
            <span>{showManual ? '收起路径' : '粘贴路径'}</span>
          </button>
        </div>
      </div>

      <div className="proj-box">
        {folders.length > 0 ? (
          <>
            <div className="proj-rows">
              {folders.map((dir, i) => (
                <div className="proj-dir-row" key={dir}>
                  <Icon name="Folder" size={15} className="thin" />
                  <div className="grow">
                    <strong data-tip={dir}>{baseName(dir)}/</strong>
                    <small data-tip={dir}>{dir}</small>
                  </div>
                  {i === 0 && folders.length > 1 ? (
                    <span className="primary-tag">主目录</span>
                  ) : i > 0 ? (
                    <button
                      type="button"
                      className="set-main-btn"
                      data-a="proj-set-primary"
                      data-v={String(i)}
                      onClick={() =>
                        setFolders((prev) => {
                          const copy = [...prev];
                          const [picked] = copy.splice(i, 1);
                          copy.unshift(picked);
                          return copy;
                        })
                      }
                    >
                      设为主目录
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="tiny icon-btn"
                    data-a="proj-del-dir"
                    data-v={String(i)}
                    data-tip="移除文件夹"
                    onClick={() => setFolders((prev) => prev.filter((_, idx) => idx !== i))}
                  >
                    <Icon name="X" size={13} />
                  </button>
                </div>
              ))}
            </div>
            {files.length > 0 && (
              <div className="proj-files-strip">
                <small>已关联文件</small>
                {files.map((f, i) => (
                  <span className="chip" key={f} data-tip={f}>
                    <Icon name="FileText" size={12} className="thin" />
                    <span className="clip">{baseName(f)}</span>
                    <button
                      type="button"
                      className="tiny icon-btn"
                      data-a="proj-del-file"
                      data-v={String(i)}
                      data-tip="移除文件"
                      onClick={() => setFiles((prev) => prev.filter((_, idx) => idx !== i))}
                    >
                      <Icon name="X" size={11} />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <button type="button" className="proj-add-footer" data-a="proj-pick-dirs" onClick={() => pickDirs().catch(store.fail)}>
              <Icon name="Plus" size={15} className="thin" />
              <span>添加文件夹</span>
            </button>
          </>
        ) : (
          <>
            <div className="proj-empty">
              <p>在<b>此电脑</b>上添加源文件夹</p>
              <button type="button" className="proj-pill-btn" data-a="proj-pick-dirs" onClick={() => pickDirs().catch(store.fail)}>
                <Icon name="FolderPlus" size={15} className="thin" />
                <span>添加</span>
              </button>
            </div>
            {files.length > 0 && (
              <div className="proj-files-strip">
                <small>已关联文件</small>
                {files.map((f, i) => (
                  <span className="chip" key={f} data-tip={f}>
                    <Icon name="FileText" size={12} className="thin" />
                    <span className="clip">{baseName(f)}</span>
                    <button
                      type="button"
                      className="tiny icon-btn"
                      data-a="proj-del-file"
                      data-v={String(i)}
                      data-tip="移除文件"
                      onClick={() => setFiles((prev) => prev.filter((_, idx) => idx !== i))}
                    >
                      <Icon name="X" size={11} />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {showManual && (
        <div className="proj-path-row">
          <input
            id="proj-manual-path"
            placeholder="粘贴本机文件夹或文件绝对路径后按 Enter 添加…"
            aria-label="粘贴本机路径"
            value={manualPath}
            onChange={(e) => setManualPath(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                addManual();
              }
            }}
            autoFocus
          />
          <button type="button" className="outline with-label" data-a="proj-add-manual" onClick={addManual}>
            <Icon name="Plus" size={16} />
            <span>添加</span>
          </button>
        </div>
      )}

      <div className="proj-footer">
        <button type="button" className="proj-cancel" data-a="close-dialog" onClick={store.closeModal}>
          取消
        </button>
        <button
          type="button"
          className="proj-submit-btn"
          data-a="proj-submit"
          disabled={!canSubmit}
          onClick={() =>
            store.submitProjectEditor({ id: initialDraft.id, mode: initialDraft.mode, name, folders, files }).catch(store.fail)
          }
        >
          {btnText}
        </button>
      </div>
    </>
  );
};

export const NewSessionModal: React.FC<{ store: StudioStore }> = ({ store }) => {
  const st = useStoreState(store);
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const appWs = st.config?.app_workspace || '';
  const curUnassigned = isUnassignedThread(st.config, st.room?.thread);
  const savedProjs = st.projects.filter((p) => p.folders?.length && `${p.name} ${p.folders.join(' ')}`.toLowerCase().includes(q));
  const recentDirs = st.workspaces.filter((w) => !samePath(w.path, appWs) && (w.path.toLowerCase().includes(q) || w.name.toLowerCase().includes(q)));

  return (
    <>
      <div className="search-box">
        <Icon name="Search" size={16} />
        <input
          id="query"
          autoComplete="off"
          placeholder="搜索最近的项目或文件夹"
          aria-label="搜索最近的项目或文件夹"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoFocus
        />
      </div>
      <div id="results">
        <button
          type="button"
          className="row"
          data-a="create-unassigned"
          onClick={() => store.createRoom('', { unassigned: true }).catch(store.fail)}
        >
          <Icon name="Inbox" size={16} />
          <div className="grow clip">无项目归属<small className="clip">默认工作区 · workspace</small></div>
          {curUnassigned && <Icon name="Check" size={16} className="accent" />}
        </button>

        <button
          type="button"
          className="row"
          data-a="project-new"
          onClick={() => store.openProjectEditor({ mode: 'create' })}
        >
          <Icon name="FolderPlus" size={16} />
          <span className="grow clip">创建项目（支持多文件夹 / 本地文件）…</span>
        </button>

        {savedProjs.length > 0 && (
          <>
            <hr />
            <div className="palette-group">已创建项目</div>
            {savedProjs.map((p) => (
              <div className="proj-saved-row" key={p.id}>
                <button
                  type="button"
                  className="row"
                  data-a="create-project"
                  data-v={p.id}
                  onClick={() => {
                    store.closeAll();
                    store.createRoom(p.folders[0], { workspaces: p.folders, project_id: p.id, project_name: p.name, project_files: p.files || [] }).catch(store.fail);
                  }}
                >
                  <Icon name={p.folders.length > 1 ? 'Layers' : 'Folder'} size={16} />
                  <div className="grow clip">
                    {p.name}
                    <small className="clip">
                      {p.folders.length > 1 ? `${p.folders.length} 个目录 · ` : ''}
                      {p.folders.map(baseName).join(' / ')}
                    </small>
                  </div>
                </button>
                <button
                  type="button"
                  className="tiny icon-btn"
                  data-a="project-edit-saved"
                  data-v={p.id}
                  data-tip="管理项目"
                  onClick={() => store.openProjectEditor({ mode: 'edit-saved', id: p.id, name: p.name, folders: p.folders, files: p.files || [] })}
                >
                  <Icon name="SlidersHorizontal" size={13} />
                </button>
                <button
                  type="button"
                  className="tiny icon-btn"
                  data-a="project-del-saved"
                  data-v={p.id}
                  data-tip="移除项目"
                  onClick={() => store.removeSavedProject(p.id).catch(store.fail)}
                >
                  <Icon name="Trash2" size={13} />
                </button>
              </div>
            ))}
          </>
        )}

        <hr />
        <div className="palette-group">最近文件夹</div>
        {recentDirs.length > 0 ? (
          recentDirs.map((w) => (
            <button
              key={w.path}
              type="button"
              className="row"
              data-a="create"
              data-v={w.path}
              onClick={() => store.createRoom(w.path).catch(store.fail)}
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
          ))
        ) : (
          <EmptyMini icon="Folder" title="没有匹配的最近文件夹" />
        )}
      </div>
    </>
  );
};
