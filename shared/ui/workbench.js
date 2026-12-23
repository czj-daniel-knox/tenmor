import { act, B, I, h, bytes, prose, highlightCode, empty, shortTime } from './kit.js';

const KIND_META = {
  all: ['全部', 'LayoutGrid'],
  document: ['文档', 'FileText'],
  markdown: ['文档', 'BookOpen'],
  code: ['代码', 'FileCode'],
  spreadsheet: ['表格', 'FileText'],
  image: ['图片', 'Eye'],
  audio: ['音频', 'Activity'],
  video: ['视频', 'ExternalLink'],
  pdf: ['PDF', 'FileText'],
  other: ['其他', 'File'],
};

const SOURCE_LABEL = {
  agent: 'Agent 产出',
  user: '用户登记',
  'external-edit': '外部编辑',
  workspace: '工作区',
};

export function fmtTime(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function colLetter(i) {
  let n = i + 1;
  let out = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function isNumericCell(val) {
  const s = String(val ?? '').trim();
  return s !== '' && /^[+-]?(?:\d{1,3}(?:,\d{3})*|\d+)(?:\.\d+)?%?$/.test(s);
}

function parseCellRange(rangeText) {
  const m = String(rangeText || '').trim().toUpperCase().match(/^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/);
  if (!m) return null;
  const toIdx = (col) => col.split('').reduce((acc, ch) => acc * 26 + (ch.charCodeAt(0) - 64), 0) - 1;
  const c1 = toIdx(m[1]), r1 = Number(m[2]);
  const c2 = m[3] ? toIdx(m[3]) : c1, r2 = m[4] ? Number(m[4]) : r1;
  return { cMin: Math.min(c1, c2), cMax: Math.max(c1, c2), rMin: Math.min(r1, r2), rMax: Math.max(r1, r2) };
}

export function appBrandIcon(appId, size = 15) {
  const id = String(appId || 'system').toLowerCase();
  if (id === 'vscode') {
    return `<svg class="app-ico" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path fill="#007ACC" d="M17.5 2.2 7.8 11l-4-3L2 9.4l3.6 2.6L2 14.6 3.8 16l4-3 9.7 8.8L22 19.7V4.3L17.5 2.2z"/><path fill="#1F9CF0" d="M17.5 2.2v19.6L22 19.7V4.3L17.5 2.2z"/><path fill="#0065A9" d="M17.5 6.8 11.4 12l6.1 5.2V6.8z"/></svg>`;
  }
  if (id === 'word') {
    return `<svg class="app-ico" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="2" width="20" height="20" rx="4.5" fill="#185ABD"/><path fill="#fff" d="M6.4 7.5h2.1l1.5 6.3 1.6-6.3h1.8l1.6 6.3 1.5-6.3h2.1l-2.5 9.2h-2l-1.6-5.9-1.6 5.9h-2L6.4 7.5z"/></svg>`;
  }
  if (id === 'excel') {
    return `<svg class="app-ico" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="2" width="20" height="20" rx="4.5" fill="#107C41"/><path fill="#fff" d="M7.2 7.5h2.4l2.4 3.5 2.4-3.5h2.4l-3.6 4.7 3.7 4.8h-2.4L12 13.4 9.5 17H7.1l3.7-4.8-3.6-4.7z"/></svg>`;
  }
  if (id === 'wps') {
    return `<svg class="app-ico" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="2" width="20" height="20" rx="4.5" fill="#E64A3B"/><path fill="#fff" d="M6 8h2.2l1.8 5.6L12 9.2l2 4.4L15.8 8H18l-3 8.8h-1.8L12 12.6l-1.2 4.2H9L6 8z"/></svg>`;
  }
  if (id === 'jianying') {
    return `<svg class="app-ico" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="2" width="20" height="20" rx="4.5" fill="#181A1F"/><path fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M7 8l10 8M17 8L7 16"/></svg>`;
  }
  return I('ExternalLink', size - 1);
}

export function openerSplitButton(openerId, openerName, { openAct = 'viewer-open', menuAct = 'viewer-open-menu', openVal = '', menuVal = '' } = {}) {
  const shortName = openerId === 'vscode' ? 'VS Code' : openerId === 'word' ? 'Word' : openerId === 'excel' ? 'Excel' : openerId === 'wps' ? 'WPS' : openerId === 'jianying' ? '剪映' : openerId === 'system' ? '打开' : (openerName || '打开');
  const labelText = shortName === '打开' ? '打开' : '打开';
  return `<div class="opener-split" title="当前默认打开方式：${h(openerName || '系统默认关联程序')}">
    <button type="button" class="opener-main" ${act(openAct, openVal)} title="用 ${h(openerName || '默认程序')} 打开">${appBrandIcon(openerId, 15)}<span>${labelText}</span></button>
    <button type="button" class="opener-caret" ${act(menuAct, menuVal)} title="切换其他本机软件打开或设默认" aria-label="选择本机打开软件">${I('ChevronDown', 12)}</button>
  </div>`;
}

function renderRuns(runs) {
  return (runs || []).map((r) => {
    let out = h(r.t || '').replace(/\n/g, '<br>');
    if (r.b) out = `<strong>${out}</strong>`;
    if (r.i) out = `<em>${out}</em>`;
    return out;
  }).join('');
}

export function renderDocxView(docx) {
  const blocks = docx?.blocks || [];
  if (!blocks.length) {
    return '<div class="empty-mini"><p class="hint">文档正文为空，可点击右上角用 Microsoft Word 查看完整内容。</p></div>';
  }
  const st = docx.stats || {};
  const parts = [];
  let inList = false;
  const closeList = () => { if (inList) { parts.push('</ul>'); inList = false; } };
  for (const blk of blocks) {
    if (blk.type === 'list') {
      if (!inList) { parts.push('<ul>'); inList = true; }
      parts.push(`<li>${renderRuns(blk.runs)}</li>`);
      continue;
    }
    closeList();
    if (blk.type === 'heading') {
      const lv = Math.max(1, Math.min(4, Number(blk.level) || 1));
      parts.push(`<h${lv}>${renderRuns(blk.runs)}</h${lv}>`);
    } else if (blk.type === 'table') {
      const rows = blk.rows || [];
      if (!rows.length) continue;
      const head = rows[0];
      const body = rows.slice(1);
      parts.push(`<div class="table-wrap docx-table-wrap"><table class="docx-table"><thead><tr>${head.map((c) => `<th>${h(c).replace(/\n/g, '<br>')}</th>`).join('')}</tr></thead><tbody>${body.map((r) => `<tr>${head.map((_, ci) => `<td>${h(r[ci] ?? '').replace(/\n/g, '<br>')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
    } else {
      parts.push(`<p>${renderRuns(blk.runs)}</p>`);
    }
  }
  closeList();
  return `<div class="viewer-docx-wrap">
    <div class="viewer-docx-stats">Word 文档直读 · 共 ${st.paragraphs || 0} 段${st.tables ? ` · ${st.tables} 个表格` : ''} · 约 ${(st.chars || 0).toLocaleString()} 字${docx.truncated ? '（已展示前 450 块，点右上角用 Word 查看全文）' : ''}</div>
    <article class="viewer-docx viewer-md prose">${parts.join('')}</article>
  </div>`;
}

export function renderXlsxView(xlsx, activeIdx = 0, { sheetAct = 'viewer-sheet', cellAct = '', selectedRange = '' } = {}) {
  const sheets = xlsx?.sheets || [];
  if (!sheets.length) return '<p class="hint">工作簿中未检测到工作表</p>';
  const idx = Math.max(0, Math.min(sheets.length - 1, Number(activeIdx) || 0));
  const cur = sheets[idx];
  const rows = cur.rows || [];
  const head = rows[0] || [];
  const body = rows.slice(1);
  const cols = Math.max(1, cur.totalCols || head.length);
  const sel = parseCellRange(selectedRange);
  const sheetTabs = sheets.length > 1
    ? `<div class="xlsx-sheets">${sheets.map((sh, i) => `<button type="button" class="wb-chip ${i === idx ? 'on' : ''}" ${act(sheetAct, String(i))}>${h(sh.name)}</button>`).join('')}</div>`
    : `<div class="viewer-docx-stats">工作表：${h(cur.name)} · 共 ${cur.totalRows} 行 × ${cols} 列${cur.truncated ? '（展示前 120 行）' : ''}</div>`;
  const tableHtml = rows.length ? `<div class="table-wrap wb-csv"><table><thead><tr><th>#</th>${Array.from({ length: cols }, (_, ci) => `<th><span class="csv-col-letter">${colLetter(ci)}</span>${h(head[ci] || '')}</th>`).join('')}</tr></thead><tbody>${body.map((r, ri) => {
    const rowNo = ri + 2;
    return `<tr><td class="csv-rn">${rowNo}</td>${Array.from({ length: cols }, (_, ci) => {
      const raw = r[ci] ?? '';
      const ref = `${colLetter(ci)}${rowNo}`;
      const isSel = sel && ci >= sel.cMin && ci <= sel.cMax && rowNo >= sel.rMin && rowNo <= sel.rMax;
      const cls = ['csv-cell', isNumericCell(raw) ? 'csv-num' : '', isSel ? 'sel' : ''].filter(Boolean).join(' ');
      if (cellAct) {
        return `<td class="${cls}"><button type="button" class="csv-cell-btn" ${act(cellAct, ref)} title="点击选中 ${ref}">${h(raw)}</button></td>`;
      }
      return `<td class="${isNumericCell(raw) ? 'csv-num' : ''}">${h(raw)}</td>`;
    }).join('')}</tr>`;
  }).join('')}</tbody></table></div>` : '<p class="hint">当前工作表为空</p>';
  return `<div class="viewer-xlsx-wrap">${sheetTabs}${tableHtml}</div>`;
}

export function renderCsvTable(text, selectedRange = '', { cellAct = 'wb-csv-cell' } = {}) {
  const rows = String(text || '').trim().split(/\r?\n/).slice(0, 80).map((line) => {
    const out = [];
    let cur = '';
    let inQ = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQ && line[i + 1] === '"') { cur += '"'; i += 1; }
        else inQ = !inQ;
      } else if ((ch === ',' || ch === '\t') && !inQ) {
        out.push(cur); cur = '';
      } else cur += ch;
    }
    out.push(cur);
    return out;
  });
  if (!rows.length) return '<p class="hint">表格为空</p>';
  const cols = Math.min(20, Math.max(...rows.map((r) => r.length)));
  const head = rows[0].slice(0, cols);
  const body = rows.slice(1);
  const sel = parseCellRange(selectedRange);
  return `<div class="table-wrap wb-csv"><table><thead><tr><th>#</th>${head.map((c, i) => `<th><span class="csv-col-letter">${colLetter(i)}</span>${h(c || '')}</th>`).join('')}</tr></thead><tbody>${body.map((r, ri) => {
    const rowNo = ri + 2;
    return `<tr><td class="csv-rn">${rowNo}</td>${Array.from({ length: cols }, (_, ci) => {
      const raw = r[ci] ?? '';
      const ref = `${colLetter(ci)}${rowNo}`;
      const isSel = sel && ci >= sel.cMin && ci <= sel.cMax && rowNo >= sel.rMin && rowNo <= sel.rMax;
      const cls = ['csv-cell', isNumericCell(raw) ? 'csv-num' : '', isSel ? 'sel' : ''].filter(Boolean).join(' ');
      if (cellAct) return `<td class="${cls}"><button type="button" class="csv-cell-btn" ${act(cellAct, ref)} title="点击选中 ${ref}（Shift+点击框选范围）">${h(raw)}</button></td>`;
      return `<td class="${isNumericCell(raw) ? 'csv-num' : ''}">${h(raw)}</td>`;
    }).join('')}</tr>`;
  }).join('')}</tbody></table></div>`;
}

function renderAnnotationAnchorForm(s, preview, draft, regionCount = 0) {
  const kind = preview.kind;
  const isMdRendered = kind === 'markdown' && s.wbMdRender !== false;
  let anchorControls = '';
  if (kind === 'audio' || kind === 'video') {
    anchorControls = `<div class="wb-anchor-row">
      <button type="button" class="compact outline" ${act('wb-mark-start')}>标起点 (${fmtTime(draft.start_sec || 0)})</button>
      <button type="button" class="compact outline" ${act('wb-mark-end')}>标终点 (${fmtTime(draft.end_sec || 0)})</button>
      <small class="muted">播放到目标位置后点击标注时间段</small>
    </div>`;
  } else if (kind === 'image') {
    const hasBox = draft.region && draft.region.w > 0;
    anchorControls = `<div class="wb-anchor-row">
      <small class="muted">${hasBox ? `已框选区域 (${draft.region.x}%, ${draft.region.y}%, ${draft.region.w}%×${draft.region.h}%)` : '提示：可在上方图片上拖拽框选局部区域，或直接留整体意见'}</small>
      ${hasBox ? B('wb-clear-region', 'X', '清除框选', '', 'tiny', '', 12) : ''}
      ${regionCount > 0 ? B('wb-toggle-marks', s.wbHideMarks ? 'Eye' : 'EyeOff', s.wbHideMarks ? '显示图片批注框' : '隐藏图片批注框', '', 'compact outline', s.wbHideMarks ? `显示标记 (${regionCount})` : '隐藏标记', 12) : ''}
    </div>`;
  } else if (kind === 'pdf') {
    anchorControls = `<div class="wb-anchor-row">
      <label class="wb-inline-field">页码 <input id="wb-ann-page" type="number" min="1" value="${Number(draft.page || 1)}" style="width:64px"></label>
    </div>`;
  } else if (kind === 'spreadsheet') {
    anchorControls = `<div class="wb-anchor-row">
      <label class="wb-inline-field">单元格范围（可选） <input id="wb-ann-cells" value="${h(draft.range || '')}" placeholder="点击上方单元格选中，或留空作整表批注" style="width:230px"></label>
    </div>`;
  } else if (preview.mode === 'external' || (preview.mode === 'office' && preview.officeKind === 'docx') || isMdRendered) {
    anchorControls = `<div class="wb-anchor-row">
      <label class="wb-inline-field">位置说明（可选） <input id="wb-ann-loc" value="${h(draft.loc || '')}" placeholder="${isMdRendered ? '如：核心目标 / 表格第 2 行（切换源码可按行号批注）' : '如：第 3 页 / 第二章摘要'}" style="width:260px"></label>
    </div>`;
  } else if (kind === 'code' || kind === 'markdown' || kind === 'document') {
    anchorControls = `<div class="wb-anchor-row">
      <label class="wb-inline-field">起始行 <input id="wb-ann-start" type="number" min="1" value="${Number(draft.start_line || 1)}" style="width:68px"></label>
      <label class="wb-inline-field">结束行 <input id="wb-ann-end" type="number" min="1" value="${Number(draft.end_line || draft.start_line || 1)}" style="width:68px"></label>
    </div>`;
  }
  return `<div class="wb-ann-box">
    <div class="wb-ann-head"><strong>添加产物批注</strong><small class="muted">绑定当前版本，可一键派回 Agent 修改</small></div>
    ${anchorControls}
    <textarea id="wb-ann-text" rows="2" placeholder="描述你想修改的具体内容…">${h(draft.comment || '')}</textarea>
    <div class="wb-ann-foot">
      ${B('wb-ann-save', 'Check', '保存批注', '', 'outline compact', '保存批注', 13)}
    </div>
  </div>`;
}

export function previewAnnotations(s, preview) {
  const root = preview.root === s.thread?.workspace ? '' : preview.root;
  return (s.room?.annotations || []).filter(a => !a.worktree_id && (a.artifact_id
    ? a.artifact_id === preview.artifact?.id
    : a.file === preview.relative && (a.root || '') === (root || '')));
}

function renderPreviewStage(s, preview) {
  const art = preview.artifact;
  const versions = art?.versions || [];
  const curVer = versions.find((v) => v.version_id === art?.current_version_id) || versions.at(-1);
  const draft = s.wbAnnDraft || {};
  const anns = previewAnnotations(s, preview);
  const openCount = anns.filter((a) => a.status === 'open').length;
  const regionAnns = anns.filter((a) => a.anchor?.type === 'region');
  const regionIndex = new Map(regionAnns.map((a, idx) => [a.id, idx + 1]));
  const focusedAnn = s.wbFocusAnn || '';
  const syncMsg = s.workbench?.syncMsg;

  let mediaBody = '';
  if (preview.mode === 'media') {
    if (preview.kind === 'image') {
      const savedBoxes = s.wbHideMarks ? '' : regionAnns.map((a, idx) => {
        const rg = a.anchor;
        if (rg.unit === 'px') return '';
        const actCls = focusedAnn === a.id ? ' active' : '';
        const resCls = a.status === 'resolved' ? ' resolved' : '';
        return `<button type="button" class="wb-saved-region${actCls}${resCls}" ${act('wb-focus-ann', a.id)} style="left:${rg.x}%;top:${rg.y}%;width:${rg.w}%;height:${rg.h}%" title="批注 #${idx + 1}：${h(a.comment)}"><span class="wb-region-tag">${idx + 1}</span></button>`;
      }).join('');
      const box = draft.region && draft.region.w > 0
        ? `<div class="wb-region-box" style="left:${draft.region.x}%;top:${draft.region.y}%;width:${draft.region.w}%;height:${draft.region.h}%"></div>`
        : '';
      mediaBody = `<div class="wb-image-stage"><div class="wb-image-bounds" data-wb-image-stage="1"><img id="wb-img" src="${h(preview.mediaUrl)}" alt="${h(preview.name)}" draggable="false">${savedBoxes}${box}</div></div>`;
    } else if (preview.kind === 'audio') {
      mediaBody = `<div class="wb-audio-stage">
        <div class="wb-media-badge">${I('Activity', 18)}<strong>${h(preview.name)}</strong><small>${bytes(preview.bytes)}</small></div>
        <audio id="wb-media-player" controls preload="metadata" src="${h(preview.mediaUrl)}"></audio>
      </div>`;
    } else if (preview.kind === 'video') {
      mediaBody = `<div class="wb-video-stage">
        <video id="wb-media-player" controls preload="metadata" src="${h(preview.mediaUrl)}"></video>
      </div>`;
    } else if (preview.kind === 'pdf') {
      mediaBody = `<div class="wb-pdf-stage"><iframe src="${h(preview.mediaUrl)}" title="${h(preview.name)}"></iframe></div>`;
    }
  } else if (preview.mode === 'office') {
    if (preview.officeKind === 'docx' && preview.docx) {
      mediaBody = renderDocxView(preview.docx);
    } else if (preview.officeKind === 'xlsx' && preview.xlsx) {
      mediaBody = renderXlsxView(preview.xlsx, s.wbSheetIdx || 0, { sheetAct: 'wb-sheet', cellAct: 'wb-csv-cell', selectedRange: draft.range || '' });
    }
  } else if (preview.mode === 'text') {
    if (preview.kind === 'spreadsheet' && /\.(csv|tsv)$/i.test(preview.name)) {
      mediaBody = renderCsvTable(preview.text, draft.range || '');
    } else if (preview.kind === 'markdown' && s.wbMdRender !== false) {
      mediaBody = `<div class="viewer-md prose">${prose(preview.text)}</div>`;
    } else {
      const lines = String(preview.text || '').split('\n');
      const ext = preview.name.split('.').pop()?.toLowerCase() || '';
      const hl = highlightCode(preview.text || '', ext)?.split('\n') || null;
      mediaBody = `<div class="viewer-code wb-code-box">${lines.slice(0, 600).map((ln, idx) => `<div class="source-line"><span>${idx + 1}</span><code>${hl?.[idx] != null ? hl[idx] : (h(ln) || ' ')}</code></div>`).join('')}</div>`;
    }
  } else {
    mediaBody = `<div class="wb-external-card">
      ${I('FileText', 24)}
      <strong>${h(preview.name)}</strong>
      <p class="hint">${h(preview.note || '请使用本机已接入的专业软件打开编辑。')} · ${bytes(preview.bytes)}</p>
      <div class="buttons">
        ${B('wb-open-local', 'ExternalLink', '用 ' + preview.opener + ' 打开', '', 'primary compact', '用 ' + preview.opener + ' 打开', 14)}
        ${B('wb-refresh', 'RefreshCw', '检测外部保存的新版本', '', 'outline compact', '检测外部修改', 14)}
      </div>
    </div>`;
  }

  return `<div class="wb-stage">
    <div class="wb-stage-bar">
      ${B('wb-back', 'ArrowLeft', '返回产物列表', '', 'compact', '列表', 13)}
      <strong class="clip grow" title="${h(preview.relative)}">${h(preview.name)}</strong>
      ${curVer ? `<span class="wb-ver-chip">v${curVer.version_no} · ${h(SOURCE_LABEL[curVer.source] || curVer.source)}</span>` : ''}
      ${preview.kind === 'markdown' ? B('wb-toggle-md', s.wbMdRender === false ? 'BookOpen' : 'FileCode', s.wbMdRender === false ? '切换排版预览' : '切换源码与行号', '', 'compact outline', s.wbMdRender === false ? '排版' : '源码', 13) : ''}
      ${preview.mode !== 'external' ? openerSplitButton(preview.openerId, preview.opener, { openAct: 'wb-open-local', menuAct: 'wb-open-menu' }) : ''}
      ${B('wb-add-manifest', 'Plus', '加入素材清单', '', 'compact', '入清单', 13)}
    </div>
    ${syncMsg ? `<div class="wb-sync-bar ${syncMsg.changed ? 'changed' : ''}">${I(syncMsg.changed ? 'CircleCheck' : 'RefreshCw', 13)}<span>${h(syncMsg.text)}</span></div>` : ''}
    ${versions.length > 1 ? `<div class="wb-ver-bar">
      <small class="muted">版本历史 (${versions.length})：</small>
      ${versions.slice().reverse().slice(0, 6).map((v) => `<span class="wb-ver-pill ${v.version_id === art.current_version_id ? 'cur' : ''}" title="${h((v.note || '') + ' · ' + shortTime(v.created_at) + (v.recoverable ? ' · 可回滚快照' : ' · 仅文件引用'))}">v${v.version_no}${v.storage === 'snapshot' ? '' : '(引)'}${v.version_id !== art.current_version_id && v.recoverable ? `<button type="button" class="wb-restore-btn" ${act('wb-restore', art.id + '|' + v.version_id + '|' + v.version_no)} title="先自动备份当前工作区文件，再恢复此快照">恢复</button>` : ''}</span>`).join('')}
    </div>` : ''}
    ${mediaBody}
    ${preview.truncated ? '<p class="hint">仅显示文件开头，请用本机应用查看全文。</p>' : ''}
    ${renderAnnotationAnchorForm(s, preview, draft, regionAnns.length)}
    ${anns.length ? `<div class="wb-ann-list">
      <div class="split"><b>本产物批注 (${anns.length})</b>${openCount ? B('wb-send-anns', 'ArrowUp', '打包批注派回 Agent', preview.relative, 'primary compact', `派回修改 (${openCount})`, 13) : ''}</div>
      ${anns.map((a) => {
        const rNo = regionIndex.get(a.id);
        const isTime = a.anchor?.type === 'time-range';
        const isReg = a.anchor?.type === 'region';
        const locLabel = isTime
          ? `▶ ${fmtTime(a.anchor.start_sec)}–${fmtTime(a.anchor.end_sec)}`
          : isReg
            ? `#${rNo || ''} 区域 ${a.anchor.x}${a.anchor.unit === 'px' ? 'px' : '%'},${a.anchor.y}${a.anchor.unit === 'px' ? 'px' : '%'} (${a.anchor.w}×${a.anchor.h})`
            : a.anchor?.type === 'page-region' ? `第 ${a.anchor.page} 页`
            : a.anchor?.type === 'cell-range' ? a.anchor.range
            : a.anchor?.type === 'whole' ? (a.anchor.label || '整体意见')
            : `L${a.start_line}${a.end_line > a.start_line ? '-' + a.end_line : ''}`;
        const locEl = isTime
          ? `<button type="button" class="wb-ann-loc" ${act('wb-seek', String(a.anchor.start_sec))} title="跳转到该时间点试听">${h(locLabel)}</button>`
          : isReg
            ? `<button type="button" class="wb-ann-loc" ${act('wb-focus-ann', a.id)} title="在图片中高亮对应区域">${h(locLabel)}</button>`
            : `<span class="wb-ann-loc">${h(locLabel)}</span>`;
        return `<div class="wb-ann-item ${h(a.status)}${focusedAnn === a.id ? ' active' : ''}" data-wb-ann="${h(a.id)}">
          <div class="wb-ann-meta">
            ${locEl}
            <span class="wb-ann-st">${h({ open: '待发', sent: '已派', responded: '已回应', resolved: '已解决' }[a.status] || a.status)}</span>
            <span class="grow"></span>
            ${B('ann-resolve', 'Check', '标记解决/重开', a.id, 'tiny', '', 12)}
            ${B('ann-del', 'Trash2', '删除批注', a.id, 'tiny', '', 12)}
          </div>
          <p>${h(a.comment)}</p>
        </div>`;
      }).join('')}
    </div>` : ''}
  </div>`;
}

function renderManifestView(s, manifest) {
  const items = manifest?.items || [];
  const regMap = new Map((s.workbench?.registered || []).map((a) => [a.id, a]));
  const targetMember = (s.members || []).find((m) => m.id === s.workbench?.target);
  const targetLabel = targetMember ? targetMember.name : '主 Agent 统筹编排';
  return `<div class="wb-manifest">
    <div class="wb-man-tip">在「产物文件」点击 + 号或预览页「入清单」即可将多个文件整理为有序素材清单，一键交给下一位 Agent 合成或深加工。</div>
    ${items.length ? `<div class="wb-man-list">${items.map((it, idx) => {
      const art = regMap.get(it.artifact_id);
      const ver = art?.versions?.find((v) => v.version_id === it.version_id);
      const latest = art?.versions?.at(-1);
      const outdated = latest && ver && latest.version_id !== ver.version_id;
      const badgeHtml = outdated
        ? `<span class="wb-man-badge warn">已有新版 v${latest.version_no}</span><button type="button" class="wb-restore-btn" ${act('wb-man-upgrade', String(idx))}>更新</button>`
        : ver?.storage === 'snapshot'
          ? '<span class="wb-man-badge ok">已锁定快照</span>'
          : '<span class="wb-man-badge">仅引用原件</span>';
      return `<div class="wb-man-row">
        <span class="wb-man-idx">${idx + 1}</span>
        <div class="grow clip">
          <div class="wb-man-head"><strong class="clip">${h(it.name)}</strong>${badgeHtml}</div>
          <small class="clip">${h(it.relative)} · v${h(it.version_no)}</small>
          <input class="wb-man-role" data-man-role="${idx}" value="${h(it.role || '')}" placeholder="用途说明（如：口播脚本 / 背景配音 / 封面图）">
        </div>
        <div class="wb-man-ops">
          ${idx > 0 ? B('wb-man-up', 'ChevronUp', '上移', String(idx), 'tiny', '', 13) : ''}
          ${idx < items.length - 1 ? B('wb-man-down', 'ChevronDown', '下移', String(idx), 'tiny', '', 13) : ''}
          ${B('wb-man-del', 'X', '移除', String(idx), 'tiny', '', 13)}
        </div>
      </div>`;
    }).join('')}</div>
    <textarea id="wb-man-note" rows="2" placeholder="整体编排与合成说明（可选）…">${h(manifest.note || '')}</textarea>
    <div class="wb-man-summary">共 ${items.length} 项素材 · 将交给 ${h(targetLabel)}</div>
    <div class="wb-man-send">
      <select id="wb-man-target" class="review-select">
        <option value="">交由主 Agent 统筹编排</option>
        ${(s.members || []).map((p) => `<option value="${h(p.id)}" ${s.workbench?.target===p.id?'selected':''}>${h(p.name)}${p.kind === 'api' ? '（API）' : ''}</option>`).join('')}
      </select>
      ${B('wb-man-dispatch', 'ArrowUp', '按清单派发任务', '', 'primary compact', '按清单派发', 13)}
    </div>` : empty('Layers', '素材清单还是空的', '在「产物文件」中预览或点击 + 号即可把文件加入编排清单。')}
  </div>`;
}

export function workbenchPanel(s) {
  const wb = s.workbench || { loading: false, registered: [], workspace: [], manifest: { items: [], note: '' }, filter: 'all', subtab: 'files', preview: null };
  const subtab = wb.subtab || 'files';
  const manifestCount = wb.manifest?.items?.length || 0;
  const filter = wb.filter || 'all';

  const topBar = `<div class="wb-head">
    <div class="wb-tabs">
      <button type="button" class="wb-tab ${subtab === 'files' ? 'on' : ''}" ${act('wb-subtab', 'files')}>产物文件</button>
      <button type="button" class="wb-tab ${subtab === 'manifest' ? 'on' : ''}" ${act('wb-subtab', 'manifest')}>素材清单${manifestCount ? ` (${manifestCount})` : ''}</button>
    </div>
    <span class="grow"></span>
    ${B('wb-refresh', 'RefreshCw', '刷新工作区与检测外部编辑', '', wb.loading ? 'tiny spin' : 'tiny', '', 14)}
    ${B('wb-wide', s.wbWide ? 'PanelRight' : 'ZoomIn', s.wbWide ? '恢复常规宽度' : '加宽产物工作台', '', 'tiny', '', 14)}
  </div>`;

  if (subtab === 'manifest') {
    return `<div class="panel-pad wb-root">${topBar}${renderManifestView(s, wb.manifest)}</div>`;
  }

  if (wb.preview) {
    return `<div class="panel-pad wb-root">${topBar}${renderPreviewStage(s, wb.preview)}</div>`;
  }

  const matchFilter = (item) => {
    if (filter === 'all') return true;
    if (filter === 'doc') return ['document', 'markdown', 'pdf', 'spreadsheet'].includes(item.kind);
    if (filter === 'media') return ['image', 'audio', 'video'].includes(item.kind);
    return item.kind === filter;
  };

  const reg = (wb.registered || []).filter(matchFilter);
  const ws = (wb.workspace || []).filter(matchFilter);
  const attached = [...new Map((s.messages || []).flatMap((m) => m.attachments || []).filter((v) => v?.id).map((v) => [v.id, v])).values()];
  const manifestSet = new Set((wb.manifest?.items || []).map(i => i.artifact_id));

  const renderCard = (it, isReg) => {
    const ver = isReg ? (it.versions || []).at(-1) : null;
    const iconName = (KIND_META[it.kind] || KIND_META.other)[1];
    const inMan = manifestSet.has(it.id);
    const val = encodeURIComponent(JSON.stringify({ relative: it.relative, root: it.root || '' }));
    return `<div class="wb-file-card ${inMan ? 'in-manifest' : ''}">
      <button type="button" class="wb-file-main" ${act('wb-preview', val)} title="${h(it.relative)}">
        <span class="wb-file-ico ${h(it.kind)}">${I(iconName, 16)}</span>
        <div class="grow clip">
          <div class="wb-file-name"><strong class="clip">${h(it.name)}</strong>${ver ? `<span class="wb-ver-mini">v${ver.version_no}</span>` : ''}</div>
          <small class="clip">${h(it.relative)}${ver ? ` · ${h(SOURCE_LABEL[ver.source] || '')}` : ''}${it.bytes != null ? ' · ' + bytes(it.bytes) : ver?.bytes != null ? ' · ' + bytes(ver.bytes) : ''}</small>
        </div>
      </button>
      <div class="wb-file-ops">
        ${B('wb-quick-manifest', inMan ? 'Check' : 'Plus', inMan ? '已在素材清单' : '加入素材清单', val, inMan ? 'tiny accent' : 'tiny', '', 13)}
        ${B('wb-quick-open', 'ExternalLink', '用本机软件打开', val, 'tiny', '', 13)}
      </div>
    </div>`;
  };

  const filters = [['all', '全部'], ['doc', '文档'], ['code', '代码'], ['media', '图音视频']];

  return `<div class="panel-pad wb-root">
    ${topBar}
    <div class="wb-filters">${filters.map(([k, n]) => `<button type="button" class="wb-chip ${filter === k ? 'on' : ''}" ${act('wb-filter', k)}>${n}</button>`).join('')}</div>
    ${wb.loading && !reg.length && !ws.length ? '<p class="hint">正在扫描工作区产物与媒体文件…</p>' : ''}
    ${reg.length ? `<div class="wb-sec-title">已登记与版本追踪产物 · ${reg.length}</div><div class="wb-list">${reg.map((it) => renderCard(it, true)).join('')}</div>` : ''}
    ${ws.length ? `<div class="wb-sec-title">工作区文件 · ${ws.length}</div><div class="wb-list">${ws.slice(0, 60).map((it) => renderCard(it, false)).join('')}</div>` : ''}
    ${!reg.length && !ws.length && !wb.loading ? empty('FileText', '当前工作区暂无可预览产物', '让 Agent 生成文档、代码、图片或音视频后，即可在此统一查看、批注并编排交接。') : ''}
    ${attached.length ? `<div class="wb-sec-title">会话附件 · ${attached.length}</div>${attached.map((a) => `<button type="button" class="row" ${act('preview', a.id)}>${I('Paperclip', 15)}<span class="grow clip">${h(a.name)}</span><small>${bytes(a.bytes)}</small></button>`).join('')}` : ''}
  </div>`;
}
