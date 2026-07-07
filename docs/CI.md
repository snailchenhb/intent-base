# CI 与指纹回归

intent-base 采用 **双层 CI**（详见 monorepo [intent-base v0.3.0.md](../intent-base%20v0.3.0.md)）：

| 层级 | Workflow | 运行器 | 阻塞 merge |
|------|----------|--------|------------|
| **L1** | `.github/workflows/ci.yml` | GitHub-hosted | ✅ 公开 PR |
| **L2** | `.github/workflows/fingerprint-regression.yml` | self-hosted Windows | ✅ monorepo / nightly |

---

## L1：公开 CI（GitHub Actions）

任意 PR 变更 `services/`、`sdks/`、`tools/detection-runner/` 等路径时自动运行：

```bash
cargo test -p profile-service
pnpm test
pnpm --filter @intent-base/detection-runner build
```

### 本地复现

```powershell
pnpm install
pnpm ci
```

等价于 L1 两个 job 的命令组合。

---

## L2：指纹回归（self-hosted）

需要 **monorepo 完整 checkout**（含 `validation/`）、**profile-service**、**patched Chromium**（`runtime/bin/chromium/` 或 Release zip）。

### 前置

1. 注册 [self-hosted runner](https://docs.github.com/en/actions/hosting-your-own-runners)（Windows x64，标签 `intentbase`）。
2. 解压 `chromium-intentbase-v0.2.0-win64.zip` → `runtime/bin/chromium/`。
3. 安装 Rust、Node 20、pnpm 9（与 L1 相同）。

### 本地等价（与 CI 相同）

```powershell
cd intent-base
.\tools\ci\ensure-chromium.ps1
cargo build --release -p profile-service
.\tools\ci\start-profile-service.ps1
.\tools\ci\run-fingerprint-regression.ps1
.\tools\ci\run-f008-media.ps1          # F-008c gate（可选第二步）
.\tools\ci\stop-profile-service.ps1
```

环境变量模板：`validation/ci/regression.env.example`。

### 触发方式

| 事件 | 说明 |
|------|------|
| `workflow_dispatch` | 手动 |
| `schedule` | 每日 UTC 02:00（nightly） |
| `pull_request` | path filter（detection-runner / 探针页 / validation scripts） |

`validation/` 目录不存在时 job **跳过**（公开镜像 clone）。

### 产物

失败或成功均上传：

- `validation/artifacts/regression/**`
- `validation/artifacts/f008-media/**`（若跑 step 2）
- `runtime-ci/logs/profile-service.log`

---

## Monorepo 内核 overlay

若 git 根在 `chromium/fingerprint/`，另见：

`fingerprint/.github/workflows/intentbase-kernel-regression.yml`

监听 `chromium/src/intentbase/**` 变更，触发与 L2 相同的回归步骤。

---

## 故障排查

| 现象 | 处理 |
|------|------|
| `CHROMIUM_EXITED_EARLY` | `stop-profile-service.ps1`；清 `runtime-ci/**/lockfile` |
| `CDP_ENDPOINT_INVALID` | 杀残留 `chrome.exe`；删 `DevToolsActivePort` |
| `validation/` not found | 仅 L2 需要；公开 fork 可忽略 |
| Rust `dlltool` 失败 | 统一 MSVC 或 GNU toolchain（与 release 脚本一致） |

---

## 相关文档

- [RELEASE.md](RELEASE.md) — 打包 Chromium
- [CHROMIUM.md](CHROMIUM.md) — 维护者构建
- [CONTRIBUTING.md](../CONTRIBUTING.md) — PR 要求
