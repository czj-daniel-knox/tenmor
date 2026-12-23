import fs from 'node:fs';
import zlib from 'node:zlib';

/**
 * 零依赖轻量级 OOXML (.docx / .xlsx) 侧边栏直看解析器。
 * - 纯内存读取 ZIP 中央目录并按需解压 XML（不落盘、限制单条目 8MB 防 ZIP 炸弹）
 * - .docx：提取标题层级、正文段落（含加粗/斜体）、项目列表与原生表格
 * - .xlsx：提取全部工作表名称与精确单元格坐标（支持 sharedStrings、inlineStr、空列对齐）
 */

const MAX_ZIP_FILE_BYTES = 16 * 1024 * 1024;
const MAX_ENTRY_BYTES = 8 * 1024 * 1024;
const MAX_TOTAL_UNCOMP_BYTES = 16 * 1024 * 1024;
const MAX_ENTRIES = 300;

function readZipEntries(absPath, wantedNames = null) {
  const stat = fs.statSync(absPath);
  if (!stat.isFile() || stat.size < 22 || stat.size > MAX_ZIP_FILE_BYTES) {
    return null;
  }
  const buf = fs.readFileSync(absPath);
  // 必须是 PK ZIP 文件头
  if (buf[0] !== 0x50 || buf[1] !== 0x4b) return null;

  // 从末尾向前查找 End of Central Directory (0x06054b50)
  const minPos = Math.max(0, buf.length - 65557);
  let eocd = -1;
  for (let i = buf.length - 22; i >= minPos; i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;

  const totalEntries = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (cdOffset + cdSize > buf.length) return null;

  const map = new Map();
  let pos = cdOffset;
  let totalUncomp = 0;
  const count = Math.min(totalEntries, MAX_ENTRIES);
  for (let i = 0; i < count && pos + 46 <= buf.length; i += 1) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) break;
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const uncompSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOff = buf.readUInt32LE(pos + 42);
    if (pos + 46 + nameLen > buf.length) break;
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8').replace(/\\/g, '/');
    pos += 46 + nameLen + extraLen + commentLen;

    const want = !wantedNames || (typeof wantedNames === 'function' ? wantedNames(name) : wantedNames.has(name));
    if (!want) continue;
    if (uncompSize > MAX_ENTRY_BYTES || compSize > MAX_ENTRY_BYTES) continue;
    if (totalUncomp + uncompSize > MAX_TOTAL_UNCOMP_BYTES) continue;
    if (localOff + 30 > buf.length || buf.readUInt32LE(localOff) !== 0x04034b50) continue;

    const lNameLen = buf.readUInt16LE(localOff + 26);
    const lExtraLen = buf.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    if (dataStart < localOff || dataStart + compSize > buf.length) continue;

    const rawSlice = buf.subarray(dataStart, dataStart + compSize);
    try {
      if (method === 0) {
        if (totalUncomp + rawSlice.length > MAX_TOTAL_UNCOMP_BYTES) continue;
        totalUncomp += rawSlice.length;
        map.set(name, rawSlice.toString('utf8'));
      } else if (method === 8) {
        const remain = Math.min(MAX_ENTRY_BYTES, MAX_TOTAL_UNCOMP_BYTES - totalUncomp);
        if (remain <= 0) continue;
        const out = zlib.inflateRawSync(rawSlice, { maxOutputLength: remain });
        totalUncomp += out.length;
        map.set(name, out.toString('utf8'));
      }
    } catch {
      // 跳过损坏或不支持压缩方式的单个条目
    }
  }
  return map;
}

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : '';
    });
}

function extractParagraphData(pXml) {
  const styleMatch = pXml.match(/<w:pStyle\b[^>]*\bw:val="([^"]+)"/i);
  const style = styleMatch ? styleMatch[1] : '';
  const isList = /<w:numPr\b/i.test(pXml);

  // 逐个 Run 提取文字并保留粗体/斜体格式
  const runs = [];
  const runRe = /<w:r\b[^>]*>([\s\S]*?)<\/w:r>/gi;
  let rm;
  while ((rm = runRe.exec(pXml)) !== null) {
    const rInner = rm[1];
    const bold = /<w:b(?:\s+w:val="(?:1|true|on)")?\s*\/?>/i.test(rInner) && !/<w:b\s+w:val="(?:0|false|off)"/i.test(rInner);
    const italic = /<w:i(?:\s+w:val="(?:1|true|on)")?\s*\/?>/i.test(rInner) && !/<w:i\s+w:val="(?:0|false|off)"/i.test(rInner);
    let chunk = '';
    const tokenRe = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:(tab|br|cr)\b[^>]*\/?>/gi;
    let tm;
    while ((tm = tokenRe.exec(rInner)) !== null) {
      if (tm[1] !== undefined) chunk += decodeXmlEntities(tm[1]);
      else if (tm[2] === 'tab') chunk += '    ';
      else chunk += '\n';
    }
    if (chunk) {
      const prev = runs.at(-1);
      if (prev && prev.b === bold && prev.i === italic) prev.t += chunk;
      else runs.push({ t: chunk, ...(bold ? { b: true } : {}), ...(italic ? { i: true } : {}) });
    }
  }
  const plain = runs.map((r) => r.t).join('').replace(/\u00a0/g, ' ').trim();
  if (!plain) return null;

  let heading = 0;
  const hMatch = style.match(/^(?:Heading|标题|Title|Subtitle)[\s_-]*(\d)?$/i) || style.match(/^(\d)$/);
  if (/^Title$/i.test(style)) heading = 1;
  else if (/^Subtitle$/i.test(style)) heading = 2;
  else if (hMatch) heading = Math.max(1, Math.min(4, Number(hMatch[1] || 1)));

  return {
    type: heading ? 'heading' : isList ? 'list' : 'paragraph',
    ...(heading ? { level: heading } : {}),
    text: plain,
    runs,
  };
}

function extractTableBlock(tblXml) {
  const rows = [];
  const trRe = /<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/gi;
  let trm;
  while ((trm = trRe.exec(tblXml)) !== null && rows.length < 100) {
    const cells = [];
    const tcRe = /<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/gi;
    let tcm;
    while ((tcm = tcRe.exec(trm[1])) !== null && cells.length < 24) {
      const paras = [];
      const pRe = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/gi;
      let pm;
      while ((pm = pRe.exec(tcm[1])) !== null) {
        const pd = extractParagraphData(pm[1]);
        if (pd?.text) paras.push(pd.text);
      }
      cells.push(paras.join('\n'));
    }
    if (cells.length) rows.push(cells);
  }
  return rows.length ? { type: 'table', rows } : null;
}

/**
 * 解析 .docx 文件结构用于侧边栏高保真内嵌阅读。
 */
export function parseDocxPreview(absPath) {
  const entries = readZipEntries(absPath, (name) => name === 'word/document.xml');
  const docXml = entries?.get('word/document.xml');
  if (!docXml) return null;

  const bodyMatch = docXml.match(/<w:body\b[^>]*>([\s\S]*?)<\/w:body>/i);
  const bodyXml = bodyMatch ? bodyMatch[1] : docXml;

  // 按顶层顺序扫描段落 (<w:p>) 与表格 (<w:tbl>)，避免把表格内部的段落重复提取
  const blocks = [];
  let chars = 0;
  let tables = 0;
  let paragraphs = 0;
  let truncated = false;
  let cursor = 0;

  while (cursor < bodyXml.length) {
    if (blocks.length >= 450) {
      truncated = true;
      break;
    }
    const nextP = bodyXml.indexOf('<w:p', cursor);
    const nextTbl = bodyXml.indexOf('<w:tbl', cursor);
    const validP = nextP >= 0 && /[\s>]/.test(bodyXml[nextP + 4] || '');
    const validTbl = nextTbl >= 0 && /[\s>]/.test(bodyXml[nextTbl + 6] || '');

    if (!validP && !validTbl) break;
    if (validTbl && (!validP || nextTbl < nextP)) {
      // 处理嵌套表格计数器找到匹配的 </w:tbl>
      let depth = 0;
      let pos = nextTbl;
      let endIdx = -1;
      const tagRe = /<(\/?)w:tbl(?:\s|>)/gi;
      tagRe.lastIndex = nextTbl;
      let m;
      while ((m = tagRe.exec(bodyXml)) !== null) {
        if (m[1] === '/') depth -= 1;
        else depth += 1;
        if (depth === 0) {
          endIdx = bodyXml.indexOf('>', m.index) + 1;
          break;
        }
      }
      if (endIdx <= nextTbl) break;
      const tbl = extractTableBlock(bodyXml.slice(nextTbl, endIdx));
      if (tbl) {
        blocks.push(tbl);
        tables += 1;
        chars += tbl.rows.flat().join('').length;
      }
      cursor = endIdx;
    } else if (validP) {
      const selfClose = bodyXml.indexOf('/>', nextP);
      const openEnd = bodyXml.indexOf('>', nextP);
      if (openEnd < 0) break;
      if (selfClose > 0 && selfClose < openEnd) {
        cursor = selfClose + 2;
        continue;
      }
      const closeP = bodyXml.indexOf('</w:p>', openEnd);
      if (closeP < 0) break;
      const para = extractParagraphData(bodyXml.slice(nextP, closeP + 6));
      if (para) {
        blocks.push(para);
        paragraphs += 1;
        chars += para.text.length;
      }
      cursor = closeP + 6;
    } else {
      cursor = Math.min(nextP >= 0 ? nextP + 4 : bodyXml.length, nextTbl >= 0 ? nextTbl + 6 : bodyXml.length);
    }
  }

  return {
    blocks,
    truncated,
    stats: { paragraphs, tables, chars },
  };
}

function colRefToIndex(ref) {
  const m = String(ref || '').match(/^([A-Z]+)(\d+)$/i);
  if (!m) return null;
  let col = 0;
  const letters = m[1].toUpperCase();
  for (let i = 0; i < letters.length; i += 1) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return { col: col - 1, row: Number(m[2]) - 1 };
}

function parseSharedStrings(xml) {
  if (!xml) return [];
  const list = [];
  const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/gi;
  let m;
  while ((m = siRe.exec(xml)) !== null) {
    let text = '';
    const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/gi;
    let tm;
    while ((tm = tRe.exec(m[1])) !== null) text += decodeXmlEntities(tm[1]);
    list.push(text);
  }
  return list;
}

function parseWorksheetRows(xml, sharedStrings, { maxRows = 120, maxCols = 24 } = {}) {
  const rows = [];
  let maxColSeen = 0;
  let totalRows = 0;
  const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/gi;
  let rm;
  while ((rm = rowRe.exec(xml)) !== null) {
    totalRows += 1;
    if (rows.length >= maxRows) continue;
    const cells = [];
    const cRe = /<c\b([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/gi;
    let cm;
    let fallbackCol = 0;
    while ((cm = cRe.exec(rm[1])) !== null) {
      const attrs = cm[1] || '';
      const inner = cm[2] || '';
      const rMatch = attrs.match(/\br="([^"]+)"/i);
      const tMatch = attrs.match(/\bt="([^"]+)"/i);
      const type = tMatch ? tMatch[1] : '';
      const pos = rMatch ? colRefToIndex(rMatch[1]) : null;
      const colIdx = pos ? pos.col : fallbackCol;
      fallbackCol = colIdx + 1;
      if (colIdx >= maxCols) continue;

      let val = '';
      if (type === 's') {
        const vm = inner.match(/<v\b[^>]*>([\s\S]*?)<\/v>/i);
        const idx = vm ? Number(vm[1].trim()) : -1;
        val = idx >= 0 && idx < sharedStrings.length ? sharedStrings[idx] : '';
      } else if (type === 'inlineStr') {
        const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/gi;
        let tm;
        while ((tm = tRe.exec(inner)) !== null) val += decodeXmlEntities(tm[1]);
      } else {
        const vm = inner.match(/<v\b[^>]*>([\s\S]*?)<\/v>/i);
        val = vm ? decodeXmlEntities(vm[1].trim()) : '';
        if (type === 'b') val = val === '1' ? 'TRUE' : 'FALSE';
      }
      cells[colIdx] = val;
      if (colIdx + 1 > maxColSeen) maxColSeen = colIdx + 1;
    }
    rows.push(cells);
  }
  const cols = Math.min(maxCols, Math.max(1, maxColSeen));
  const normalized = rows.map((r) => Array.from({ length: cols }, (_, i) => r[i] ?? ''));
  return { rows: normalized, totalRows, totalCols: cols, truncated: totalRows > maxRows };
}

/**
 * 解析 .xlsx 文件各工作表用于侧边栏内嵌多表预览。
 */
export function parseXlsxPreview(absPath) {
  const entries = readZipEntries(absPath, (name) =>
    name === 'xl/workbook.xml' ||
    name === 'xl/_rels/workbook.xml.rels' ||
    name === 'xl/sharedStrings.xml' ||
    /^xl\/worksheets\/sheet\d+\.xml$/i.test(name));
  if (!entries || !entries.size) return null;

  const shared = parseSharedStrings(entries.get('xl/sharedStrings.xml'));
  const relsXml = entries.get('xl/_rels/workbook.xml.rels') || '';
  const relMap = new Map();
  const relRe = /<Relationship\b[^>]*\bId="([^"]+)"[^>]*\bTarget="([^"]+)"/gi;
  let rMatch;
  while ((rMatch = relRe.exec(relsXml)) !== null) {
    const clean = rMatch[2].replace(/\\/g, '/').replace(/^\/+/, '').replace(/^(?:\.\.\/)+/, '');
    relMap.set(rMatch[1], clean.startsWith('xl/') ? clean : `xl/${clean}`);
  }

  const wbXml = entries.get('xl/workbook.xml') || '';
  const sheets = [];
  const sheetRe = /<sheet\b[^>]*\bname="([^"]+)"[^>]*\br:id="([^"]+)"/gi;
  let sm;
  while ((sm = sheetRe.exec(wbXml)) !== null && sheets.length < 12) {
    const name = decodeXmlEntities(sm[1]);
    const target = relMap.get(sm[2]);
    const xml = target ? entries.get(target) : null;
    if (!xml) continue;
    sheets.push({ name, ...parseWorksheetRows(xml, shared) });
  }

  if (!sheets.length) {
    // 兜底直接按 sheet1..sheetN 顺序读取
    const fallbackKeys = [...entries.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k)).sort();
    for (const [i, k] of fallbackKeys.slice(0, 12).entries()) {
      sheets.push({ name: `Sheet${i + 1}`, ...parseWorksheetRows(entries.get(k), shared) });
    }
  }
  return sheets.length ? { sheets } : null;
}
