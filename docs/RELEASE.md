# v0.1.0 发布清单（维护者）

本文档描述将 intent-base 首次开源发布到 GitHub 的操作步骤。

---

## 发布前检查

- [ ] 所有默认端口为 `17390`（SDK、examples、README 一致）
- [ ] **确认 `validation/`、`kernel/` 未被 `git add`**（已在 `.gitignore`）
- [ ] 已打包 `chromium-intentbase-v0.1.0-win64.zip`（见 [CHROMIUM.md](CHROMIUM.md)）
- [ ] 无 `.env`、credentials、`runtime/profiles/` 等敏感数据
- [ ] `Cargo.lock` 已提交
- [ ] LICENSE（MIT）存在

---

## GitHub 仓库初始化

```powershell
cd intent-base
git init
git add .
git status   # 确认无 kernel/、validation/ 被 staged
git commit -m "Initial open-source release v0.1.0"
git branch -M main
git remote add origin https://github.com/YOUR_ORG/intent-base.git
git push -u origin main
```

### 建议 .gitattributes

```
* text=auto
*.ps1 text eol=crlf
*.sh text eol=lf
```

---

## 打 Tag 与 Release

```powershell
git tag -a v0.1.0 -m "Alpha v0.1.0 — local browser identity platform"
git push origin v0.1.0
```

在 GitHub → **Releases → Draft a new release**：

| 字段 | 内容 |
|------|------|
| Tag | `v0.1.0` |
| Title | `v0.1.0 — Alpha` |
| Body | 见下方 Release Notes 模板 |

### 附件

| 文件 | 说明 |
|------|------|
| `chromium-intentbase-v0.1.0-win64.zip` | 预编译浏览器（**必需**，见 [CHROMIUM.md](CHROMIUM.md)） |
| `profile-service-v0.1.0-win64.zip`（可选） | `cargo build --release -p profile-service` |
| `intent-base-desktop-v0.1.0-win64-setup.exe`（可选） | `pnpm build:desktop` 产出 |

---

## Release Notes 模板

```markdown
## intent-base v0.1.0 — Alpha

首个开源版本：本地浏览器身份平台。

### 包含（源码）

- Profile Service（Rust）+ Tauri 桌面壳
- Node / Python SDK（Playwright、Puppeteer）
- Detection Runner + 示例脚本

### 不包含（monorepo 内部）

- `validation/`（验收脚本、bug 修复记录、artifacts）
- Chromium 内核补丁源码

### 预编译附件（必需）

- **chromium-intentbase-v0.1.0-win64.zip** — 补丁版 Chromium，解压到 `runtime/bin/chromium/`

### 快速开始

1. 克隆本仓库，`pnpm install`，`cargo build -p profile-service --release`
2. 下载并解压 Chromium zip
3. `cargo run -p profile-service` + `pnpm dev:desktop`
4. 详见 README.md

### 已知限制（Alpha）

- 仅 Windows x64 有预编译浏览器
- 部分指纹面（fonts 等）在 ROADMAP P1

### 验证

核心链路已在内部 monorepo 完成 Alpha 级实测；公开仓库提供 Detection Runner 与 examples 供自行验证。
```

---

## 发布后

- [ ] 将 README 中 `YOUR_ORG/intent-base` 替换为真实仓库 URL
- [ ] 更新 CHANGELOG.md
- [ ] 在社区 / 文档中链接 Releases 下载页

---

## 内核开发（monorepo 内部，不推送公开仓库）

Chromium 补丁岛仅在 monorepo 维护：

```text
chromium/src/intentbase/
```

构建后打包进 Release 附件；公开仓库只提交平台代码。
