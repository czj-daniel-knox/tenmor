import React, { useEffect, useRef } from 'react';
import { FileTypeIcon } from '../lib/filetypes.tsx';
import { Icon } from '../lib/icons.tsx';
import { useStoreState, type StudioStore } from '../store.ts';
import type { PanelKind } from '../types.ts';
import { ActivityListView, TaskDetailFooter, TaskDetailView } from './panels/ActivityPanel.tsx';
import { ContextPanel } from './panels/ContextPanel.tsx';
import { DiffPanel } from './panels/DiffPanel.tsx';
import { FileViewerPanel } from './panels/FileViewerPanel.tsx';
import { SideChatBody, SideChatFooter } from './panels/SideChatPanel.tsx';
import { WorkbenchPanel } from './panels/WorkbenchPanel.tsx';

const PANEL_TABS: Array<[PanelKind, string]> = [
  ['activity', '活动'],
  ['diff', '变更'],
  ['files', '产物'],
  ['context', '上下文'],
  ['side', '追问'],
];

export const InspectPanel: React.FC<{ store: StudioStore }> = ({ store }) => {
  const st = useStoreState(store);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  const openAnn = (st.room?.annotations || []).filter((a) => a.status === 'open').length;
  const sideCount = (st.sideChat?.items || []).filter((i) => i.role === 'assistant').length;

  useEffect(() => {
    if (st.panel === 'side' && bodyRef.current) {
      bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
    }
  }, [st.panel, st.sideChat?.items?.length, st.sideAsking]);

  const handleBodyClick = async (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const copyBtn = target.closest<HTMLButtonElement>('.code-copy');
    if (copyBtn) {
      const code = copyBtn.closest('.fence')?.querySelector('code')?.textContent || '';
      await store.copy(code).catch(store.fail);
      return;
    }
    const localRef = target.closest<HTMLButtonElement>('button.local-ref[data-a="open-ref"]');
    if (localRef && localRef.dataset.v) {
      e.preventDefault();
      store.openFileInSidebar(localRef.dataset.v).catch(store.fail);
    }
  };

  return (
    <aside id="inspect">
      <div id="panel-title">
        {st.taskId ? (
          <header className="panel-head">
            <button
              type="button"
              className="back with-label"
              data-a="back"
              data-v=""
              onClick={() => store.showPanel('activity')}
            >
              <Icon name="ArrowLeft" size={16} />
              <span>全部活动</span>
            </button>
            <span className="grow" />
            <button type="button" className="icon-btn" data-a="close-panel" data-tip="关闭" onClick={() => store.showPanel('')}>
              <Icon name="X" size={16} />
            </button>
          </header>
        ) : st.panel === 'viewer' ? (
          <header className="panel-head viewer-tabs-head">
            <button
              type="button"
              className="tiny icon-btn"
              data-a="viewer-back"
              data-tip="返回主面板"
              onClick={() => store.showPanel(st.lastPanel || 'activity')}
            >
              <Icon name="ArrowLeft" size={15} />
            </button>
            {st.viewerTabs.length > 0 ? (
              <div className="viewer-tabs-strip">
                {st.viewerTabs.map((tab) => {
                  const on = tab.id === st.viewerTabId;
                  const name = tab.info?.name || tab.external?.name || tab.title || '文件预览';
                  return (
                    <div className={`viewer-tab ${on ? 'on' : ''}`} key={tab.id}>
                      <button
                        type="button"
                        className="viewer-tab-main"
                        data-a="viewer-tab"
                        data-v={tab.id}
                        data-tip={tab.info?.relative || tab.info?.path || tab.ref || name}
                        onClick={() => store.selectViewerTab(tab.id)}
                      >
                        <FileTypeIcon name={name} kind={tab.info?.kind} size={14} />
                        <span className="clip">{name}</span>
                      </button>
                      <button
                        type="button"
                        className="viewer-tab-x"
                        data-a="viewer-tab-close"
                        data-v={tab.id}
                        data-tip="关闭此标签"
                        aria-label="关闭标签"
                        onClick={() => store.closeViewerTab(tab.id)}
                      >
                        <Icon name="X" size={11} />
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <span className="viewer-head-title clip">文件预览</span>
            )}
            <span className="grow" />
            <button
              type="button"
              className="tiny icon-btn"
              data-a="viewer-wide"
              data-tip={st.wbWide ? '恢复常规宽度' : '加宽查看窗口'}
              onClick={() => store.setState({ wbWide: !st.wbWide })}
            >
              <Icon name={st.wbWide ? 'PanelRight' : 'ZoomIn'} size={14} />
            </button>
            <button type="button" className="icon-btn" data-a="close-panel" data-tip="关闭" onClick={() => store.showPanel('')}>
              <Icon name="X" size={16} />
            </button>
          </header>
        ) : (
          <header className="panel-head">
            {PANEL_TABS.map(([v, n]) => (
              <button
                key={v}
                type="button"
                data-a="tab"
                data-v={v}
                className={st.panel === v ? 'active' : ''}
                onClick={() => store.showPanel(v)}
              >
                {v === 'diff' && openAnn ? `${n} ${openAnn}` : v === 'side' && sideCount ? `${n} ${sideCount}` : n}
              </button>
            ))}
            <span className="grow" />
            {st.panel === 'diff' && (
              <button
                type="button"
                className="tiny icon-btn"
                data-a="diff-wide"
                data-tip={st.wbWide ? '恢复常规宽度' : '加宽代码视图'}
                onClick={() => store.setState({ wbWide: !st.wbWide })}
              >
                <Icon name={st.wbWide ? 'PanelRight' : 'ZoomIn'} size={14} />
              </button>
            )}
            <button type="button" className="icon-btn" data-a="close-panel" data-tip="关闭" onClick={() => store.showPanel('')}>
              <Icon name="X" size={16} />
            </button>
          </header>
        )}
      </div>

      <div id="panel-body" ref={bodyRef} className="scroll" onClick={(e) => handleBodyClick(e).catch(store.fail)}>
        {st.taskId ? (
          <TaskDetailView store={store} />
        ) : st.panel === 'activity' ? (
          <ActivityListView store={store} />
        ) : st.panel === 'diff' ? (
          <DiffPanel store={store} />
        ) : st.panel === 'files' ? (
          <WorkbenchPanel store={store} />
        ) : st.panel === 'context' ? (
          <ContextPanel store={store} />
        ) : st.panel === 'side' ? (
          <SideChatBody store={store} />
        ) : st.panel === 'viewer' ? (
          <FileViewerPanel store={store} />
        ) : null}
      </div>

      <div id="panel-footer">
        {st.taskId ? (
          <TaskDetailFooter store={store} />
        ) : st.panel === 'side' ? (
          <SideChatFooter store={store} />
        ) : null}
      </div>
    </aside>
  );
};
