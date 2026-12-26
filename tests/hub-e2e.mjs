import { lab } from './lab.mjs';
import { chromium, click, see } from './browser.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const shotDir = process.env.UX_SHOT_DIR || path.join(process.cwd(), 'temp', 'ux-shots');
fs.mkdirSync(shotDir, { recursive: true });
const screenshots = new Set();
const shot = async (page, name) => {
  await page.screenshot({ path: path.join(shotDir, `${name}.png`), animations: 'disabled' });
  screenshots.add(name);
};

/** 合成一张合法的彩色 640x360 PNG 架构演示图（零第三方依赖） */
function makeDemoPng(width = 640, height = 360) {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i += 1) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const t = Buffer.from(type, 'ascii');
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const body = Buffer.concat([t, data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body), 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const raw = Buffer.alloc((width * 3 + 1) * height);
  const drawRect = (x0, y0, w, h, r, g, b) => {
    for (let y = Math.max(0, y0); y < Math.min(height, y0 + h); y += 1) {
      const row = y * (width * 3 + 1);
      for (let x = Math.max(0, x0); x < Math.min(width, x0 + w); x += 1) {
        const idx = row + 1 + x * 3;
        raw[idx] = r; raw[idx + 1] = g; raw[idx + 2] = b;
      }
    }
  };
  // 柔和渐变背景
  for (let y = 0; y < height; y += 1) {
    const row = y * (width * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < width; x += 1) {
      const idx = row + 1 + x * 3;
      raw[idx] = Math.round(238 - (y / height) * 18);
      raw[idx + 1] = Math.round(244 - (x / width) * 10);
      raw[idx + 2] = 252;
    }
  }
  // 三个抽象模块卡片 + 连线，模拟系统架构图
  drawRect(44, 52, 165, 110, 72, 118, 255);
  drawRect(52, 60, 149, 94, 255, 255, 255);
  drawRect(238, 120, 165, 120, 139, 92, 246);
  drawRect(246, 128, 149, 104, 255, 255, 255);
  drawRect(432, 52, 165, 110, 16, 185, 129);
  drawRect(440, 60, 149, 94, 255, 255, 255);
  drawRect(209, 105, 29, 6, 99, 102, 241);
  drawRect(403, 105, 29, 6, 16, 185, 129);
  drawRect(72, 256, 496, 56, 226, 232, 240);
  drawRect(76, 260, 488, 48, 255, 255, 255);
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** 合成一段标准 3 秒 440Hz PCM WAV 音频 */
function makeDemoWav(seconds = 3, sampleRate = 8000) {
  const numSamples = seconds * sampleRate;
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < numSamples; i += 1) {
    const val = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 9000);
    buf.writeInt16LE(val, 44 + i * 2);
  }
  return buf;
}

const env = await lab();
const room = env.store.getThread(env.id);
const ws = room.workspace;

// 准备多模态工作区产物
fs.mkdirSync(path.join(ws, '报告'), { recursive: true });
fs.mkdirSync(path.join(ws, '数据'), { recursive: true });
fs.mkdirSync(path.join(ws, '视觉'), { recursive: true });
fs.mkdirSync(path.join(ws, '音频'), { recursive: true });
fs.mkdirSync(path.join(ws, '文档'), { recursive: true });

const mdRel = '报告/2026产品方案.md';
const mdAbs = path.join(ws, mdRel);
fs.writeFileSync(mdAbs, '# 榫合 | Tenmor v3.1 方案初稿\n\n- 接入枢纽\n- 协作调度\n');
env.artifacts.registerFile(env.id, ws, mdRel, { source: 'agent', memberName: 'Antigravity', note: '方案初稿' });
// 写入第二版以形成快照版本历史
fs.writeFileSync(mdAbs, '# 榫合 | Tenmor v3.1 正式方案\n\n## 核心目标\n\n把多 Agent 接入、协作调度与多模态产物审阅汇总到一个中控台。\n\n| 支柱 | 关键能力 | 状态 |\n| --- | --- | --- |\n| 接入枢纽 | ACP / App Server / 桌面插件 / 本地打开器 | 已实现 |\n| 协作调度 | 多目录写锁 / 统一权限门禁 / 协作剧本 | 已实现 |\n| 产物工作台 | 图片框选 / 音视频流 / 版本快照 / 素材清单 | 已实现 |\n');
fs.appendFileSync(mdAbs, '\n<!-- 回归检查：文档内容不能创建工作台操作 -->\n<button data-a="wb-restore" id="untrusted-action">示例</button>\n');
env.artifacts.registerFile(env.id, ws, mdRel, { source: 'agent', memberName: 'Codex', note: '补充三大支柱对照表' });

const csvRel = '数据/季度指标.csv';
fs.writeFileSync(path.join(ws, csvRel), '季度,活跃会话,多Agent协作率,平均验收耗时(分),API估算成本(元)\n2026 Q1,148,42%,14.5,18.20\n2026 Q2,286,58%,11.2,24.60\n2026 Q3,432,71%,8.4,31.15\n2026 Q4,615,84%,6.1,36.80\n');
env.artifacts.registerFile(env.id, ws, csvRel, { source: 'agent', memberName: 'Codex', note: '季度指标导出' });

const pngRel = '视觉/架构蓝图.png';
fs.writeFileSync(path.join(ws, pngRel), makeDemoPng(640, 360));
env.artifacts.registerFile(env.id, ws, pngRel, { source: 'agent', memberName: 'Antigravity', note: '系统架构示意草图' });

const wavRel = '音频/开场旁白.wav';
fs.writeFileSync(path.join(ws, wavRel), makeDemoWav(3, 8000));
env.artifacts.registerFile(env.id, ws, wavRel, { source: 'agent', memberName: 'Antigravity', note: '开场旁白试听轨' });

/** 合成合法标准 ZIP（DEFLATE）用于生成真实可解析的 .docx / .xlsx 演示产物 */
function makeDemoZip(entries) {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[n] = c >>> 0;
  }
  const crc32 = (b) => {
    let c = 0xffffffff;
    for (let i = 0; i < b.length; i += 1) c = crcTable[(c ^ b[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, content] of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const raw = Buffer.from(content, 'utf8');
    const comp = zlib.deflateRawSync(raw);
    const crc = crc32(raw);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18);
    lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    locals.push(lh, nameBuf, comp);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(comp.length, 20);
    ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt32LE(offset, 42);
    centrals.push(ch, nameBuf);
    offset += lh.length + nameBuf.length + comp.length;
  }
  const cdBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cdBuf, eocd]);
}

const docxRel = '文档/项目汇报.docx';
const demoDocxXml = `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
  <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>榫合 | Tenmor v3.1 项目交付汇报</w:t></w:r></w:p>
  <w:p><w:r><w:rPr><w:b/></w:rPr><w:t>核心进展：</w:t></w:r><w:r><w:t>已完成多 Agent 接入枢纽、三段式交付验收与多标签侧边栏直看工作台，支持无需切出应用直接审阅 Word、Excel、Markdown、代码与音视频。</w:t></w:r></w:p>
  <w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>关键模块验收清单</w:t></w:r></w:p>
  <w:tbl>
    <w:tr><w:tc><w:p><w:r><w:t>模块名称</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>接入方式</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>验收结论</w:t></w:r></w:p></w:tc></w:tr>
    <w:tr><w:tc><w:p><w:r><w:t>多标签文件查看器</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>侧边栏内嵌 + 分体打开器</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>已实测通过</w:t></w:r></w:p></w:tc></w:tr>
    <w:tr><w:tc><w:p><w:r><w:t>Antigravity 实时额度</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>agy usage JSON 免扣费</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>已实测通过</w:t></w:r></w:p></w:tc></w:tr>
  </w:tbl>
</w:body></w:document>`;
fs.writeFileSync(path.join(ws, docxRel), makeDemoZip([['word/document.xml', demoDocxXml]]));
env.artifacts.registerFile(env.id, ws, docxRel, { source: 'user', memberName: '用户', note: '正式汇报 Word 文档' });

const xlsxRel = '数据/预算明细.xlsx';
fs.writeFileSync(path.join(ws, xlsxRel), makeDemoZip([
  ['xl/sharedStrings.xml', '<sst><si><t>分类</t></si><si><t>Q3 预算(元)</t></si><si><t>Q4 预算(元)</t></si><si><t>模型 API</t></si><si><t>设计素材</t></si></sst>'],
  ['xl/workbook.xml', '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="季度汇总" r:id="rId1"/><sheet name="分项说明" r:id="rId2"/></sheets></workbook>'],
  ['xl/_rels/workbook.xml.rels', '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>'],
  ['xl/worksheets/sheet1.xml', '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row><row r="2"><c r="A2" t="s"><v>3</v></c><c r="B2"><v>1280</v></c><c r="C2"><v>1650</v></c></row><row r="3"><c r="A3" t="s"><v>4</v></c><c r="B3"><v>800</v></c><c r="C3"><v>920</v></c></row></sheetData></worksheet>'],
  ['xl/worksheets/sheet2.xml', '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>说明项</t></is></c><c r="B1" t="inlineStr"><is><t>备注</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>API 估算</t></is></c><c r="B2" t="inlineStr"><is><t>按百万 Token 单价自动汇总</t></is></c></row></sheetData></worksheet>'],
]));
env.artifacts.registerFile(env.id, ws, xlsxRel, { source: 'agent', memberName: 'Codex', note: '预算多工作表 Excel' });

// 写入真实结构的 UsageLedger 记录（含 API 单价计费）
env.usageLedger.record({
  threadId: env.id,
  connectionId: 'antigravity', connectionName: 'Antigravity', kind: 'antigravity',
  model: 'gemini-4-neon',
  usage: { inputTokens: 14200, cachedInputTokens: 6400, outputTokens: 3180, totalTokens: 17380 },
});
env.usageLedger.record({
  threadId: env.id,
  connectionId: 'codex', connectionName: 'Codex', kind: 'codex',
  model: 'gpt-6.3-astra',
  usage: { inputTokens: 21500, cachedInputTokens: 12000, outputTokens: 4250, totalTokens: 25750 },
});
env.usageLedger.record({
  threadId: env.id,
  connectionId: 'api-chat', connectionName: 'DeepSeek', kind: 'api',
  model: 'deepseek-chat',
  usage: { inputTokens: 185000, cachedInputTokens: 92000, outputTokens: 28000, totalTokens: 213000 },
  pricing: { inputPer1M: 2, outputPer1M: 8, cachePer1M: 0.5, currency: 'CNY' },
});

const browser = await chromium.launch({
  ...(process.env.BROWSER_EXECUTABLE ? { executablePath: process.env.BROWSER_EXECUTABLE } : {}),
  headless: true,
  args: ['--disable-background-networking', '--disable-extensions'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 920 } });
page.setDefaultTimeout(6500);
const pageErrors = [];
const consoleErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });

// 拦截外部请求；同时为 /api/usage 提供真实多 Agent 订阅额度演示数据（覆盖 Codex + Antigravity + DeepSeek 余额 + 真实账本）
const nowSec = Math.floor(Date.now() / 1000);
await page.route('**/*', async (route) => {
  const url = route.request().url();
  if (!url.startsWith(env.url + '/')) return route.abort();
  if (url.endsWith('/api/usage')) {
    const ledger = env.usageLedger.summarize('week');
    const mockUsage = {
      items: [
        { provider: 'codex', source: 'App Server', label: '5 小时窗口', minutes: 300, used: 24, resets: nowSec + 3600 * 3 },
        { provider: 'codex', source: 'App Server', label: '每周窗口', minutes: 10080, used: 38, resets: nowSec + 86400 * 4 },
        { provider: 'antigravity', source: 'Antigravity CLI', label: 'Gemini Neon / Pro', minutes: 300, used: 18, resets: nowSec + 3600 * 4 },
        { provider: 'antigravity', source: 'Antigravity CLI', label: 'Claude Opus / Sonnet', minutes: 300, used: 45, resets: nowSec + 3600 * 2 },
      ],
      providers: [
        {
          provider: 'codex', name: 'Codex', kind: 'codex', status: 'ok', source: 'App Server',
          buckets: [
            { provider: 'codex', label: '5 小时窗口', minutes: 300, used: 24, resets: nowSec + 3600 * 3 },
            { provider: 'codex', label: '每周窗口', minutes: 10080, used: 38, resets: nowSec + 86400 * 4 },
          ],
        },
        {
          provider: 'antigravity', name: 'Antigravity', kind: 'antigravity', status: 'ok', source: 'agy usage',
          buckets: [
            { provider: 'antigravity', label: 'Gemini Neon / Pro', minutes: 300, used: 18, resets: nowSec + 3600 * 4 },
            { provider: 'antigravity', label: 'Claude Opus / Sonnet', minutes: 300, used: 45, resets: nowSec + 3600 * 2 },
          ],
        },
        {
          provider: 'api-chat', name: 'DeepSeek', kind: 'api', status: 'ok', source: '账户余额 API',
          buckets: [],
          balance: { available: true, entries: [{ currency: 'CNY', total: 86.45 }] },
        },
      ],
      ledger,
    };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockUsage) });
  }
  return route.continue();
});

try {
  // 1. 打开主界面并执行一轮完整任务以展示三段式交付卡与人工验收按钮
  await page.goto(env.entry);
  await page.waitForSelector('#composer');
  await page.fill('#composer', '检查登录状态为什么会提前失效，修复问题并补上回归测试。');
  await page.press('#composer', 'Enter');
  await env.scheduler.settle(env.id);
  await page.locator('.evidence-card').waitFor();
  await page.waitForTimeout(350);
  await shot(page, '01-home-activity-evidence');

  // 点击「确认验收」人工签收按钮，验证三段式状态切换为「交付已验收通过」
  await click(page, 'run-signoff-ok');
  await page.locator('.evidence-head').filter({ hasText: '交付已验收通过' }).waitFor();
  await page.waitForTimeout(200);
  await shot(page, '01b-evidence-signed-off');

  // 2. 切换到右侧「产物」工作台列表页
  await page.locator('.panel-head [data-a="tab"][data-v="files"]').click();
  await page.locator('.wb-file-card').first().waitFor();
  const cardCount = await page.locator('.wb-file-card').count();
  assert.ok(cardCount >= 5, `期望至少 5 个产物卡片，实际 ${cardCount}`);
  await shot(page, '02-workbench-list');

  // 3. 切加宽模式 + 预览 PNG 图片 + 真实拖拽框选 region 批注 + 保存批注
  await click(page, 'wb-wide');
  await page.locator('.wb-file-main').filter({ hasText: '架构蓝图.png' }).click();
  await page.locator('#wb-img').waitFor();
  assert.ok(await page.locator('#wb-img').evaluate(async (img) => { await img.decode(); return img.naturalWidth === 640; }));
  const box = await page.locator('#wb-img').boundingBox();
  assert.ok(box && box.width > 100);
  await page.mouse.move(box.x + box.width * 0.15, box.y + box.height * 0.18);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.62, { steps: 6 });
  await page.mouse.up();
  await page.locator('.wb-region-box').waitFor();
  await page.fill('#wb-ann-text', '左侧接入枢纽卡片与中间协作层之间的箭头请加粗，并补充标注「统一权限门禁」。');
  await click(page, 'wb-ann-save');
  await page.locator('.wb-ann-item').filter({ hasText: '统一权限门禁' }).waitFor();
  await page.locator('.wb-saved-region').first().waitFor();
  await shot(page, '03-workbench-image-region');

  // 4. 返回列表，预览 WAV 音频 + 验证 Range 206 流式加载 + 标注时间段批注
  await click(page, 'wb-back');
  await page.locator('.wb-file-main').filter({ hasText: '开场旁白.wav' }).click();
  await page.locator('audio#wb-media-player').waitFor();
  await page.waitForFunction(() => {
    const a = document.querySelector('#wb-media-player');
    return a && Number.isFinite(a.duration) && a.duration > 0;
  }).catch(() => {});
  const mediaSrc = await page.locator('audio#wb-media-player').getAttribute('src');
  assert.ok(mediaSrc && mediaSrc.includes('/api/media/') && !mediaSrc.includes(env.token), '媒体 URL 不得包含主服务 token');
  const rangeRes = await page.request.get(env.url + mediaSrc, { headers: { Range: 'bytes=0-1023' } });
  assert.equal(rangeRes.status(), 206);
  // 模拟拖动播放头后点「标起点 / 标终点」
  await page.evaluate(() => {
    const a = document.querySelector('#wb-media-player');
    Object.defineProperty(a, 'currentTime', { value: 0.8, configurable: true });
  });
  await page.fill('#wb-ann-text', '保留标注草稿');
  const position = await page.locator('#wb-media-player').evaluate(el => el.currentTime);
  await click(page, 'wb-mark-start');
  assert.equal(await page.inputValue('#wb-ann-text'), '保留标注草稿');
  assert.equal(await page.locator('#wb-media-player').evaluate(el => el.currentTime), position);
  await page.evaluate(() => {
    const a = document.querySelector('#wb-media-player');
    Object.defineProperty(a, 'currentTime', { value: 2.4, configurable: true });
  });
  await click(page, 'wb-mark-end');
  await page.fill('#wb-ann-text', '00:01–00:02 语速略快，建议放慢 10% 并增加轻柔转场音效。');
  await click(page, 'wb-ann-save');
  await page.locator('.wb-ann-item').filter({ hasText: '语速略快' }).waitFor();
  await shot(page, '04-workbench-audio-timerange');

  // 5a. 预览 Markdown（含版本历史 v2/v1 与快照恢复按钮 + 排版视图）
  await click(page, 'wb-back');
  await page.locator('.wb-file-main').filter({ hasText: '2026产品方案.md' }).click();
  await page.locator('.viewer-md').waitFor();
  await page.locator('.wb-ver-bar').waitFor();
  assert.equal(await page.locator('.viewer-md [data-a="wb-restore"], .viewer-md #untrusted-action').count(), 0);
  await shot(page, '05a-workbench-markdown-versions');

  // 5b. 预览 CSV 表格并测试点击单元格自动选区
  await click(page, 'wb-back');
  await page.locator('.wb-file-main').filter({ hasText: '季度指标.csv' }).click();
  await page.locator('.wb-csv table').waitFor();
  await page.locator('.wb-csv .csv-cell-btn').nth(1).click();
  assert.equal(await page.inputValue('#wb-ann-cells'), 'B2');
  await shot(page, '05b-workbench-csv');

  // 5c. 预览 Word 文档（应在侧边栏直接高保真内嵌渲染正文与表格 + 右上角带 Word 图标分体式「打开 ▾」按钮）
  await click(page, 'wb-back');
  await page.locator('.wb-file-main').filter({ hasText: '项目汇报.docx' }).click();
  await page.locator('.viewer-docx').waitFor();
  assert.match(await page.locator('.viewer-docx').textContent(), /榫合 \| Tenmor v3\.1 项目交付汇报/);
  assert.ok(await page.locator('.opener-split').isVisible());
  await shot(page, '05c-workbench-word-direct');

  // 5d. 预览 Excel 多工作表直看 + 切换第 2 张 Sheet
  await click(page, 'wb-back');
  await page.locator('.wb-file-main').filter({ hasText: '预算明细.xlsx' }).click();
  await page.locator('.xlsx-sheets').waitFor();
  await page.locator('.xlsx-sheets button').nth(1).click();
  assert.match(await page.locator('.wb-csv').textContent(), /按百万 Token 单价自动汇总/);
  await shot(page, '05d-workbench-xlsx-sheets');

  // 5e. 演练图 2 风格：从对话消息链接打开多标签查看器 + 裸文件名直达 + 分体「打开 ▾」下拉菜单
  env.store.appendMessage(env.id, {
    sender: 'codex',
    kind: 'answer',
    summary: '已整理本轮交付文档，请直接点击审阅：`2026产品方案.md`、`项目汇报.docx`、`预算明细.xlsx`、`session.ts`。',
  });
  await page.reload();
  await page.waitForSelector('#composer');
  const refIconBox = await page.locator('.local-ref .ft-ico').first().boundingBox();
  assert.ok(refIconBox && refIconBox.width >= 12 && refIconBox.width <= 18 && refIconBox.height <= 18, `行内文件图标尺寸异常: ${JSON.stringify(refIconBox)}`);
  await page.locator('.local-ref').filter({ hasText: '2026产品方案.md' }).click();
  await page.locator('.viewer-md').waitFor();
  await page.locator('.local-ref').filter({ hasText: '项目汇报.docx' }).click();
  await page.locator('.viewer-docx').waitFor();
  await page.locator('.local-ref').filter({ hasText: 'session.ts' }).click();
  await page.locator('.viewer-code').waitFor();
  assert.equal(await page.locator('.viewer-tab').count(), 3, '应同时保留 3 个已打开文件标签');
  await click(page, 'viewer-wide');
  // 切回 2026产品方案.md 标签并展开右上角带 VS Code 图标的分体式「打开 ▾」菜单
  await page.locator('.viewer-tab-main').filter({ hasText: '2026产品方案.md' }).click();
  await page.locator('.viewer-md').waitFor();
  await page.locator('[data-a="viewer-open-menu"]').click();
  await page.locator('.opener-pop').waitFor();
  await shot(page, '13-viewer-tabs-md-opener-menu');
  await page.keyboard.press('Escape');
  // 切到 Word 标签截图验证图 2 级多标签 Word 直读体验
  await page.locator('.viewer-tab-main').filter({ hasText: '项目汇报.docx' }).click();
  await page.locator('.viewer-docx').waitFor();
  await shot(page, '14-viewer-tabs-docx-direct');
  // 返回「产物」Tab 继续后续素材清单验证
  await click(page, 'viewer-back');
  await page.locator('.panel-head [data-a="tab"][data-v="files"]').click();
  await page.locator('.wb-file-card').first().waitFor();

  // 6. 将多个产物加入素材清单，切到「素材清单」子 Tab 并填写角色说明
  for (const name of ['2026产品方案.md', '架构蓝图.png', '开场旁白.wav']) {
    const card = page.locator('.wb-file-card').filter({ hasText: name });
    await card.locator('[data-a="wb-quick-manifest"]').click();
    await page.waitForTimeout(150);
  }
  await page.locator('[data-a="wb-subtab"][data-v="manifest"]').click();
  await page.locator('.wb-man-row').first().waitFor();
  assert.equal(await page.locator('.wb-man-row').count(), 3);
  await page.locator('.wb-man-role').nth(0).fill('核心解说文案');
  await page.locator('.wb-man-role').nth(1).fill('封面与主视觉架构图');
  await page.locator('.wb-man-role').nth(2).fill('片头 3 秒旁白配音');
  await page.fill('#wb-man-note', '请按以上素材顺序合成 60 秒产品介绍视频脚本与分镜表。');
  await page.waitForTimeout(200);
  await page.locator('#wb-man-note').blur();
  await page.waitForFunction(() => document.querySelectorAll('.wb-man-row').length === 3);
  await page.waitForTimeout(150);
  const saved = env.artifacts.getManifest(env.id);
  assert.deepEqual(saved.items.map(item => item.role), ['核心解说文案','封面与主视觉架构图','片头 3 秒旁白配音']);
  assert.match(saved.note, /60 秒/);
  await shot(page, '06-workbench-manifest');

  // 7. 打开多 Agent 额度与 API 消耗中心（双 Tab 分别截图）
  await click(page, 'usage');
  await page.locator('.quota-card').first().waitFor();
  assert.equal(await page.locator('.quota-card').count(), 3);
  assert.match(await page.locator('.quota-card').first().textContent(), /剩余 76%/);
  await shot(page, '07-usage-quotas');

  await page.locator('[data-a="usage-tab"][data-v="ledger"]').click();
  await page.locator('.ledger-table').first().waitFor();
  await shot(page, '08-usage-ledger');
  await page.keyboard.press('Escape');

  // 8. 打开设置 → 「本地工具」页签（验证 .md/.tex -> VS Code, .doc/.docx -> Microsoft Word）
  await click(page, 'settings');
  await click(page, 'prefs-tools');
  await page.locator('.tool-rule-row').first().waitFor();
  const mdTexRuleVal = await page.locator('[data-tool-rule="markdown_tex"]').getAttribute('data-value');
  const wordRuleVal = await page.locator('[data-tool-rule="word"]').getAttribute('data-value');
  assert.equal(mdTexRuleVal, 'vscode');
  assert.equal(wordRuleVal, 'word');
  await shot(page, '09-settings-local-tools');
  await page.keyboard.press('Escape');

  // 9. 打开「协作剧本」弹窗（验证 4 套预置剧本并截屏，再测试套用填入输入框）
  await click(page, 'playbooks');
  await page.locator('.pb-card').first().waitFor();
  assert.equal(await page.locator('.pb-card').count(), 4);
  await page.fill('#pb-topic', '制作 Tenmor v3.1 产品发布宣传视频与配套白皮书');
  await shot(page, '10-playbooks-dialog');
  await page.locator('[data-a="pb-use"]').first().click();
  await page.locator('.modal.playbooks').waitFor({ state: 'detached' });
  await page.waitForFunction(() => document.querySelector('#composer')?.value?.includes('制作 Tenmor v3.1 产品发布宣传视频'));
  assert.match(await page.inputValue('#composer'), /制作 Tenmor v3\.1 产品发布宣传视频/);

  // 10. 切深色主题并检查「产物工作台」与「多 Agent 额度中心」深色视觉呈现
  await env.invoke('config', { theme: 'dark' });
  await page.waitForTimeout(300);
  await page.locator('[data-a="wb-subtab"][data-v="files"]').click();
  await page.locator('.wb-file-main').filter({ hasText: '2026产品方案.md' }).click();
  await page.locator('.viewer-md').waitFor();
  await shot(page, '11-dark-workbench-md');

  await click(page, 'usage');
  await page.locator('.ledger-table').first().waitFor();
  await shot(page, '12a-dark-usage-ledger');
  await page.locator('[data-a="usage-tab"][data-v="quotas"]').click();
  await page.locator('.quota-card').first().waitFor();
  await shot(page, '12b-dark-usage-quotas');
  await page.keyboard.press('Escape');

  // 11. 验证消息间距不遮挡（对应图 1 反馈）、用户消息简洁「复制+编辑」（对应图 2 反馈）及运行中任务「撤回重编」
  // 11a. 模拟连续两条带结构化「下一步」meta 的 Agent 回复，悬停第一条验证操作栏与下一条消息绝不重叠
  env.store.appendMessage(env.id, {
    sender: 'antigravity',
    role: 'lead',
    kind: 'answer',
    display_name: 'Antigravity',
    summary: '已完成第一阶段排查与交接准备。',
    next_step: '等待用户确认修复 agent-collab 插件后直接派单',
  });
  env.store.appendMessage(env.id, {
    sender: 'codex',
    role: 'lead',
    kind: 'answer',
    display_name: 'Codex',
    summary: '## 启动 Codex 6.3 Astra 执行报告润色与终审\n\n按用户确认执行方案 A：已通过原生通道完成复核。',
  });
  await page.reload();
  await page.locator('.message').nth(2).waitFor();
  // 滚到对话底部并悬停含 .msg-meta 的那条消息，测量其 footer 与下一条消息矩形绝不重叠
  const metaMsg = page.locator('.message').filter({ has: page.locator('.msg-meta') }).last();
  await metaMsg.scrollIntoViewIfNeeded();
  await metaMsg.hover();
  await page.waitForTimeout(200);
  const overlapCheck = await page.evaluate(() => {
    const msgs = [...document.querySelectorAll('#history .message')];
    const results = [];
    for (let i = 0; i < msgs.length - 1; i += 1) {
      const foot = msgs[i].querySelector(':scope > footer');
      if (!foot) continue;
      const fr = foot.getBoundingClientRect();
      const nr = msgs[i + 1].getBoundingClientRect();
      results.push({ i, gap: Math.round(nr.top - fr.bottom) });
    }
    return results;
  });
  assert.ok(overlapCheck.length >= 2, '应检测到多条相邻消息间距');
  for (const r of overlapCheck) {
    assert.ok(r.gap >= 8, `消息 #${r.i} 操作栏与下一条消息间距过小或重叠: gap=${r.gap}px`);
  }
  await shot(page, '15-dark-message-spacing-no-overlap');

  // 11b. 切回浅色模式，验证用户消息操作栏为「时间 + 复制 + 编辑」，并测试原地编辑展开
  await env.invoke('config', { theme: 'light' });
  await page.waitForTimeout(250);
  const firstMine = page.locator('.message.mine').first();
  await firstMine.scrollIntoViewIfNeeded();
  const mineActionNames = await firstMine.locator(':scope > footer button[data-a]').evaluateAll((els) => els.map((e) => e.dataset.a));
  assert.deepEqual(mineActionNames, ['copy', 'edit-msg'], '已完成的用户消息操作栏应只包含复制与编辑');
  await shot(page, '16-light-user-message-copy-edit');

  await firstMine.locator('[data-a="edit-msg"]').click();
  await page.locator('#msg-edit-input').waitFor();
  await shot(page, '16b-light-user-message-editing');
  await page.locator('[data-a="edit-msg-cancel"]').click();
  await page.locator('#msg-edit-input').waitFor({ state: 'detached' });

  // 11c. 发送一条正在执行中的慢任务，验证用户气泡下方出现「撤回重编」，点击后停止任务并回填原文到输入框
  const origExec = env.scheduler.execute;
  let releaseHold;
  env.scheduler.execute = async (ctx) => {
    if (ctx.text.includes('正在进行中的撤回演示任务')) {
      return new Promise((_, reject) => {
        releaseHold = () => reject(new Error('manual'));
        ctx.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      });
    }
    return origExec(ctx);
  };
  await page.fill('#composer', '正在进行中的撤回演示任务：请帮我重新梳理周报大纲');
  await page.press('#composer', 'Enter');
  const recallBtn = page.locator('.message.mine.running-mine [data-a="recall-edit"]');
  await recallBtn.waitFor({ timeout: 5000 });
  await page.locator('.message.mine.running-mine').scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  await shot(page, '17-running-task-recall-edit');

  await recallBtn.click();
  await recallBtn.waitFor({ state: 'detached', timeout: 5000 });
  await page.waitForFunction(() => document.querySelector('#composer')?.value?.includes('正在进行中的撤回演示任务'));
  assert.equal(await page.inputValue('#composer'), '正在进行中的撤回演示任务：请帮我重新梳理周报大纲');
  assert.equal(env.scheduler.busy(env.id), false);
  env.scheduler.execute = origExec;
  if (releaseHold) releaseHold = null;

  // 12. 验收 v3.2 UI/UX 六大视觉与交互升级（深色主题全套审片）
  await env.invoke('config', { theme: 'dark' });
  await page.waitForTimeout(250);

  // 12a. 空白欢迎页（高清 512px 图标 + 光学对齐竖线 + 流光扫光与两旁星芒闪烁）
  await page.locator('#composer-meta .workspace-pill').click();
  await click(page, 'assign-unassigned');
  await page.locator('.greeting-lockup').waitFor();
  await page.waitForTimeout(200);
  const iconRes = await page.locator('.greeting .brand').evaluate((img) => ({ w: img.naturalWidth, h: img.naturalHeight }));
  assert.ok(iconRes.w >= 512 && iconRes.h >= 512, `品牌图标分辨率不足: ${iconRes.w}x${iconRes.h}`);
  await shot(page, '20-dark-welcome-hero');

  // 12b. 录屏同款单卡片翻转模型与推理强度选择器（直出滑块 → 调强度 → 点模型名原地翻列表 → 选模型切回滑块）
  await page.locator('[data-a="model"]').click();
  await page.locator('.effort-pop .effort-pill-track').waitFor();
  assert.equal(await page.locator('.model-pop').count(), 0, '点底栏按钮应直接展开推理强度滑动器而非双弹窗');
  const dots = page.locator('.effort-pop .effort-dot-btn');
  assert.ok((await dots.count()) >= 2, '滑动器应渲染多个强度圆点');
  await dots.nth(1).click();
  await page.waitForTimeout(180);
  await shot(page, '18-dark-effort-slider');
  await page.locator('.effort-pop [data-a="effort-max"]').click();
  await page.waitForTimeout(200);
  assert.ok(await page.locator('.effort-pop.is-ultra').isVisible(), '点击 ∞ 应切入最高档星空样式');
  await shot(page, '18b-dark-effort-ultra');
  // 点击顶部模型名原地切换为模型列表，再点选另一个模型原地切回其滑块
  await page.locator('.effort-pop [data-a="model-open-list"]').click();
  await page.locator('.model-pop .model-item').first().waitFor();
  await shot(page, '18c-dark-model-list');
  await page.locator('.model-pop .model-item').nth(1).click();
  await page.locator('.effort-pop .effort-pill-track').waitFor();
  await page.keyboard.press('Escape');

  // 12c. 环形额度统计（自动刷新无手动刷新图标 + 对称无大留白 + 悬停显示完整窗口名称）
  await click(page, 'usage');
  await page.locator('.quota-donut').first().waitFor();
  assert.equal(await page.locator('.modal.usage [data-a="reload-usage"]').count(), 0, '额度弹窗不应存在手动刷新按钮');
  const firstRing = page.locator('.quota-ring-item').first();
  await firstRing.hover();
  await page.locator('#tooltip-layer .tm-tip').waitFor({ timeout: 2500 });
  assert.match(await page.locator('#tooltip-layer .tm-tip').textContent(), /5 小时窗口|每周窗口|窗口/);
  await shot(page, '19-dark-usage-rings-hover');
  await page.locator('[data-a="usage-tab"][data-v="ledger"]').click();
  await page.locator('.ledger-kpis').waitFor();
  await shot(page, '19b-dark-usage-ledger-compact');
  await page.keyboard.press('Escape');

  // 12d. 左侧会话行 Antigravity 同款悬停预览卡 + 自定义 Tooltip 彻底替代原生 title
  const navConv = page.locator('#nav .nav-row .conversation').first();
  await navConv.hover();
  await page.locator('#tooltip-layer .tm-thread-card').waitFor({ timeout: 2500 });
  await shot(page, '21-dark-thread-hover-card');
  const moreBtn = page.locator('#nav .nav-row [data-a="thread-menu"]').first();
  await moreBtn.hover();
  await page.locator('#tooltip-layer .tm-tip').waitFor({ timeout: 2500 });
  assert.equal(await moreBtn.getAttribute('title'), null, '按钮不应残留原生 title 属性');
  assert.match(await page.locator('#tooltip-layer .tm-tip').textContent(), /会话操作/);
  await page.mouse.move(720, 460);
  await page.waitForTimeout(150);

  // 12e. 自定义协作剧本：新建 → 保存 → 验证内置剧本也可删除 → 设置中管理剧本与恢复默认
  await click(page, 'playbooks');
  await page.locator('[data-a="pb-new"]').click();
  await page.locator('#pb-ed-name').waitFor();
  await page.fill('#pb-ed-name', '产品发版全流程剧本');
  await page.fill('#pb-ed-desc', '用于版本发布前的代码核验、文档更新与视觉走查');
  await shot(page, '22-dark-custom-playbook-editor');
  await page.locator('[data-a="pb-save"]').click();
  await page.locator('.pb-card').filter({ hasText: '产品发版全流程剧本' }).waitFor();
  assert.equal(await page.locator('.pb-card').filter({ hasText: '产品发版全流程剧本' }).locator('[data-a="pb-edit"]').count(), 1);
  await shot(page, '22b-dark-custom-playbook-saved');
  await page.keyboard.press('Escape');

  // 12f. 紧凑二级悬浮权限菜单（一级三档 + 双模式胶囊 + 悬浮成员弹出二级权限）
  await click(page, 'permission');
  await page.locator('.popover.permission').waitFor();
  assert.equal(await page.locator('.popover.permission select').count(), 0, '权限菜单不应残留原生 select');
  await page.locator('.perm-member-row').first().hover();
  await page.locator('.perm-sub-pop').waitFor();
  await page.waitForTimeout(150);
  await shot(page, '23-dark-permission-submenu');
  await page.keyboard.press('Escape');

  // 12g. 切回主项目会话，验收重构后的「变更 Diff」满高代码区、「上下文」阅读卡片流、「侧边聊天」
  await page.locator('#nav .nav-row .conversation').last().click();
  await page.waitForTimeout(250);
  // 写入测试变更以便展示真实 Diff 布局（文件列表限高 + 下方满高代码区）
  fs.writeFileSync(path.join(ws, 'src', 'session.ts'), '// session v2\nexport const ok = true;\nexport function refreshToken(token: string) {\n  if (!token) throw new Error("missing");\n  return token.trim();\n}\n');
  await page.locator('#header [data-a="diff"]').click();
  await page.locator('.diff-panel .diff-view').waitFor();
  assert.equal(await page.locator('.diff-panel select').count(), 0, '变更面板不应残留原生 select');
  const diffHeights = await page.evaluate(() => {
    const p = document.querySelector('.diff-panel')?.getBoundingClientRect();
    const v = document.querySelector('.diff-view')?.getBoundingClientRect();
    return { panelH: p?.height || 0, viewH: v?.height || 0 };
  });
  assert.ok(diffHeights.viewH >= diffHeights.panelH * 0.5, `Diff 代码区占比过小: ${JSON.stringify(diffHeights)}`);
  await shot(page, '24-dark-diff-layout');

  // 12h. 上下文阅读优先卡片流（编辑核心目标与已确认决定后渲染为通透卡片）
  await page.locator('.panel-head [data-a="tab"][data-v="context"]').click();
  await page.locator('.ctx-panel').waitFor();
  assert.equal(await page.locator('.ctx-panel textarea').count(), 0, '默认阅读态不应出现满屏空 textarea 墙');
  await page.locator('.ctx-add-chip[data-v="goal"]').click();
  await page.locator('[data-ctx-field="goal"]').fill('完成榫合 Tenmor v3.2 消费级视觉与体验重构，消除新手软件感与 AI 味冗余文案。');
  await page.locator('[data-a="ctx-save-field"][data-v="goal"]').click();
  await page.locator('.ctx-card-text').filter({ hasText: '完成榫合 Tenmor v3.2' }).waitFor();
  await page.locator('.ctx-add-chip[data-v="decisions"]').click();
  await page.locator('[data-ctx-field="decisions"]').fill('采用 Codex 同款肥厚胶囊滑动器\n权限菜单改为紧凑二级悬浮菜单\nDiff 面板文件列表限高折叠');
  await page.locator('[data-a="ctx-save-field"][data-v="decisions"]').click();
  await page.locator('.ctx-card-list').waitFor();
  await shot(page, '25-dark-context-cards');

  // 12i. 侧边聊天（对齐图 11 ChatGPT / Codex 极简居中空态 + 底部集成成员切换）
  await page.locator('.panel-head [data-a="tab"][data-v="side"]').click();
  await page.locator('.side-empty').waitFor();
  assert.equal(await page.locator('#inspect select').count(), 0, '侧边聊天不应残留原生 select');
  assert.ok(await page.locator('.side-member-btn').isVisible(), '成员选择器应在底部输入卡右下角');
  await shot(page, '26-dark-side-chat');

  // 12j. 设置 → 协作剧本（任意删除内置剧本 + 恢复默认）& 设置 → 通用（分组卡片化无冗长废话）
  await click(page, 'settings');
  await click(page, 'prefs-playbooks');
  await page.locator('.modal .pb-card').first().waitFor();
  const beforeCount = await page.locator('.modal .pb-card').count();
  await page.locator('.modal .pb-card [data-a="pb-del"]').first().click();
  await page.waitForFunction((n) => document.querySelectorAll('.modal .pb-card').length === n - 1, beforeCount);
  await shot(page, '27-dark-settings-playbooks');
  await page.locator('.modal [data-a="pb-restore"]').click();
  await page.waitForFunction((n) => document.querySelectorAll('.modal .pb-card').length >= n, beforeCount);
  await env.invoke('config', { theme: 'light' });
  await page.waitForTimeout(250);
  await click(page, 'prefs-general');
  await page.locator('.settings-group').first().waitFor();
  await shot(page, '28-light-settings-general');
  await click(page, 'prefs-appearance');
  await page.locator('.accent-swatches').waitFor();
  await click(page, 'accent-indigo');
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.accent), 'indigo');
  await shot(page, '28b-light-settings-appearance');
  await click(page, 'accent-blue');
  await page.keyboard.press('Escape');

  // 12k. SQLite FTS5 跨会话聊天正文全文检索 + 高亮片段 + 点击跨会话直达定位
  // 先切回无项目会话，确保当前会话中并不包含主会话里的关键词，真正验证「跨会话」FTS5 检索与跳转
  const firstConv = page.locator('#nav .nav-row .conversation').first();
  await firstConv.click();
  await page.waitForTimeout(200);
  await page.keyboard.press('Control+k');
  await page.locator('#query').waitFor();
  await page.fill('#query', '原生通道完成复核');
  await page.locator('.fts-hit-row').first().waitFor({ timeout: 5000 });
  assert.ok((await page.locator('.fts-hit-row .fts-mark').count()) >= 1, 'FTS5 搜索结果应高亮命中关键词');
  await shot(page, '29-light-fts5-search');
  await page.locator('.fts-hit-row').first().click();
  await page.locator('.modal').waitFor({ state: 'detached' });
  await page.locator('#history .msg-slot.located .message').waitFor({ timeout: 5000 });
  assert.match(await page.locator('#history .msg-slot.located .message').textContent(), /原生通道完成复核/);

  // 暗色主题再拍一张 FTS5 检索态审片图，确保暗色高亮对比度舒适
  await env.invoke('config', { theme: 'dark' });
  await page.waitForTimeout(200);
  await page.keyboard.press('Control+k');
  await page.locator('#query').waitFor();
  await page.fill('#query', '提前失效');
  await page.locator('.fts-hit-row').first().waitFor({ timeout: 5000 });
  await shot(page, '29b-dark-fts5-search');
  await page.keyboard.press('Escape');

  assert.deepEqual(pageErrors, [], `存在未捕获页面错误: ${pageErrors.join('; ')}`);
  assert.deepEqual(consoleErrors, [], `存在控制台错误: ${consoleErrors.join('; ')}`);
  console.log(`HUB E2E 全场景通过！已输出 ${screenshots.size} 张高清截图至 ${shotDir}`);
} finally {
  await browser.close();
  env.close();
}
