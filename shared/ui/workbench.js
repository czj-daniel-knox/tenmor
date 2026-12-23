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

function renderCsvTable(text, selectedRange = '') {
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
      return `<td class="${cls}"><button type="button" class="csv-cell-btn" ${act('wb-csv-cell', ref)} title="点击选中 ${ref}（Shift+点击框选范围）">${h(raw)}</button></td>`;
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
  } else if (preview.mode === 'external' || isMdRendered) {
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
      ${preview.mode !== 'external' ? B('wb-open-local', 'ExternalLink', '用 ' + preview.opener + ' 打开', '', 'compact outline', preview.opener, 13) : ''}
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
