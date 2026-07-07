# SDK 发布（npm / PyPI）

维护者指南：将 `@intent-base/sdk` 与 `intent-base-sdk` 从 monorepo 独立发布。

**前置**：Profile Service 已在本地或目标环境运行；SDK 仅通过 HTTP + CDP 连接，不捆绑 Chromium。

---

## 版本规则

| 组件 | 包名 | 版本源 |
|------|------|--------|
| Node | `@intent-base/sdk` | `sdks/node/package.json` |
| Python | `intent-base-sdk` | `sdks/python/pyproject.toml` + `intent_base.__version__` |

与平台 release 对齐时使用：

```powershell
.\tools\release.ps1 -Version 0.4.0 -SyncVersions
```

`-SyncVersions` 会同步根 `package.json`、desktop、Cargo **以及** 两个 SDK 包。

---

## 一键 dry-run（推荐先跑）

```powershell
cd E:\work\fingerprint\chromium\fingerprint\intent-base
pnpm publish:sdk
# 或
.\tools\publish-sdk.ps1 -DryRun
```

产出：

- `sdks/node/intent-base-sdk-0.4.0.tgz`（npm pack）
- `sdks/python/dist/intent_base_sdk-0.4.0-*.whl` / `.tar.gz`

---

## Node（npm）

### 发布前检查

```powershell
pnpm --filter @intent-base/sdk build
pnpm --filter @intent-base/sdk test
cd sdks/node
npm pack --dry-run
npm publish --access public --dry-run
```

### 正式发布

需 [npm login](https://docs.npmjs.com/cli/v10/commands/npm-login) 且对 `@intent-base` scope 有 publish 权限：

```powershell
.\tools\publish-sdk.ps1 -Publish
# 仅 npm：
.\tools\publish-sdk.ps1 -Publish -SkipPython
```

或手动：

```powershell
cd sdks/node
npm publish --access public
```

### 用户安装

```bash
npm install @intent-base/sdk@0.4.0
npm install playwright   # optional peer
```

```ts
import { launchProfile } from "@intent-base/sdk";
```

---

## Python（PyPI）

### 发布前检查

```powershell
pip install build twine
cd sdks/python
python -m build
twine check dist/*
```

### 正式发布

需 [PyPI API token](https://pypi.org/help/#apitoken)（`TWINE_USERNAME=__token__`，`TWINE_PASSWORD=pypi-...`）：

```powershell
.\tools\publish-sdk.ps1 -Publish -SkipNode
```

或手动：

```powershell
cd sdks/python
twine upload dist/*
```

### 用户安装

```bash
pip install intent-base-sdk==0.4.0
pip install "intent-base-sdk[playwright]==0.4.0"
playwright install chromium
```

```python
from intent_base import launch_profile
```

---

## 与 GitHub Release 的关系

| 里程碑 | Git tag | SDK | 平台 zip |
|--------|---------|-----|----------|
| v0.4.0-rc1 | `v0.4.0-rc1` | npm + PyPI 0.4.0-rc1 | 可选 |
| v0.4.0 GA | `v0.4.0` | npm + PyPI 0.4.0 | Chromium + profile-service |

SDK 发布**不依赖** Chromium 重编；可与 PR1（检测面）合并发 rc1，Fonts（PR3）后发 GA。

---

## CI

- **PR / main**：`.github/workflows/ci.yml` 的 `sdk-pack` job 执行 build + pack dry-run。
- **Tag**：`.github/workflows/publish-sdk.yml` 在 push `v*` tag 时可手动触发真实发布（需 repository secrets）。

### Secrets（真实发布时配置）

| Secret | 用途 |
|--------|------|
| `NPM_TOKEN` | npm publish |
| `PYPI_API_TOKEN` | twine upload |

---

## 常见问题

### `npm publish` 403

- 确认 `@intent-base` org 权限，或改用已占用的包名（发布前 `npm view @intent-base/sdk`）。

### PyPI 包名冲突

- 本仓库使用 **`intent-base-sdk`**（非 `intent-base`），避免与 PyPI 上其它项目冲突。

### monorepo 内 `workspace:*`

- 发布的 tarball **不含** workspace 依赖；`@intent-base/sdk` 零 runtime npm 依赖，仅 optional peer（playwright/puppeteer）。
