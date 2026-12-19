import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ROOT } from '../../shared/io.mjs';
import { DEFAULT_DATA_DIR } from '../server/store.mjs';
import { connect } from './launch-studio.mjs';

const args = process.argv.slice(2);
const get = (k) => args.find((v) => v.startsWith(`--${k}=`))?.slice(k.length + 3);
const openBrowser = args.includes('--open');
const dryRun = args.includes('--dry-run');
const port = get('port');
const dataDir = get('data_dir') || DEFAULT_DATA_DIR;

const webBundle = path.join(ROOT, 'studio', 'web', 'app.js');
if (!fs.existsSync(webBundle)) {
  console.error('尚未构建前端资源，请先运行: npm run setup 或 npm run build:ui');
  process.exit(1);
}

if (dryRun) {
  console.log(`榫合 Tenmor Web 启动检查通过 (dataDir=${dataDir}${port ? `, port=${port}` : ''})`);
  process.exit(0);
}

const info = await connect(dataDir, port);
const accessUrl = `${info.url}/#token=${info.token}`;
console.log('');
console.log('  榫合 Tenmor · Agent 协作室 — Where Agents Work Together');
console.log(`  本机访问地址: ${accessUrl}`);
console.log(`  数据目录:     ${dataDir}`);
console.log('');

if (openBrowser) {
  const cmd =
    process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '', accessUrl]]
      : process.platform === 'darwin'
        ? ['open', [accessUrl]]
        : ['xdg-open', [accessUrl]];
  spawn(cmd[0], cmd[1], { stdio: 'ignore', detached: true, windowsHide: true }).unref();
}
