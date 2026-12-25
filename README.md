<div align="center">
  <img src="assets/app-icon.png" alt="榫合 | Tenmor" width="118" height="118" />
  <h1>榫合 | Tenmor</h1>
  <p><strong>Agent 协作室 · Where Agents Work Together</strong></p>
  <p>开源、本地优先（Local-First）的全场景多 Agent 协作中控台、多模态产物工作台与 MCP 侧栏插件 — 让不同专长的 AI Agent 与本地专业软件像榫卯一样严丝合缝地分工、交接、审阅与交付。</p>
  <p>
    <a href="https://github.com/czj-daniel-knox/tenmor/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/czj-daniel-knox/tenmor/ci.yml?branch=main&style=flat-square&label=CI" /></a>
    <a href="https://github.com/czj-daniel-knox/tenmor/actions/workflows/codeql.yml"><img alt="CodeQL" src="https://img.shields.io/github/actions/workflow/status/czj-daniel-knox/tenmor/codeql.yml?branch=main&style=flat-square&label=CodeQL" /></a>
    <a href="https://github.com/czj-daniel-knox/tenmor/releases/latest"><img alt="Release" src="https://img.shields.io/github/v/release/czj-daniel-knox/tenmor?style=flat-square&color=7c3aed" /></a>
    <img alt="Node" src="https://img.shields.io/badge/node-%3E%3D22.13-10b981?style=flat-square" />
    <img alt="Platform" src="https://img.shields.io/badge/desktop-Windows%20x64-0ea5e9?style=flat-square" />
    <img alt="Local First" src="https://img.shields.io/badge/privacy-local--first-f59e0b?style=flat-square" />
    <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-MIT-3b82f6?style=flat-square" /></a>
  </p>
  <p>
    <a href="#核心功能">核心功能</a> ·
    <a href="#系统架构">系统架构</a> ·
    <a href="#接入生态与本地工具">接入生态</a> ·
    <a href="#安装与部署指南">安装与部署</a> ·
    <a href="#快速上手与使用指南">使用指南</a> ·
    <a href="#安全与隐私架构">安全与隐私</a> ·
    <a href="CHANGELOG.md">更新日志</a>
  </p>
</div>

<br />

<div align="center">
  <a href="https://github.com/czj-daniel-knox/tenmor/releases/download/v3.0.1/Tenmor-v3.0.1-1080p.mp4"><img src="docs/screenshots/tenmor-demo.jpg" alt="下载 Tenmor 产品介绍视频，44 秒，1080p" width="84%" /></a>
  <p><a href="https://github.com/czj-daniel-knox/tenmor/releases/download/v3.0.1/Tenmor-v3.0.1-1080p.mp4"><strong>▶ 44 秒了解 Tenmor</strong> · 下载 MP4（1080p，约 20 MB）</a></p>
  <p>从交代目标、智能拆解分工到多模态产物审阅与验收，看多个 Agent 如何在同一个本地中控台协同完成任务。</p>
</div>

---

## 为什么做「榫合 | Tenmor」？

当你同时使用 **Antigravity**、**Codex**、**Pi**、**Claude Code / Gemini CLI / DeepSeek Harness** 以及各类 **OpenAI 兼容 API 模型** 完成日常工作时——无论是**代码开发、深度调研、Word/Markdown/LaTeX 文档撰写，还是音视频与视觉内容制作**——真正的瓶颈往往不是单个模型不够强，而是**跨工具协作割裂**：

- 在不同 CLI、客户端、编辑器与网页之间反复切窗、复制粘贴上下文；
- 多个 Agent 并行修改同一项目文件时互相覆盖，难以追溯谁改了什么、是否真正验证过；
- 文档、表格、图片、音视频产出散落在磁盘，审阅批注后再返工链路冗长；
- 各家模型的订阅配额与 API 费用分散在不同后台，难以统一掌握。

**榫合 | Tenmor** 取意传统木构「榫卯」，将你本机已有的 Agent、模型接口、本地专业软件与产物文件汇总到同一个**本地优先（Local-First）**的中控台。你只需像对项目负责人一样交代目标，主 Agent 按成员专长、权限与依赖自动拆解派单、管理交接并汇总交付；同时你始终掌控权限边界、审阅节奏与最终验收。

### 三种运行形态，共用同一套本机守护服务

| 运行形态 | 技术实现 | 适用场景 |
| --- | --- | --- |
| **Windows 独立桌面端** | `.NET 8 + WebView2` 原生三栏应用（导航栏 / 主对话与编排区 / 右侧活动·产物·变更·查看器工作台），支持系统托盘保活、任务栏 AUMID 合并与单实例聚焦 | 日常主力中控台，开箱即用，体验最完整 |
| **跨平台 Web 工作台** | 本机回环 HTTP/SSE 守护进程（仅监听 `127.0.0.1`，一次性随机 Bearer Token 鉴权），浏览器直接访问 | macOS / Linux 或未安装 `.NET 8` 环境的 Windows |
| **MCP 侧栏插件** | 标准 MCP stdio 服务（`plugin/server/index.mjs`）+ 单文件 UI 资源，嵌入支持 MCP Apps 的宿主侧栏 | 在现有 IDE / Agent 宿主内共享同一会话、草稿与活动流 |

---

## 核心功能

### 1. 智能协作编排、依赖追溯与三段式交付验收

- **目标直达，自动分工**：默认开启「智能协作」。简单问题由主 Agent 直接完成；复杂任务自动按成员能力、权限与依赖拆解子任务、明确交接物并统一终审，后置独立主控任务自动合并终审以压低额外 Token 开销。
- **灵活的调度模式**：随时在输入框切换 **智能协作 / 派单前确认 / 仅主 Agent**，或通过 `@成员` 定向交办；支持 4 套内置通用**协作剧本**（研究报告、视频多媒体、文档精修、软件研发）并支持自定义增删。
- **受限 DAG 并行与跨会话写锁**：在「只读」与「独立工作树」模式下，无依赖的非主控任务按就绪队列受限并发执行（默认并发 2，同成员/同会话永不并发）；多目录与父子嵌套目录自动启用跨会话写锁仲裁，彻底杜绝并发写覆盖。
- **三段式交付证明与人工签收**：活动面板严格区分「任务执行 → 主控审阅 → 实际验收（命令/证据/人工签收）」，支持手动确认签收或重新审阅；一旦关联产物被外部修改或回滚，旧签收自动失效（`stale`）。
- **受阻保护与一键交接包**：当成员受阻、触发限流或异常中断时，一键生成包含目标、约束、已改文件与失败证据的可编辑中文**交接包**转交另一位成员接手。

<div align="center">
  <img src="docs/screenshots/studio-collab-live.png" alt="榫合 | Tenmor 多 Agent 实时协作、任务进度、三段式交付证明与运行中撤回重编界面" width="94%" />
  <p><sub>多 Agent 实时协作编排、右侧活动与三段式交付状态卡、以及运行中任务一键「撤回重编」</sub></p>
</div>

---

### 2. 多标签侧边栏查看器、Word/Excel 直读与分体本地打开器

- **Codex 风格多标签查看器**：点击消息内文件链接、裸文件名或文档卡片，直接在右侧边栏打开多标签页并行对比（最多 10 个标签、支持一键加宽至 `720px`、防异步串标签）。
- **零依赖原生 Office 直读**：内置零外部依赖 OOXML 解析器（`studio/server/office-preview.mjs`），无需切出应用即可在侧边栏排版阅读 **Word (`.docx`)** 标题/粗斜体/列表/表格与 **Excel (`.xlsx`)** 多工作表，同时支持 Markdown 渲染/源码双视图、代码语法高亮与行号蓝条定位、CSV 表格、SVG 沙盒及图片预览。
- **分体式本地软件打开器**：查看器工具栏提供带品牌图标的分体按钮 `[VS Code / Word / Excel / WPS / 剪映] 打开 | ▾`，默认 `.md` / `.tex` 使用 **VS Code**、`.docx` 使用 **Microsoft Word**，支持在「设置 → 本地工具」按扩展名自由配置（内置安全校验禁止注册 Shell 解释器）。
- **智能项目文件反查与安全外联**：点击裸文件名（如 `` `journal.mjs` ``）自动安全反查项目子目录，多同名文件弹出候选清单；项目外本机文件支持用户显式授权后仅本机只读查看，绝不外发 API。

<div align="center">
  <img src="docs/screenshots/studio-viewer-docx.png" alt="榫合 | Tenmor 多标签侧边栏查看器与零依赖 Word 文档直读、分体本地软件打开器" width="94%" />
  <p><sub>多标签侧边栏直看：无需切出应用即可并行查阅 Markdown、代码与排版完整的 Word (`.docx`) 文档，并随时一键用本地专业软件打开</sub></p>
</div>

---

### 3. 多模态产物工作台、版本快照、Diff 批注与统一工作树

- **独立「产物」工作台**：统一纳管 Agent 产出与本地登记的文档、代码、表格、图片与音视频：
  - **版本快照与防覆盖回滚**：为产物留存版本历史；回滚旧版本前自动备份磁盘上未登记的外部修改，绝不静默丢稿。
  - **多模态精准批注**：图片支持拖拽矩形框选区域批注；音视频基于单资源短期凭证的 HTTP Range `206` 流式播放并支持时间段批注，一键打包派回 Agent 定点返工。
  - **可视化素材清单**：将文案、图片、旁白、数据等产物按角色与顺序编排为素材清单，一键交由主 Agent 或指定成员合成加工。
- **Git Diff 行级批注与统一 Worktree 隔离**：右侧「变更」面板基于异步 `git status --porcelain=v2 -z` 精确解析重命名与中文路径，支持悬停代码行添加行级批注打包返工；「独立工作树」由调度层统一托管（覆盖 Codex App Server、Antigravity ACP 与 Pi），支持 Patch 导出、`git apply --check` 冲突预检后安全合并回主目录。

<div align="center">
  <img src="docs/screenshots/studio-review-worktree.png" alt="榫合 | Tenmor Diff 行级批注返工、交付核验与独立工作树界面" width="94%" />
  <p><sub>右侧 Diff 行级批注返工、工作树隔离预检合并与审阅追踪</sub></p>
</div>

---

### 4. 多 Agent 实时额度监控与 API Token 消耗账本

- **双 Tab 额度与消耗中心**：顶部用量入口按「订阅额度总览 / API 与 Token 消耗」双页签组织，按 Provider 分组卡片呈现，多 Agent 同时接入依然井然有序。
- **零扣费真实额度采集**：同步汇总 **Codex App Server** 5 小时/每周窗口与 **Antigravity CLI (`agy usage`)** 结构化实时剩余额度及重置倒计时，内置轮次熔断防护避免查询本身触发额外扣费，且客观展示、绝不擅自干预调度决策。
- **本地 Token 账本与费用估算**：按今日 / 近 7 天 / 累计汇总每个连接与模型的输入、缓存、输出 Token 与单价估算费用，支持可选查询指定 HTTPS 兼容接口的账户预付余额。

<div align="center">
  <img src="docs/screenshots/studio-usage-hub.png" alt="榫合 | Tenmor 多 Agent 实时额度监控与 API 消耗账本双 Tab 面板" width="94%" />
  <p><sub>多 Agent 额度监控与 API 消耗中心：分组呈现 Codex、Antigravity 实时剩余配额与 DeepSeek 等 API 余额</sub></p>
</div>

---

### 5. 高效对话交互、多文件夹项目与划词侧边追问

- **零遮挡排版与可控消息流**：`740px` 居中阅读列宽、极简细横线表格、左侧居中鱼眼导航导轨；消息操作栏置于文档流内绝不遮挡下一条正文。
- **用户消息编辑与运行中「撤回重编」**：用户气泡下方简洁呈现「时间 + 复制 + 编辑」——备忘原地修改并标记 `已编辑`，历史普通消息自动从该条之前安全开分支并克隆原附件/引用重发（原对话完整保留）；任务执行中点击**「撤回重编」**立即停止本轮、释放写锁，并将原正文、原附件和原引用完整回填到底部输入框。
- **胶囊式引用与只读侧边追问**：划选任意回复文字可「添加到对话」形成紧凑引用胶囊并附加行内批注，或「在侧边聊天中提问」开启右侧独立只读追问面板，不污染主会话记录，结论可一键引回主对话。
- **多文件夹项目、无项目归属与任意分支（Fork）**：支持将多个本地文件夹或文件组合为项目（桌面端集成原生前置 Win32 多选器）；不想绑定仓库时可选择**「无项目归属」**开启按房间物理隔离的自由会话（`workspace/rooms/<room_id>/`）；任意消息支持一键分支出独立新会话并自动续接公开背景。

---

### 6. 统一权限控制与即时审批体验

- **5 档统一权限预设 + 单成员覆写**：提供 **只读审查 / 标准审批（默认）/ 工作区自动放行 / 完全自主 / 独立工作树** 一键预设，并支持为单个成员单独微调审批策略。
- **主页面内联审批 + 跨会话浮窗**：Agent 请求执行命令、改写文件、提问或向 API 外发材料时，直接在输入框正上方弹出确认卡（支持「允许本次 / 本会话允许此类 / 拒绝」），后台其他会话需要确认时在右上角浮窗即时提醒，无需层层跳转。
- **跨会话「待我处理」中心 & `Ctrl+K` 快速定位**：集中汇总全应用待确认、受阻、限流与失败任务，一键直达对应会话与任务详情。

---

## 系统架构

```mermaid
flowchart TB
  subgraph Clients["客户端接入层（三端共用同一套共享前端）"]
    Desktop["Windows 独立桌面端<br/>.NET 8 + WebView2 + 系统托盘"]
    Web["跨平台浏览器工作台<br/>http://127.0.0.1:47821"]
    Plugin["MCP 侧栏插件<br/>plugin/server/index.mjs (stdio)"]
  end

  subgraph Core["本机回环守护服务 · studio/server（127.0.0.1 + 三类能力令牌隔离）"]
    Ops["统一操作路由<br/>operations.mjs"]
    Sched["协作调度与 DAG 编排<br/>scheduler.mjs / routing.mjs / journal.mjs"]
    Gate["统一权限门禁与多目录写锁<br/>access-gate.mjs"]
    Work["产物托管 / 快照 / 媒体流 / Office 直读<br/>artifacts.mjs / media.mjs / office-preview.mjs"]
    Tools["本地软件打开器 / 剧本 / Diff 批注 / Worktree<br/>local-tools.mjs / playbooks.mjs / review.mjs / worktree.mjs"]
    Ledger["多引擎配额与 Token 账本<br/>usage-ledger.mjs / accounting.mjs"]
  end

  subgraph Adapters["Agent 与模型适配层 · adapters/"]
    Local["本地 Agent 连接池<br/>Codex (App Server/CLI) · Antigravity (ACP)<br/>Pi (RPC) · 通用 ACP (Claude/Gemini/DeepSeek 等)"]
    API["受控 OpenAI 兼容 API<br/>材料逐次授权 + 本地脱敏审计快照"]
    Guard["MCP 防递归隔离<br/>mcp-guard.mjs"]
  end

  subgraph Storage["本地优先持久化 · 零云端依赖"]
    Data["data/（会话、活动日志、快照、账本、配置）"]
    WS["workspace/rooms/（无项目归属物理隔离区）"]
    Vault["Windows 系统凭据库（AgentCollab.Vault）"]
  end

  Desktop --> Ops
  Web --> Ops
  Plugin --> Ops
  Ops --> Sched
  Ops --> Gate
  Ops --> Work
  Ops --> Tools
  Ops --> Ledger
  Sched --> Gate
  Sched --> Local
  Sched --> API
  Local --> Guard
  Core --> Data
  Core --> WS
  API -.密钥仅存本机凭据库.-> Vault
```

### 核心目录结构

```text
tenmor/
├─ adapters/              # 本地与远程引擎适配层（Codex / Antigravity / Pi / 通用 ACP / OpenAI API / 自动发现 / 防递归隔离）
├─ app/                   # Windows 宿主源码（.NET 8 + WebView2 桌面端、凭据助手 Vault、图标生成与构建脚本）
├─ assets/                # 应用主图标源图（app-icon.png）
├─ docs/                  # 维护文档与界面截图（docs/screenshots/）
├─ plugin/                # MCP stdio 服务端、MCP Apps 侧栏单文件打包脚本与 Agent Skill 说明
├─ scripts/               # Windows 发行包打包脚本（scripts/package-win.ps1，内置隐私扫描与 SHA-256 生成）
├─ shared/                # React 19 + TypeScript 共享前端（shared/ui/）、单向分层样式（styles/）、能力策略与领域类型契约
├─ studio/                # 本机守护进程、SQLite WAL/FTS5 索引与账本（db.mjs）、模块化调度与路由、产物工作台、Office 预览与 Worktree
└─ tests/                 # 128 项 node:test 单元/集成测试与 4 套 Playwright 端到端 UI 验收脚本
```

---

## 接入生态与本地工具

### 支持接入的 Agent 与模型

打开 **设置 → Agent 与模型**，即可通过内置**本地 Agent / Harness 搜索引擎**一键探测并添加本机已安装的工具：

| 引擎 / 协议 | 接入方式与探测顺序 | 能力定位与安全边界 |
| --- | --- | --- |
| **Codex** | 自动从 `PATH` 与常见目录探测 `codex`（优先 App Server，兼容 CLI） | 本地全功能成员：读写代码/文档、执行命令、独立工作树、实时配额窗口 |
| **Antigravity** | 按 `AGY_BIN` → `tools/agy(.exe)` → `PATH` 顺序探测（ACP 协议） | 本地全功能成员：多模型推理强度、独立工作树、`agy usage` 零扣费实时额度 |
| **Pi** | 自动探测本机 Pi 托管安装路径（RPC 模式） | 本地全功能成员：支持独立工作树与实时进度 |
| **通用 ACP Agent** | 内置一键搜索并识别 **DeepSeek Harness、Claude Code、Gemini CLI、OpenCode、Qwen Code、Copilot CLI、Goose、Kiro** 等（支持 `.exe` 与 npm 全局 `.cmd`/`.js` 免壳直连） | 本地成员：受统一权限预设、单成员审批覆写与多目录写锁约束 |
| **OpenAI 兼容 API** | 填写任意 HTTPS 兼容接口地址、模型列表、单价与密钥（密钥存入系统凭据库） | 受控审阅顾问：纯文本直连落盘审计；凡涉及附件/历史/状态卡/主控派单均强制材料确认 |

### 本地专业软件打开器默认规则

在 **设置 → 本地工具** 可按文件类别一键切换或添加本机已安装软件（支持自动探测安装路径，严禁注册 `cmd.exe` / `powershell.exe` 等 Shell）：

| 文件类别 | 常见扩展名 | 默认打开软件 | 侧边栏内嵌预览 |
| --- | --- | --- | --- |
| Markdown / LaTeX | `.md`, `.markdown`, `.mdx`, `.tex`, `.bib` | **Visual Studio Code** | 原生渲染 / 源码双视图 |
| Word 文档 | `.doc`, `.docx` | **Microsoft Word** | 零依赖原生排版直读（标题/列表/表格） |
| 表格与数据 | `.xls`, `.xlsx`, `.csv`, `.tsv` | **Microsoft Excel** | 零依赖多工作表直读 / CSV 表格 |
| 代码与配置 | `.js`, `.ts`, `.py`, `.cs`, `.json`, `.yaml` 等 | **Visual Studio Code** | 语法高亮 + 目标行精准定位 |
| 图片 / 音频 / 视频 | `.png`, `.jpg`, `.svg`, `.mp3`, `.wav`, `.mp4`, `.webm` | 系统默认 / 剪映等（可自配） | 图片框选批注 + 音视频流式播放与时间段批注 |

---

## 安装与部署指南

### 环境要求

| 组件 | 要求 | 说明 |
| --- | --- | --- |
| **Node.js** | `>= 22.13.0`（推荐 Node 24 LTS，必填） | 驱动本机回环守护服务、内置 `node:sqlite` FTS5 全文检索与账本、MCP 服务与前端构建 |
| **.NET 8 Windows Desktop Runtime** | 可选（Windows 桌面端运行） | 运行预编译 `AgentCollab.exe` 时需要；`Install.cmd` 支持自动检测并引导安装 |
| **.NET 8 SDK** | 可选（仅源码编译桌面端） | 执行 `npm run build:desktop` 自行编译 `AgentCollab.exe` 时需要 |
| **Git** | 推荐安装 | 启用右侧「变更」Diff 批注与「独立工作树（Worktree）」隔离功能 |

### 方式一：Windows 一键安装包（推荐，免编译）

1. 前往 [GitHub Releases](https://github.com/czj-daniel-knox/tenmor/releases/latest) 下载最新的 **`Tenmor-v3.3.0-win-x64.zip`**；
2. *可选校验*：核对同页 `SHA256SUMS.txt`：
   ```powershell
   Get-FileHash .\Tenmor-v3.3.0-win-x64.zip -Algorithm SHA256
   ```
3. 解压到本地目录，双击 **`Install.cmd`**：
   - 自动检测 Node.js 22+ 与 .NET 8 Windows Desktop Runtime（缺失时支持 `winget` 一键补齐）；
   - 默认安装至 `%LOCALAPPDATA%\Tenmor` 并创建桌面与开始菜单快捷方式；
   - 覆盖升级时**自动保留已有 `data/` 会话、配置与账本数据**。
4. 也可解压后不安装、直接双击 **`AgentCollab.exe`** 便携运行；如需卸载，运行 `Uninstall.cmd`（默认保留 `data/`）。

> 暂未安装 `.NET 8 Desktop Runtime` 时，解压目录下仍可直接运行 `npm run start:web` 在浏览器中使用完整功能。

### 方式二：从源码安装与运行（Windows / macOS / Linux）

```bash
# 1. 克隆仓库
git clone https://github.com/czj-daniel-knox/tenmor.git
cd tenmor

# 2. 安装插件依赖并打包前端（生成 studio/web/* 与 plugin/dist/chat.html）
npm run setup

# 3. 启动本机守护服务并在默认浏览器打开工作台
npm start
# 若仅启动服务不自动弹浏览器：
# npm run start:web
```

启动后终端会输出带一次性随机令牌的本机回环地址（例如 `http://127.0.0.1:47821/#token=...`）。

如需在 Windows 下从源码自行编译原生桌面端与发行包：

```powershell
# 编译根目录 AgentCollab.exe 与 app/bin/AgentCollab.Vault.dll
npm run build:desktop

# 生成干净的 Windows 发布压缩包与 SHA-256（自带隐私与纯净度扫描）
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/package-win.ps1
```

### 方式三：作为 MCP 侧栏插件接入宿主

参考 [plugin/mcp_config.json](plugin/mcp_config.json)，将 `plugin/server/index.mjs` 注册到支持 MCP 的客户端（如 Antigravity 等）：

```json
{
  "mcpServers": {
    "tenmor": {
      "command": "node",
      "args": [
        "<你的路径>/tenmor/plugin/server/index.mjs",
        "--data_dir=<你的路径>/tenmor/data",
        "--client=antigravity"
      ]
    }
  }
}
```

配置完成后，在宿主对话中调用「打开榫合 Tenmor」即可在侧栏展开工作台，与独立桌面端实时共享同一会话、活动流与草稿。

---

## 快速上手与使用指南

### 5 步开启多 Agent 协作

1. **接入成员**：点击左下角「设置 → Agent 与模型」，启用已自动识别的 Codex / Antigravity / Pi，或点击「搜索 / 添加本地 Agent」一键连接本机其他 ACP 工具与 API 模型。
2. **选定工作区**：在输入框左上方点击项目选择器——选择已有文件夹、用多文件夹/本地文件创建项目，或直接选「无项目归属」开始自由对话。
3. **选择协作方式**：在输入框底部调整主 Agent 模型与推理强度（鼠标悬浮模型展开右侧强度子菜单），选择「成员」「智能协作 / 派单前确认 / 仅主 Agent」与权限档位；复杂通用任务可直接点「剧本」套用模板。
4. **过程掌控**：任务执行期间，你可以在「活动」实时查看每个子任务进度、通过主页面内联卡片处理权限审批、随时发送补充要求，或点击用户消息下方的**「撤回重编」**立即停止并修改原需求。
5. **审阅与验收**：点击回复中的文件链接直接在右侧多标签查看器审阅（Word/Excel/Markdown/代码/音视频），在「产物」或「变更」面板添加精准批注一键返工，全部核验无误后在交付证据卡点击「确认验收」。

### 高频快捷键

| 快捷键 | 功能 |
| --- | --- |
| `Ctrl + N` | 新建会话（选择项目或无项目归属） |
| `Ctrl + K` | 打开四分区快速定位面板（待处理 / 会话 / `@成员` / 快捷操作） |
| `Ctrl + B` | 展开 / 收起左侧导航栏 |
| `Ctrl + Shift + A` | 切换右侧「活动」面板 |
| `Ctrl + ,` | 打开协作室设置 |
| `@` | 在输入框唤出成员提及菜单 |
| `Ctrl + Enter` | 发送消息 / 提交原地编辑（可在设置切换为 `Enter` 直接发送） |
| `Esc` | 依次关闭浮层菜单、弹窗、消息编辑框或右侧面板 |

### 常见问题排查

- **桌面端提示「本机服务未就绪」**：确认系统已安装 `Node.js >= 22` 且可在 `PATH` 中找到 `node`；检查 `logs/` 目录下的守护进程启动日志并确认本机 `47821` 端口未被防火墙拦截。
- **Antigravity 无法读取实时额度**：确认本机 `Antigravity CLI (agy)` 版本 `>= 1.5.22` 并已登录，可通过环境变量 `AGY_BIN` 指定 `agy.exe` 绝对路径。
- **关闭桌面窗口后任务是否中断**：默认关闭主窗口会最小化到系统托盘，后台服务与协作任务持续运行；如需彻底退出，右键托盘图标选择退出或执行 `AgentCollab.exe --quit`。

---

## 开发与测试

```bash
# 重新打包前端（桌面端静态资源 + 插件单文件 plugin/dist/chat.html）
npm run build:ui

# 运行全部 125 项单元与集成测试（本地模拟夹具，零模型额度消耗）
npm test

# 校验生产依赖高危安全审计
npm --prefix plugin audit --omit=dev --audit-level=high

# 仅校验 Web 启动参数（不实际拉起进程）
node studio/bin/start-web.mjs --dry-run
```

如需运行 4 套 Playwright 端到端 UI 验收脚本（`tests/browser.mjs`、`tests/sidebar.mjs`、`tests/reading.mjs`、`tests/hub-e2e.mjs`），请设置环境变量 `PLAYWRIGHT_ROOT` 与 `BROWSER_EXECUTABLE` 后执行对应脚本（详细维护参数见 [docs/README.md](docs/README.md)）。

---

## 安全与隐私架构

- **严格本地回环与能力令牌隔离**：守护服务默认仅绑定 `127.0.0.1`，将桌面端 `token`、插件 `pluginToken` 与 MCP `mcpToken` 按最小权限拆分隔离，所有写操作均校验来源与令牌。
- **凭据不落明文**：Windows 下 API 密钥通过 `AgentCollab.Vault` 存入系统凭据管理器，配置文件与日志绝不保存明文密钥。
- **防递归与越界防护**：所有受管理子进程全路径屏蔽协作室 MCP 并拦截递归派单；个人「备忘」与草稿严格隔离在 UI 层不暴露给模型；文件预览与快照回滚严格拦截路径穿越、符号链接逃逸与可执行文件自动运行。
- **API 风险分级外发门禁**：未获用户明确勾选与确认前，绝不向外部 API 静默发送附件、工作区文件、历史上下文或共享状态卡，所有外发均留存本地脱敏审计快照。
- **社区与安全文档**：版本历史请见 [CHANGELOG.md](CHANGELOG.md)；安全漏洞请参照 [SECURITY.md](SECURITY.md) 私下反馈；参与贡献请阅读 [CONTRIBUTING.md](CONTRIBUTING.md) 与 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)；欢迎通过 [Discussions](https://github.com/czj-daniel-knox/tenmor/discussions) 交流或在 [Issues](https://github.com/czj-daniel-knox/tenmor/issues) 反馈问题。

---

## 许可证

本项目基于 [MIT License](LICENSE) 开源。
