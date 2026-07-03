# chromium-patches

> 本目录为占位说明。**Chromium 内核补丁源码不随 intent-base 公开仓库提交。**

补丁版浏览器通过 [GitHub Releases](https://github.com/YOUR_ORG/intent-base/releases) 以预编译 `chrome.exe` 分发。

在 monorepo 开发环境中，内核改造位于：

```text
chromium/src/intentbase/            补丁岛主体（Mojo persona、基础指纹、Canvas/Audio/WebRTC）
chromium/src/intentbase/patches/    上游 thin hook 的 rebase 记录（stage5 / stage6 / stage7）
```

构建产物（Windows）：

```text
chromium/src/out/intentbase/chrome.exe
```

安装与下载说明见 [docs/CHROMIUM.md](../docs/CHROMIUM.md)。
