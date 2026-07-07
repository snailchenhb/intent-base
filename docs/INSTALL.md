# intent-base 安装说明 / Installation Guide

## 中文

### 系统要求

- Windows 10 21H2 或 Windows 11（64 位）
- 约 2 GB 磁盘空间（含 Chromium）
- 无需安装 Rust、Node.js 或 Visual Studio

### 一键安装（推荐）

1. 从 [GitHub Releases](https://github.com/intent-base/intent-base/releases) 下载  
   `intent-base-setup-v1.0.0-win64.exe`
2. 双击安装程序，按向导完成安装（默认目录：`C:\Program Files\intent-base`）
3. 安装程序会：
   - 解压 Chromium 内核
   - 注册并启动 Profile Service（本地 API `127.0.0.1:17390`）
   - 创建桌面快捷方式
4. 首次启动 Desktop 时会显示**首次设置向导**（可跳过）

### 卸载

通过「设置 → 应用 → intent-base」卸载，或运行安装目录下的 `uninstall.exe`。

### 手动安装（开发者）

若只需组件包，参见 [GETTING_STARTED.md](GETTING_STARTED.md)：

- `profile-service-v*-win64.zip`
- `intent-base-desktop-v*-win64-setup.exe`
- `chromium-intentbase-v*-win64.zip`

### 构建安装包

```powershell
cd intent-base
.\tools\release.ps1 -Version 1.0.0 -BuildInstaller
```

需要已安装 [NSIS 3.x](https://nsis.sourceforge.io/)。

---

## English

### Requirements

- Windows 10 21H2 or Windows 11 (x64)
- ~2 GB disk space (includes Chromium)
- No Rust, Node.js, or VS Build Tools required

### One-click install (recommended)

1. Download `intent-base-setup-v1.0.0-win64.exe` from GitHub Releases
2. Run the installer (default: `C:\Program Files\intent-base`)
3. The installer extracts Chromium, starts Profile Service on `127.0.0.1:17390`, and creates shortcuts
4. On first launch, the Desktop app shows an optional onboarding wizard

### Uninstall

Use Windows Settings → Apps, or run `uninstall.exe` from the install folder.

### Build the unified installer

```powershell
.\tools\release.ps1 -Version 1.0.0 -BuildInstaller
```

Requires NSIS 3.x.
