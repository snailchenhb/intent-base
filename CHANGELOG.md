# Changelog

All notable changes to intent-base are documented in this file.

Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [1.2.0] - 2026-07-13

### Added — v1.2.0-rc2 内核指纹硬化 + 探针矩阵

**PR1 WebGL 阶段 2（F-014）**

- GPU profile 表 + extension 白名单 + shader precision / float params
- `readPixels` 稀疏 dither（persona 稳定 render hash）
- `webgl-deep-probe.html` + `verify_webgl.mjs`（含 CreepJS firewall gate）
- `webgl_creepjs_firewall.mjs` strict HTML 门禁

**PR2 Canvas 自然度（F-009）**

- `natural-v1` dither preset（密度/边缘阈值调优）
- CreepJS `getPixelMods` / low-entropy 路径 skip 规则
- `verify_canvas_tampering.mjs` CreepJS mods + low-entropy gate

**PR3 硬件深检（F-015）**

- `performance.memory.jsHeapSizeLimit` persona tier 映射
- `hardware-deep-probe.html` + `verify_hardware_deep.mjs`

**PR4 Screen/cssMedia（F-016）**

- taskbar avail 区域 + `matchMedia(device-*)` persona 一致
- `screen-media-probe.html` + `verify_screen_media.mjs`

**PR5 Fonts 首版（F-017）**

- Win10/Win11 字体表 + FontCache / FontFace / LFA 同源 allowlist
- `fonts-probe.html` + `verify_fonts.mjs`

**PR6 F-013 产品化**

- GeoIP → timezone 建议、启动前 geo 警告
- `verify_geo_timezone.mjs` + `PILOT.md` + weekly 外部归档 harness

**PR7 探针套件扩展**

- `fingerprintjs-local` / `creepjs-stable` / `botty-basic` suites
- `run_rc2_*` 脚本族 + CreepJS strict HTML sign-off（`run_rc2_creepjs_html.ps1`）
- CI verify 脚本：`run-verify-{webgl,canvas,fonts,geo-timezone,...}.ps1`

**F-010 Audio**

- render-time commit + `copyToChannel` trap 一致性
- `verify_audio_f010.mjs`

**F-012 语言链 + Speech**

- `f012_locale_verify.mjs`：Intl DisplayNames + Speech default voice gate
- locale-probe 扩展 ICU 全链 + speech voices

### Verified

- rc2 L1 sweep + cross-seed regression exit 0
- CreepJS strict HTML **11/11 PASS**（Canvas / Audio / WebGL / Intl / Timezone）
- no-geo BrowserScan **100%**（`--skip-geo-gates`）

### Changed

- Profile Service / Desktop / SDK 版本同步至 **1.2.0**
- persona schema：`fontProfileId`、`canvasDitherPreset`、`webglParamsProfile` 等 v1.2 字段

### Note

- **GA 阻塞**：geo 匹配代理 + BrowserScan L4 签署（authenticity ≥90%）待运营试点完成

## [1.1.0] - 2026-07-10

### Added — 检测风险迭代（F-009..F-014）

**F-011 Client Hints / 版本链（PR2）**

- persona `ua` + `uaMetadata` 全链同源（Chrome 149）
- `verify_client_hints.mjs` gate：JS `userAgentData` / HTTP `Sec-CH-UA-*`

**F-012 语言链（PR4）**

- Accept-Language / Intl / `--lang` persona 化
- `locale-probe.html` 三项一致验收

**F-009 Canvas 反篡改（PR3）**

- draw-time dither 提交至 backing store（方案 B）
- `canvas-tampering-probe.html` + `verify_canvas_tampering.mjs`

**F-014 WebGL 深检（PR7 MVP）**

- `webgl-deep-probe.html` + `verify_webgl.mjs`（UNMASKED + main/worker 一致）

**F-015 硬件深检**

- `performance.memory` persona 缩放（stage9）
- `hardware-deep-probe.html` main/worker hc/mem gate

### Verified

- `verify-regression` 6 gate 通过
- CreepJS：Canvas 2d + Audio 块通过
- BrowserScan authenticity **100%**（2026-07-10 外部复采）

### Changed

- Profile Service / Desktop / SDK 版本同步至 **1.1.0**
- persona generator 与 Chromium 149 build 版本链对齐

## [1.0.0] - 2026-07-08

### Added — Beta 产品化（PR1–PR6）

**PR1 安装体验**

- 统一 Windows 安装包：`tools/installer/`（NSIS + `first-run.ps1`）
- `tools/release.ps1 -BuildInstaller` → `intent-base-setup-v1.0.0-win64.exe`
- Desktop 首次启动向导：`OnboardingPage.tsx`
- 最终用户文档：`docs/INSTALL.md`

**PR2 Profile 导入 / 导出**

- Bundle schema v1：`schemas/profile-bundle.schema.v1.json`
- API：`GET /profiles/export`、`POST /profiles/import`、`POST /profiles/import/preview`
- Desktop：导出对话框、导入向导
- 集成测试：`tests/import_export_api.rs`

**PR3 报告 Dashboard**

- API：`GET /reports`、`GET /reports/compare`
- Desktop：Dashboard 趋势图、跨 run 对比面板

**PR4 Profile 模板**

- 内置模板：`win-en-gb-desktop`、`win-en-us-mobile`
- API：`GET/POST /templates`、`POST /profiles/from-template`
- Desktop：从模板创建、另存为模板

**PR5 文档**

- `README.en.md`、`docs/API.md`、`docs/ARCHITECTURE.md`
- `docs/GETTING_STARTED.en.md`、`docs/openapi.yaml`

**PR6 安全 / SBOM**

- CI `audit` job：`pnpm audit`、`cargo audit`
- `tools/sbom.ps1` → `sbom-node.cdx.json`、`sbom-rust.cdx.json`、`sbom.spdx.json`
- `tools/release.ps1 -GenerateSbom`

### Changed

- Profile Service 版本同步至 **1.0.0**
- Desktop / SDK 版本对齐 **1.0.0**

## [0.4.0] - 2026-07-07

### Added

- **Fonts 内核**：FontCache 级 persona 覆盖（Chromium intentbase 构建）
- **检测面扩展**：fonts / hardware-deep / client-hints / locale 探针；`p1-local` / `p1-external` suite
- **SDK 发布**：`@intent-base/sdk@0.4.0`（npm）；PyPI 脚本就绪
- **intent-base-types**：bundle / reports 共享类型

### Verified

- Gate A/B/C 指纹验收通过；CreepJS fonts passed
- SDK 14 + detection-runner 37 项测试

## [0.2.0] - 2026-07-05

### Added

- **Release 自动化**：`tools/release.ps1` + `pnpm release` 一键构建 profile-service / desktop / Chromium zip，产出 `dist/release/v<version>/release-manifest.json`（见 [docs/RELEASE.md](docs/RELEASE.md)）
- **Chromium 启动器 stub**（`tools/chromium-launcher`）：便携 zip 首次运行自动修复 App Container ACL
- **A5 验收脚本**：`validation/scripts/verify_f008_media.js`（monorepo 内部）

### Changed — 浏览器（Releases 预编译）

- v0.2.0 二进制含 **F-008c**（service / shared worker persona 与 main 一致）
- **Media devices**：`enumerateDevices` 的 `deviceId` / `groupId` 按 persona seed 派生
- 基于 Chromium **149.0.7827.88**（Windows x64）

### Verified — 内部 monorepo（2026-07-05）

- Full Go 签署（P0 验收）
- F-008c 实机复验：`validation/artifacts/f008-media/2026-07-04T17-32-11-417Z/`
- F-001 BrowserScan 补采归档

### Known limitations

- 预编译 Chromium 仅 Windows x64
- 外部检测 F-009..F-015 在 P1 backlog
- Media devices cross-seed 实机验证依赖主机返回非空 device id

## [0.1.0] - 2026-07-04

### Added — 首个开源 Alpha 版本

**平台**

- Profile Service：Profile CRUD、SQLite 持久化、文件锁、Windows DPAPI、Chromium 启停、CDP 端口读取、代理配置与连通性检测
- Persona 生成：seed 派生 v1 persona（UA、语言、时区、屏幕、硬件、Canvas/Audio 噪声、WebRTC 策略）
- Tauri + React 桌面壳：Profile 管理、代理、日志、报告页
- Node SDK（Playwright / Puppeteer）与 Python SDK（Playwright）
- Detection Runner：本地检测页、外部站点采集、plain vs intent-base 对照

**浏览器（Releases 预编译，源码不公开）**

- 补丁版 Chromium：persona Mojo 通道、基础指纹、Canvas/Audio/WebRTC 等能力已内置在 `chrome.exe` 中
- v0.1.0 构建基于 Chromium 149（Windows x64）

**文档**

- README、快速上手、Chromium 安装、发布清单、ROADMAP

### Verified — 内部 monorepo 实测（2026-07-03）

- 存储持久化、本地检测、plain vs intent-base 对照、登录态 cookie 保留等（详见 monorepo `validation/`，不随公开仓库发布）

### Known limitations

- Alpha 公开版不含 `validation/` 目录
- 预编译 Chromium 仅 Windows x64
- BrowserScan 截图/HTML 采集偶发不稳定
- Fonts 指纹未覆盖；WebGL 部分字段仍为渲染侧 seed 派生
- 无 CI 自动重编 Chromium + 回归 harness

[1.0.0]: https://github.com/YOUR_ORG/intent-base/releases/tag/v1.0.0
[0.4.0]: https://github.com/YOUR_ORG/intent-base/releases/tag/v0.4.0
[0.2.0]: https://github.com/YOUR_ORG/intent-base/releases/tag/v0.2.0
[0.1.0]: https://github.com/YOUR_ORG/intent-base/releases/tag/v0.1.0
