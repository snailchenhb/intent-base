# Roadmap

> intent-base 产品路线 · 更新日期 2026-07-04  
> 详细执行记录见内部规划文档；本文件面向开源社区。

---

## 产品定位

intent-base 当前聚焦 **本地浏览器身份平台**（浏览器身份 + 会话隔离 + 开发者接入），而非完整云端 Agent Runtime。

```text
P0 / Alpha（当前）  本地身份平台 + SDK + 检测验收
P1                  指纹面扩展、代理矩阵、回归 CI、worker 完善
P2                  云端实例池、Agent Loop、多租户、托管 API
```

---

## v0.1.0 — Alpha ✅（当前）

**目标**：核心链路可签署、可复现、可试点。

| 模块 | 状态 |
|------|------|
| Profile Service + SQLite | ✅ |
| Persona seed 派生 + snapshot | ✅ |
| Chromium 预编译 exe | ✅ Releases |
| SDK（Node / Python） | ✅ |
| Detection Runner | ✅ |
| Desktop UI | ✅ |
| GitHub 开源 + Releases | ✅ 本次发布 |

**Alpha 准入条件**（摘要）：

- Cookie / localStorage 跨会话持久化
- SDK 稳定连接 CDP
- 本地检测页可复现
- plain vs intent-base 可对照
- 无 WebRTC 本地 IP 泄漏、canvas hash 与 stock 不同

---

## v0.2.0 — Alpha 收尾（P0 闭环）

**预计**：2–3 周

| 任务 | 说明 |
|------|------|
| 外部检测站归档 | BrowserScan / CreepJS / bot.sannysoft 截图 + HTML 稳定采集 |
| F-008c 实机复验 | service / shared worker persona 一致性 |
| 端口 / 文档统一 | ✅ 17380 遗留已清除（2026-07-05） |
| Release 自动化 | ✅ `tools/release.ps1` + [RELEASE.md](docs/RELEASE.md) |
| **Full Go** 签署 | 内部 monorepo `validation/` 闭环（不公开） |

---

## v0.3.0 — P1 稳定性与检测风险

**预计**：4–6 周

| 优先级 | 任务 |
|--------|------|
| P0 | 指纹回归 harness 接入 CI（代码变更 → 自动跑 verify-regression） |
| P0 | Chromium 构建文档 + 可选 Docker / 脚本化 |
| P1 | Worker / WebGL 探针纳入 detection-runner 默认 suite |
| P1 | 代理矩阵 live 测试（TLS / exit IP / DNS 分类） |
| P1 | media devices persona 实机验收 |
| P1 | WebGL vendor/renderer 纳入 persona schema（与 seed 同源） |

**明确不做（仍属 P2）**：

- 云端浏览器池
- Agent 任务状态机 / REST 托管执行
- Trace 录屏 / 成本统计

---

## v0.4.0 — P1 指纹扩展

> 详见 [intent-base v0.4.0.md](../intent-base%20v0.4.0.md)（Windows only；Linux 推迟 v0.4.1+）

| 任务 | 说明 | 状态 |
|------|------|------|
| Fonts | FontCache 级归一化（Win；不宜只做 queryLocalFonts） | ✅ 验证 2026-07-07 |
| 检测面扩展 | fonts / hardware-deep / client-hints / locale 探针 + `p1-external` | ✅ |
| SDK | 发布 `@intent-base/sdk` + `intent-base-sdk` 至 npm / PyPI | ✅ 脚本 + dry-run；registry 凭证后 `-Publish` |
| ~~跨平台~~ | Linux Chromium — **不在 v0.4.0** | — |

---

## v1.0.0 — Beta（产品化）✅

> 详见 [intent-base v1.0.0.md](../intent-base%20v1.0.0.md)

| 能力 | 说明 | PR | 状态 |
|------|------|:---:|:---:|
| 安装体验 | 一键 installer（Service + Desktop + Chromium） | PR1 | ✅ |
| 批量 Profile | 导入 / 导出 bundle | PR2 | ✅ |
| 报告 Dashboard | 历史对比、趋势 | PR3 | ✅ |
| Profile 模板 | 内置 + 另存为模板 | PR4 | ✅ |
| 文档 | 英文 README、API 参考、OpenAPI | PR5 | ✅ |
| 安全 | audit CI + SBOM | PR6 | ✅ |

---

## P2 — Agent 浏览器运行时（探索）

参考「Agent 浏览器运行时」方向，**不在 v1.0 之前作为阻塞项**：

- 云端浏览器实例创建 / 销毁 / 复用
- Session 隔离与多租户
- Playwright / CDP 托管 API
- Agent Loop、断点续跑、幂等重试
- Live view、Trace、录屏

---

## 如何参与

- 查看 [open issues](https://github.com/YOUR_ORG/intent-base/issues)
- 提交 PR 前阅读 [CONTRIBUTING.md](CONTRIBUTING.md)

---

## 里程碑时间线（示意）

```mermaid
gantt
    title intent-base 路线图
    dateFormat YYYY-MM-DD
    section Alpha
    v0.1.0 开源发布     :done, 2026-07-04, 1d
    v0.2.0 P0 闭环      :active, 2026-07-05, 21d
    section P1
    v0.3.0 稳定性       :2026-07-26, 35d
    v0.4.0 指纹扩展     :2026-08-30, 28d
    section Beta
    v1.0.0 产品化       :2026-10-01, 60d
```

（日期为规划估算，随社区反馈调整。）
