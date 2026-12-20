<div align="center">
  <img src="assets/app-icon.png" alt="榫合 | Tenmor" width="116" height="116" />
  <h1>榫合 | Tenmor</h1>
  <p><strong>Agent 协作室 · Where Agents Work Together</strong></p>
  <p>开源、本地优先（Local-First）的多 Agent 智能协作工作台与 MCP 侧栏插件 — 让不同专长的 AI Agent 像榫卯一样严丝合缝地分工、交接与交付。</p>
  <p>
    <a href="https://github.com/czj-daniel-knox/tenmor/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/czj-daniel-knox/tenmor/ci.yml?branch=main&style=flat-square&label=CI" /></a>
    <a href="https://github.com/czj-daniel-knox/tenmor/releases/latest"><img alt="Release" src="https://img.shields.io/github/v/release/czj-daniel-knox/tenmor?style=flat-square&color=7c3aed" /></a>
    <img alt="Node" src="https://img.shields.io/badge/node-%3E%3D20-10b981?style=flat-square" />
    <img alt="Platform" src="https://img.shields.io/badge/desktop-Windows%20x64-0ea5e9?style=flat-square" />
    <img alt="Local First" src="https://img.shields.io/badge/privacy-local--first-f59e0b?style=flat-square" />
    <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-MIT-3b82f6?style=flat-square" /></a>
  </p>
</div>

<br />

<div align="center">
  <img src="docs/screenshots/studio-home.png" alt="榫合 | Tenmor 桌面端工作台界面" width="92%" />
</div>

---

## 为什么做「榫合 | Tenmor」？

当你同时使用 **Antigravity**、**Codex**、**Pi** 以及各类 **OpenAI 兼容模型** 时，痛点往往不是单个模型不够强，而是**跨工具协作割裂**：来回切换窗口、手动复制上下文、重复交代背景、难以追踪谁做到哪一步，甚至在并行改代码时互相覆盖。

**榫合 | Tenmor** 取意传统木构「榫卯」——把你本机已有的多个 Agent 接入同一个本地优先的协作室：你只需像对项目负责人一样交代目标，主 Agent 会按成员专长、权限与依赖自动拆解派单、管理交接并统一核验交付，同时你始终保有随时插话、审阅变更与控制边界的主导权。

### 三种运行形态，共用同一套本机后台

| 形态 | 说明 |
| --- | --- |
| **Windows 独立桌面端** | `.NET 8 + WebView2` 原生三栏桌面应用（导航栏 / 主群聊与输入框 / 右侧活动与 Diff 面板），支持系统托盘保活与单实例聚焦 |
| **跨平台 Web 工作台** | 通过本机回环守护进程启动浏览器工作台（仅监听 `127.0.0.1`，一次性随机令牌鉴权） |
| **MCP 侧栏插件** | 通过标准 MCP stdio 接入支持 MCP 的宿主，在侧栏与独立窗口间实时共享同一会话、草稿、活动流与任务状态 |

支持按需接入你自己的 **Antigravity (ACP)**、**Codex (App Server / CLI)**、**Pi (RPC)**、**任意自定义 ACP Agent**，以及 **OpenAI 兼容 API 模型**（受控审阅顾问，须用户逐次确认发送正文与附件）。**本仓库不包含任何私人数据、账号凭据、本机路径或预置可执行文件。**

---

## 核心特性

### 1. 默认「智能协作」与可追溯的任务交接
- **目标直达，自动分工**：默认开启「智能协作」。简单问题可由主 Agent 直接答复；复杂任务则按可用成员的能力、权限与依赖关系组织分工、明确交接内容并统一核验交付。
- **灵活的协作模式**：随时在输入框切换「智能协作 / 派单前确认 / 仅主 Agent」，或在消息开头用 `@成员` 直接指定交办对象（API 顾问仍严格受材料授权门禁保护）。
- **全链路交接追溯与去重**：活动面板记录每项任务的上游依赖、后续步骤、补问与终审核验；点击任意条目即可跳转对应任务并**定向插话**。无下游依赖的主控收尾任务会自动后置并与终审合并，同时消除重复传递的交接材料（任务编号始终沿用原计划），在多模块开发分工中显著降低跨会话重复上下文重读；简单短题则由主 Agent 直接响应，避免独立会话初始化开销。
- **受阻保护与受控补问**：成员无法完成交付时以 `【受阻】` 说明原因，下游依赖链自动暂停而独立支线继续推进；向原成员补问前须经用户确认具体成员、任务与问题。
- **用量透明且不干涉调度**：用量面板如实记录各引擎上报的输入、输出与缓存读取统计，但不干预派单决策、推理强度或核验流程；引擎限流、权限审批与 API 材料授权照常生效。

### 2. 「无项目归属」与输入框直达项目切换
- **紧贴输入框的项目选择器**：项目切换入口位于输入框左部上方，一目了然且点击即弹下拉菜单，支持快速切换最近项目或浏览选择新文件夹。
- **支持无项目归属（默认工作区）**：不想绑定具体代码仓库时，可直接选择**「无项目归属」**开启通用对话或调研，底层自动落入应用自带 `workspace/` 目录，既保证 Agent 工具正常读写，又不污染你的业务项目列表；左侧栏将其独立收纳于「无项目归属」分组。
- **空白会话原地切换**：在尚未发消息的空白新会话中切换项目或无项目归属会直接原地更新，不产生废弃空会话；已有对话记录的会话切换时则自动开启新会话，保持上下文干净隔离。

### 3. 精致交互与高效阅读体验
- **统一品牌化视觉与响应式适配**：工作台、MCP 侧栏插件、Windows 窗口标题与系统托盘统一展示 **`榫合 | Tenmor`** 品牌标识，搭配大尺寸高对比图标与深/浅色主题自适应，兼容宽屏三栏桌面端与 320–480px 窄侧栏视图。
- **丝滑的模型与推理强度选择器**：悬停模型行即动态展开推理强度二级菜单（窄屏自动切为二级返回视图），告别滑块与模糊默认值。
- **长对话导航与安全本地预览**：支持左侧提问定位短线、悬停预览、消息书签与可搜索「会话目录」；提供结构化 Markdown 渲染、代码高亮及当前项目内本地文件/行号只读预览（严格拦截路径穿越与可执行文件）。

### 4. 动态权限边界与本地优先安全
- **能力感知的权限门禁**：按当前会话实际成员动态评估 `按成员权限` / `只读` / `独立工作树` 可用性，后端强制拦截无法落实限制的成员。
- **API 顾问材料零偷跑**：OpenAI 兼容 API 模型仅接收用户显式勾选并确认的正文和附件快照，不自动外发历史对话、工具输出或本机路径。
- **数据与密钥本机隔离**：会话、草稿、事件与配置全部保存在本地 `data/`；Windows 下 API 密钥通过 `AgentCollab.Vault` 存入系统凭据库，配置文件不落明文。

---

## 架构概览

```mermaid
flowchart LR
  User["用户（桌面端 / 浏览器 / MCP 侧栏）"] --> UI["共享前端 UI（shared/ui）"]
  UI --> Service["本机回环守护服务（127.0.0.1）"]
  Service --> Scheduler["Scheduler & Routing（智能协作 / 交接追溯 / 核验汇总）"]
  Scheduler --> Local["本地 Agent 适配器（ACP / Codex / Pi）"]
  Scheduler --> API["受控 API 适配器（材料逐次授权）"]
  Scheduler --> Store["本地数据目录 data/ & 默认工作区 workspace/"]
```

### 目录结构

```text
tenmor/
├─ adapters/            # Antigravity ACP / Codex / Pi / 通用 ACP / API 与用量统计适配器
├─ app/                 # Windows 宿主（.NET 8 + WebView2）、凭据助手 Vault、图标与构建脚本
├─ assets/              # 应用主图标源图（app-icon.png）
├─ docs/                # 维护说明与界面截图（docs/screenshots/）
├─ plugin/              # MCP Server、侧栏插件清单、Skills 与 UI 打包脚本
├─ shared/              # 双端共享 UI 组件、能力策略、引用解析与基础 IO
├─ studio/              # 常驻守护进程、调度引擎、会话与 Web 启动入口
└─ tests/               # 单元测试（node:test）与 Playwright 端到端验收脚本
```

---

## 快速开始

### 环境要求

- **Node.js >= 20**（推荐 Node.js 22+）
- *可选*：**.NET 8 Windows Desktop Runtime**（运行预编译 Windows 桌面端 `AgentCollab.exe` 时需要）
- *可选*：**.NET 8 SDK**（仅从源码自行编译 `AgentCollab.exe` 时需要）

### 方式一：Windows 一键安装（推荐，免编译）

1. 前往 [Releases](https://github.com/czj-daniel-knox/tenmor/releases/latest) 下载最新的 Windows 发行包（如 **`Tenmor-v2.1.0-win-x64.zip`**，可用同页 `SHA256SUMS.txt` 校验）；
2. 解压到本地目录，双击 **`Install.cmd`**（自动检测 Node.js 20+ 与 .NET 8 Desktop Runtime，支持 `winget` 一键补齐，默认安装到 `%LOCALAPPDATA%\Tenmor` 并创建桌面/开始菜单快捷方式；覆盖升级自动保留已有 `data/` 数据）；
3. 也可解压后直接双击 `AgentCollab.exe` 便携运行；如需卸载，运行 `Uninstall.cmd`（默认保留 `data/`）。

> 暂未安装 .NET 8 Desktop Runtime？安装后仍可直接执行 `npm run start:web` 在浏览器使用。

### 方式二：从源码运行（全平台）

```bash
# 1. 克隆并安装依赖、构建前端产物
git clone https://github.com/czj-daniel-knox/tenmor.git
cd tenmor
npm run setup

# 2. 启动本机服务并在默认浏览器打开（不自动开浏览器可用 npm run start:web）
npm start
```

终端会启动本机回环守护服务并打印带一次性随机令牌的访问地址（如 `http://127.0.0.1:47821/#token=...`）。

如需在 Windows 下从源码自行编译原生桌面端：

```powershell
npm run build:desktop
# 完成后直接运行根目录生成的 AgentCollab.exe
```

> `app/Build.ps1` 会自动生成多尺寸 `app.ico` 并编译 `AgentCollab.Vault` 与 `AgentCollab.exe`；若未配置 `app/node.txt`，桌面端会自动从系统 `PATH` 查找 `node.exe`。

### 接入你的 Agent

启动后打开 **设置 → Agent 与模型**，按需启用或添加你本机已安装的工具：

| 类型 | 探测与接入方式 |
| --- | --- |
| **Codex** | 自动从 `PATH` 或本机安装目录探测 `codex`（支持 App Server / CLI） |
| **Antigravity (ACP)** | 按 `AGY_BIN` 环境变量 → `tools/agy(.exe)` → 系统 `PATH` 顺序探测 |
| **Pi** | 自动探测本机 Pi 托管安装路径（RPC 模式） |
| **自定义 ACP Agent** | 在设置中指定任意独立的 `.exe` 可执行文件及启动参数 |
| **OpenAI 兼容 API** | 在设置中填写接口地址与密钥（密钥存入系统凭据库，不写入 JSON） |

### 作为 MCP 侧栏插件接入

参考 [plugin/mcp_config.json](plugin/mcp_config.json)，将 `plugin/server/index.mjs` 注册到支持 MCP 的宿主：

```json
{
  "mcpServers": {
    "tenmor": {
      "command": "node",
      "args": [
        "<路径>/tenmor/plugin/server/index.mjs",
        "--data_dir=<路径>/tenmor/data",
        "--client=antigravity"
      ]
    }
  }
}
```

---

## 开发与验证

```bash
# 重新打包前端（桌面端静态资源 + 插件单文件 plugin/dist/chat.html）
npm run build:ui

# 运行全部单元测试（使用模拟夹具，零模型额度消耗）
npm test

# 仅校验 Web 启动参数（不实际拉起进程）
node studio/bin/start-web.mjs --dry-run
```

如需运行 Playwright 端到端 UI 验收脚本（`tests/browser.mjs`、`tests/sidebar.mjs`、`tests/reading.mjs`），请先自行安装 Playwright 并通过环境变量 `PLAYWRIGHT_ROOT` / `BROWSER_EXECUTABLE` 指定依赖与浏览器路径。

---

## 隐私与安全

- 守护服务默认仅监听 `127.0.0.1`，全部接口均校验请求来源与一次性随机 Bearer Token。
- MCP 工具与子 Agent 会话默认隔离：禁止子 Agent 递归调用协作室派单，禁止模型访问用户草稿或越界本地文件。
- API 模型采用「材料确认门禁」：未获用户明确勾选与批准前零外发。
- `.gitignore` 已默认排除 `data/`、`cache/`、`runtime/`、`logs/`、`temp/`、`tools/`、`backups/`、`*.exe`、`*.dll`、`.env*` 与密钥文件。
- 发现安全问题请参考 [SECURITY.md](SECURITY.md) 私下反馈；欢迎通过 [Discussions](https://github.com/czj-daniel-knox/tenmor/discussions) 交流使用技巧与建议，或通过 [Issues](https://github.com/czj-daniel-knox/tenmor/issues) 反馈 Bug。

---

## 许可证

基于 [MIT License](LICENSE) 开源。
