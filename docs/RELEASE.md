# Release 流程（维护者）

一键构建 Release 产物，并上传到 GitHub Releases。

---

## 一键构建

从仓库根目录：

```powershell
cd tools
.\release.ps1 -Version 1.0.0 -SyncVersions -BuildInstaller -GenerateSbom
```

或在根目录：

```powershell
pnpm release -- -Version 1.0.0 -SyncVersions -BuildInstaller -GenerateSbom
```

旧版示例：

```powershell
.\release.ps1 -Version 0.2.0
```

### 常用参数

| 参数 | 说明 |
|------|------|
| `-Version 0.2.0` | 发布版本号（默认 `0.2.0`） |
| `-ChromiumOutDir <path>` | Chromium 构建输出（默认 `E:\work\fingerprint\chromium\src\out\intentbase`） |
| `-OutputDir <path>` | 产物目录（默认 `dist/release/v<Version>/`） |
| `-SkipChromium` | 跳过 Chromium 打包（已手动 `pack-chromium.ps1` 时） |
| `-SkipDesktop` | 跳过 Tauri 安装包（仅构建 profile-service） |
| `-SkipTests` | 跳过 `cargo test` / `pnpm test` |
| `-SyncVersions` | 同步 `package.json` / `Cargo.toml` / `tauri.conf.json` 中的版本号 |
| `-BuildInstaller` | 构建统一安装包 `intent-base-setup-v<Version>-win64.exe` |
| `-GenerateSbom` | 生成 SBOM 并写入 release-manifest |
| `-SkipPreflight` | 跳过 git 预检 |
| `-PackageOnly` | 仅打包已有 `target/release/profile-service.exe` 与仓库内 chromium zip（跳过全部构建） |

### 产出物

脚本在 `dist/release/v<Version>/` 生成：

| 文件 | 说明 |
|------|------|
| `profile-service-v<Version>-win64.zip` | `cargo build --release -p profile-service` |
| `intent-base-desktop-v<Version>-win64-setup.exe` | `pnpm build:desktop`（NSIS 安装包） |
| `chromium-intentbase-v<Version>-win64.zip` | `pack-chromium.ps1` |
| `intent-base-setup-v<Version>-win64.exe` | `-BuildInstaller`（统一安装包） |
| `sbom.spdx.json` / `sbom-*.cdx.json` | `-GenerateSbom` |
| `release-manifest.json` | 产物清单 + SHA256 |

### 仅打包已有产物

```powershell
.\tools\release.ps1 -Version 0.2.0 -PackageOnly
```

### 仅平台二进制（无 Chromium / Desktop）

```powershell
.\tools\release.ps1 -Version 0.2.0 -SkipChromium -SkipDesktop -SkipTests
```

### 分步等价命令

```powershell
pnpm install
cargo test -p profile-service
cargo build --release -p profile-service
pnpm build:desktop
.\tools\pack-chromium.ps1 -OutDir "E:\work\fingerprint\chromium\src\out\intentbase" -Version "0.2.0" `
  -OutputDir "dist\release\v0.2.0"
```

Chromium 需先在 monorepo 内核树构建：

```powershell
autoninja -C out/intentbase chrome
```

详见 [CHROMIUM.md](CHROMIUM.md)。

---

## 发布前检查

- [ ] `CHANGELOG.md` 已更新当前版本
- [ ] `docs/GETTING_STARTED.md` 中 zip 文件名与 tag 一致
- [ ] **确认 `validation/`、`kernel/` 未被 `git add`**（已在 `.gitignore`）
- [ ] 无 `.env`、credentials、`runtime/profiles/` 等敏感数据
- [ ] `Cargo.lock` 已提交
- [ ] LICENSE（MIT）存在
- [ ] A5 / 内部验收证据已归档（monorepo `validation/`，不公开）

---

## 打 Tag 与 GitHub Release

```powershell
# 1. 构建产物
.\tools\release.ps1 -Version 0.2.0 -SyncVersions

# 2. 提交版本 bump（若使用了 -SyncVersions）
git add CHANGELOG.md docs/ package.json Cargo.toml apps/
git commit -m "chore: release v0.2.0"

# 3. Tag
git tag -a v0.2.0 -m "intent-base v0.2.0 — F-008c + media devices in binary"
git push origin main
git push origin v0.2.0

# 4. GitHub Release（需 gh CLI）
gh release create v0.2.0 `
  --title "v0.2.0" `
  --notes-file CHANGELOG.md `
  dist/release/v0.2.0/chromium-intentbase-v0.2.0-win64.zip `
  dist/release/v0.2.0/profile-service-v0.2.0-win64.zip `
  dist/release/v0.2.0/intent-base-desktop-v0.2.0-win64-setup.exe
```

`chromium-intentbase-v*.zip` 为**必需**附件；其余为可选但推荐。

---

## Release Notes 模板（v0.2.0）

```markdown
## intent-base v0.2.0

Alpha 收尾：Full Go 签署 + 打包二进制含 F-008c / media devices。

### 平台（源码）

- Profile Service、Desktop、Node/Python SDK、Detection Runner

### 浏览器（Release 附件）

- **chromium-intentbase-v0.2.0-win64.zip** — Chromium 149.0.7827.88
- F-008c：service / shared worker persona 与 main 一致
- Media devices：`enumerateDevices` id 按 seed 派生（单元测试 + 实机 harness）

### 快速开始

1. 克隆仓库，`pnpm install`，`cargo build -p profile-service --release`
2. 下载 Release 中的 Chromium zip，解压到 `runtime/bin/chromium/`
3. 见 [GETTING_STARTED.md](GETTING_STARTED.md)

### 已知限制

- 预编译 Chromium 仅 Windows x64
- 部分外部检测项（F-009..F-015）在 P1 backlog
```

---

## 发布后

- [ ] README / GETTING_STARTED 中 `YOUR_ORG/intent-base` 替换为真实仓库 URL
- [ ] 在社区 / 文档中链接 Releases 下载页
- [ ] monorepo 内部：更新 `validation/p0_acceptance_report.md` 版本引用
- [ ] SDK：见 [PUBLISH.md](PUBLISH.md) — `pnpm publish:sdk` dry-run，正式发版 `.\tools\publish-sdk.ps1 -Publish`

---

## 内核开发（monorepo 内部，不推送公开仓库）

Chromium 补丁岛仅在 monorepo 维护：

```text
chromium/src/intentbase/
```

构建后由 `pack-chromium.ps1` 打进 Release 附件；公开仓库只提交平台代码。
