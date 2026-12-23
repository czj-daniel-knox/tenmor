<div align="center">
  <img src="assets/app-icon.png" alt="榫合 | Tenmor" width="116" height="116" />
  <h1>榫合 | Tenmor</h1>
  <p><strong>Agent 协作室 · Where Agents Work Together</strong></p>
  <p>开源、本地优先（Local-First）的多 Agent 智能协作工作台与 MCP 侧栏插件 — 让不同专长的 AI Agent 像榫卯一样严丝合缝地分工、交接与交付。</p>
  <p>
    <a href="https://github.com/czj-daniel-knox/tenmor/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/czj-daniel-knox/tenmor/ci.yml?branch=main&style=flat-square&label=CI" /></a>
    <a href="https://github.com/czj-daniel-knox/tenmor/releases/latest"><img alt="Release" src="https://img.shields.io/github/v/release/czj-daniel-knox/tenmor?style=flat-square&color=7c3aed" /></a>
    <img alt="Node" src="https://img.shields.io/badge/node-%3E%3D22-10b981?style=flat-square" />
    <img alt="Platform" src="https://img.shields.io/badge/desktop-Windows%20x64-0ea5e9?style=flat-square" />
    <img alt="Local First" src="https://img.shields.io/badge/privacy-local--first-f59e0b?style=flat-square" />
    <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-MIT-3b82f6?style=flat-square" /></a>
  </p>
</div>

<br />

<div align="center">
  <a href="https://github.com/czj-daniel-knox/tenmor/releases/download/v3.0.1/Tenmor-v3.0.1-1080p.mp4"><img src="docs/screenshots/tenmor-demo.jpg" alt="下载 Tenmor 产品介绍视频，44 秒，1080p" width="82%" /></a>
  <p><a href="https://github.com/czj-daniel-knox/tenmor/releases/download/v3.0.1/Tenmor-v3.0.1-1080p.mp4"><strong>▶ 44 秒了解 Tenmor</strong> · 下载 MP4（1080p，约 20 MB）</a></p>
  <p>从交代需求到审阅变更，看看多个 Agent 如何在同一个工作台协作。视频使用实际界面和模拟任务。</p>
</div>

<details>
  <summary>查看桌面工作台截图</summary>
  <img src="docs/screenshots/studio-home.png" alt="榫合 | Tenmor 桌面端工作台界面" width="92%" />
</details>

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

支持按需接入你自己的 **Antigravity (ACP)**、**Codex (App Server / CLI)**、**Pi (RPC)**、**任意自定义 ACP Agent**，以及 **OpenAI 兼容 API 模型**（受控审阅顾问，采用风险分级授权门禁并记录本地外发审计快照）。

---

## 核心特性

### 1. 默认「智能协作」与可追溯的任务交接
- **目标直达，自动分工**：默认开启「智能协作」。简单问题可由主 Agent 直接答复；复杂任务则按可用成员的能力、权限与依赖关系组织分工、明确交接内容并统一核验交付。
- **灵活的协作模式**：随时在输入框切换「智能协作 / 派单前确认 / 仅主 Agent」，或在消息开头用 `@成员` 直接指定交办对象（API 顾问仍严格受材料授权门禁保护）。
- **全链路交接追溯、状态卡贯通与受限并行**：活动面板记录每项任务的上游依赖、后续步骤、补问与终审核验，并汇总**交付证据卡**；右侧**共享状态卡**在每轮自动冻结并按需注入本地成员（可追溯引用字段）；在「只读」与「独立工作树」模式下，无依赖的非主控任务通过就绪队列并发执行（默认并发 2，同成员/同会话永不并发），独立主控收尾任务仍自动汇聚并合并终审。
- **Diff 行级批注返工与统一工作树**：右侧「变更」面板基于异步 Git `porcelain=v2 -z` 精确解析重命名与中文路径，支持悬停代码行添加行级批注并一键打包派给指定成员返工；「独立工作树」由调度层统一管理，覆盖 Codex (App Server)、Antigravity (ACP) 与 Pi，支持 Patch 导出、冲突预检后应用回主工作区与脏工作树防误删。
- **受阻保护、一键交接包与多引擎额度账本**：成员受阻或触发限流时支持一键生成可编辑**交接包**转交其他成员；双 Tab「额度与消耗中心」分组汇总 Codex App Server 与 Antigravity CLI（`agy usage` 零扣费）真实剩余配额、重置倒计时，以及各模型/API 的 Token 消耗与费用账本。
- **内置通用协作剧本**：内置研究报告、视频多媒体、文档交叉审校、软件研发 4 套协作剧本，并支持自定义模板一键填充到输入框。

<div align="center">
  <img src="docs/screenshots/studio-review-worktree.png" alt="榫合 | Tenmor v3.0.0 Diff 行级批注、交付核验与独立工作树界面" width="92%" />
</div>

### 2. 多文件夹项目、无项目归属与任意消息分支（Fork）
- **极简多文件夹项目管理**：支持用多个本地文件夹或指定本地文件共同组建项目（桌面端集成原生前置 Win32 多选器），左侧栏一等公民展示并在右侧「变更 / 上下文」支持按目录切换查看。
- **紧贴输入框的项目选择器 & 无项目归属**：项目切换入口位于输入框左部上方；不想绑定具体代码仓库时，可直接选择**「无项目归属」**开启自由会话（按房间物理隔离至 `workspace/rooms/<room_id>/`，禁止穿透上层仓库）；空白会话支持原地切换。
- **从任意消息分支（Fork）**：点击任意历史消息底栏分叉图标即可基于当前进度创建独立分支会话，重置成员底层会话隔离并自动续接分支前公开上下文（严禁带入个人备忘）。

### 3. 精致阅读排版、胶囊引用、侧边追问与本地 Agent 搜索
- **本地 Agent / Harness 搜索引擎**：设置中提供按名称搜索并自动发现本机已安装 Agent / Harness（支持 DeepSeek Harness、Gemini CLI、Claude Code、OpenCode、Qwen Code 等及 npm 全局 CLI），一键自动填入路径、参数与受控环境变量，告别手填配置。
- **杂志级排版与极简交互**：`740px` 居中阅读栏、极简无外框横线表格、左侧严格居中鱼眼导航导轨、14px 纤细消息操作栏与统一 Windows 任务栏 AUMID 图标合并。
- **胶囊式引用 & 划词侧边追问**：点击引用回复或划选正文「添加到对话」以紧凑胶囊挂载到输入框上方并支持行内批注；划选「在侧边聊天中提问」在右侧边栏独立只读追问，不污染主会话记录，并可一键引用结论回主对话。
- **多模态产物工作台与多标签侧边查看器**：右侧升级为可并行切换多文件标签的查看器（最多 10 个标签、支持一键加宽），零依赖内置 `.docx` / `.xlsx` 排版与多工作表直读，兼容 Markdown 双视图、代码高亮定位、图片框选批注与音视频 HTTP Range 流式播放；支持版本快照保护回滚、可视化素材清单编排以及带品牌图标的分体式本地软件打开器（默认 `.md`/`.tex` → VS Code，`.docx` → Microsoft Word，可在设置自定义）；支持项目内裸文件名自动子目录反查，项目外本机文件支持显式授权后仅本机只读查看（不外发 API）。
- **流内零遮挡消息排版、原地编辑与运行中撤回重编**：消息操作栏置于文档流内绝不遮挡正文；用户消息气泡下方精简为「时间 + 复制 + 编辑」（备忘原地保存，历史消息安全开分支保留附件重发）；正在执行的任务支持一键「撤回重编」，立即中止本轮释放写锁并将原文/附件/引用回填至输入框。

### 4. 统一权限管理、即时审批与本地优先安全
- **统一权限预设 & 单成员覆写**：提供只读审查、标准审批（默认）、工作区自动放行、完全自主、独立工作树 5 档一键预设，并支持对单个成员独立微调审批策略。
- **主页面内联审批 + 跨会话浮窗**：Agent 请求执行命令、修改文件、提问或外发 API 材料时，直接在主输入框正上方弹出确认卡片（支持「允许本次 / 本会话允许此类 / 拒绝」），后台其他会话触发审批则在右上角浮窗即时提醒，无需层层跳转活动详情。
- **能力感知的权限门禁与跨会话写仲裁**：按当前会话实际成员动态评估 `按成员权限` / `只读` / `独立工作树` 可用性，并拦截两个不同会话以可写模式并发修改同一项目。
- **API 风险分级授权与备忘严格隔离**：用户手写 `@API` 纯文本且无附件/无历史/无状态卡时可直接发送并落盘本地脱敏审计快照；凡携带附件、历史上下文、共享状态卡或由主控派单/重试/改投均强制弹出材料确认卡；个人「备忘」与用户草稿严格隔离在 UI 视图内，绝不暴露给 MCP 模型工具。
- **数据、凭据与多用途能力令牌隔离**：本地服务按桌面、侧栏与 MCP 拆分三类最小权限能力令牌；MCP 长任务支持短同步等待与异步回执查询（`collab_dispatch_status`），所有受管理子进程全路径屏蔽协作室 MCP 并拦截递归派单；Windows 下 API 密钥通过 `AgentCollab.Vault` 存入系统凭据库，配置文件不落明文。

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

- **Node.js >= 22**
- *可选*：**.NET 8 Windows Desktop Runtime**（运行预编译 Windows 桌面端 `AgentCollab.exe` 时需要）
- *可选*：**.NET 8 SDK**（仅从源码自行编译 `AgentCollab.exe` 时需要）

### 方式一：Windows 一键安装（推荐，免编译）

1. 前往 [Releases](https://github.com/czj-daniel-knox/tenmor/releases/latest) 下载最新的 Windows 发行包（如 **`Tenmor-v3.1.0-win-x64.zip`**，可用同页 `SHA256SUMS.txt` 校验）；
2. 解压到本地目录，双击 **`Install.cmd`**（自动检测 Node.js 22+ 与 .NET 8 Desktop Runtime，支持 `winget` 一键补齐，默认安装到 `%LOCALAPPDATA%\Tenmor` 并创建桌面/开始菜单快捷方式；覆盖升级自动保留已有 `data/` 数据）；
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
- **隐私与更新日志**：完整版本演进请见 [CHANGELOG.md](CHANGELOG.md)；安全问题请参考 [SECURITY.md](SECURITY.md) 私下反馈；欢迎通过 [Discussions](https://github.com/czj-daniel-knox/tenmor/discussions) 交流使用技巧与建议，或通过 [Issues](https://github.com/czj-daniel-knox/tenmor/issues) 反馈 Bug。

---

## 许可证

基于 [MIT License](LICENSE) 开源。
