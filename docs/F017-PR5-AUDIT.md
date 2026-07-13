# F-017 PR5.0 Audit — Fonts / FontCache / lpv

> Date: 2026-07-12  
> Scope: PR5.0 root-cause audit (H1–H5), baseline artifacts, Win10/Win11 strategy  
> Profile: `profile_4cd650c103ec46dd90debdb0866fb867`  
> Persona: `verify-seed-b-2026` · `fontsSeed` present · `platformVersion: 10.0.0`  
> Host: Windows x64 · intent-base Chromium `out/intentbase/chrome.exe`

## Executive summary

Stage 8 FontCache allowlist **已生效**（measureText 宽度 per-seed 稳定，6 族重定向至 Segoe UI 宽度 672.46875），但 **FontFace / fonts.check 仍暴露宿主机全量 version markers**，CreepJS 简化推断为 **Windows 11**，与 persona UA-CH **`platformVersion: 10.0.0`** 冲突 → **H1 lpv lie 确认**。

**PR5.1 + PR5.2 + PR5.3 为阻塞项**；PR5.4 LFA 权限探针待 PR5.5 脚本；H5 seed 稳定性 **通过**。

---

## Root-cause ruling

| ID | Hypothesis | Verdict | Evidence | PR5 response |
|----|------------|---------|----------|--------------|
| **H1** | lpv lie — 字体推断 OS ≠ UA-CH `platformVersion` | **Confirmed** | UA-CH `10.0.0`；CreepJS 推断 `11`（win10+win11+win81 markers 均 active） | PR5.1/5.2: Win10/11 分表 + platformVersion 联动 |
| **H2** | `FontFace.load` / `fonts.check` 泄漏宿主机 version 字体 | **Confirmed** | 8/8 version markers `check: true`；5/8 `loadStatus: fulfilled` | PR5.3: marker 必须在 allowlist；非 pool → `IsPlatformFamilyMatchAvailable` false |
| **H3** | measureText Segoe UI 重定向 tell | **Confirmed** | 6/15 探针族宽度 = Segoe UI (672.46875) | PR5.1 扩 pool；PR5.5 `denyFamiliesUnavailable` gate |
| **H4** | LFA vs measureText 跨向量不一致 | **Inconclusive** | `queryLocalFonts` 因无 user activation 未跑通 | PR5.4: verify 脚本 grant `local-fonts` + gate 8 |
| **H5** | 同 seed 冷启动宽度漂移 | **Not confirmed** | run1/run2 measureWidths 完全一致 | PR5.5 纳入 `allowlistStablePerSeed` 回归 |

---

## Baseline measurements (run1)

### UA-CH

```json
{
  "platform": "Windows",
  "platformVersion": "10.0.0",
  "architecture": "x86"
}
```

与 `persona.json` → `uaMetadata.platformVersion` 一致 ✅（persona 侧无 lie；**字体侧有 lie**）。

### measureText 宽度（Stage 8 allowlist 生效）

| 现象 | 数值 |
|------|------|
| 唯一宽度数 | 9 |
| 重定向至 Segoe UI 宽度 | 6 族（Arial, TNR, Tahoma, Verdana, Lucida Console, Cambria） |
| Segoe UI 基准宽度 | 672.46875 |

说明 `GetFontData` 重定向 **部分工作**；allowlist 外字体 canvas 宽度已折叠。

### CreepJS version markers

| Font | `fonts.check` | `FontFace.load` |
|------|---------------|-----------------|
| Segoe Fluent Icons (Win11) | **true** | rejected |
| Segoe MDL2 Assets (Win10) | true | **fulfilled** |
| Bahnschrift (Win10) | true | **fulfilled** |
| Ink Free (Win10) | true | **fulfilled** |
| HoloLens MDL2 Assets | true | **fulfilled** |
| Leelawadee UI (8.1) | true | **fulfilled** |
| Javanese Text (8.1) | true | **fulfilled** |
| Segoe UI Emoji (8.1) | true | **fulfilled** |

**CreepJS 简化推断**：`activeKeys: win10,win11,win81` → `inferredWindows: 11`  
**lpvMismatch**: `true`（persona major `10` ≠ inferred `11`）

> 注：Fluent Icons `load` rejected 但 `check` true 已足够让 CreepJS `WindowsFonts['11']` 命中；Win10 markers 同时 loadable → hash 指向 11。

### FingerprintJS 探针子集（10 字体）

| Font | check | load |
|------|-------|------|
| Calibri | true | fulfilled |
| Marlett | true | fulfilled |
| Segoe UI Light | true | fulfilled |
| Century Gothic / Franklin Gothic / Gill Sans / Helvetica Neue / Leelawadee / Lucida Bright / Small Fonts | true | rejected |

FJ offsetWidth 探针会混合 **allowlist 内真实宽度** 与 **check-true 但 load-rejected** 字体 → PR5.1 需扩 pool 至 FJ-53 覆盖或 consistent deny。

### queryLocalFonts

```json
{
  "supported": true,
  "error": "SecurityError: User activation is required."
}
```

本审计未 grant permission；Stage 8 LFA 过滤 **未在本轮验证**。

---

## Win10 / Win11 persona 策略（PR5.1 裁定）

| 策略 | 规则 |
|------|------|
| **P0 默认** | ~70% persona → `fontProfileId: win-10` + `platformVersion: 10.0.0` |
| **P0 Win11** | ~30% persona → `fontProfileId: win-11` + `platformVersion: 15.0.0`（或 14.x） |
| **versionMarkers** | Win10 pool 必含 MDL2/Bahnschrift；Win11 pool 必含 **Segoe Fluent Icons** |
| **allowlist** | `requiredInAllowlist` 强制 marker 进入 seed 12 族子集 |
| **deny 语义** | 非 pool 字体：`IsPlatformFamilyMatchAvailable` → false；`GetFontData` → Segoe UI |

**当前 profile 问题**：persona 声明 Win10，宿主机为 Win11 字体环境，Stage 8 仅过滤 measureText 未过滤 FontFace → **必 lie**。修复路径是 **persona 字体表与 platformVersion 绑定**，而非仅扩 hardcoded pool。

---

## Artifacts

```
validation/artifacts/f017-pr5-audit/2026-07-11T20-32-51-539Z/
├── audit-report.json
├── persona-fonts-run1.json
└── persona-fonts-run2.json
```

审计脚本：

```powershell
cd E:\work\fingerprint\chromium\fingerprint\intent-base\validation\scripts
& "C:\Program Files\nodejs\node.exe" .\run_fonts_pr5_audit.mjs --profile profile_4cd650c103ec46dd90debdb0866fb867
```

Requires profile-service + rebuilt intent-base Chromium (Stage 8+).

---

## PR5 phase gate（本阶段出口）

| Item | Status |
|------|--------|
| fonts 探针 baseline（2× cold launch） | ✅ |
| H1–H5 裁定 | ✅ |
| Win10/Win11 策略文档化 | ✅ |
| CreepJS 外部 HTML 归档 | ⏳ `collect_fonts_external.mjs` |
| FingerprintJS demo 归档 | ⏳ `collect_fonts_external.mjs` |

**阶段 0 出口**：**H1 + H2 必做** 已确认 → 可进入 **PR5.1 字体表 + codegen**。

---

## PR5.1 落地（2026-07-12）

| 交付 | 路径 |
|------|------|
| Win10 字体表 | `intentbase/renderer/fingerprint/data/fonts_win10.json` |
| Win11 字体表 | `intentbase/renderer/fingerprint/data/fonts_win11.json` |
| Codegen | `intentbase/tools/codegen_font_profiles.py` |
| Generated | `fonts_profiles_generated.{h,cc}` |
| Override | `intentbase_fonts_override.cc` — `platformVersion` major ≥13 → `win-11`，否则 `win-10` |

**待 PR5.4/5.5**：`verify_fonts.mjs` 硬 gate；LFA CDP grant。

---

## PR5.2 落地（2026-07-12）

| 交付 | 说明 |
|------|------|
| `persona/fonts.rs` | `pick_font_profile` ~70/30；`validate_font_profile_chain` |
| `generator.rs` | `fontProfileId` + `platformVersion` 15.0.0 / 10.0.0 |
| `validator.rs` / `migrate.rs` | 一致性校验；legacy 从 platformVersion 推断 fontProfileId |
| C++ mojo | `font_profile_id` → renderer `EffectiveFontProfile` 优先 |

**PR5.3 复测**：H1/H2 NOT CONFIRMED（Win-10 persona + rebuilt Chromium）。

**PR5.5 复测**（2026-07-12）：`verify_fonts.mjs` **10/10 PASS** — Fluent Icons denied, MDL2 true, LFA 12 families, `lpvMismatch: false`, cross-vector consistent.

---

## PR5.6 closure

| Item | Status |
|------|--------|
| `verify_fonts.mjs` 10 gate | ✅ Win10 profile |
| `fontsAssert.ts` + tests | ✅ |
| `collect_fonts_external.mjs` | ✅ CreepJS + FingerprintJS archive harness |
| `F017-FONTS.md` | ✅ |
| p1_backlog / browserscan-solutions | ✅ |
| Win11 profile verify | ⏳ seed `f017-win11-2` — blocked by ICU crash on fresh user_data (env) |
| CreepJS external | ✅ `fonts passed` — `validation/artifacts/f017-external/2026-07-12-win10/` |

---

## Implementation mapping (historical)

1. **PR5.1** — `fonts_win10.json` / `fonts_win11.json` + `codegen_font_profiles.py` + override 表驱动  
2. **PR5.2** — `generator.rs` platformVersion 分档 + `fontProfileId` validator  
3. **PR5.3** — versionMarkers ∈ allowlist；FontFace 路径与 FontCache 同源审计  
4. **PR5.4** — LFA permission grant + cross-vector gate  
5. **PR5.5** — `verify_fonts.mjs`（含 `noLpvLie`）

参考：[Intent-base-v1.2.0-PR5-实施方案.md](../Intent-base-v1.2.0-PR5-实施方案.md) · [intent-base PR3 Fonts 架构.md](../intent-base%20PR3%20Fonts%20架构.md)
