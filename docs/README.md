# 榫合 | Tenmor 开发与维护说明

> 完整产品介绍、架构与安装部署指南请见仓库根目录 [README.md](../README.md)。

## 常用维护命令

```bash
# 1. 安装插件构建依赖并打包前端（生成 studio/web/* 与 plugin/dist/chat.html）
npm run setup

# 2. 仅重新打包前端
npm run build:ui

# 3. 运行全量 125 项单元与集成测试（零模型额度消耗）
npm test

# 4. 检查生产依赖安全审计
npm --prefix plugin audit --omit=dev --audit-level=high

# 5. Windows 独立桌面端编译（需 .NET 8 SDK）
npm run build:desktop

# 6. 生成带隐私校验与 SHA-256 的 Windows 发行包
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/package-win.ps1
```

## Playwright 端到端 UI 验收

设置 `PLAYWRIGHT_ROOT` 与 `BROWSER_EXECUTABLE` 后可分别运行 4 套端到端脚本：

```bash
node tests/browser.mjs   # 桌面控件、成员、IME、草稿、活动、插话与窄屏适配
node tests/sidebar.mjs   # 真实 MCP stdio、嵌入式插件侧栏、多实例与备忘隔离
node tests/reading.mjs   # 文件引用链接、书签、滚动锚点、权限与协作模式
node tests/hub-e2e.mjs   # 交付证明签收、多标签 Office 直读、产物工作台、额度账本、消息间距与撤回重编
```

## 环境变量说明

| 变量 | 作用 |
| --- | --- |
| `AGY_BIN` | 可选：显式指定 Antigravity CLI（`agy`）可执行文件路径 |
| `AGENT_COLLAB_ROOT` | 可选：覆盖安装校验脚本（`tests/installation.mjs`）目标根目录 |
| `PLAYWRIGHT_ROOT` | 可选：指定本地 `playwright` 模块路径（用于 UI 验收脚本） |
| `BROWSER_EXECUTABLE` | 可选：指定 Edge/Chromium 可执行文件路径（用于 UI 验收脚本） |
| `UX_SHOT_DIR` | 可选：指定 `tests/hub-e2e.mjs` 截图输出目录 |

## 运行与托盘说明（Windows 桌面端）

- 关闭主窗口默认隐藏到系统托盘，后台服务与协作任务继续运行。
- 可通过托盘右键菜单「退出窗口（任务继续）」或执行 `AgentCollab.exe --quit` 退出窗口。
