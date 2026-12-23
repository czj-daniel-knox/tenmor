import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream';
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
    absPath = fs.realpathSync.native(absPath);
    const stat = fs.statSync(absPath, { bigint: true });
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
      dev: stat.dev,
      ino: stat.ino,
      expiresAt: Date.now() + TOKEN_TTL_MS,
    });
    return {
      grant: grantToken,
      url: `/api/media/${grantToken}`,
      kind,
      mime,
      bytes: Number(stat.size),
      expiresInSec: Math.round(TOKEN_TTL_MS / 1000),
    };
  }

  serve(req, res, grantToken) {
    this._prune();
    const grant = this.grants.get(grantToken);
    let fd;
    let total;
    try {
      if (!grant) throw new Error();
      fd = fs.openSync(grant.absPath, 'r');
      // 在同一文件句柄上校验身份并读取，禁止凭证跟随路径替换。
      const stat = fs.fstatSync(fd, { bigint: true });
      if (!stat.isFile() || stat.dev !== grant.dev || stat.ino !== grant.ino) throw new Error();
      total = Number(stat.size);
    } catch {
      if (fd !== undefined) fs.closeSync(fd);
      this.grants.delete(grantToken);
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: '预览凭证已过期或文件不存在' }));
      return;
    }
    // 对 SVG 等强制执行严格无脚本沙盒 CSP，杜绝脚本注入
    const headers = {
      'Content-Type': grant.mime,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    };

    try {
      const range = req.headers.range;
      let start = 0, end = total - 1;
      if (range !== undefined) {
        const m = /^bytes=(\d*)-(\d*)$/i.exec(String(range).trim());
        if (m?.[1]) {
          start = Number(m[1]);
          if (m[2]) end = Math.min(end, Number(m[2]));
        } else if (m?.[2]) {
          start = Math.max(0, total - Number(m[2]));
        } else start = total;
        if (start > end || start >= total) {
          res.writeHead(416, { ...headers, 'Content-Range': `bytes */${total}` });
          res.end();
          return;
        }
        headers['Content-Range'] = `bytes ${start}-${end}/${total}`;
      }
      headers['Content-Length'] = String(end - start + 1);
      res.writeHead(range !== undefined ? 206 : 200, headers);
      if (req.method === 'HEAD' || total === 0) return res.end();
      const stream = fs.createReadStream(grant.absPath, { fd, start, end });
      fd = undefined; // 流接管句柄，响应中断时由 pipeline 关闭。
      pipeline(stream, res, () => {});
    } finally {
      if (fd !== undefined) fs.closeSync(fd);
    }
  }
}
