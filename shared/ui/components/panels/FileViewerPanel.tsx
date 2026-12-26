import React from 'react';
import { formatBytes } from '../../lib/helpers.ts';
import { FileTypeIcon } from '../../lib/filetypes.tsx';
import { EmptyMini, Icon } from '../../lib/icons.tsx';
import { highlightCodeLines, renderProseHtml } from '../../lib/markdown.ts';
import { useStoreState, type StudioStore } from '../../store.ts';
import { CsvTable, DocxView, OpenerSplitButton, XlsxView } from './DocumentViews.tsx';

export const FileViewerPanel: React.FC<{ store: StudioStore }> = ({ store }) => {
  const st = useStoreState(store);
  const v = store.activeViewer;
  if (!v) return <EmptyMini icon="FileText" title="未选择文件" note="点击消息中的文件链接或附件即可在此查看。" />;
  if (v.loading) return <div className="panel-pad"><p className="hint">正在读取 {v.ref || '文件'}…</p></div>;

  if (v.external) {
    const ext = v.external;
    return (
      <div className="panel-pad">
        <div className="ext-guard">
          <div className="ext-guard-head">
            <Icon name="Shield" size={18} className="warn" />
            <strong>项目外本机文件</strong>
          </div>
          <p className="ext-guard-path">{ext.path || v.ref}</p>
          <p className="hint">
            {ext.blocked
              ? '该文件属于可执行或受限归档类型，禁止内嵌预览；可在资源管理器中定位查看。'
              : '该文件位于当前项目目录之外，默认不会自动读取。授权后仅在你的电脑本地只读展示，绝不会自动发送给 API 模型。'}
          </p>
          <div className="buttons">
            {!ext.blocked && (
              <>
                <button
                  type="button"
                  className="primary with-label"
                  data-a="viewer-allow-ext"
                  onClick={() => store.openFileInSidebar(v.ref, { allowExternal: true }).catch(store.fail)}
                >
                  <Icon name="Eye" size={16} />
                  <span>允许查看此文件</span>
                </button>
                <button
                  type="button"
                  className="outline with-label"
                  data-a="viewer-allow-ext-dir"
                  onClick={() => store.openFileInSidebar(v.ref, { allowExternal: true, allowDir: true }).catch(store.fail)}
                >
                  <Icon name="FolderOpen" size={16} />
                  <span>本会话允许此目录</span>
                </button>
              </>
            )}
            <button
              type="button"
              className="compact with-label"
              data-a="viewer-locate-ext"
              onClick={() =>
                store.api('file.open', { id: store.id, relative: ext.path || v.ref, reveal: true, allow_external: true }).catch(store.fail)
              }
            >
              <Icon name="ExternalLink" size={16} />
              <span>定位文件</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (v.ambiguous) {
    const amb = v.ambiguous;
    return (
      <div className="panel-pad">
        <div className="ext-guard">
          <div className="ext-guard-head">
            <Icon name="FolderOpen" size={18} className="accent" />
            <strong>找到多处同名文件：{amb.query}</strong>
          </div>
          <p className="hint">请选择你要在侧边栏预览的具体文件：</p>
          <div className="wb-list">
            {(amb.candidates || []).map((c: any) => {
              const target = amb.line > 1 ? `${c.relative}:${amb.line}` : c.relative;
              return (
                <button
                  key={c.relative}
                  type="button"
                  className="row"
                  data-a="open-ref"
                  data-v={target}
                  onClick={() => store.openFileInSidebar(target).catch(store.fail)}
                >
                  <FileTypeIcon name={c.relative} size={15} />
                  <span className="grow clip">{c.relative}</span>
                  <small>{formatBytes(c.bytes)}</small>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  if (v.error) return <div className="panel-pad"><div className="notice">{v.error}</div></div>;
  const info = v.info;
  if (!info) return <EmptyMini icon="FileText" title="无法读取该文件" />;

  const scopeLabel = info.scope === 'external' ? '项目外只读' : info.scope === 'attachment' ? '会话附件' : '项目文件';
  const isMd = info.kind === 'markdown';
  const mdRendered = isMd && v.mdRender !== false;

  const openFile = async () => {
    const r = await store.api('file.open', {
      id: store.id,
      relative: info.scope === 'project' ? info.relative : info.path,
      reveal: false,
      root: info.scope === 'project' ? info.root : '',
      allow_external: info.scope === 'external',
    });
    if (r?.openedWith) store.notice(`已调用 ${r.openedWith} 打开`);
  };

  const locateFile = () =>
    store.api('file.open', {
      id: store.id,
      relative: info.scope === 'project' ? info.relative : info.path,
      reveal: true,
      root: info.scope === 'project' ? info.root : '',
      allow_external: info.scope === 'external',
    });

  const openMenu = (el: HTMLElement) => {
    store.openMenuPopover(
      'opener-menu',
      el,
      {
        openers: info.openers || [],
        openerId: info.openerId || 'system',
        ruleId: info.ruleId || '',
        scope: 'viewer',
        info,
      },
      { triggerKey: 'opener-menu:viewer', cls: 'opener-pop' },
    );
  };

  let contentNode: React.ReactNode = null;
  if (info.kind === 'image' && (info.mediaUrl || info.data)) {
    const src = info.mediaUrl ? info.mediaUrl : `data:${info.mime};base64,${info.data}`;
    contentNode = (
      <div className="viewer-image-wrap">
        <img
          src={src}
          alt={info.name}
          data-a="viewer-zoom"
          onClick={() => store.openModal({ kind: 'image-preview', title: info.name, src })}
        />
      </div>
    );
  } else if (info.kind === 'docx' && info.docx) {
    contentNode = <DocxView docx={info.docx} />;
  } else if (info.kind === 'xlsx' && info.xlsx) {
    contentNode = (
      <XlsxView
        xlsx={info.xlsx}
        activeIdx={v.sheetIdx || 0}
        sheetAct="viewer-sheet"
        onSelectSheet={(i) => store.updateActiveViewer({ sheetIdx: i })}
      />
    );
  } else if (info.kind === 'csv' && info.text != null) {
    contentNode = <CsvTable text={info.text} cellAct="" />;
  } else if (info.kind === 'audio' && info.mediaUrl) {
    contentNode = (
      <div className="wb-audio-stage">
        <div className="wb-media-badge">
          <Icon name="Activity" size={18} />
          <strong>{info.name}</strong>
          <small>{formatBytes(info.bytes)}</small>
        </div>
        <audio controls preload="metadata" src={info.mediaUrl} />
      </div>
    );
  } else if (info.kind === 'video' && info.mediaUrl) {
    contentNode = (
      <div className="wb-video-stage">
        <video controls preload="metadata" src={info.mediaUrl} />
      </div>
    );
  } else if (info.kind === 'pdf' && info.mediaUrl) {
    contentNode = (
      <div className="wb-pdf-stage">
        <iframe src={info.mediaUrl} title={info.name} />
      </div>
    );
  } else if (info.text != null) {
    if (mdRendered) {
      contentNode = <div className="viewer-md prose" dangerouslySetInnerHTML={{ __html: renderProseHtml(info.text) }} />;
    } else {
      const hlLines = info.lang ? highlightCodeLines(info.text, info.lang) : null;
      const rawLines: string[] = hlLines ? [] : String(info.text).replace(/\r\n?/g, '\n').split('\n');
      contentNode = (
        <div className="viewer-code">
          {(hlLines || rawLines).map((lineVal, i) => {
            const ln = (info.first || 1) + i;
            return (
              <div className={`source-line${ln === info.line ? ' line-selected' : ''}`} key={ln}>
                <span>{ln}</span>
                {hlLines ? (
                  <code dangerouslySetInnerHTML={{ __html: lineVal }} />
                ) : (
                  <code>{lineVal || ' '}</code>
                )}
              </div>
            );
          })}
        </div>
      );
    }
  } else {
    contentNode = (
      <div className="wb-external-card">
        <Icon name="FileText" size={24} />
        <strong>{info.name}</strong>
        <p className="hint">此格式暂不支持内嵌渲染，可点击右上角用本机专业软件打开查看。</p>
        <div className="buttons">
          <button type="button" className="primary compact with-label" data-a="viewer-open" onClick={() => openFile().catch(store.fail)}>
            <Icon name="ExternalLink" size={14} />
            <span>用 {info.opener || '默认程序'} 打开</span>
          </button>
          <button type="button" className="outline compact with-label" data-a="viewer-locate" onClick={() => locateFile().catch(store.fail)}>
            <Icon name="FolderOpen" size={14} />
            <span>定位文件</span>
          </button>
        </div>
      </div>
    );
  }

  const rawCrumb = String(info.relative || info.path || info.name || '').replace(/\\/g, '/');
  const crumbParts = rawCrumb.split('/').filter(Boolean);
  const crumbText = crumbParts.length > 3 ? `… / ${crumbParts.slice(-2).join(' / ')}` : crumbParts.join(' / ');

  return (
    <div className="panel-pad viewer-wrap">
      <div className="viewer-subbar">
        <div className="viewer-crumb-group clip" data-tip={info.path || info.relative}>
          {info.scope !== 'project' && <span className={`viewer-scope ${info.scope || 'project'}`}>{scopeLabel}</span>}
          <span className="viewer-crumb clip">{crumbText}</span>
          <small className="viewer-size">
            {info.bytes != null ? formatBytes(info.bytes) : ''}
            {info.count ? ` · ${info.count} 行` : ''}
          </small>
        </div>
        <div className="viewer-sub-ops">
          {isMd && (
            <button
              type="button"
              className="compact outline with-label"
              data-a="viewer-toggle-md"
              data-tip={mdRendered ? '查看源码与行号' : '排版预览'}
              onClick={() => store.updateActiveViewer({ mdRender: !mdRendered })}
            >
              <Icon name={mdRendered ? 'FileCode' : 'BookOpen'} size={13} />
              <span>{mdRendered ? '源码' : '排版'}</span>
            </button>
          )}
          {info.truncated && !v.full && (
            <button
              type="button"
              className="compact outline with-label"
              data-a="viewer-load-full"
              data-tip="加载全文"
              onClick={() => store.openFileInSidebar(v.ref, { allowExternal: info.scope === 'external', full: true }).catch(store.fail)}
            >
              <Icon name="ScrollText" size={13} />
              <span>全文</span>
            </button>
          )}
          {info.canOpen && (
            <OpenerSplitButton
              openerId={info.openerId}
              openerName={info.opener}
              openAct="viewer-open"
              menuAct="viewer-open-menu"
              onOpen={() => openFile().catch(store.fail)}
              onMenu={openMenu}
            />
          )}
          <button
            type="button"
            className="tiny icon-btn"
            data-a="copy-path"
            data-v={info.path || info.relative}
            data-tip="复制完整路径"
            onClick={() => store.copy(info.path || info.relative || '').catch(store.fail)}
          >
            <Icon name="Copy" size={13} />
          </button>
        </div>
      </div>
      {contentNode}
    </div>
  );
};
