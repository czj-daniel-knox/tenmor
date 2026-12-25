import React, { useEffect, useRef, useState } from 'react';
import { colLetter, isNumericCell, parseCellRange } from '../../lib/helpers.ts';
import { AppBrandIcon, Icon } from '../../lib/icons.tsx';
import type { DiffAnnotationDraft, ReviewAnnotation } from '../../types.ts';

export const OpenerSplitButton: React.FC<{
  openerId?: string;
  openerName?: string;
  openAct: string;
  menuAct: string;
  onOpen: () => void;
  onMenu: (el: HTMLElement) => void;
}> = ({ openerId = 'system', openerName = '系统默认关联程序', openAct, menuAct, onOpen, onMenu }) => (
  <div className="opener-split" data-tip={`当前默认打开方式：${openerName}`}>
    <button
      type="button"
      className="opener-main"
      data-a={openAct}
      data-v=""
      data-tip={`用 ${openerName} 打开`}
      onClick={onOpen}
    >
      <AppBrandIcon appId={openerId} size={15} />
      <span>打开</span>
    </button>
    <button
      type="button"
      className="opener-caret"
      data-a={menuAct}
      data-v=""
      data-tip="切换其他本机软件打开或设默认"
      aria-label="选择本机打开软件"
      onClick={(e) => onMenu(e.currentTarget)}
    >
      <Icon name="ChevronDown" size={12} />
    </button>
  </div>
);

function renderRuns(runs: Array<{ t?: string; b?: boolean; i?: boolean }> = []) {
  return runs.map((r, idx) => {
    const parts = String(r.t || '').split('\n');
    let node: React.ReactNode = parts.map((p, pi) => (
      <React.Fragment key={pi}>
        {pi > 0 && <br />}
        {p}
      </React.Fragment>
    ));
    if (r.b) node = <strong>{node}</strong>;
    if (r.i) node = <em>{node}</em>;
    return <React.Fragment key={idx}>{node}</React.Fragment>;
  });
}

export const DocxView: React.FC<{ docx: any }> = ({ docx }) => {
  const blocks: any[] = docx?.blocks || [];
  if (!blocks.length) {
    return (
      <div className="empty-mini">
        <p className="hint">文档正文为空，可点击右上角用 Microsoft Word 查看完整内容。</p>
      </div>
    );
  }
  const st = docx.stats || {};
  const nodes: React.ReactNode[] = [];
  let listBuf: any[] = [];
  const flushList = (key: string) => {
    if (!listBuf.length) return;
    nodes.push(
      <ul key={key}>
        {listBuf.map((blk, idx) => (
          <li key={idx}>{renderRuns(blk.runs)}</li>
        ))}
      </ul>,
    );
    listBuf = [];
  };
  blocks.forEach((blk, i) => {
    if (blk.type === 'list') {
      listBuf.push(blk);
      return;
    }
    flushList(`ul-${i}`);
    if (blk.type === 'heading') {
      const lv = Math.max(1, Math.min(4, Number(blk.level) || 1));
      const Tag = `h${lv}` as 'h1' | 'h2' | 'h3' | 'h4';
      nodes.push(<Tag key={i}>{renderRuns(blk.runs)}</Tag>);
    } else if (blk.type === 'table') {
      const rows: string[][] = blk.rows || [];
      if (!rows.length) return;
      const head = rows[0];
      const body = rows.slice(1);
      nodes.push(
        <div className="table-wrap docx-table-wrap" key={i}>
          <table className="docx-table">
            <thead>
              <tr>
                {head.map((c, ci) => (
                  <th key={ci}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {body.map((r, ri) => (
                <tr key={ri}>
                  {head.map((_, ci) => (
                    <td key={ci}>{r[ci] ?? ''}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
    } else {
      nodes.push(<p key={i}>{renderRuns(blk.runs)}</p>);
    }
  });
  flushList('ul-end');

  return (
    <div className="viewer-docx-wrap">
      <div className="viewer-docx-stats">
        Word 文档直读 · 共 {st.paragraphs || 0} 段
        {st.tables ? ` · ${st.tables} 个表格` : ''} · 约 {(st.chars || 0).toLocaleString()} 字
        {docx.truncated ? '（已展示前 450 块，点右上角用 Word 查看全文）' : ''}
      </div>
      <article className="viewer-docx viewer-md prose">{nodes}</article>
    </div>
  );
};

export const XlsxView: React.FC<{
  xlsx: any;
  activeIdx: number;
  sheetAct: string;
  onSelectSheet: (idx: number) => void;
  cellAct?: string;
  selectedRange?: string;
  onSelectCell?: (ref: string, shiftKey: boolean) => void;
}> = ({ xlsx, activeIdx, sheetAct, onSelectSheet, cellAct = '', selectedRange = '', onSelectCell }) => {
  const sheets: any[] = xlsx?.sheets || [];
  if (!sheets.length) return <p className="hint">工作簿中未检测到工作表</p>;
  const idx = Math.max(0, Math.min(sheets.length - 1, Number(activeIdx) || 0));
  const cur = sheets[idx];
  const rows: any[][] = cur.rows || [];
  const head = rows[0] || [];
  const body = rows.slice(1);
  const cols = Math.max(1, cur.totalCols || head.length);
  const sel = parseCellRange(selectedRange);

  return (
    <div className="viewer-xlsx-wrap">
      {sheets.length > 1 ? (
        <div className="xlsx-sheets">
          {sheets.map((sh, i) => (
            <button
              key={i}
              type="button"
              className={`wb-chip ${i === idx ? 'on' : ''}`}
              data-a={sheetAct}
              data-v={String(i)}
              onClick={() => onSelectSheet(i)}
            >
              {sh.name}
            </button>
          ))}
        </div>
      ) : (
        <div className="viewer-docx-stats">
          工作表：{cur.name} · 共 {cur.totalRows} 行 × {cols} 列{cur.truncated ? '（展示前 120 行）' : ''}
        </div>
      )}
      {rows.length > 0 ? (
        <div className="table-wrap wb-csv">
          <table>
            <thead>
              <tr>
                <th>#</th>
                {Array.from({ length: cols }, (_, ci) => (
                  <th key={ci}>
                    <span className="csv-col-letter">{colLetter(ci)}</span>
                    {head[ci] || ''}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {body.map((r, ri) => {
                const rowNo = ri + 2;
                return (
                  <tr key={ri}>
                    <td className="csv-rn">{rowNo}</td>
                    {Array.from({ length: cols }, (_, ci) => {
                      const raw = r[ci] ?? '';
                      const ref = `${colLetter(ci)}${rowNo}`;
                      const isSel = sel && ci >= sel.cMin && ci <= sel.cMax && rowNo >= sel.rMin && rowNo <= sel.rMax;
                      const cls = ['csv-cell', isNumericCell(raw) ? 'csv-num' : '', isSel ? 'sel' : ''].filter(Boolean).join(' ');
                      if (cellAct && onSelectCell) {
                        return (
                          <td className={cls} key={ci}>
                            <button
                              type="button"
                              className="csv-cell-btn"
                              data-a={cellAct}
                              data-v={ref}
                              data-tip={`点击选中 ${ref}`}
                              onClick={(e) => onSelectCell(ref, e.shiftKey)}
                            >
                              {String(raw)}
                            </button>
                          </td>
                        );
                      }
                      return (
                        <td className={isNumericCell(raw) ? 'csv-num' : ''} key={ci}>
                          {String(raw)}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="hint">当前工作表为空</p>
      )}
    </div>
  );
};

export const CsvTable: React.FC<{
  text: string;
  selectedRange?: string;
  cellAct?: string;
  onSelectCell?: (ref: string, shiftKey: boolean) => void;
}> = ({ text, selectedRange = '', cellAct = 'wb-csv-cell', onSelectCell }) => {
  const rows = String(text || '').trim().split(/\r?\n/).slice(0, 80).map((line) => {
    const out: string[] = [];
    let cur = '';
    let inQ = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQ && line[i + 1] === '"') { cur += '"'; i += 1; }
        else inQ = !inQ;
      } else if ((ch === ',' || ch === '\t') && !inQ) {
        out.push(cur);
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur);
    return out;
  });
  if (!rows.length || (rows.length === 1 && rows[0].length === 1 && !rows[0][0])) return <p className="hint">表格为空</p>;
  const cols = Math.min(20, Math.max(...rows.map((r) => r.length)));
  const head = rows[0].slice(0, cols);
  const body = rows.slice(1);
  const sel = parseCellRange(selectedRange);

  return (
    <div className="table-wrap wb-csv">
      <table>
        <thead>
          <tr>
            <th>#</th>
            {head.map((c, i) => (
              <th key={i}>
                <span className="csv-col-letter">{colLetter(i)}</span>
                {c || ''}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body.map((r, ri) => {
            const rowNo = ri + 2;
            return (
              <tr key={ri}>
                <td className="csv-rn">{rowNo}</td>
                {Array.from({ length: cols }, (_, ci) => {
                  const raw = r[ci] ?? '';
                  const ref = `${colLetter(ci)}${rowNo}`;
                  const isSel = sel && ci >= sel.cMin && ci <= sel.cMax && rowNo >= sel.rMin && rowNo <= sel.rMax;
                  const cls = ['csv-cell', isNumericCell(raw) ? 'csv-num' : '', isSel ? 'sel' : ''].filter(Boolean).join(' ');
                  if (cellAct && onSelectCell) {
                    return (
                      <td className={cls} key={ci}>
                        <button
                          type="button"
                          className="csv-cell-btn"
                          data-a={cellAct}
                          data-v={ref}
                          data-tip={`点击选中 ${ref}（Shift+点击框选范围）`}
                          onClick={(e) => onSelectCell(ref, e.shiftKey)}
                        >
                          {raw}
                        </button>
                      </td>
                    );
                  }
                  return (
                    <td className={isNumericCell(raw) ? 'csv-num' : ''} key={ci}>
                      {raw}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

const ANN_STATUS_LABEL: Record<string, string> = {
  open: '待发',
  sent: '已发',
  responded: '已回应',
  resolved: '已解决',
};

export const DiffBlock: React.FC<{
  text?: string;
  annotations?: ReviewAnnotation[];
  file?: string;
  draft?: DiffAnnotationDraft | null;
  head?: string;
  editable?: boolean;
  onOpenDraft?: (idx: number, side: 'new' | 'old', line: number, snippet: string) => void;
  onSaveDraft?: (comment: string) => void;
  onCancelDraft?: () => void;
  onToggleResolve?: (annId: string) => void;
  onDeleteAnn?: (annId: string) => void;
}> = ({
  text = '',
  annotations = [],
  file = '',
  draft = null,
  head = '',
  editable = false,
  onOpenDraft,
  onSaveDraft,
  onCancelDraft,
  onToggleResolve,
  onDeleteAnn,
}) => {
  const [draftText, setDraftText] = useState(draft?.text || '');
  const draftRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setDraftText(draft?.text || '');
    if (draft) setTimeout(() => draftRef.current?.focus(), 10);
  }, [draft?.file, draft?.line, draft?.side]);

  const byLine = new Map<string, ReviewAnnotation[]>();
  for (const a of annotations) {
    if (file && a.file !== file) continue;
    const key = `${a.side === 'old' ? 'old' : 'new'}:${a.end_line}`;
    const arr = byLine.get(key) || [];
    arr.push(a);
    byLine.set(key, arr);
  }

  const rawLines = String(text || '').split('\n');
  if (rawLines[rawLines.length - 1] === '') rawLines.pop();

  let oldLine = 0;
  let newLine = 0;

  return (
    <div className="diff-view">
      {rawLines.map((line, idx) => {
        let a: string | number = '';
        let b: string | number = '';
        let kind = '';
        let side: 'new' | 'old' = 'new';
        let lineNum = 0;
        const match = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)/);
        if (match) {
          oldLine = Number(match[1]);
          newLine = Number(match[2]);
          kind = 'chunk';
        } else if (
          !oldLine &&
          !newLine &&
          /^(?:diff --git |index |--- |\+\+\+ |new file mode|deleted file mode|old mode|new mode|similarity index|rename from|rename to|Binary files)/.test(line)
        ) {
          kind = 'diff-meta-line';
        } else if (line.startsWith('@@')) {
          kind = 'chunk';
        } else if (line.startsWith('+')) {
          kind = 'added';
          b = newLine ? newLine++ : '';
          side = 'new';
          lineNum = Number(b) || 0;
        } else if (line.startsWith('-')) {
          kind = 'removed';
          a = oldLine ? oldLine++ : '';
          side = 'old';
          lineNum = Number(a) || 0;
        } else if (line.startsWith(' ') && oldLine && newLine) {
          a = oldLine++;
          b = newLine++;
          side = 'new';
          lineNum = Number(b) || 0;
        }

        const canComment = editable && lineNum > 0 && kind !== 'chunk' && kind !== 'diff-meta-line';
        const lineAnns = canComment ? byLine.get(`${side}:${lineNum}`) || [] : [];
        const editing = canComment && !!draft && draft.file === file && draft.side === side && draft.line === lineNum;

        return (
          <React.Fragment key={idx}>
            <div className={`diff-line ${kind} ${lineAnns.length ? 'has-ann' : ''}`}>
              {editable &&
                (canComment ? (
                  <button
                    type="button"
                    className="diff-add-btn"
                    data-a="ann-open"
                    data-v={`${idx}:${side}:${lineNum}`}
                    data-tip={`在第 ${lineNum} 行添加批注`}
                    onClick={() => {
                      const snippet = rawLines.slice(Math.max(0, idx - 1), Math.min(rawLines.length, idx + 2)).join('\n');
                      onOpenDraft?.(idx, side, lineNum, snippet);
                    }}
                  >
                    <Icon name="Plus" size={12} />
                  </button>
                ) : (
                  <span style={{ width: 20, flex: 'none' }} />
                ))}
              <small>{a}</small>
              <small>{b}</small>
              <code>{line || ' '}</code>
            </div>
            {(lineAnns.length > 0 || editing) && (
              <div className="diff-ann-wrap">
                {lineAnns.map((ann) => {
                  const stale = !!(head && ann.base_head && head !== ann.base_head);
                  const span = ann.start_line === ann.end_line ? `L${ann.start_line}` : `L${ann.start_line}-${ann.end_line}`;
                  const resolved = ann.status === 'resolved';
                  return (
                    <div className={`diff-ann-card ${ann.status}`} key={ann.id}>
                      <div className="diff-ann-head">
                        <strong>{span}</strong>
                        <span className={`ann-pill ${ann.status}`}>{ANN_STATUS_LABEL[ann.status] || ann.status}</span>
                        {stale && <span className="ann-pill stale">基线已变化</span>}
                        <span className="grow" />
                        <button
                          type="button"
                          className="tiny icon-btn"
                          data-a="ann-resolve"
                          data-v={ann.id}
                          data-tip={resolved ? '重新打开' : '标记已解决'}
                          onClick={() => onToggleResolve?.(ann.id)}
                        >
                          <Icon name={resolved ? 'RotateCcw' : 'Check'} size={13} />
                        </button>
                        <button
                          type="button"
                          className="tiny icon-btn"
                          data-a="ann-del"
                          data-v={ann.id}
                          data-tip="删除批注"
                          onClick={() => onDeleteAnn?.(ann.id)}
                        >
                          <Icon name="Trash2" size={13} />
                        </button>
                      </div>
                      <div className="diff-ann-body">{ann.comment}</div>
                    </div>
                  );
                })}
                {editing && (
                  <div className="diff-ann-editor">
                    <textarea
                      id="ann-text"
                      ref={draftRef}
                      rows={2}
                      placeholder={`输入第 ${lineNum} 行的修改意见…（Ctrl+Enter 保存）`}
                      value={draftText}
                      onChange={(e) => setDraftText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') { e.preventDefault(); onCancelDraft?.(); }
                        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          onSaveDraft?.(draftText);
                        }
                      }}
                    />
                    <div className="buttons">
                      <button type="button" className="outline with-label" data-a="ann-cancel" onClick={onCancelDraft}>
                        <span>取消</span>
                      </button>
                      <button
                        type="button"
                        className="primary with-label"
                        data-a="ann-save"
                        onClick={() => onSaveDraft?.(draftText)}
                      >
                        <Icon name="Check" size={16} />
                        <span>保存批注</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
};
