# Chromium 浏览器：安装

intent-base 依赖**补丁版 Chromium**，不能使用 stock Chrome 或 Playwright 内置浏览器驱动 Profile。

本仓库**不包含** Chromium 内核源码或完整上游树。请从 **GitHub Releases** 下载与当前版本匹配的预编译包。

---

## 预编译包（唯一公开分发方式）

### 下载

从 [GitHub Releases](https://github.com/YOUR_ORG/intent-base/releases) 获取：

| 附件 | 说明 |
|------|------|
| `chromium-intentbase-v0.2.0-win64.zip` | 补丁版 Chromium 运行时（**必需**） |
| `profile-service-v0.2.0-win64.zip`（可选） | 预编译 Profile Service |
| `intent-base-desktop-v0.2.0-win64-setup.exe`（可选） | Tauri 桌面安装包 |

### 安装位置

解压 **zip 内全部文件** 到：

```text
<repo>/runtime/bin/chromium/
  chrome.exe          # 启动器 stub（首次运行自动修复 ACL）
  chrome-bin.exe      # 真实 Chromium 二进制
  chrome.dll
  icudtl.dat
  ...（其余 DLL / pak / 资源）
```

解压后直接运行 `chrome.exe` 即可，**无需**先执行任何 bat 脚本。

Profile Service 默认查找 `<INTENT_BASE_DATA_DIR>/bin/chromium/chrome.exe`（指向启动器 stub，行为与手动双击一致）。

### 便携包如何自动修复权限？

Release zip 中的 `chrome.exe` 不是上游编译产物，而是 `tools/chromium-launcher` 构建的**启动器 stub**：

1. 真实浏览器二进制打包为 `chrome-bin.exe`
2. 首次在本机运行 `chrome.exe` 时，stub 静默调用 `icacls`，写入 App Container 沙箱所需的 NTFS ACL（与官方 `setup.exe` 等效）
3. 写入 `.intent-runtime-acl` 标记（含计算机名）；同一台机器后续启动跳过修复
4. 若整个目录复制到其他电脑，标记不匹配，会在新机器上自动重新修复

维护者仍可使用 `tools/chromium-runtime/repair_intent_permissions.bat` 手动修复（调试用途）。

### 环境变量

```powershell
$env:INTENT_BASE_CHROMIUM_PATH = "D:\path\to\chrome.exe"
```

### 版本匹配

Release 中的浏览器包与平台代码 **tag 一一对应**（如 `v0.1.0`）。请勿混用不同版本的 Service 与 `chrome.exe`。

---

## 发布包制作（维护者，monorepo 内）

```powershell
cd fingerprint/intent-base/tools
.\pack-chromium.ps1 -OutDir "E:\work\fingerprint\chromium\src\out\intentbase" -Version "0.2.0"
# 或一键 Release（含 profile-service + desktop + chromium）：
.\release.ps1 -Version 0.2.0
```

脚本会：

1. 复制 `out/intentbase` 运行时文件到 staging 目录
2. 将上游 `chrome.exe` 重命名为 `chrome-bin.exe`
3. 构建 `tools/chromium-launcher` 并将产物作为 `chrome.exe` 启动器 stub
4. 输出 `chromium-intentbase-v<version>-win64.zip`

上传至 GitHub Release。**内核补丁源码不进入公开仓库**，仅在 Release Notes 中注明构建版本与 tag。

---

## 维护者：从源码构建 Chromium（monorepo）

> 完整上游树在 `chromium/src/`；intent-base 补丁岛在 `chromium/src/intentbase/`。  
> L2 回归 CI **不在 PR 内**跑 `autoninja`（耗时数小时）；内核 merge 后由 nightly 重编再跑 harness。

### 前置

| 工具 | 说明 |
|------|------|
| depot_tools | 加入 `PATH` |
| 磁盘 | ≥ 100 GB 可用（`out/intentbase`） |
| 时间 | 首次全量编译 1–4 小时（视机器） |

### 构建 checklist

```powershell
# 1. 进入 chromium 源码树（路径因 checkout 而异）
cd E:\work\fingerprint\chromium\src

# 2. 生成 / 同步构建文件（已有 out/intentbase 时可跳过）
gn gen out/intentbase --args="is_debug=false is_component_build=false"

# 3. 编译 chrome 目标
autoninja -C out/intentbase chrome

# 4. 验证
out\intentbase\chrome.exe --version   # 或通过 launcher stub 启动

# 5. 打包进 Release
cd ..\fingerprint\intent-base\tools
.\pack-chromium.ps1 -OutDir "E:\work\fingerprint\chromium\src\out\intentbase" -Version "0.2.0"

# 6. 一键 Release（profile-service + desktop + zip）
.\release.ps1 -Version 0.2.0
```

### 常见失败

| 现象 | 处理 |
|------|------|
| `gn: command not found` | 安装 depot_tools 并刷新 PATH |
| `ninja: error` 缺文件 | `gclient sync` / 重跑 `gn gen` |
| 链接 OOM | 关闭并行：`autoninja -C out/intentbase -j 4 chrome` |
| 运行闪退 / ACL | 使用 `pack-chromium.ps1` 产出的 launcher stub `chrome.exe` |

### 构建 → 回归链路

```text
autoninja (out/intentbase)
    → pack-chromium.ps1
    → runtime/bin/chromium/ 或 Release zip
    → tools/ci/run-fingerprint-regression.ps1
```

详见 [CI.md](CI.md)、[RELEASE.md](RELEASE.md)。

---

## 许可证说明

- **intent-base 平台代码**：MIT（见仓库根目录 [LICENSE](../LICENSE)）
- **预编译 Chromium**：遵循 [Chromium 及 bundled 第三方许可](https://chromium.googlesource.com/chromium/src/+/main/LICENSE)；二进制包不含源码
