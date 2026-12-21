import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { read } from '../shared/io.mjs';

const root = process.env.AGENT_COLLAB_ROOT || path.resolve(import.meta.dirname, '..');
const file = (p) => path.join(root, p);

test('仓库与前端构建产物完整', () => {
  for (const entry of [
    'package.json',
    'plugin/dist/chat.html',
    'plugin/server/index.mjs',
    'studio/server/daemon.mjs',
    'studio/web/app.js',
    'shared/ui/studio.js',
    'tests',
  ]) {
    assert.ok(fs.existsSync(file(entry)), `缺少必要文件或目录: ${entry}`);
  }
});

test('如本地后台已运行，校验健康接口与版本号', async (t) => {
  const info = read(file('runtime/service.json'), null);
  if (!info) {
    t.skip('当前未检测到运行中的 runtime/service.json');
    return;
  }
  assert.match(info.url, /^http:\/\/127\.0\.0\.1:\d+$/);
  const result = await fetch(info.url + '/api/bootstrap', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + info.token },
    body: '{}',
    redirect: 'error',
  });
  const bootstrap = await result.json();
  assert.ok(result.ok);
  assert.equal(bootstrap.version, '3.0.1');
});
