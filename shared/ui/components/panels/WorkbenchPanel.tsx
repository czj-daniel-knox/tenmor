import React, { useRef } from 'react';
import { fmtTimeSec, formatBytes, shortTime } from '../../lib/helpers.ts';
import { Avatar, EmptyMini, Icon } from '../../lib/icons.tsx';
import { highlightCode, renderProseHtml } from '../../lib/markdown.ts';
import { useStoreState, type StudioStore } from '../../store.ts';
import type { ArtifactManifest, ReviewAnnotation, WorkbenchPreview } from '../../types.ts';
import { CsvTable, DocxView, OpenerSplitButton, XlsxView } from './DocumentViews.tsx';

const KIND_ICON: Record<string, string> = {
  all: 'LayoutGrid',
  document: 'FileText',
  markdown: 'BookOpen',
  code: 'FileCode',
  spreadsheet: 'FileText',
  image: 'Eye',
  audio: 'Activity',
  video: 'ExternalLink',
  pdf: 'FileText',
  other: 'File',
};

const SOURCE_LABEL: Record<string, string> = {
  agent: 'Agent 产出',
  user: '用户登记',
  'external-edit': '外部编辑',
  workspace: '工作区',
};

function getPreviewAnnotations(store: StudioStore, preview: WorkbenchPreview): ReviewAnnotation[] {
  const root = preview.root === store.thread?.workspace ? '' : preview.root;
  return (store.state.room?.annotations || []).filter(
    (a) =>
      !a.worktree_id &&
      (a.artifact_id
        ? a.artifact_id === preview.artifact?.id
        : a.file === preview.relative && (a.root || '') === (root || '')),
  );
}

const PreviewStage: React.FC<{ store: StudioStore; preview: WorkbenchPreview }> = ({ store, preview }) => {
  const st = useStoreState(store);
  const mediaRef = useRef<HTMLAudioElement | HTMLVideoElement | null>(null);
  const dragOriginRef = useRef<{ rect: DOMRect; pointer: number; x0: number; y0: number } | null>(null);

  const art = preview.artifact;
  const versions = art?.versions || [];
  const curVer = versions.find((v) => v.version_id === art?.current_version_id) || versions[versions.length - 1];
  const draft = st.wbAnnDraft || {};
  const anns = getPreviewAnnotations(store, preview);
  const openCount = anns.filter((a) => a.status === 'open').length;
  const regionAnns = anns.filter((a) => a.anchor?.type === 'region');
  const regionIndex = new Map(regionAnns.map((a, idx) => [a.id, idx + 1]));
  const focusedAnn = st.wbFocusAnn;
  const syncMsg = st.workbench?.syncMsg;
  const isMdRendered = preview.kind === 'markdown' && st.wbMdRender;

  const updateDraft = (patch: Partial<typeof draft>) => {
    store.setState({ wbAnnDraft: { ...store.state.wbAnnDraft, ...patch } });
  };

  const markMediaTime = (which: 'start' | 'end') => {
    const el = mediaRef.current;
    const raw = Number(((el?.currentTime || 0)).toFixed(1));
    const maxD = el && Number.isFinite(el.duration) && el.duration > 0 ? el.duration : Infinity;
    const clamped = Math.max(0, Math.min(raw, maxD));
    if (which === 'start') {
      updateDraft({
        start_sec: clamped,
        end_sec: (draft.end_sec || 0) < clamped ? clamped : draft.end_sec,
      });
    } else {
      updateDraft({
        end_sec: clamped,
        start_sec: clamped < (draft.start_sec || 0) ? clamped : draft.start_sec,
      });
    }
  };

  const handleSaveAnn = async () => {
    const comment = String(draft.comment || '').trim();
    if (!comment) { store.notice('请输入批注意见'); return; }
    let anchor: any = { type: 'whole' };
    if (preview.kind === 'audio' || preview.kind === 'video') {
      const el = mediaRef.current;
      const maxD = el && Number.isFinite(el.duration) && el.duration > 0 ? el.duration : Infinity;
      const startSec = Math.max(0, Math.min(Number(draft.start_sec || 0), maxD));
      const endSec = Math.max(startSec, Math.min(Number(draft.end_sec || startSec), maxD));
      anchor = { type: 'time-range', start_sec: Number(startSec.toFixed(1)), end_sec: Number(endSec.toFixed(1)) };
    } else if (preview.kind === 'image' && draft.region?.w) {
      anchor = { type: 'region', ...draft.region };
    } else if (preview.kind === 'pdf') {
      anchor = { type: 'page-region', page: Math.max(1, Number(draft.page || 1)) };
    } else if (preview.kind === 'spreadsheet') {
      const rng = String(draft.range || '').trim();
      anchor = rng ? { type: 'cell-range', range: rng } : { type: 'whole', label: '整表批注' };
    } else if (preview.mode === 'external' || (preview.mode === 'office' && preview.officeKind === 'docx') || isMdRendered) {
      const loc = String(draft.loc || '').trim().slice(0, 80);
      anchor = loc ? { type: 'whole', label: loc } : { type: 'whole' };
    } else if (['code', 'markdown', 'document'].includes(preview.kind)) {
      const sLine = Math.max(1, Number(draft.start_line || 1));
      const eLine = Math.max(sLine, Number(draft.end_line || sLine));
      anchor = { type: 'text-range', start_line: sLine, end_line: eLine, side: 'new' };
    }

    const id = store.id;
    await store.api('review.add', {
      id,
      file: preview.relative,
      root: preview.root || '',
      artifact_id: preview.artifact?.id || '',
      version_id: preview.artifact?.current_version_id || '',
      anchor,
      start_line: anchor.start_line || 1,
      end_line: anchor.end_line || 1,
      comment,
    });
    const list = await store.api('review.list', { id });
    if (store.id !== id || !store.state.room) return;
    store.setState({
      room: { ...store.state.room, annotations: list },
      wbAnnDraft: { start_line: 1, end_line: 1, start_sec: 0, end_sec: 0, page: 1, range: '', loc: '', comment: '' },
    });
    store.notice('已保存产物批注');
  };

  const handleSendAnns = async () => {
    const id = store.id;
    const open = getPreviewAnnotations(store, preview).filter((a) => a.status === 'open');
    if (!open.length) { store.notice('当前产物没有待发送批注'); return; }
    const res = await store.api('review.send', { id, annotation_ids: open.map((a) => a.id), root: open[0].root || '' });
    const list = await store.api('review.list', { id });
    if (store.id === id && store.state.room) {
      store.setState({ room: { ...store.state.room, annotations: list } });
    }
    store.showPanel('activity');
    store.notice(`已打包 ${res.sent_count} 条批注派回修订`);
  };

  const handleAddManifest = async () => {
    const cur = st.workbench?.manifest?.items || [];
    if (cur.some((x) => x.artifact_id === preview.artifact?.id)) {
      store.notice('该产物已在素材清单中');
      return;
    }
    const ver = preview.artifact?.versions?.[preview.artifact.versions.length - 1];
    const next = [
      ...cur,
      {
        artifact_id: preview.artifact?.id || '',
        version_id: ver?.version_id || '',
        version_no: ver?.version_no || 1,
        name: preview.name,
        relative: preview.relative,
        root: preview.root || '',
        kind: preview.kind,
        role: '',
      },
    ];
    if (await store.saveManifest(next, st.workbench?.manifest?.note || '')) {
      store.notice('已加入素材清单');
    }
  };

  const openLocal = async () => {
    const r = await store.api('tools.open', { id: store.id, relative: preview.relative, root: preview.root || '' });
    store.notice(`已调用 ${r.openedWith} 打开，保存后点「检测外部修改」同步新版本`);
  };

  const openMenu = (el: HTMLElement) => {
    store.openMenuPopover(
      'opener-menu',
      el,
      {
        openers: preview.openers || [],
        openerId: preview.openerId || 'system',
        ruleId: preview.ruleId || '',
        scope: 'wb',
        relative: preview.relative,
        root: preview.root || '',
      },
      { triggerKey: 'opener-menu:wb', cls: 'opener-pop' },
    );
  };

  let mediaNode: React.ReactNode = null;
  if (preview.mode === 'media') {
    if (preview.kind === 'image') {
      mediaNode = (
        <div className="wb-image-stage">
          <div
            className="wb-image-bounds"
            data-wb-image-stage="1"
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              const rect = e.currentTarget.getBoundingClientRect();
              if (!rect.width || !rect.height) return;
              dragOriginRef.current = {
                rect,
                pointer: e.pointerId,
                x0: Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100)),
                y0: Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100)),
              };
              e.currentTarget.setPointerCapture?.(e.pointerId);
            }}
            onPointerCancel={() => { dragOriginRef.current = null; }}
            onLostPointerCapture={() => { dragOriginRef.current = null; }}
            onPointerUp={(e) => {
              const orig = dragOriginRef.current;
              if (!orig || orig.pointer !== e.pointerId) return;
              dragOriginRef.current = null;
              const x1 = Math.max(0, Math.min(100, ((e.clientX - orig.rect.left) / orig.rect.width) * 100));
              const y1 = Math.max(0, Math.min(100, ((e.clientY - orig.rect.top) / orig.rect.height) * 100));
              const w = Math.abs(x1 - orig.x0);
              const hVal = Math.abs(y1 - orig.y0);
              if (w < 2 || hVal < 2) return;
              updateDraft({
                region: {
                  x: Number(Math.min(orig.x0, x1).toFixed(1)),
                  y: Number(Math.min(orig.y0, y1).toFixed(1)),
                  w: Number(w.toFixed(1)),
                  h: Number(hVal.toFixed(1)),
                  unit: 'percent',
                },
              });
              setTimeout(() => (document.getElementById('wb-ann-text') as HTMLTextAreaElement | null)?.focus(), 10);
            }}
          >
            <img id="wb-img" src={preview.mediaUrl} alt={preview.name} draggable={false} />
            {!st.wbHideMarks &&
              regionAnns.map((a, idx) => {
                const rg = a.anchor as any;
                if (rg.unit === 'px') return null;
                return (
                  <button
                    key={a.id}
                    type="button"
                    className={`wb-saved-region${focusedAnn === a.id ? ' active' : ''}${a.status === 'resolved' ? ' resolved' : ''}`}
                    data-a="wb-focus-ann"
                    data-v={a.id}
                    style={{ left: `${rg.x}%`, top: `${rg.y}%`, width: `${rg.w}%`, height: `${rg.h}%` }}
                    data-tip={`批注 #${idx + 1}：${a.comment}`}
                    onClick={() => store.setState({ wbFocusAnn: focusedAnn === a.id ? '' : a.id })}
                  >
                    <span className="wb-region-tag">{idx + 1}</span>
                  </button>
                );
              })}
            {draft.region && draft.region.w > 0 && (
              <div
                className="wb-region-box"
                style={{ left: `${draft.region.x}%`, top: `${draft.region.y}%`, width: `${draft.region.w}%`, height: `${draft.region.h}%` }}
              />
            )}
          </div>
        </div>
      );
    } else if (preview.kind === 'audio') {
      mediaNode = (
        <div className="wb-audio-stage">
          <div className="wb-media-badge">
            <Icon name="Activity" size={18} />
            <strong>{preview.name}</strong>
            <small>{formatBytes(preview.bytes)}</small>
          </div>
          <audio id="wb-media-player" ref={mediaRef as any} controls preload="metadata" src={preview.mediaUrl} />
        </div>
      );
    } else if (preview.kind === 'video') {
      mediaNode = (
        <div className="wb-video-stage">
          <video id="wb-media-player" ref={mediaRef as any} controls preload="metadata" src={preview.mediaUrl} />
        </div>
      );
    } else if (preview.kind === 'pdf') {
      mediaNode = (
        <div className="wb-pdf-stage">
          <iframe src={preview.mediaUrl} title={preview.name} />
        </div>
      );
    }
  } else if (preview.mode === 'office') {
    if (preview.officeKind === 'docx' && preview.docx) {
      mediaNode = <DocxView docx={preview.docx} />;
    } else if (preview.officeKind === 'xlsx' && preview.xlsx) {
      mediaNode = (
        <XlsxView
          xlsx={preview.xlsx}
          activeIdx={st.wbSheetIdx}
          sheetAct="wb-sheet"
          onSelectSheet={(i) => store.setState({ wbSheetIdx: i })}
          cellAct="wb-csv-cell"
          selectedRange={draft.range || ''}
          onSelectCell={(ref, shift) => store.selectCsvCell(ref, shift)}
        />
      );
    }
  } else if (preview.mode === 'text') {
    if (preview.kind === 'spreadsheet' && /\.(csv|tsv)$/i.test(preview.name)) {
      mediaNode = (
        <CsvTable
          text={preview.text || ''}
          selectedRange={draft.range || ''}
          cellAct="wb-csv-cell"
          onSelectCell={(ref, shift) => store.selectCsvCell(ref, shift)}
        />
      );
    } else if (isMdRendered) {
      mediaNode = <div className="viewer-md prose" dangerouslySetInnerHTML={{ __html: renderProseHtml(preview.text || '') }} />;
    } else {
      const rawLines = String(preview.text || '').split('\n').slice(0, 600);
      const ext = preview.name.split('.').pop()?.toLowerCase() || '';
      const hl = highlightCode(preview.text || '', ext).split('\n');
      mediaNode = (
        <div className="viewer-code wb-code-box">
          {rawLines.map((ln, idx) => (
            <div className="source-line" key={idx}>
              <span>{idx + 1}</span>
              <code dangerouslySetInnerHTML={{ __html: hl[idx] ?? (ln || ' ') }} />
            </div>
          ))}
        </div>
      );
    }
  } else {
    mediaNode = (
      <div className="wb-external-card">
        <Icon name="FileText" size={24} />
        <strong>{preview.name}</strong>
        <p className="hint">{preview.note || '请使用本机已接入的专业软件打开编辑。'} · {formatBytes(preview.bytes)}</p>
        <div className="buttons">
          <button type="button" className="primary compact with-label" data-a="wb-open-local" onClick={() => openLocal().catch(store.fail)}>
            <Icon name="ExternalLink" size={14} />
            <span>用 {preview.opener} 打开</span>
          </button>
          <button type="button" className="outline compact with-label" data-a="wb-refresh" onClick={() => store.refreshWorkbench().catch(store.fail)}>
            <Icon name="RefreshCw" size={14} />
            <span>检测外部修改</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="wb-stage">
      <div className="wb-stage-bar">
        <button
          type="button"
          className="compact with-label"
          data-a="wb-back"
          data-tip="返回产物列表"
          onClick={() => {
            if (st.workbench) {
              store.setState({ workbench: { ...st.workbench, preview: null, syncMsg: null }, wbAnnDraft: {}, wbFocusAnn: '' });
            }
          }}
        >
          <Icon name="ArrowLeft" size={13} />
          <span>列表</span>
        </button>
        <strong className="clip grow" data-tip={preview.relative}>{preview.name}</strong>
        {curVer && <span className="wb-ver-chip">v{curVer.version_no} · {SOURCE_LABEL[curVer.source] || curVer.source}</span>}
        {preview.kind === 'markdown' && (
          <button
            type="button"
            className="compact outline with-label"
            data-a="wb-toggle-md"
            data-tip={st.wbMdRender ? '切换源码与行号' : '切换排版预览'}
            onClick={() => store.setState({ wbMdRender: !st.wbMdRender })}
          >
            <Icon name={st.wbMdRender ? 'FileCode' : 'BookOpen'} size={13} />
            <span>{st.wbMdRender ? '源码' : '排版'}</span>
          </button>
        )}
        {preview.mode !== 'external' && (
          <OpenerSplitButton
            openerId={preview.openerId}
            openerName={preview.opener}
            openAct="wb-open-local"
            menuAct="wb-open-menu"
            onOpen={() => openLocal().catch(store.fail)}
            onMenu={openMenu}
          />
        )}
        <button
          type="button"
          className="compact with-label"
          data-a="wb-add-manifest"
          data-tip="加入素材清单"
          onClick={() => handleAddManifest().catch(store.fail)}
        >
          <Icon name="Plus" size={13} />
          <span>入清单</span>
        </button>
      </div>

      {syncMsg && (
        <div className={`wb-sync-bar ${syncMsg.changed ? 'changed' : ''}`}>
          <Icon name={syncMsg.changed ? 'CircleCheck' : 'RefreshCw'} size={13} />
          <span>{syncMsg.text}</span>
        </div>
      )}

      {versions.length > 1 && art && (
        <div className="wb-ver-bar">
          <small className="muted">版本历史 ({versions.length})：</small>
          {[...versions].reverse().slice(0, 6).map((v) => (
            <span
              key={v.version_id}
              className={`wb-ver-pill ${v.version_id === art.current_version_id ? 'cur' : ''}`}
              data-tip={`${v.note || ''} · ${shortTime(v.created_at)}${v.recoverable ? ' · 可回滚快照' : ' · 仅文件引用'}`}
            >
              v{v.version_no}
              {v.storage === 'snapshot' ? '' : '(引)'}
              {v.version_id !== art.current_version_id && v.recoverable && (
                <button
                  type="button"
                  className="wb-restore-btn"
                  data-a="wb-restore"
                  data-v={`${art.id}|${v.version_id}|${v.version_no}`}
                  data-tip="先自动备份当前工作区文件，再恢复此快照"
                  onClick={() =>
                    store.confirm(
                      `恢复到历史版本 v${v.version_no}？`,
                      '系统将先自动检查并备份当前工作区文件（包含尚未登记的外部修改），再基于所选快照生成新版本。原有历史版本与批注全部保留。',
                      '确认恢复',
                      async () => {
                        const res = await store.api('artifacts.restore', { id: store.id, artifact_id: art.id, version_id: v.version_id });
                        await store.refreshWorkbench();
                        store.notice(res?.backed_up_version ? `已自动备份当前修改并恢复至 v${v.version_no}` : '已恢复历史快照并登记为新版本');
                      },
                    )
                  }
                >
                  恢复
                </button>
              )}
            </span>
          ))}
        </div>
      )}

      {mediaNode}
      {preview.truncated && <p className="hint">仅显示文件开头，请用本机应用查看全文。</p>}

      <div className="wb-ann-box">
        <div className="wb-ann-head"><strong>产物批注</strong></div>
        {(preview.kind === 'audio' || preview.kind === 'video') && (
          <div className="wb-anchor-row">
            <button type="button" className="compact outline" data-a="wb-mark-start" onClick={() => markMediaTime('start')}>
              标起点 ({fmtTimeSec(draft.start_sec || 0)})
            </button>
            <button type="button" className="compact outline" data-a="wb-mark-end" onClick={() => markMediaTime('end')}>
              标终点 ({fmtTimeSec(draft.end_sec || 0)})
            </button>
          </div>
        )}
        {preview.kind === 'image' && (
          <div className="wb-anchor-row">
            <small className="muted">
              {draft.region?.w
                ? `已框选 (${draft.region.x}%, ${draft.region.y}%, ${draft.region.w}%×${draft.region.h}%)`
                : '拖拽图片框选区域，或直接留言'}
            </small>
            {draft.region?.w ? (
              <button type="button" className="tiny icon-btn" data-a="wb-clear-region" data-tip="清除框选" onClick={() => updateDraft({ region: undefined })}>
                <Icon name="X" size={12} />
              </button>
            ) : null}
            {regionAnns.length > 0 && (
              <button
                type="button"
                className="compact outline with-label"
                data-a="wb-toggle-marks"
                onClick={() => store.setState({ wbHideMarks: !st.wbHideMarks })}
              >
                <Icon name={st.wbHideMarks ? 'Eye' : 'EyeOff'} size={12} />
                <span>{st.wbHideMarks ? `显示标记 (${regionAnns.length})` : '隐藏标记'}</span>
              </button>
            )}
          </div>
        )}
        {preview.kind === 'pdf' && (
          <div className="wb-anchor-row">
            <label className="wb-inline-field">
              页码{' '}
              <input
                id="wb-ann-page"
                type="number"
                min={1}
                style={{ width: 64 }}
                value={draft.page ?? 1}
                onChange={(e) => updateDraft({ page: Number(e.target.value) || 1 })}
              />
            </label>
          </div>
        )}
        {preview.kind === 'spreadsheet' && (
          <div className="wb-anchor-row">
            <label className="wb-inline-field">
              范围{' '}
              <input
                id="wb-ann-cells"
                style={{ width: 190 }}
                placeholder="点击单元格选中"
                value={draft.range || ''}
                onChange={(e) => updateDraft({ range: e.target.value })}
              />
            </label>
          </div>
        )}
        {(preview.mode === 'external' || (preview.mode === 'office' && preview.officeKind === 'docx') || isMdRendered) && (
          <div className="wb-anchor-row">
            <label className="wb-inline-field">
              位置{' '}
              <input
                id="wb-ann-loc"
                style={{ width: 220 }}
                placeholder={isMdRendered ? '如：核心目标 / 第 2 节' : '如：第 3 页 / 摘要'}
                value={draft.loc || ''}
                onChange={(e) => updateDraft({ loc: e.target.value })}
              />
            </label>
          </div>
        )}
        {preview.mode === 'text' && !isMdRendered && ['code', 'markdown', 'document'].includes(preview.kind) && (
          <div className="wb-anchor-row">
            <label className="wb-inline-field">
              起始行{' '}
              <input
                id="wb-ann-start"
                type="number"
                min={1}
                style={{ width: 68 }}
                value={draft.start_line ?? 1}
                onChange={(e) => updateDraft({ start_line: Number(e.target.value) || 1 })}
              />
            </label>
            <label className="wb-inline-field">
              结束行{' '}
              <input
                id="wb-ann-end"
                type="number"
                min={1}
                style={{ width: 68 }}
                value={draft.end_line ?? draft.start_line ?? 1}
                onChange={(e) => updateDraft({ end_line: Number(e.target.value) || 1 })}
              />
            </label>
          </div>
        )}
        <textarea
          id="wb-ann-text"
          rows={2}
          placeholder="输入修改意见…"
          value={draft.comment || ''}
          onChange={(e) => updateDraft({ comment: e.target.value })}
        />
        <div className="wb-ann-foot">
          <button
            type="button"
            className="outline compact with-label"
            data-a="wb-ann-save"
            onClick={() => handleSaveAnn().catch(store.fail)}
          >
            <Icon name="Check" size={13} />
            <span>保存批注</span>
          </button>
        </div>
      </div>

      {anns.length > 0 && (
        <div className="wb-ann-list">
          <div className="split">
            <b>本产物批注 ({anns.length})</b>
            {openCount > 0 && (
              <button
                type="button"
                className="primary compact with-label"
                data-a="wb-send-anns"
                data-v={preview.relative}
                onClick={() => handleSendAnns().catch(store.fail)}
              >
                <Icon name="ArrowUp" size={13} />
                <span>派回修改 ({openCount})</span>
              </button>
            )}
          </div>
          {anns.map((a) => {
            const rNo = regionIndex.get(a.id);
            const anc: any = a.anchor;
            const isTime = anc?.type === 'time-range';
            const isReg = anc?.type === 'region';
            const locLabel = isTime
              ? `▶ ${fmtTimeSec(anc.start_sec)}–${fmtTimeSec(anc.end_sec)}`
              : isReg
                ? `#${rNo || ''} 区域 ${anc.x}${anc.unit === 'px' ? 'px' : '%'},${anc.y}${anc.unit === 'px' ? 'px' : '%'} (${anc.w}×${anc.h})`
                : anc?.type === 'page-region'
                  ? `第 ${anc.page} 页`
                  : anc?.type === 'cell-range'
                    ? anc.range
                    : anc?.type === 'whole'
                      ? (anc.label || '整体意见')
                      : `L${a.start_line}${a.end_line > a.start_line ? `-${a.end_line}` : ''}`;
            return (
              <div className={`wb-ann-item ${a.status}${focusedAnn === a.id ? ' active' : ''}`} data-wb-ann={a.id} key={a.id}>
                <div className="wb-ann-meta">
                  {isTime ? (
                    <button
                      type="button"
                      className="wb-ann-loc"
                      data-a="wb-seek"
                      data-v={String(anc.start_sec)}
                      onClick={() => {
                        const el = mediaRef.current;
                        const sec = Math.max(0, Number(anc.start_sec) || 0);
                        if (el) {
                          el.currentTime = Number.isFinite(el.duration) && el.duration > 0 ? Math.min(sec, el.duration) : sec;
                          el.play?.().catch(() => {});
                        }
                      }}
                    >
                      {locLabel}
                    </button>
                  ) : isReg ? (
                    <button
                      type="button"
                      className="wb-ann-loc"
                      data-a="wb-focus-ann"
                      data-v={a.id}
                      onClick={() => store.setState({ wbFocusAnn: focusedAnn === a.id ? '' : a.id })}
                    >
                      {locLabel}
                    </button>
                  ) : (
                    <span className="wb-ann-loc">{locLabel}</span>
                  )}
                  <span className="wb-ann-st">
                    {{ open: '待发', sent: '已派', responded: '已回应', resolved: '已解决' }[a.status] || a.status}
                  </span>
                  <span className="grow" />
                  <button
                    type="button"
                    className="tiny icon-btn"
                    data-a="ann-resolve"
                    data-v={a.id}
                    data-tip="标记解决/重开"
                    onClick={async () => {
                      const id = store.id;
                      await store.api('review.update', { id, annotation_id: a.id, status: a.status === 'resolved' ? 'open' : 'resolved' });
                      const list = await store.api('review.list', { id });
                      if (store.id === id && store.state.room) store.setState({ room: { ...store.state.room, annotations: list } });
                    }}
                  >
                    <Icon name="Check" size={12} />
                  </button>
                  <button
                    type="button"
                    className="tiny icon-btn"
                    data-a="ann-del"
                    data-v={a.id}
                    data-tip="删除批注"
                    onClick={async () => {
                      const id = store.id;
                      await store.api('review.remove', { id, annotation_id: a.id });
                      const list = await store.api('review.list', { id });
                      if (store.id === id && store.state.room) store.setState({ room: { ...store.state.room, annotations: list } });
                    }}
                  >
                    <Icon name="Trash2" size={12} />
                  </button>
                </div>
                <p>{a.comment}</p>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

const ManifestView: React.FC<{ store: StudioStore; manifest: ArtifactManifest }> = ({ store, manifest }) => {
  const st = useStoreState(store);
  const items = manifest?.items || [];
  const regMap = new Map((st.workbench?.registered || []).map((a) => [a.id, a]));
  const targetMember = store.members.find((m) => m.id === st.workbench?.target);
  const targetLabel = targetMember ? targetMember.name : '主 Agent 统筹';

  if (!items.length) {
    return (
      <div className="wb-manifest">
        <EmptyMini icon="Layers" title="素材清单为空" note="在产物列表点击 + 号添加文件" />
      </div>
    );
  }

  const move = (idx: number, delta: number) => {
    const next = [...items];
    const to = idx + delta;
    if (to < 0 || to >= next.length) return;
    [next[idx], next[to]] = [next[to], next[idx]];
    store.saveManifest(next, manifest.note || '').catch(store.fail);
  };

  const remove = (idx: number) => {
    const next = items.filter((_, i) => i !== idx);
    store.saveManifest(next, manifest.note || '').catch(store.fail);
  };

  const upgrade = (idx: number) => {
    const it = items[idx];
    const art = regMap.get(it.artifact_id);
    const latest = art?.versions?.[art.versions.length - 1];
    if (!latest) return;
    const next = items.map((x, i) => (i === idx ? { ...x, version_id: latest.version_id, version_no: latest.version_no } : x));
    store.saveManifest(next, manifest.note || '').then(() => store.notice(`已更新「${it.name}」至最新版本 v${latest.version_no}`)).catch(store.fail);
  };

  const dispatch = async () => {
    const note = manifest.note || '';
    const target = st.workbench?.target || '';
    const id = store.id;
    if (!(await store.saveManifest(items, note))) return;
    await store.api('manifest.send', { id, target, note });
    if (store.id !== id) return;
    store.showPanel('activity');
    store.notice('已按素材清单派发任务');
  };

  return (
    <div className="wb-manifest">
      <div className="wb-man-list">
        {items.map((it, idx) => {
          const art = regMap.get(it.artifact_id);
          const ver = art?.versions?.find((v) => v.version_id === it.version_id);
          const latest = art?.versions?.[art.versions.length - 1];
          const outdated = Boolean(latest && ver && latest.version_id !== ver.version_id);
          return (
            <div className="wb-man-row" key={`${it.artifact_id}-${idx}`}>
              <span className="wb-man-idx">{idx + 1}</span>
              <div className="grow clip">
                <div className="wb-man-head">
                  <strong className="clip">{it.name}</strong>
                  {outdated && latest ? (
                    <>
                      <span className="wb-man-badge warn">新版 v{latest.version_no}</span>
                      <button type="button" className="wb-restore-btn" data-a="wb-man-upgrade" data-v={String(idx)} onClick={() => upgrade(idx)}>
                        更新
                      </button>
                    </>
                  ) : ver?.storage === 'snapshot' ? (
                    <span className="wb-man-badge ok">快照</span>
                  ) : (
                    <span className="wb-man-badge">引用</span>
                  )}
                </div>
                <small className="clip">{it.relative} · v{it.version_no}</small>
                <input
                  className="wb-man-role"
                  data-man-role={idx}
                  value={it.role || ''}
                  placeholder="用途（如：脚本 / 配音 / 封面）"
                  onChange={(e) => {
                    const latestItems = (store.state.workbench?.manifest?.items || items).map((x, i) =>
                      i === idx ? { ...x, role: e.target.value } : x,
                    );
                    store.updateManifestDraft(latestItems, undefined);
                  }}
                  onBlur={(e) => {
                    const cur = store.state.workbench?.manifest;
                    const next = (cur?.items || items).map((x, i) => (i === idx ? { ...x, role: e.target.value } : x));
                    store.saveManifest(next, cur?.note ?? manifest.note ?? '').catch(store.fail);
                  }}
                />
              </div>
              <div className="wb-man-ops">
                {idx > 0 && (
                  <button type="button" className="tiny icon-btn" data-a="wb-man-up" data-v={String(idx)} data-tip="上移" onClick={() => move(idx, -1)}>
                    <Icon name="ChevronUp" size={13} />
                  </button>
                )}
                {idx < items.length - 1 && (
                  <button type="button" className="tiny icon-btn" data-a="wb-man-down" data-v={String(idx)} data-tip="下移" onClick={() => move(idx, 1)}>
                    <Icon name="ChevronDown" size={13} />
                  </button>
                )}
                <button type="button" className="tiny icon-btn" data-a="wb-man-del" data-v={String(idx)} data-tip="移除" onClick={() => remove(idx)}>
                  <Icon name="X" size={13} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
      <textarea
        id="wb-man-note"
        rows={2}
        placeholder="编排说明（可选）…"
        value={manifest.note || ''}
        onChange={(e) => store.updateManifestDraft(undefined, e.target.value)}
        onBlur={(e) => {
          const curItems = store.state.workbench?.manifest?.items || items;
          store.saveManifest(curItems, e.target.value).catch(store.fail);
        }}
      />
      <div className="wb-man-send">
        <button
          type="button"
          className="pill-select-btn grow"
          data-a="wb-man-target-menu"
          data-tip="选择接收素材清单的成员"
          onClick={(e) => store.openMenuPopover('wb-man-target', e.currentTarget, {}, { triggerKey: 'wb-man-target:' })}
        >
          {targetMember ? <Avatar agent={targetMember} size={16} members={store.members} connections={st.connections} /> : <Icon name="Users" size={14} />}
          <span className="clip grow" style={{ textAlign: 'left' }}>{targetLabel}</span>
          <Icon name="ChevronDown" size={12} />
        </button>
        <button
          type="button"
          className="primary compact with-label"
          data-a="wb-man-dispatch"
          data-tip="按清单派发任务"
          onClick={() => dispatch().catch(store.fail)}
        >
          <Icon name="ArrowUp" size={13} />
          <span>派发</span>
        </button>
      </div>
    </div>
  );
};

export const WorkbenchPanel: React.FC<{ store: StudioStore }> = ({ store }) => {
  const st = useStoreState(store);
  const wb = st.workbench || { loading: false, registered: [], workspace: [], manifest: { items: [], note: '' }, filter: 'all', subtab: 'files' as const, preview: null };
  const subtab = wb.subtab || 'files';
  const manifestCount = wb.manifest?.items?.length || 0;
  const filter = wb.filter || 'all';

  const topBar = (
    <div className="wb-head">
      <div className="wb-tabs">
        <button
          type="button"
          className={`wb-tab ${subtab === 'files' ? 'on' : ''}`}
          data-a="wb-subtab"
          data-v="files"
          onClick={() => store.setState({ workbench: { ...wb, subtab: 'files' } })}
        >
          产物文件
        </button>
        <button
          type="button"
          className={`wb-tab ${subtab === 'manifest' ? 'on' : ''}`}
          data-a="wb-subtab"
          data-v="manifest"
          onClick={() => store.setState({ workbench: { ...wb, subtab: 'manifest' } })}
        >
          素材清单{manifestCount ? ` (${manifestCount})` : ''}
        </button>
      </div>
      <span className="grow" />
      <button
        type="button"
        className="tiny icon-btn"
        data-a="wb-wide"
        data-tip={st.wbWide ? '恢复常规宽度' : '加宽查看'}
        onClick={() => store.setState({ wbWide: !st.wbWide })}
      >
        <Icon name={st.wbWide ? 'PanelRight' : 'ZoomIn'} size={14} />
      </button>
    </div>
  );

  if (subtab === 'manifest') {
    return (
      <div className="panel-pad wb-root">
        {topBar}
        <ManifestView store={store} manifest={wb.manifest} />
      </div>
    );
  }

  if (wb.preview) {
    return (
      <div className="panel-pad wb-root">
        {topBar}
        <PreviewStage store={store} preview={wb.preview} />
      </div>
    );
  }

  const matchFilter = (item: { kind: string }) => {
    if (filter === 'all') return true;
    if (filter === 'doc') return ['document', 'markdown', 'pdf', 'spreadsheet'].includes(item.kind);
    if (filter === 'media') return ['image', 'audio', 'video'].includes(item.kind);
    return item.kind === filter;
  };

  const reg = (wb.registered || []).filter(matchFilter);
  const ws = (wb.workspace || []).filter(matchFilter);
  const attached = [
    ...new Map(
      store.messages.flatMap((m) => m.attachments || []).filter((v) => v?.id).map((v) => [v.id, v]),
    ).values(),
  ];
  const manifestSet = new Set((wb.manifest?.items || []).map((i) => i.artifact_id));

  const quickToggleManifest = async (relative: string, root: string) => {
    const regRes = await store.api('artifacts.register', { id: store.id, relative, root });
    const art = regRes.artifact;
    const cur = store.state.workbench?.manifest?.items || [];
    const exists = cur.findIndex((x) => x.artifact_id === art.id);
    const ver = art.versions[art.versions.length - 1];
    const next =
      exists >= 0
        ? cur.filter((_, i) => i !== exists)
        : [
            ...cur,
            {
              artifact_id: art.id,
              version_id: ver?.version_id || '',
              version_no: ver?.version_no || 1,
              name: art.name,
              relative: art.relative,
              root: art.root || '',
              kind: art.kind,
              role: '',
            },
          ];
    if (await store.saveManifest(next, store.state.workbench?.manifest?.note || '')) {
      store.notice(exists >= 0 ? '已从素材清单移除' : '已加入素材清单');
    }
  };

  const renderCard = (it: any, isReg: boolean) => {
    const ver = isReg ? (it.versions || []).at(-1) : null;
    const iconName = KIND_ICON[it.kind] || KIND_ICON.other;
    const inMan = isReg && manifestSet.has(it.id);
    const val = encodeURIComponent(JSON.stringify({ relative: it.relative, root: it.root || '' }));
    return (
      <div className={`wb-file-card ${inMan ? 'in-manifest' : ''}`} key={`${it.root || ''}:${it.relative}`}>
        <button
          type="button"
          className="wb-file-main"
          data-a="wb-preview"
          data-v={val}
          data-tip={it.relative}
          onClick={() => store.previewArtifact(it.relative, it.root || '').catch(store.fail)}
        >
          <span className={`wb-file-ico ${it.kind}`}>
            <Icon name={iconName} size={16} />
          </span>
          <div className="grow clip">
            <div className="wb-file-name">
              <strong className="clip">{it.name}</strong>
              {ver && <span className="wb-ver-mini">v{ver.version_no}</span>}
            </div>
            <small className="clip">
              {it.relative}
              {ver ? ` · ${SOURCE_LABEL[ver.source] || ''}` : ''}
              {it.bytes != null ? ` · ${formatBytes(it.bytes)}` : ver?.bytes != null ? ` · ${formatBytes(ver.bytes)}` : ''}
            </small>
          </div>
        </button>
        <div className="wb-file-ops">
          <button
            type="button"
            className={inMan ? 'tiny accent icon-btn' : 'tiny icon-btn'}
            data-a="wb-quick-manifest"
            data-v={val}
            data-tip={inMan ? '已在素材清单' : '加入素材清单'}
            onClick={() => quickToggleManifest(it.relative, it.root || '').catch(store.fail)}
          >
            <Icon name={inMan ? 'Check' : 'Plus'} size={13} />
          </button>
          <button
            type="button"
            className="tiny icon-btn"
            data-a="wb-quick-open"
            data-v={val}
            data-tip="用本机软件打开"
            onClick={() =>
              store.api('tools.open', { id: store.id, relative: it.relative, root: it.root || '' })
                .then((r) => store.notice(`已调用 ${r.openedWith} 打开`))
                .catch(store.fail)
            }
          >
            <Icon name="ExternalLink" size={13} />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="panel-pad wb-root">
      {topBar}
      <div className="wb-filters">
        {[['all', '全部'], ['doc', '文档'], ['code', '代码'], ['media', '图音视频']].map(([k, n]) => (
          <button
            key={k}
            type="button"
            className={`wb-chip ${filter === k ? 'on' : ''}`}
            data-a="wb-filter"
            data-v={k}
            onClick={() => store.setState({ workbench: { ...wb, filter: k } })}
          >
            {n}
          </button>
        ))}
      </div>

      {wb.loading && !reg.length && !ws.length && <p className="hint">正在扫描工作区产物与媒体文件…</p>}
      {reg.length > 0 && (
        <>
          <div className="wb-sec-title">已登记与版本追踪产物 · {reg.length}</div>
          <div className="wb-list">{reg.map((it) => renderCard(it, true))}</div>
        </>
      )}
      {ws.length > 0 && (
        <>
          <div className="wb-sec-title">工作区文件 · {ws.length}</div>
          <div className="wb-list">{ws.slice(0, 60).map((it) => renderCard(it, false))}</div>
        </>
      )}
      {!reg.length && !ws.length && !wb.loading && (
        <EmptyMini icon="FileText" title="暂无产物" note="Agent 生成的文件将自动显示于此" />
      )}
      {attached.length > 0 && (
        <>
          <div className="wb-sec-title">会话附件 · {attached.length}</div>
          {attached.map((a) => (
            <button
              key={a.id}
              type="button"
              className="row"
              data-a="preview"
              data-v={a.id}
              onClick={() =>
                store.api('preview', { id: store.id, attachment: a.id })
                  .then((att) => store.openModal({ kind: 'preview', attachment: att }))
                  .catch(store.fail)
              }
            >
              <Icon name="Paperclip" size={15} />
              <span className="grow clip">{a.name}</span>
              <small>{formatBytes(a.bytes)}</small>
            </button>
          ))}
        </>
      )}
    </div>
  );
};
