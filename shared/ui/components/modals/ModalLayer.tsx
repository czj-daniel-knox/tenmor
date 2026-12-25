import React from 'react';
import { Icon } from '../../lib/icons.tsx';
import { useStoreState, type StudioStore } from '../../store.ts';
import type { ModalSpec } from '../../types.ts';
import {
  AttachmentPreviewModal,
  ConfirmModal,
  FileSearchModal,
  HandoffModal,
  OutlineDialogModal,
  PendingCenterModal,
  ReferenceMessagesModal,
  ReferenceThreadsModal,
  RenameModal,
  RulePreviewModal,
  SkillListModal,
  SnippetModal,
  ToolAddModal,
  WatchDetailModal,
  WatchListModal,
  WatchPickModal,
  WorktreeApplyModal,
} from './BasicModals.tsx';
import { ConnectionModal } from './ConnectionModal.tsx';
import { MembersModal } from './MembersModal.tsx';
import { PlaybookEditorModal, PlaybooksModal } from './PlaybooksModal.tsx';
import { NewSessionModal, ProjectEditorModal } from './ProjectEditorModal.tsx';
import { SearchPaletteModal } from './SearchPaletteModal.tsx';
import { SettingsModal } from './SettingsModal.tsx';
import { UsageContent } from './UsageModal.tsx';

function describeModal(spec: ModalSpec): { cls: string; title: string } {
  switch (spec.kind) {
    case 'prefs': return { cls: 'prefs-window', title: '' };
    case 'usage': return { cls: 'usage', title: '多 Agent 额度与 API 消耗' };
    case 'members': return { cls: 'members', title: '本次会话成员' };
    case 'playbooks': return { cls: 'playbooks', title: '协作剧本' };
    case 'playbook-editor': return { cls: 'playbook-editor', title: spec.draft.id ? '编辑自定义剧本' : '新建自定义剧本' };
    case 'search': {
      const names: Record<string, string> = { attention: '待我处理', running: '进行中', archive: '已归档' };
      return { cls: 'search', title: spec.filter ? (names[spec.filter] || '搜索会话') : '快速定位与全文搜索' };
    }
    case 'projects': return { cls: 'projects', title: '新建会话' };
    case 'project-editor':
      return { cls: 'project-editor', title: spec.draft.mode === 'edit-thread' || spec.draft.mode === 'edit-saved' ? '管理项目' : '创建项目' };
    case 'pending-center': return { cls: 'pending-center', title: '待我处理中心' };
    case 'outline': return { cls: 'outline', title: '会话目录' };
    case 'file-search': return { cls: 'file-search', title: '从项目选择' };
    case 'skill-list': return { cls: 'skill-list', title: '本地技能' };
    case 'reference-threads': return { cls: 'reference', title: '引用历史会话' };
    case 'reference-messages': return { cls: 'references', title: '选择要引用的消息' };
    case 'snippet': return { cls: 'snippet', title: '添加文本或 Diff' };
    case 'preview': return { cls: 'preview', title: spec.attachment.name };
    case 'image-preview': return { cls: 'preview', title: spec.title };
    case 'confirm': return { cls: 'confirm', title: spec.title };
    case 'rename': return { cls: 'rename', title: spec.title };
    case 'conn':
      return {
        cls: 'conn',
        title: spec.connection ? `管理 ${spec.connection.name}` : spec.connKind === 'acp' ? '搜索并添加本地 Agent' : '添加连接',
      };
    case 'tool-add': return { cls: 'tool-add', title: '添加自定义本地专业应用' };
    case 'handoff': return { cls: 'handoff', title: '整理交接包转交其他成员' };
    case 'wt-apply': return { cls: 'wt-apply', title: '将工作树变更应用回主工作区' };
    case 'rule-preview': return { cls: 'rule-preview', title: spec.rule.name };
    case 'watch-list': return { cls: 'watch', title: '跟踪 Codex 原会话' };
    case 'watch-pick': return { cls: 'watch', title: '开始跟踪' };
    case 'watch-detail': return { cls: 'watch', title: '会话跟踪' };
  }
}

const ModalBody: React.FC<{ store: StudioStore; spec: ModalSpec }> = ({ store, spec }) => {
  switch (spec.kind) {
    case 'prefs': return <SettingsModal store={store} activeTab={spec.tab} />;
    case 'usage': return <UsageContent store={store} />;
    case 'members': return <MembersModal store={store} />;
    case 'playbooks': return <PlaybooksModal store={store} />;
    case 'playbook-editor': return <PlaybookEditorModal store={store} initialDraft={spec.draft} />;
    case 'search': return <SearchPaletteModal store={store} filter={spec.filter} />;
    case 'projects': return <NewSessionModal store={store} />;
    case 'project-editor': return <ProjectEditorModal store={store} initialDraft={spec.draft} />;
    case 'pending-center': return <PendingCenterModal store={store} />;
    case 'outline': return <OutlineDialogModal store={store} />;
    case 'file-search': return <FileSearchModal store={store} />;
    case 'skill-list': return <SkillListModal store={store} />;
    case 'reference-threads': return <ReferenceThreadsModal store={store} />;
    case 'reference-messages': return <ReferenceMessagesModal store={store} room={spec.room} />;
    case 'snippet': return <SnippetModal store={store} />;
    case 'preview': return <AttachmentPreviewModal attachment={spec.attachment} />;
    case 'image-preview': return <img alt={spec.title} src={spec.src} />;
    case 'confirm': return <ConfirmModal store={store} detail={spec.detail} yesLabel={spec.yesLabel} onConfirm={spec.onConfirm} />;
    case 'rename': return <RenameModal store={store} title={spec.title} initialValue={spec.value} onSubmit={spec.onSubmit} />;
    case 'conn': return <ConnectionModal store={store} connection={spec.connection} connKind={spec.connKind} />;
    case 'tool-add': return <ToolAddModal store={store} />;
    case 'handoff': return <HandoffModal store={store} packet={spec.packet} />;
    case 'wt-apply': return <WorktreeApplyModal store={store} worktreeId={spec.worktreeId} preview={spec.preview} />;
    case 'rule-preview': return <RulePreviewModal rule={spec.rule} />;
    case 'watch-list': return <WatchListModal store={store} sessions={spec.sessions} />;
    case 'watch-pick': return <WatchPickModal store={store} session={spec.session} />;
    case 'watch-detail': return <WatchDetailModal store={store} watch={spec.watch} />;
  }
};

const ModalBox: React.FC<{ store: StudioStore; spec: ModalSpec }> = ({ store, spec }) => {
  const { cls, title } = describeModal(spec);
  return (
    <div
      className="shade"
      onClick={(e) => {
        if (e.target === e.currentTarget) store.closeModal();
      }}
    >
      <div tabIndex={-1} className={`modal ${cls}`} role="dialog" aria-modal="true" aria-label={title || '设置'}>
        {title ? (
          <>
            <header>
              <h3>{title}</h3>
              <button type="button" className="icon-btn" data-a="close-dialog" aria-label="关闭" data-tip="关闭" onClick={store.closeModal}>
                <Icon name="X" size={16} />
              </button>
            </header>
            <div className="modal-content scroll">
              <ModalBody store={store} spec={spec} />
            </div>
          </>
        ) : (
          <ModalBody store={store} spec={spec} />
        )}
      </div>
    </div>
  );
};

export const ModalLayer: React.FC<{ store: StudioStore }> = ({ store }) => {
  const st = useStoreState(store);
  return (
    <>
      <div id="modal-layer">{st.modal && <ModalBox store={store} spec={st.modal} />}</div>
      <div id="extra-layer">{st.extraModal && <ModalBox store={store} spec={st.extraModal} />}</div>
    </>
  );
};
