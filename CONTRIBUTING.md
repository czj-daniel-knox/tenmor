# 参与贡献 · Contributing to 榫合 | Tenmor

感谢你关注 **榫合 | Tenmor**！欢迎以 Issue、Discussion 或 Pull Request 的形式参与改进。

## 开发环境准备

- **Node.js >= 22**（`node -v` 校验）
- *可选*：**.NET 8 SDK**（仅在 Windows 上修改或编译桌面宿主 `app/` 时需要）
- *可选*：Playwright 与 Edge/Chromium（仅在运行 `tests/browser.mjs`、`tests/sidebar.mjs`、`tests/reading.mjs`、`tests/hub-e2e.mjs` 端到端 UI 测试时需要）

```bash
git clone https://github.com/czj-daniel-knox/tenmor.git
cd tenmor
npm run setup
npm test
```

## 分支与提交规范

1. 从 `main` 切出清晰命名的特性/修复分支（如 `feat/xxx`、`fix/xxx`）。
2. 提交信息推荐使用 Conventional Commits 格式（如 `feat(viewer): ...`、`fix(scheduler): ...`、`docs: ...`）。
3. 改动尽量聚焦最小范围，不顺带修改无关代码与依赖版本。

## 本地验证要求

提交 PR 前请至少在本地运行并确认通过：

```bash
# 重新打包前端静态资源与插件单文件
npm run build:ui

# 运行全量单元测试（使用本地模拟夹具，零模型额度消耗）
npm test

# 若修改了 Windows 宿主代码（app/）
npm run build:desktop
```

## 安全与隐私底线

- 严禁在源码、日志、截图或测试夹具中提交真实 API Key、Token、本机用户路径（如 `C:\Users\<name>`）或私有会话数据（`data/`）。
- 涉及文件读取、本地软件打开器、外部 API 外发或 MCP 边界的改动，必须同步补充边界与安全回归测试。
- 若发现安全漏洞，请遵循 [SECURITY.md](SECURITY.md) 私下反馈，不要直接公开披露利用细节。
