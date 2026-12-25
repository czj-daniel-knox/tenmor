import React, { useEffect, useRef, useState } from 'react';
import { useStoreState, type StudioStore } from '../store.ts';
import { ChatFeed } from './ChatFeed.tsx';
import { Composer } from './Composer.tsx';
import { Header } from './Header.tsx';
import { InspectPanel } from './InspectPanel.tsx';
import { ModalLayer } from './modals/ModalLayer.tsx';
import { ApprovalDock } from './overlays/ApprovalDock.tsx';
import { PopoverLayer } from './overlays/PopoverLayer.tsx';
import { TooltipLayer } from './overlays/TooltipLayer.tsx';
import { Sidebar } from './Sidebar.tsx';

export const App: React.FC<{ store: StudioStore }> = ({ store }) => {
  const st = useStoreState(store);
  const pickerRef = useRef<HTMLInputElement | null>(null);
  const [dropActive, setDropActive] = useState(false);

  useEffect(() => {
    store.pickerEl = pickerRef.current;
    return () => { store.pickerEl = null; };
  }, [store]);

  // 窗口 resize 与 focus 自动刷新
  useEffect(() => {
    let resizeTimer: number | null = null;
    let lastFocusRefresh = 0;

    const onResize = () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => store.handleResize(), 100);
    };

    const onFocus = () => {
      const now = Date.now();
      const s = store.state;
      if (!store.id || !s.panel || now - lastFocusRefresh < 2500) return;
      lastFocusRefresh = now;
      if (s.panel === 'diff' && !s.diffPending) store.loadDiff(s.diff?.selected_file || '').catch(() => {});
      if (s.panel === 'files' && !s.workbench?.preview && !s.workbench?.loading) store.loadWorkbench().catch(() => {});
      if (s.panel === 'context' && !s.ctxEditKey) store.loadRules().catch(() => {});
    };

    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
        setDropActive(true);
      }
    };
    const onDragLeave = (e: DragEvent) => {
      if (!e.relatedTarget) setDropActive(false);
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      setDropActive(false);
      if (e.dataTransfer?.files?.length) {
        store.acceptFiles([...e.dataTransfer.files], 'compose').catch(store.fail);
      }
    };

    window.addEventListener('resize', onResize);
    window.addEventListener('focus', onFocus);
    document.addEventListener('dragover', onDragOver);
    document.addEventListener('dragleave', onDragLeave);
    document.addEventListener('drop', onDrop);
    return () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('dragover', onDragOver);
      document.removeEventListener('dragleave', onDragLeave);
      document.removeEventListener('drop', onDrop);
    };
  }, [store]);

  // 全局快捷键与浮层键盘导航
  useEffect(() => {
    const onKeyDown = async (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      const ctrl = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      const s = store.state;
      try {
        if (k === 'escape') {
          if (s.popover) store.closePopover();
          else if (s.modal || s.extraModal) store.closeModal();
          else if (s.ctxEditKey) store.setState({ ctxEditKey: '' });
          else if (s.editingMsgId) store.cancelEditMessage();
          else if (s.small && s.navOpen) store.toggleNav();
          else if (s.taskId) store.showPanel('activity');
          else if (s.panel) store.showPanel('');
          return;
        }

        if (s.popover && ['arrowdown', 'arrowup', 'arrowleft'].includes(k)) {
          const scope = document.querySelector<HTMLElement>('#menu-layer .popover');
          const buttons = scope ? Array.from(scope.querySelectorAll<HTMLButtonElement>('button:not([disabled])')) : [];
          if (k === 'arrowleft' && s.popover.kind === 'model' && s.popover.mode === 'list') {
            if (s.popover.model?.levels?.length) {
              e.preventDefault();
              store.switchModelPopoverMode('effort');
            }
            return;
          }
          if ((k === 'arrowdown' || k === 'arrowup') && buttons.length) {
            e.preventDefault();
            let i = buttons.indexOf(document.activeElement as HTMLButtonElement);
            if (i < 0) i = buttons.findIndex((b) => b.classList.contains('chosen'));
            const next = buttons[(i + (k === 'arrowdown' ? 1 : -1) + buttons.length) % buttons.length];
            if (s.popover.kind === 'menu' && s.popover.name === 'mention') {
              buttons.forEach((b) => b.classList.toggle('chosen', b === next));
            }
            next?.focus();
            return;
          }
        }

        if ((ctrl && ['n', 'k', 'b', ','].includes(k)) || (ctrl && e.shiftKey && (k === 'a' || k === 'm'))) {
          e.preventDefault();
          if (ctrl && e.shiftKey && k === 'm') {
            if (s.popover?.kind === 'model') store.closePopover();
            else {
              const btn = document.querySelector('[data-a="model"]');
              await store.openModelPopover(btn, store.lead, store.conn(store.lead), false, `model:${store.lead?.id || ''}`);
            }
            return;
          }
          if (k === 'n') {
            const [ws, projs] = await Promise.all([store.api('workspaces'), store.api('projects').catch(() => s.projects)]);
            store.setState({ workspaces: ws || [], projects: projs || [] });
            store.openModal({ kind: 'projects' });
          } else if (k === 'k') {
            store.openModal({ kind: 'search' });
          } else if (k === 'b') {
            store.toggleNav();
          } else if (k === ',') {
            store.openSettings('general');
          } else if (k === 'a') {
            store.togglePanel('activity');
          }
          return;
        }

        if (k === 'tab' && (s.modal || s.extraModal) && !s.popover) {
          const box = document.querySelector<HTMLElement>('#extra-layer .modal') || document.querySelector<HTMLElement>('#modal-layer .modal');
          if (box) {
            const focusables = Array.from(box.querySelectorAll<HTMLElement>('button:not([disabled]),textarea,input,a[href]')).filter(
              (n) => n.offsetParent,
            );
            if (focusables.length) {
              if ((e.shiftKey && e.target === focusables[0]) || (!e.shiftKey && e.target === focusables[focusables.length - 1])) {
                e.preventDefault();
                (e.shiftKey ? focusables[focusables.length - 1] : focusables[0]).focus();
              }
            }
          }
        }
      } catch (err) {
        store.fail(err);
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [store]);

  const navPx = Math.min(Math.max(204, st.navWidth), Math.max(204, window.innerWidth * 0.26));
  const maxRight = Math.max(300, window.innerWidth - (st.navOpen && !st.small ? Math.max(226, window.innerWidth * 0.2) + 400 : 360));
  const preferredRight =
    st.wbWide && (st.panel === 'files' || st.panel === 'viewer' || st.panel === 'diff')
      ? Math.min(700, maxRight)
      : st.rightWidth;
  const rightPx = Math.min(Math.max(310, preferredRight), maxRight);
  const blank = !store.messages.length && !store.runs.some((r) => r.status !== 'withdrawn');

  const workspaceClasses = [
    st.plugin ? 'embed' : '',
    st.small ? 'compact-mode' : '',
    st.navOpen ? 'has-nav' : '',
    st.panel ? 'has-panel' : '',
    blank ? 'blank' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const bindGrip = (side: 'left' | 'right') => ({
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      document.body.classList.add('resize');
    },
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      store.setSidebarWidth(side, side === 'left' ? e.clientX : window.innerWidth - e.clientX);
    },
    onLostPointerCapture: () => document.body.classList.remove('resize'),
  });

  return (
    <>
      <div
        id="workspace"
        className={workspaceClasses}
        style={{ ['--nav' as any]: `${navPx}px`, ['--right' as any]: `${rightPx}px` }}
      >
        <Sidebar store={store} />
        <div className="grip" data-grip="left" {...bindGrip('left')} />
        <main id="center">
          <Header store={store} />
          <ChatFeed store={store} />
          <Composer store={store} dropActive={dropActive} />
        </main>
        <div className="grip" data-grip="right" {...bindGrip('right')} />
        <InspectPanel store={store} />
        <div className="nav-shade" data-a="nav" onClick={store.toggleNav} />
      </div>

      <ApprovalDock store={store} rightOffset={st.panel && !st.small ? rightPx + 18 : 18} />
      <ModalLayer store={store} />
      <PopoverLayer store={store} />
      <TooltipLayer store={store} />
      <div id="toast" role="status" className={st.toastVisible ? 'show' : ''}>
        {st.toastText}
      </div>
      <input
        id="picker"
        ref={pickerRef}
        hidden
        type="file"
        multiple
        onChange={(e) => {
          const files = e.target.files ? [...e.target.files] : [];
          if (files.length) store.acceptFiles(files).catch(store.fail);
        }}
      />
    </>
  );
};
