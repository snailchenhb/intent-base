# 快速上手指南

本文档提供从零跑通 intent-base v0.2.0 的完整步骤，含排错要点。

---

## 架构一览

```text
┌─────────────────┐     HTTP      ┌──────────────────┐
│  Desktop / SDK  │ ────────────► │ Profile Service  │
│  (Playwright)   │               │  (Rust, :17390)  │
└────────┬────────┘               └────────┬─────────┘
         │ CDP                             │ spawn
         ▼                                 ▼
┌─────────────────────────────────────────────────────┐
│  Patched Chromium (Releases 预编译 chrome.exe)      │
│  persona → navigator / canvas / WebRTC …          │
└─────────────────────────────────────────────────────┘
```

数据流：**Profile Service** 根据 seed 生成 `persona.json`，启动 Chromium 时注入 `--intent-base-persona-path`；浏览器进程经 Mojo 将 persona 下发至 Blink，SDK 仅通过 CDP 连接已启动的 Profile。

---

## 第一步：安装工具链

### Windows

1. **Rust**：https://rustup.rs/ → 安装 stable，确认 `cargo --version`。
2. **Node.js 18+**：https://nodejs.org/
3. **pnpm 9**：
   ```powershell
   corepack enable
   corepack prepare pnpm@9.0.0 --activate
   ```
4. **Tauri 依赖**（仅桌面壳）：[Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) + WebView2（Win11 通常已带）。
5. **Python 3.10+**（可选）：跑 `examples/python-playwright` 时需要。

### 验证

```powershell
rustc --version
node --version
pnpm --version
```

---

## 第二步：获取代码与安装依赖

```powershell
git clone https://github.com/YOUR_ORG/intent-base.git
cd intent-base

pnpm install
cargo build -p profile-service --release
```

首次 `cargo build` 会下载 Rust 依赖，可能需要几分钟。

---

## 第三步：安装补丁版 Chromium

intent-base **不能**使用系统 Chrome 或 Playwright 自带 Chromium 作为 Profile 浏览器。

### 方式 A：GitHub Releases（推荐）

1. 打开 [Releases](https://github.com/YOUR_ORG/intent-base/releases)，下载 `chromium-intentbase-v0.2.0-win64.zip`。
2. 创建目录并解压**全部文件**：
   ```powershell
   New-Item -ItemType Directory -Force -Path runtime\bin\chromium
   Expand-Archive -Path .\Downloads\chromium-intentbase-v0.2.0-win64.zip `
     -DestinationPath runtime\bin\chromium -Force
   ```
3. 确认存在 `runtime\bin\chromium\chrome.exe`。

### 方式 B：环境变量

若浏览器在其他路径：

```powershell
$env:INTENT_BASE_CHROMIUM_PATH = "E:\tools\intentbase\chrome.exe"
```

或在 `.env` 中设置 `INTENT_BASE_CHROMIUM_PATH`。

### 验证

```powershell
& runtime\bin\chromium\chrome.exe --version
# 应能启动；intent-base 会通过额外参数注入 persona
```

---

## 第四步：配置环境

```powershell
Copy-Item .env.example .env
```

常用项（默认值通常够用）：

```ini
INTENT_BASE_HOST=127.0.0.1
INTENT_BASE_PORT=17390
INTENT_BASE_DATA_DIR=./runtime
INTENT_BASE_CHROMIUM_PATH=./runtime/bin/chromium/chrome.exe
RUST_LOG=info
```

---

## 第五步：启动 Profile Service

**终端 1**（保持运行）：

```powershell
# 推荐：自动选用 runtime/ + 本地 intentbase 或 release chromium
.\tools\start-profile-local.ps1

# 或手动：
$env:INTENT_BASE_DATA_DIR = ".\runtime"
$env:INTENT_BASE_CHROMIUM_PATH = "..\..\src\out\intentbase\chrome.exe"  # 自编译路径
cargo run -p profile-service
```

期望日志含 `listening on 127.0.0.1:17390`。

健康检查：

```powershell
Invoke-RestMethod http://127.0.0.1:17390/api/v1/health
```

若 `pnpm detect` 报 `SERVICE_UNAVAILABLE`，先确认 service 在运行；若报 `CDP_ENDPOINT_INVALID`，执行：

```powershell
.\tools\preflight-profile.ps1 -ProfileId <profile_id>
```

---

## 第六步：创建 Profile

### 方式 A：桌面 UI（推荐）

**终端 2**：

```powershell
pnpm dev:desktop
```

1. 打开应用 → **Profiles** → **New Profile**
2. 填写名称；seed 可留空（自动生成）
3. 保存后在列表中点击 **Start**
4. 复制 Profile ID（形如 `profile_a1b2c3...`）

### 方式 B：HTTP API

```powershell
$body = @{ name = "demo"; seed = "my-seed-001" } | ConvertTo-Json
Invoke-RestMethod -Method POST -Uri http://127.0.0.1:17390/api/v1/profiles `
  -ContentType "application/json" -Body $body
```

记下返回的 `id`，并启动浏览器：

```powershell
Invoke-RestMethod -Method POST `
  -Uri "http://127.0.0.1:17390/api/v1/profiles/<profile_id>/browser/start"
```

---

## 第七步：SDK 自动化

设置 Profile ID：

```powershell
$env:INTENT_BASE_PROFILE_ID = "profile_xxxxxxxx"
$env:INTENT_BASE_SERVICE_URL = "http://127.0.0.1:17390"
```

### Node + Playwright

```powershell
pnpm --filter @intent-base/sdk build
pnpm --filter @intent-base/example-node-puppeteer run after
```

### Node + Puppeteer

```powershell
pnpm --filter @intent-base/example-node-puppeteer run after:puppeteer
```

### Python + Playwright

```powershell
cd examples\python-playwright
pip install -r requirements.txt
playwright install chromium
python after_intent_base.py
```

脚本会经 SDK 启动 Profile、打开页面并打印 title。

---

## 第八步：验证指纹差异（v0.4）

**终端 2**（需 Profile Service 已运行）：

```powershell
$ProfileId = "profile_xxxxxxxx"

# v0.4 本地四探针
pnpm detect run --profile $ProfileId --suite p1-local --timeout-ms 60000

# v0.4 外部站 + CreepJS Fonts
pnpm detect run --profile $ProfileId --suite basic --preset p1-external --timeout-ms 120000
```

报告写入 `tools/detection-runner/reports/<profile_id>/<timestamp>/`；v0.4 验收归档见 `validation/artifacts/external-sites/v0.4-pr3/`。

对照 plain Playwright 与 intent-base：运行 `examples/` 下的 `before_*` 与 `after_*` 脚本，或对同一 Profile 使用 `--suite all`。

---

## 常见问题

### `SERVICE_UNAVAILABLE` / 连接失败

- 确认 Profile Service 在 `17390` 端口运行。
- 检查 `INTENT_BASE_SERVICE_URL` 是否为 `http://127.0.0.1:17390`（不是旧的 `17380`）。

### `CHROMIUM_NOT_FOUND`

- 确认 `runtime/bin/chromium/chrome.exe` 存在，或 `INTENT_BASE_CHROMIUM_PATH` 指向正确文件。

### `CDP_ENDPOINT_TIMEOUT`

- Chromium 启动过慢：增大 `INTENT_BASE_BROWSER_LAUNCH_TIMEOUT_MS`。
- 确认使用的是**补丁版** chrome，且 persona.json 有效（非 `{"status":"placeholder"}`）。
- 查看 `runtime/logs/` 与 Profile 目录下浏览器日志。

### `PROFILE_ALREADY_RUNNING`

- 同一 Profile 只能有一个浏览器实例；在 UI 中 Stop，或 SDK 使用 `autoStop: true` / `auto_stop=True`。
- 上次异常退出可能残留锁：重启 Profile Service 或删除 stale lock（谨慎操作）。

### Playwright plain 基线失败

对照脚本需要 Playwright 自带 Chromium：

```powershell
pnpm exec playwright install chromium
```

### 桌面壳无法启动

- 安装 [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/)。
- 确认 `apps/desktop/src-tauri/icons/` 存在图标文件。

### 代理相关 `PROXY_CHECK_FAILED`

- Profile 绑定了代理但连通性检测失败；可在 UI 中暂时禁用代理后重试。

---

## 下一步

- 查看 [ROADMAP.md](../ROADMAP.md) 了解后续版本计划
- 参与贡献：[CONTRIBUTING.md](../CONTRIBUTING.md)
