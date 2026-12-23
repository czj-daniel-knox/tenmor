import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { check, read, write } from '../../shared/io.mjs';

/**
 * 本地工具与专业应用打开器接入层（三级权限严格隔离：view / open / exec）。
 * - Markdown (.md) 与 LaTeX (.tex) 默认优先使用 VS Code 打开（可在设置中改选）
 * - Word (.doc/.docx) 默认优先使用 Microsoft Word 打开（可在设置中改选）
 * - 严禁通过外部打开器注入 shell 拼接命令；严禁 Agent 绕过审批调用外部打开器执行程序
 */

const DEFAULT_RULES = {
  code: {
    label: '代码与脚本',
    extensions: ['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.cs', '.go', '.rs', '.java', '.c', '.cpp', '.h', '.css', '.html', '.json', '.yml', '.yaml', '.toml', '.xml', '.sql', '.sh', '.ps1'],
    preferredAppId: 'vscode',
  },
  markdown_tex: {
    label: 'Markdown / LaTeX 文档',
    extensions: ['.md', '.markdown', '.mdx', '.tex', '.latex', '.bib'],
    preferredAppId: 'vscode',
  },
  word: {
    label: 'Word 文档',
    extensions: ['.docx', '.doc', '.rtf'],
    preferredAppId: 'word',
  },
  spreadsheet: {
    label: '表格文档',
    extensions: ['.xlsx', '.xls', '.csv'],
    preferredAppId: 'excel',
  },
  pdf: {
    label: 'PDF 文档',
    extensions: ['.pdf'],
    preferredAppId: 'system',
  },
  image: {
    label: '图片素材',
    extensions: ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.svg'],
    preferredAppId: 'system',
  },
  audio: {
    label: '音频素材',
    extensions: ['.mp3', '.wav', '.flac', '.m4a', '.ogg', '.aac'],
    preferredAppId: 'system',
  },
  video: {
    label: '视频素材',
    extensions: ['.mp4', '.mov', '.webm', '.mkv', '.avi', '.m4v'],
    preferredAppId: 'system',
  },
};

function firstExisting(candidates) {
  for (const p of candidates) {
    if (!p) continue;
    try {
      if (fs.statSync(p).isFile()) return p;
    } catch {}
  }
  return '';
}

function findOnPath(names) {
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    for (const name of names) {
      const full = path.join(dir, name);
      try {
        if (fs.statSync(full).isFile()) return full;
      } catch {}
    }
  }
  return '';
}

function detectKnownLocalApps() {
  const localApp = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const pf = process.env.ProgramFiles || 'C:\\Program Files';
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';

  const vscodeExe = firstExisting([
    path.join(localApp, 'Programs', 'Microsoft VS Code', 'Code.exe'),
    path.join(pf, 'Microsoft VS Code', 'Code.exe'),
    path.join(pf86, 'Microsoft VS Code', 'Code.exe'),
    findOnPath(['Code.exe', 'code.cmd']),
  ]);

  const wordExe = firstExisting([
    path.join(pf, 'Microsoft Office', 'root', 'Office16', 'WINWORD.EXE'),
    path.join(pf86, 'Microsoft Office', 'root', 'Office16', 'WINWORD.EXE'),
    path.join(pf, 'Microsoft Office', 'Office16', 'WINWORD.EXE'),
    path.join(pf86, 'Microsoft Office', 'Office16', 'WINWORD.EXE'),
  ]);

  const excelExe = firstExisting([
    path.join(pf, 'Microsoft Office', 'root', 'Office16', 'EXCEL.EXE'),
    path.join(pf86, 'Microsoft Office', 'root', 'Office16', 'EXCEL.EXE'),
  ]);

  const wpsExe = firstExisting([
    path.join(localApp, 'Kingsoft', 'WPS Office', 'ksolaunch.exe'),
    path.join(pf86, 'Kingsoft', 'WPS Office', 'ksolaunch.exe'),
  ]);

  const jianyingExe = firstExisting([
    path.join(localApp, 'JianyingPro', 'Apps', 'JianyingPro.exe'),
    path.join(pf, 'JianyingPro', 'Apps', 'JianyingPro.exe'),
  ]);

  const apps = [
    {
      id: 'system',
      name: '系统默认关联程序',
      category: 'other',
      privilege: 'open',
      executable: '',
      extensions: ['*'],
      detected: true,
      builtin: true,
    },
    {
      id: 'vscode',
      name: 'Visual Studio Code',
      category: 'code',
      privilege: 'open',
      executable: vscodeExe,
      argsTemplate: ['-r', '{file}'],
      extensions: [...DEFAULT_RULES.code.extensions, ...DEFAULT_RULES.markdown_tex.extensions],
      detected: Boolean(vscodeExe),
      builtin: true,
    },
    {
      id: 'word',
      name: 'Microsoft Word',
      category: 'document',
      privilege: 'open',
      executable: wordExe,
      argsTemplate: ['{file}'],
      extensions: [...DEFAULT_RULES.word.extensions],
      detected: Boolean(wordExe),
      builtin: true,
    },
    {
      id: 'excel',
      name: 'Microsoft Excel',
      category: 'spreadsheet',
      privilege: 'open',
      executable: excelExe,
      argsTemplate: ['{file}'],
      extensions: [...DEFAULT_RULES.spreadsheet.extensions],
      detected: Boolean(excelExe),
      builtin: true,
    },
    {
      id: 'wps',
      name: 'WPS Office',
      category: 'document',
      privilege: 'open',
      executable: wpsExe,
      argsTemplate: ['{file}'],
      extensions: [...DEFAULT_RULES.word.extensions, ...DEFAULT_RULES.spreadsheet.extensions, '.pdf'],
      detected: Boolean(wpsExe),
      builtin: true,
    },
    {
      id: 'jianying',
      name: '剪映专业版',
      category: 'video',
      privilege: 'open',
      executable: jianyingExe,
      argsTemplate: ['{file}'],
      extensions: [...DEFAULT_RULES.video.extensions, ...DEFAULT_RULES.audio.extensions],
      detected: Boolean(jianyingExe),
      builtin: true,
    },
  ];
  return apps;
}

export class LocalToolsStore {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.configFile = path.join(dataDir, 'local-tools.json');
    this._detected = null;
  }

  detectedApps(force = false) {
    if (!this._detected || force) this._detected = detectKnownLocalApps();
    return this._detected;
  }

  getConfig() {
    const saved = read(this.configFile, {});
    const apps = this.detectedApps();
    const customApps = Array.isArray(saved.customApps) ? saved.customApps : [];
    const overrides = saved.overrides && typeof saved.overrides === 'object' ? saved.overrides : {};
    const rules = Object.entries(DEFAULT_RULES).map(([id, def]) => {
      const selected = overrides[id] || def.preferredAppId;
      const app = [...apps, ...customApps].find((a) => a.id === selected && (a.id === 'system' || (a.executable && fs.existsSync(a.executable))));
      return {
        id,
        label: def.label,
        extensions: def.extensions,
        preferredAppId: selected,
        effectiveAppId: app ? app.id : 'system',
        effectiveAppName: app ? app.name : '系统默认关联程序',
      };
    });
    return {
      apps: [...apps, ...customApps],
      rules,
      overrides,
      customApps,
    };
  }

  saveConfig(patch = {}) {
    const prev = read(this.configFile, {});
    const nextOverrides = { ...(prev.overrides || {}) };
    if (patch.overrides && typeof patch.overrides === 'object') {
      for (const [ruleId, appId] of Object.entries(patch.overrides)) {
        if (Object.hasOwn(DEFAULT_RULES, ruleId) && typeof appId === 'string' && appId.trim()) {
          nextOverrides[ruleId] = appId.trim().slice(0, 64);
        }
      }
    }
    let nextCustom = Array.isArray(prev.customApps) ? [...prev.customApps] : [];
    if (patch.addApp && typeof patch.addApp === 'object') {
      const name = String(patch.addApp.name || '').trim().slice(0, 48);
      const executable = String(patch.addApp.executable || '').trim();
      check(name, '请填写本地应用名称');
      check(executable && path.isAbsolute(executable) && fs.existsSync(executable), '本地应用路径不存在，请选择有效的可执行文件');
      check(!/(?:cmd|powershell|pwsh|wscript|cscript|mshta|bash|sh)\.exe$/i.test(path.basename(executable)), '禁止将系统 Shell 登记为外部打开器');
      const id = String(patch.addApp.id || ('custom-' + Date.now().toString(36))).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
      const entry = {
        id,
        name,
        category: String(patch.addApp.category || 'other'),
        privilege: 'open', // 固定为外部打开级别，不可提权为自动化执行
        executable,
        argsTemplate: ['{file}'],
        extensions: Array.isArray(patch.addApp.extensions) ? patch.addApp.extensions.map((e) => String(e).toLowerCase()) : ['*'],
        detected: true,
        builtin: false,
      };
      nextCustom = [...nextCustom.filter((x) => x.id !== id), entry];
    }
    if (patch.removeAppId) {
      nextCustom = nextCustom.filter((x) => x.id !== patch.removeAppId);
    }
    write(this.configFile, { overrides: nextOverrides, customApps: nextCustom });
    return this.getConfig();
  }

  resolveOpenerForFile(filePath, overrideAppId = '') {
    const ext = path.extname(filePath || '').toLowerCase();
    const cfg = this.getConfig();
    if (overrideAppId) {
      const explicit = cfg.apps.find((a) => a.id === overrideAppId);
      check(explicit, '找不到指定的本地打开应用');
      if (explicit.id === 'system') return { app: explicit, ruleId: '' };
      check(explicit.executable && fs.existsSync(explicit.executable), `${explicit.name} 未安装或路径失效`);
      return { app: explicit, ruleId: '' };
    }
    const rule = cfg.rules.find((r) => r.extensions.includes(ext));
    const appId = rule?.effectiveAppId || 'system';
    const app = cfg.apps.find((a) => a.id === appId) || cfg.apps[0];
    return { app, ruleId: rule?.id || '' };
  }

  /**
   * 仅允许用于用户主动触发的“外部打开”（open 级别），严禁经由 shell 拼接。
   */
  openWithLocalApp(absFilePath, { appId = '', reveal = false } = {}) {
    check(absFilePath && path.isAbsolute(absFilePath) && fs.existsSync(absFilePath), '目标文件不存在', 404);
    if (/\.(?:exe|bat|cmd|ps1|vbs|msi|com|scr|pif)$/i.test(absFilePath) && !reveal) {
      check(false, '出于安全限制，不直接运行可执行文件，请在文件夹中查看', 403);
    }
    if (reveal && process.platform === 'win32') {
      spawn('explorer.exe', ['/select,' + absFilePath], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
      return { ok: true, openedWith: '文件资源管理器', privilege: 'view' };
    }
    const { app } = this.resolveOpenerForFile(absFilePath, appId);
    if (!app || app.id === 'system' || !app.executable || !fs.existsSync(app.executable)) {
      if (process.platform === 'win32') {
        spawn('explorer.exe', [absFilePath], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
      } else {
        spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [absFilePath], { detached: true, stdio: 'ignore' }).unref();
      }
      return { ok: true, openedWith: '系统默认关联程序', appId: 'system', privilege: 'open' };
    }
    const isCmd = process.platform === 'win32' && /\.cmd$/i.test(app.executable);
    const args = (app.argsTemplate || ['{file}']).map((arg) => (arg === '{file}' ? absFilePath : arg));
    if (isCmd) {
      // 对 code.cmd 等包装器使用固定独立参数通过 cmd /c，绝不拼接整行字符串
      spawn('cmd.exe', ['/d', '/c', app.executable, ...args], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    } else {
      spawn(app.executable, args, { detached: true, stdio: 'ignore', windowsHide: false }).unref();
    }
    return { ok: true, openedWith: app.name, appId: app.id, privilege: 'open' };
  }
}
