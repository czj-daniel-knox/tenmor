# 榫合 Tenmor 开发与维护说明

> 完整介绍与快速开始请见仓库根目录 [README.md](../README.md)。

## 常用维护命令

```bash
# 1. 安装插件构建依赖并打包前端（生成 studio/web/* 与 plugin/dist/chat.html）
npm run setup

# 2. 仅重新打包前端
npm run build:ui

# 3. 运行全量单元测试（零模型额度消耗）
npm test

# 4. Windows 独立桌面端编译（需 .NET 8 SDK）
npm run build:desktop
```

## 环境变量说明

| 变量 | 作用 |
| --- | --- |
| `AGY_BIN` | 可选：显式指定 Antigravity CLI（`agy`）可执行文件路径 |
| `AGENT_COLLAB_ROOT` | 可选：覆盖安装校验脚本（`tests/installation.mjs`）目标根目录 |
| `PLAYWRIGHT_ROOT` | 可选：指定本地 `playwright` 模块路径（用于 UI 验收脚本） |
| `BROWSER_EXECUTABLE` | 可选：指定 Edge/Chromium 可执行文件路径（用于 UI 验收脚本） |

## 运行与托盘说明（Windows 桌面端）

- 关闭主窗口默认隐藏到系统托盘，后台服务与协作任务继续运行。
- 可通过托盘右键菜单「退出窗口（任务继续）」或执行 `AgentCollab.exe --quit` 退出窗口。
