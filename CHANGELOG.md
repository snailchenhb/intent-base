# Changelog

All notable changes to intent-base are documented in this file.

Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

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

[0.2.0]: https://github.com/YOUR_ORG/intent-base/releases/tag/v0.2.0
[0.1.0]: https://github.com/YOUR_ORG/intent-base/releases/tag/v0.1.0
