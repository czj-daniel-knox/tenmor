import React, { useState } from 'react';
import { baseName, workspaceDirsOf } from '../../lib/helpers.ts';
import { FileTypeIcon } from '../../lib/filetypes.tsx';
import { Avatar, EmptyMini, Icon } from '../../lib/icons.tsx';
import { useStoreState, type StudioStore } from '../../store.ts';
import { DiffBlock } from './DocumentViews.tsx';

export const DiffPanel: React.FC<{ store: StudioStore }> = ({ store }) => {
  const st = useStoreState(store);
  const [reviewSync, setReviewSync] = useState(true);
  const d = st.diff;
  const anns = store.scopeAnnotations();
  const openAnns = anns.filter((a) => a.status === 'open');
  const fileAnns = d?.selected_file ? anns.filter((a) => a.file === d.selected_file) : [];
  const members = store.members;
  const recentEditor = store.tasks().findLast((t) =>
    t.files?.some((f) => f.replace(/\\/g, '/').endsWith(d?.selected_file || '__none__')),
  );
  const wts = st.room?.worktrees || [];
  const activeWt = st.activeWorktree || '';
  const owner = wts.find((w) => w.id === activeWt)?.memberId;
  const defaultTarget =
    [st.reviewTarget, owner, recentEditor?.member_id, st.room?.thread?.lead_id].find((id) =>
      members.some((m) => m.id === id),
    ) || '';
  const targetObj = members.find((m) => m.id === defaultTarget);

  const dirs = workspaceDirsOf(st.config, st.room?.thread);
  const curRoot = st.activeRoot && dirs.includes(st.activeRoot) ? st.activeRoot : (dirs[0] || '');
  const hasScopeSwitch = wts.length > 0 || dirs.length > 1;
  const activeWtObj = wts.find((w) => w.id === activeWt);
  const activeWtMember = activeWtObj ? members.find((p) => p.id === activeWtObj.memberId) : null;
  const scopeLabel = activeWt
    ? `工作树 · ${activeWtMember?.name || activeWtObj?.branch || ''}`
    : baseName(curRoot) || '主工作区';

  const handleSaveAnn = async (comment: string) => {
    const draft = st.annDraft;
    if (!draft) return;
    const clean = comment.trim();
    if (!clean) { store.notice('请输入批注内容'); return; }
    const id = store.id;
    await store.api('review.add', {
      id,
      ...store.reviewScope(),
      file: draft.file,
      side: draft.side,
      start_line: draft.line,
      end_line: draft.line,
      snippet: draft.snippet,
      comment: clean,
      base_head: d?.head || '',
    });
    if (store.id !== id) return;
    const list = await store.api('review.list', { id });
    if (store.id === id && store.state.room) {
      store.setState({ annDraft: null, room: { ...store.state.room, annotations: list } });
      store.notice('已添加行级批注');
    }
  };

  const handleToggleResolve = async (annId: string) => {
    const cur = (st.room?.annotations || []).find((a) => a.id === annId);
    if (!cur) return;
    const id = store.id;
    await store.api('review.update', { id, annotation_id: annId, status: cur.status === 'resolved' ? 'open' : 'resolved' });
    const list = await store.api('review.list', { id });
    if (store.id === id && store.state.room) {
      store.setState({ room: { ...store.state.room, annotations: list } });
    }
  };

  const handleDeleteAnn = async (annId: string) => {
    const id = store.id;
    await store.api('review.remove', { id, annotation_id: annId });
    const list = await store.api('review.list', { id });
    if (store.id === id && store.state.room) {
      store.setState({ room: { ...store.state.room, annotations: list } });
    }
  };

  const handleSendReview = async () => {
    const target = st.reviewTarget || owner || '';
    const id = store.id;
    const annotation_ids = store.scopeAnnotations().filter((a) => a.status === 'open').map((a) => a.id);
    if (st.diffPending || !annotation_ids.length) throw new Error('请重新核对要发送的批注');
    const scope = store.reviewScope();
    const res = await store.api('review.send', { id, target, sync: reviewSync, annotation_ids, ...scope });
    if (store.id !== id) return;
    const list = await store.api('review.list', { id });
    if (store.id === id && store.state.room) {
      store.setState({ room: { ...store.state.room, annotations: list } });
    }
    const curScope = store.reviewScope();
    if (store.state.panel === 'diff' && scope.worktree_id === curScope.worktree_id && scope.root === curScope.root) {
      store.showPanel('activity');
    }
    store.notice(`已打包 ${res.sent_count} 条批注发起返工`);
  };

  const handleWtPreview = async () => {
    const id = store.id;
    const prev = await store.api('worktree.preview', { id, worktree_id: activeWt });
    if (id !== store.id || activeWt !== store.state.activeWorktree || store.state.panel !== 'diff') return;
    if (prev.empty) { store.notice('该工作树暂无可应用的变更'); return; }
    store.openModal({ kind: 'wt-apply', worktreeId: activeWt, preview: prev });
  };

  const handleWtPatch = async () => {
    const res = await store.api('worktree.patch', { id: store.id, worktree_id: activeWt });
    if (!res.patch) { store.notice('该工作树暂无变更补丁'); return; }
    await store.copy(res.patch);
    store.notice('已复制完整 Patch');
  };

  const handleWtRemove = async () => {
    try {
      await store.api('worktree.remove', { id: store.id, worktree_id: activeWt });
      if (store.state.activeWorktree === activeWt) store.setState({ activeWorktree: '' });
      store.notice('已清理独立工作树');
      await store.loadDiff();
    } catch (e: any) {
      if (/未整合|拒绝自动清理/.test(e.message || '')) {
        store.confirm('工作树存在未整合修改', e.message, '仍要强制清理', async () => {
          await store.api('worktree.remove', { id: store.id, worktree_id: activeWt, force: true });
          if (store.state.activeWorktree === activeWt) store.setState({ activeWorktree: '' });
          store.notice('已强制清理独立工作树');
          await store.loadDiff();
        });
      } else {
        throw e;
      }
    }
  };

  if (!d) return <div className="panel-pad"><p className="hint">读取变更中…</p></div>;
  if (d.error) return <div className="panel-pad"><div className="notice">{d.error}</div></div>;
  if (!d.files?.length) {
    return (
      <div className="panel-pad">
        {hasScopeSwitch && (
          <div className="diff-top-row" style={{ marginBottom: 8 }}>
            <button
              type="button"
              className="pill-select-btn"
              data-a="diff-scope-menu"
              onClick={(e) => store.openMenuPopover('diff-scope', e.currentTarget, {}, { triggerKey: 'diff-scope:' })}
            >
              <Icon name={activeWt ? 'GitBranch' : 'Folder'} size={13} />
              <span className="clip">{scopeLabel}</span>
              <Icon name="ChevronDown" size={12} />
            </button>
          </div>
        )}
        <EmptyMini
          icon="FileDiff"
          title={d.is_git ? '暂无未提交变更' : d.isolated_from_parent ? '自由会话已隔离' : '未检测到 Git 仓库'}
          note={d.isolated_from_parent ? '无项目归属会话不读取上层 Git' : ''}
        />
      </div>
    );
  }

  return (
    <div className="diff-panel">
      <div className="diff-top-row">
        {hasScopeSwitch && (
          <button
            type="button"
            className="pill-select-btn"
            data-a="diff-scope-menu"
            data-tip="切换目录或独立工作树"
            onClick={(e) => store.openMenuPopover('diff-scope', e.currentTarget, {}, { triggerKey: 'diff-scope:' })}
          >
            <Icon name={activeWt ? 'GitBranch' : 'Folder'} size={13} />
            <span className="clip">{scopeLabel}</span>
            <Icon name="ChevronDown" size={12} />
          </button>
        )}
        {d.head && <span className="head-chip">{d.head}</span>}
        <span className="diff-top-count">{d.total_files || d.files.length} 文件</span>
        {openAnns.length > 0 && <span className="diff-top-count accent">{openAnns.length} 批注</span>}
        <span className="grow" />
        {activeWt && (
          <>
            <button type="button" className="tiny icon-btn" data-a="wt-preview" data-v={activeWt} data-tip="预检并应用回主工作区" onClick={() => handleWtPreview().catch(store.fail)}>
              <Icon name="GitBranch" size={14} />
            </button>
            <button type="button" className="tiny icon-btn" data-a="wt-patch" data-v={activeWt} data-tip="复制完整 Patch" onClick={() => handleWtPatch().catch(store.fail)}>
              <Icon name="Copy" size={13} />
            </button>
            <button type="button" className="tiny danger icon-btn" data-a="wt-remove" data-v={activeWt} data-tip="清理独立工作树" onClick={() => handleWtRemove().catch(store.fail)}>
              <Icon name="Trash2" size={13} />
            </button>
          </>
        )}
        <button
          type="button"
          className="compact"
          data-a="diff-toggle-files"
          data-tip={st.diffFilesCollapsed ? '展开文件列表' : '收起文件列表'}
          onClick={() => store.setState({ diffFilesCollapsed: !st.diffFilesCollapsed })}
        >
          <Icon name={st.diffFilesCollapsed ? 'ChevronDown' : 'ChevronUp'} size={13} />
          <span>{st.diffFilesCollapsed ? '文件列表' : '收起'}</span>
        </button>
      </div>

      <div className={`diff-file-list ${st.diffFilesCollapsed ? 'collapsed' : ''}`}>
        {d.files.map((f) => {
          const fc = anns.filter((a) => a.file === f.path && a.status === 'open').length;
          const title = f.old_path ? `${f.old_path} → ${f.path}` : f.path;
          return (
            <button
              key={f.path}
              type="button"
              className={`row ${d.selected_file === f.path ? 'chosen' : ''}`}
              data-a="diff-file"
              data-v={f.path}
              onClick={() => store.loadDiff(f.path).catch(store.fail)}
            >
              <FileTypeIcon name={f.path} size={15} />
              <span className="grow clip">{title}</span>
              {fc > 0 && <small className="accent">{fc}</small>}
              <small className="plus">+{f.added}</small>
              <small className="minus">−{f.removed}</small>
            </button>
          );
        })}
      </div>

      <div className="diff-stage">
        <div className="diff-stage-head">
          <span className="inline clip">
            <FileTypeIcon name={d.selected_file || ''} size={14} />
            <strong className="clip" data-tip={d.selected_file || ''}>{d.selected_file}</strong>
          </span>
          <div className="inline">
            {d.truncated && <small className="muted">节选</small>}
            <button
              type="button"
              className="compact with-label"
              data-a="attach-diff"
              data-v=""
              disabled={st.diffPending}
              data-tip="附加完整 Diff 到输入框"
              onClick={() => store.attachDiff().catch(store.fail)}
            >
              <Icon name="Plus" size={13} />
              <span>附加 Diff</span>
            </button>
          </div>
        </div>
        <DiffBlock
          text={d.diff}
          annotations={fileAnns}
          file={d.selected_file || ''}
          draft={st.annDraft}
          head={d.head || ''}
          editable
          onOpenDraft={(_idx, side, line, snippet) => {
            if (st.diffPending || !d.selected_file) return;
            store.setState({ annDraft: { file: d.selected_file, side, line, snippet, text: '' } });
          }}
          onSaveDraft={(comment) => handleSaveAnn(comment).catch(store.fail)}
          onCancelDraft={() => store.setState({ annDraft: null })}
          onToggleResolve={(annId) => handleToggleResolve(annId).catch(store.fail)}
          onDeleteAnn={(annId) => handleDeleteAnn(annId).catch(store.fail)}
        />
      </div>

      {openAnns.length > 0 && (
        <div className="diff-review-dock">
          <div className="review-bar-row">
            <button
              type="button"
              className="pill-select-btn"
              data-a="review-target-menu"
              data-tip="选择接收批注的返工成员"
              onClick={(e) => store.openMenuPopover('review-target', e.currentTarget, {}, { triggerKey: 'review-target:' })}
            >
              {targetObj ? <Avatar agent={targetObj} size={16} members={members} connections={st.connections} /> : <Icon name="Users" size={14} />}
              <span className="clip">{targetObj ? targetObj.name : '主 Agent 分工'}</span>
              <Icon name="ChevronDown" size={12} />
            </button>
            <label className="sync">
              <input type="checkbox" id="review-sync" checked={reviewSync} onChange={(e) => setReviewSync(e.target.checked)} /> 主控复核
            </label>
            <button
              type="button"
              className="primary compact with-label"
              data-a="review-send"
              data-v=""
              data-tip="打包发送批注返工"
              onClick={() => handleSendReview().catch(store.fail)}
            >
              <Icon name="ArrowUp" size={13} />
              <span>返工 ({openAnns.length})</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
