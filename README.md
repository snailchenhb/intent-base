# intent-base

**本地浏览器身份平台 · v1.0.0**

> English: [README.en.md](README.en.md)

intent-base 是一套面向 AI Agent 与 Web 自动化的**本地浏览器身份运行时**：用可复现的 **Persona（指纹人格）**、隔离的 **Profile（会话身份）** 和补丁版 **Chromium 内核**，让 Playwright / Puppeteer 脚本在真实网页上更稳定、更不易被检测。

> 本仓库开源 **平台代码**（Profile Service、Desktop、SDK、检测工具）；补丁版 Chromium **不提交源码**，通过 [GitHub Releases](https://github.com/YOUR_ORG/intent-base/releases) 提供预编译 `chrome.exe`（见 [docs/CHROMIUM.md](docs/CHROMIUM.md)）。

---

## 核心能力

| 能力 | 说明 |
|------|------|
| **Persona 单一来源** | 由 seed 派生 UA、语言、时区、屏幕、CPU/内存、Canvas/Audio 噪声、WebRTC 策略等，经 Mojo 下发至 Blink，避免 UI / SDK / 补丁各自随机 |
| **Profile 隔离** | 独立 user-data、Cookie / LocalStorage 持久化、SQLite 元数据、文件锁、Windows DPAPI 加密 |
| **补丁版 Chromium** | 内核级指纹与反检测能力；以 Releases 预编译包分发，不随本仓库提交源码 |
| **Profile Service** | Rust 本地守护进程：Profile CRUD、Chromium 启停、CDP 端口、代理检测与启动门控 |
| **SDK** | Node（Playwright / Puppeteer）与 Python（Playwright）通过 HTTP API 连接 Profile，**不自行启动浏览器** |
| **Detection Runner** | 本地检测页 + 外部站点采集 + plain vs intent-base 对照报告 |
| **桌面壳** | Tauri + React：创建 Profile、配置代理、查看日志与检测报告 |

### 与 plain Playwright 的对照（2026-07-03 实测）

| 字段 | Plain Playwright | intent-base（persona） |
|------|------------------|------------------------|
| `navigator.webdriver` | `true` | `false` |
| User-Agent | `HeadlessChrome/149` | `Chrome/126.0.0.0` |
| languages | `zh-CN` | `en-GB, en` |
| timezone | `Asia/Shanghai` | `Europe/London` |
| screen | `1280×720` | `1440×900` |
| hardwareConcurrency | `16` | `4` |
| deviceMemory | `32` | `4` |
| canvasHash | （本机 stock） | 随 seed 变化 |

### 项目优势

1. **内核级伪装，而非 JS 注入** — 指纹在 Blink / 网络层生效，不依赖 `page.addInitScript`，与 CDP 调试路径解耦。
2. **可检测、可对照** — `tools/detection-runner` 与 `examples/` 提供本地指纹探针与 plain vs intent-base 迁移示例。
3. **开发者友好** — 标准 Playwright / Puppeteer 接入；Profile Service REST API；错误码跨 Python / Node 一致。
4. **内核与平台解耦** — 浏览器以 Releases 二进制提供，平台侧专注 Profile / Persona / SDK，下载即用。
5. **本地优先** — 数据不出本机，适合 Agent 开发、登录态调试、反检测 POC；云端实例池等为后续路线（见 [ROADMAP.md](ROADMAP.md)）。

---

## 仓库结构

```text
intent-base/
  apps/desktop/              Tauri + React 桌面应用
  services/profile-service/  Rust Profile Service（axum + SQLite）
  crates/intent-base-types/  共享 API / DTO 类型
  sdks/node/                 Node SDK（Playwright + Puppeteer）
  sdks/python/               Python SDK（Playwright）
  tools/detection-runner/    检测 CLI
  tools/detection-pages/     本地检测 HTML 探针
  examples/                  plain vs intent-base 迁移示例
  chromium-patches/          说明：内核源码不在本仓库
  schemas/                   persona.schema.v1.json
  docs/                      详细文档
  runtime/                   本地运行数据（gitignore，运行时生成）
```

Chromium 内核源码与完整上游树**均不在本仓库**；请从 Releases 获取预编译 `chrome.exe`。

---

## 快速开始（Windows）

### 1. 环境要求

| 依赖 | 版本 |
|------|------|
| Windows | 10 / 11 x64 |
| Rust | stable（`rustup`） |
| Node.js | 18+ |
| pnpm | 9.x（`corepack enable` 或 `npm i -g pnpm`） |
| Python（可选） | 3.10+，跑 Python 示例时需要 |
| Tauri 系统依赖 | [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/)（桌面壳） |

### 2. 克隆与依赖

```powershell
git clone https://github.com/YOUR_ORG/intent-base.git
cd intent-base

# Node 工作区
pnpm install

# Rust 工作区（Profile Service + Desktop sidecar）
cargo build -p profile-service --release
```

### 3. 安装 Chromium 浏览器（预编译）

从 [GitHub Releases](https://github.com/YOUR_ORG/intent-base/releases) 下载 **`chromium-intentbase-v0.2.0-win64.zip`**，解压到：

```text
runtime/bin/chromium/
  chrome.exe
  chrome.dll
  ...（zip 内全部文件）
```

或通过环境变量指向任意路径：

```powershell
$env:INTENT_BASE_CHROMIUM_PATH = "D:\tools\intentbase\chrome.exe"
```

详见 [docs/CHROMIUM.md](docs/CHROMIUM.md)。

### 4. 配置

```powershell
Copy-Item .env.example .env
# 默认即可：127.0.0.1:17390，数据目录 ./runtime
```

### 5. 启动 Profile Service

```powershell
# 开发模式
cargo run -p profile-service

# 或 release 二进制
.\target\release\profile-service.exe
```

服务默认监听 `http://127.0.0.1:17390`。健康检查：

```powershell
curl http://127.0.0.1:17390/api/v1/health
```

### 6. 启动桌面壳（推荐）

**新开终端**，先确保 Profile Service 已在运行：

```powershell
pnpm dev:desktop
```

在 UI 中：**新建 Profile** → 填写名称 / seed / 代理（可选）→ **启动** → 复制 Profile ID。

### 7. 用 SDK 驱动浏览器

**Node / Playwright：**

```powershell
pnpm --filter @intent-base/sdk build
$env:INTENT_BASE_PROFILE_ID = "profile_xxxxxxxx"
pnpm --filter @intent-base/example-node-puppeteer run after
```

**Python / Playwright：**

```powershell
cd examples/python-playwright
pip install -r requirements.txt
playwright install chromium   # plain 基线对照需要
$env:INTENT_BASE_PROFILE_ID = "profile_xxxxxxxx"
python after_intent_base.py
```

### 8. 本地指纹检测（可选）

```powershell
pnpm --filter @intent-base/detection-runner build
pnpm --filter @intent-base/detection-runner run detect -- `
  --profile $env:INTENT_BASE_PROFILE_ID --suite basic
```

报告写入 `reports/<profile_id>/<timestamp>/`。也可运行 `examples/` 中的 `before_*` 与 `after_*` 脚本做 plain vs intent-base 对照。

---

## 常用命令

```powershell
# Profile Service
cargo run -p profile-service
cargo test -p profile-service

# 桌面壳
pnpm dev:desktop          # Tauri 开发
pnpm build:desktop        # 打包安装程序

# 仅 Web UI（浏览器调试，无 Tauri）
pnpm dev:web

# SDK
pnpm --filter @intent-base/sdk build
pnpm --filter @intent-base/sdk test

# Detection Runner
pnpm --filter @intent-base/detection-runner build
```

---

## 配置参考

| 变量 | 默认 | 说明 |
|------|------|------|
| `INTENT_BASE_HOST` | `127.0.0.1` | 服务绑定地址 |
| `INTENT_BASE_PORT` | `17390` | 服务端口 |
| `INTENT_BASE_DATA_DIR` | `./runtime` | 本地数据根目录 |
| `INTENT_BASE_CHROMIUM_PATH` | `<data_dir>/bin/chromium/chrome.exe` | 补丁版 Chromium |
| `INTENT_BASE_SERVICE_URL` | `http://127.0.0.1:17390` | SDK / 脚本连接地址 |
| `RUST_LOG` | — | 如 `info` / `debug` |

本地目录（首次启动自动创建）：

```text
runtime/
  db/intent-base.sqlite
  profiles/<profile_id>/persona.json
  profiles/<profile_id>/user_data/
  logs/profile-service.log
  bin/chromium/          ← 放置预编译浏览器
```

---

## 开源范围说明

| 组件 | 开源 | 分发方式 |
|------|------|----------|
| Profile Service、Desktop、SDK、工具链 | ✅ 本仓库 | 源码 |
| 补丁版 Chromium 内核 | ❌ | GitHub Releases 预编译 `chrome.exe` |
| Chromium 完整上游树 | ❌ | 不公开 |
| 内部验收目录 `validation/` | ❌ | monorepo 本地保留（含 bug 修复记录、验收脚本），不提交 |
| `runtime/`、`reports/`（除 samples） | — | 本地生成，不提交 |

---

## 文档索引

| 文档 | 内容 |
|------|------|
| [docs/GETTING_STARTED.md](docs/GETTING_STARTED.md) | 分步详解、排错、完整工作流 |
| [docs/CHROMIUM.md](docs/CHROMIUM.md) | 预编译浏览器下载与安装 |
| [docs/RELEASE.md](RELEASE.md) | 维护者：一键 Release 构建与 GitHub 发布 |
| [docs/CI.md](docs/CI.md) | L1/L2 CI 与指纹回归 |
| [ROADMAP.md](ROADMAP.md) | 版本规划与里程碑 |
| [CHANGELOG.md](CHANGELOG.md) | 版本变更记录 |
| [examples/README.md](examples/README.md) | 示例与登录态验证 |

---

## 版本状态

**v0.1.0 — Alpha**

- 核心链路（Profile Service + 补丁 Chromium + SDK + Detection Runner）已端到端跑通。
- 部分指纹面扩展（fonts 等）与产品化能力在 [ROADMAP.md](ROADMAP.md) P1 规划中。

---

## 许可证

MIT — 见 [LICENSE](LICENSE)。

Chromium 及第三方依赖遵循各自许可证；预编译浏览器包随 Releases 分发，**不包含**内核补丁源码。

---

## 贡献

欢迎 Issue 与 PR。请先阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。
