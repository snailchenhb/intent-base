# Chromium 浏览器：安装

intent-base 依赖**补丁版 Chromium**，不能使用 stock Chrome 或 Playwright 内置浏览器驱动 Profile。

本仓库**不包含** Chromium 内核源码或完整上游树。请从 **GitHub Releases** 下载与当前版本匹配的预编译包。

---

## 预编译包（唯一公开分发方式）

### 下载

从 [GitHub Releases](https://github.com/YOUR_ORG/intent-base/releases) 获取：

| 附件 | 说明 |
|------|------|
| `chromium-intentbase-v0.1.0-win64.zip` | 补丁版 Chromium 运行时（**必需**） |
| `intent-base-v0.1.0-win64.zip`（可选） | Profile Service + Desktop 二进制 |

### 安装位置

解压 **zip 内全部文件** 到：

```text
<repo>/runtime/bin/chromium/
  chrome.exe
  chrome.dll
  icudtl.dat
  ...（其余 DLL / pak / 资源）
```

Profile Service 默认查找 `<INTENT_BASE_DATA_DIR>/bin/chromium/chrome.exe`。

### 环境变量

```powershell
$env:INTENT_BASE_CHROMIUM_PATH = "D:\path\to\chrome.exe"
```

### 版本匹配

Release 中的浏览器包与平台代码 **tag 一一对应**（如 `v0.1.0`）。请勿混用不同版本的 Service 与 `chrome.exe`。

---

## 发布包制作（维护者，monorepo 内）

在已构建的 Chromium 输出目录打包（路径因开发机而异）：

```powershell
$OutDir = "<chromium-src>\out\intentbase"
$ZipRoot = "$env:TEMP\chromium-intentbase-pack"

Remove-Item -Recurse -Force $ZipRoot -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Path $ZipRoot | Out-Null

$patterns = @(
  "chrome.exe", "chrome.dll", "chrome_elf.dll", "chrome_proxy.exe",
  "chrome_pwa_launcher.exe", "chrome_wer.dll",
  "icudtl.dat", "v8_context_snapshot.bin", "vk_swiftshader.dll",
  "vk_swiftshader_icd.json", "vulkan-1.dll",
  "*.pak", "locales\*", "MEIPreload\*", "PrivacySandboxAttestationsPreloaded\*"
)
foreach ($p in $patterns) {
  Copy-Item -Path (Join-Path $OutDir $p) -Destination $ZipRoot -Recurse -Force -ErrorAction SilentlyContinue
}

Compress-Archive -Path "$ZipRoot\*" -DestinationPath "chromium-intentbase-v0.1.0-win64.zip"
```

上传至 GitHub Release。**内核补丁源码不进入公开仓库**，仅在 Release Notes 中注明构建版本与 tag。

---

## 许可证说明

- **intent-base 平台代码**：MIT（见仓库根目录 [LICENSE](../LICENSE)）
- **预编译 Chromium**：遵循 [Chromium 及 bundled 第三方许可](https://chromium.googlesource.com/chromium/src/+/main/LICENSE)；二进制包不含源码
