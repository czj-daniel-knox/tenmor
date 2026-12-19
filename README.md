<div align="center">
  <img src="assets/app-icon.png" alt="榫合 Tenmor" width="112" height="112" />
  <h1>榫合 Tenmor</h1>
  <p><strong>Agent 协作室 · Where Agents Work Together</strong></p>
  <p>本地优先的多 Agent 统一调度工作台与 MCP 侧栏插件 — 让多个 AI Agent 像榫卯一样严丝合缝地协同工作。</p>
  <p>
    <img alt="Version" src="https://img.shields.io/badge/version-2.1.0-7c3aed?style=flat-square" />
    <img alt="Node" src="https://img.shields.io/badge/node-%3E%3D20-10b981?style=flat-square" />
    <img alt="License" src="https://img.shields.io/badge/license-MIT-3b82f6?style=flat-square" />
    <img alt="Local First" src="https://img.shields.io/badge/privacy-local--first-f59e0b?style=flat-square" />
  </p>
</div>

---

## 简介

**榫合 Tenmor** 是一个开源、本地优先（Local-First）的多 Agent 协同工作台，同时提供：

- **独立桌面端（Windows）**：`.NET 8 + WebView2` 三栏原生桌面应用（会话导航、主群聊与输入框、右侧任务活动与 Diff 审阅），支持系统托盘保活与单实例聚焦。
- **跨平台 Web 工作台**：通过本机回环守护进程提供浏览器访问（默认绑定 `127.0.0.1`，一次性随机令牌鉴权）。
- **MCP 侧栏插件**：通过标准 MCP stdio 与共享后台联动，在宿主侧栏与独立窗口间实时共享同一会话、草稿、活动与任务状态。

支持按需接入你自己的 **Antigravity (ACP)**、**Codex (App Server / CLI)**、**Pi (RPC)**、**任意标准 ACP Agent**，以及 **OpenAI 兼容 API 模型**（仅作为受控审阅顾问，须用户逐次确认发送正文与附件）。**仓库不包含任何私人数据、账号凭据、本地路径或预置可执行文件。**

---

## 核心特性

- **直接交代任务，主 Agent 负责分工与交付**
  - 默认开启「智能协作」。主 Agent 按可用成员的能力、权限与任务依赖组织工作，明确交接内容并负责核验。适合独立完成的问题可以直接答复。
  - 「仅主 Agent」适合自己指定执行者。「派单前确认」会列出成员、任务编号、执行顺序、依赖与核验安排。消息开头 `@成员` 可直接交办，API 服务仍受材料授权限制。
  - 在活动详情中点击上游、后续、补问或核验条目，即可查看对应任务并定向插话。没有下游依赖的主控任务可以放在最后执行并一并核验，任务编号始终沿用原计划。
  - 本地成员无法交付时可用 `【受阻】` 开头说明原因，依赖该结果的任务暂停，独立任务继续。需要向原成员补问时，由用户确认具体成员、任务和问题。
  - 用量面板只记录引擎报告的输入、输出、缓存读取等统计。用量不决定派单、推理强度或核验方式。引擎实际限流、权限审批和 API 材料授权仍会照常处理。
- **动态能力感知的权限边界**
  - 按当前会话实际参与者动态评估 `按成员权限` / `只读` / `独立工作树` 可用性，后端强制拦截无法落实权限的成员；
  - 外部 API 模型仅接收用户显式选择并确认的正文和附件快照，不自动外发历史对话、工具输出或本地路径。
- **丝滑的模型与强度选择器**
  - 悬停模型行动态展开推理强度二级菜单（窄屏自动切为二级返回视图），去掉滑块与模糊默认值。
- **高效会话阅读与本地文件预览**
  - 左侧提问定位短线与悬停预览、消息书签与可搜索「会话目录」；
  - 结构化 Markdown 汇报、代码高亮与项目内本地文件/行号安全预览（严格拦截路径穿越与可执行文件）。
- **本地优先与凭据隔离**
  - 所有会话、草稿、活动事件与连接配置均存储在本地 `data/`；
  - Windows 下 API 密钥通过 `AgentCollab.Vault` 写入系统凭据库，配置文件不落明文密钥。

---

## 架构概览

```mermaid
flowchart LR
  User["用户（桌面端 / 浏览器 / MCP 侧栏）"] --> UI["共享前端 UI（shared/ui）"]
  UI --> Service["本机回环守护服务（127.0.0.1）"]
  Service --> Scheduler["Scheduler & Routing（智能协作 / 任务交接 / 核验与汇总）"]
  Scheduler --> Local["本地 Agent 适配器（ACP / Codex / Pi）"]
  Scheduler --> API["受控 API 适配器（需逐次授权材料）"]
  Scheduler --> Store["本地数据目录 data/ & 事件日志"]
```

### 目录结构

```text
tenmor/
├─ adapters/            # Antigravity ACP / Codex / Pi / 通用 ACP / API 与用量统计适配器
├─ app/                 # Windows 宿主（.NET 8 + WebView2）、凭据助手 Vault、图标与构建脚本
├─ assets/              # 应用主图标源图（app-icon.png）
├─ docs/                # 维护与开发说明
├─ plugin/              # MCP Server、Antigravity 侧栏插件清单、Skills 与 UI 打包脚本
├─ shared/              # 双端共享 UI 组件、能力策略、引用解析与基础 IO
├─ studio/              # 常驻守护进程、调度引擎、会话与 Web 启动入口
└─ tests/               # 单元测试（node:test）与 Playwright 端到端验收脚本
```

---

## 快速开始

### 环境要求

- **Node.js >= 20**（推荐 Node.js 22+）
- *可选*：**.NET 8 Windows Desktop Runtime**（运行 Windows 预编译桌面端 `AgentCollab.exe` 时需要）
- *可选*：**.NET 8 SDK**（仅在从源码自行编译 `AgentCollab.exe` 时需要）

### 方式一：Windows 一键安装（推荐，免编译）

1. 前往 [Releases](https://github.com/czj-daniel-knox/tenmor/releases) 下载 **`Tenmor-v2.1.0-win-x64.zip`**（可用同页 `SHA256SUMS.txt` 校验）；
2. 解压到本地目录，双击运行 **`Install.cmd`**（自动检测 Node.js 20+ 与 .NET 8 Desktop Runtime，支持 `winget` 一键补齐，默认安装到 `%LOCALAPPDATA%\Tenmor` 并创建桌面/开始菜单快捷方式，覆盖升级会保留已有 `data/` 数据）；
3. 也可解压后直接双击 `AgentCollab.exe` 便携运行；如需卸载，运行 `Uninstall.cmd`（默认保留 `data/`）。

> 暂未安装 .NET 8 Desktop Runtime？安装后仍可直接执行 `npm run start:web` 在浏览器使用。

### 方式二：从源码克隆构建（全平台）

```bash
git clone https://github.com/czj-daniel-knox/tenmor.git
cd tenmor
npm run setup
```

### 2. 浏览器模式启动（开箱即用）

```bash
npm start
```

终端会启动本地回环后台并打印带随机令牌的一次性访问链接（例如 `http://127.0.0.1:47821/#token=...`），同时自动在默认浏览器中打开。如不希望自动打开浏览器，可运行 `npm run start:web`。

### 3. 编译 Windows 独立桌面端（可选）

```powershell
npm run build:desktop
# 完成后直接运行根目录生成的 AgentCollab.exe
```

> 说明：`app/Build.ps1` 会自动生成多尺寸 `app.ico` 并编译 `AgentCollab.Vault` 与 `AgentCollab.exe`；若未配置 `app/node.txt`，桌面端会自动从系统 `PATH` 查找 `node.exe`。

### 4. 接入你的 Agent

启动后打开 **设置 → Agent 与模型**，按需配置本机已安装的工具：

| 类型 | 探测方式 |
| --- | --- |
| **Codex** | 自动从 `PATH` 或本机安装目录探测 `codex` 二进制（App Server / CLI） |
| **Antigravity (ACP)** | 按 `AGY_BIN` 环境变量 → `tools/agy(.exe)` → 系统 `PATH` 顺序探测 |
| **Pi** | 自动探测本机 Pi 托管安装路径（RPC 模式） |
| **自定义 ACP Agent** | 在设置中指定任意独立的 `.exe` 可执行文件及参数 |
| **OpenAI 兼容 API** | 在设置中填写接口地址与密钥（密钥存入系统凭据库，不写入 JSON） |

### 5. 作为 MCP 侧栏插件接入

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

## 常用开发与测试命令

```bash
# 重新打包前端（桌面端静态资源 + 插件单文件 plugin/dist/chat.html）
npm run build:ui

# 运行全部单元测试（使用模拟夹具，零模型额度消耗）
npm test

# 仅检查 Web 启动配置（不实际拉起进程）
node studio/bin/start-web.mjs --dry-run
```

如需运行 Playwright UI 验收脚本（`tests/browser.mjs`、`tests/sidebar.mjs`、`tests/reading.mjs`），请先自行安装 Playwright 并通过环境变量 `PLAYWRIGHT_ROOT` / `BROWSER_EXECUTABLE` 指定依赖与浏览器路径。

---

## 隐私与安全说明

- 后台服务默认仅监听 `127.0.0.1`，所有接口均校验来源与一次性随机 Bearer Token。
- MCP 工具与子 Agent 会话默认隔离：禁止子 Agent 递归调用协作室派单，禁止模型读取用户草稿或越界本地文件。
- API 服务连接采用“材料确认门禁”：未获用户明确勾选与批准前零外发。
- 本开源仓库的 `.gitignore` 已默认排除 `data/`、`cache/`、`runtime/`、`logs/`、`temp/`、`tools/`、`backups/`、`*.exe`、`*.dll`、`.env*` 与密钥文件。

---

## 许可证

基于 [MIT License](LICENSE) 开源。
