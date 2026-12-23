import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { classifyFile } from './artifacts.mjs';

const STREAMABLE_KINDS = new Set(['image', 'audio', 'video', 'pdf']);
const TOKEN_TTL_MS = 10 * 60 * 1000; // 单资源读取凭证 10 分钟有效，绝不暴露主服务 Bearer Token

/**
 * 独立本地媒体流服务：
 * - 为单个已授权本地文件颁发短期只读凭证（避免 <video>/<audio> URL 泄露主服务 Token）
 * - 支持 HTTP Range (206 / 416) 流式分片读取，拖动大型音视频零卡顿、不爆内存
 * - 对不可信 SVG/HTML 实施严格安全响应头，防止 WebView2 桥接提权
 */
export class MediaStreamHub {
  constructor() {
    this.grants = new Map(); // grantToken -> { absPath, mime, kind, expiresAt }
  }

  _prune() {
    const t = Date.now();
    for (const [k, v] of this.grants) {
      if (v.expiresAt <= t) this.grants.delete(k);
    }
  }

  issueGrant(absPath) {
    this._prune();
    if (!absPath || !path.isAbsolute(absPath) || !fs.existsSync(absPath)) {
      const err = new Error('媒体文件不存在');
      err.status = 404;
      throw err;
    }
    const stat = fs.statSync(absPath);
    if (!stat.isFile()) {
      const err = new Error('目标不是有效文件');
      err.status = 400;
      throw err;
    }
    const { kind, mime } = classifyFile(absPath);
    if (!STREAMABLE_KINDS.has(kind)) {
      const err = new Error('当前文件类型不支持媒体流预览');
      err.status = 415;
      throw err;
    }
    const grantToken = randomBytes(24).toString('hex');
    this.grants.set(grantToken, {
      absPath,
      mime,
      kind,
      size: stat.size,
      expiresAt: Date.now() + TOKEN_TTL_MS,
    });
    return {
      grant: grantToken,
      url: `/api/media/${grantToken}`,
      kind,
      mime,
      bytes: stat.size,
      expiresInSec: Math.round(TOKEN_TTL_MS / 1000),
    };
  }

  serve(req, res, grantToken) {
    this._prune();
    const grant = this.grants.get(grantToken);
    if (!grant || !fs.existsSync(grant.absPath)) {
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: '预览凭证已过期或文件不存在' }));
      return;
    }
    const stat = fs.statSync(grant.absPath);
    const total = stat.size;
    // 对 SVG 等强制执行严格无脚本沙盒 CSP，杜绝脚本注入
    const headers = {
      'Content-Type': grant.mime,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    };

    const rangeHeader = req.headers.range;
    if (rangeHeader) {
      const m = /^bytes=(\d*)-(\d*)$/i.exec(String(rangeHeader).trim());
      if (!m || (!m[1] && !m[2])) {
        res.writeHead(416, { ...headers, 'Content-Range': `bytes */${total}` });
        res.end();
        return;
      }
      let start = m[1] ? Number.parseInt(m[1], 10) : Math.max(0, total - Number.parseInt(m[2], 10));
      let end = m[2] ? Number.parseInt(m[2], 10) : total - 1;
      if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= total) {
        res.writeHead(416, { ...headers, 'Content-Range': `bytes */${total}` });
        res.end();
        return;
      }
      end = Math.min(end, total - 1);
      const chunkLen = end - start + 1;
      res.writeHead(206, {
        ...headers,
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Content-Length': String(chunkLen),
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      const stream = fs.createReadStream(grant.absPath, { start, end });
      stream.on('error', () => { if (!res.writableEnded) res.end(); });
      req.on('close', () => stream.destroy());
      stream.pipe(res);
      return;
    }

    res.writeHead(200, { ...headers, 'Content-Length': String(total) });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    const stream = fs.createReadStream(grant.absPath);
    stream.on('error', () => { if (!res.writableEnded) res.end(); });
    req.on('close', () => stream.destroy());
    stream.pipe(res);
  }
}
