# intent-base 试点 / 外部验收指南（PR6 + L3/L4）

> F-013：BrowserScan「Different time zones」(-10%) 无法靠 JS hook 消除，必须 **persona 时区 ↔ 代理出口 geo** 对齐。

## 1. 前置条件

- `out/intentbase/chrome.exe` 或 `runtime/bin/chromium/chrome.exe` 已构建
- Profile Service 运行（默认 `http://127.0.0.1:17390`）
- Profile 已配置代理，且 **`POST .../proxy/check` 成功**（含 `geo.timezone`，来自 `INTENT_BASE_GEO_LOOKUP_ENDPOINT`）
- 外部站点验收使用 **与 persona 时区匹配的出口 IP**

## 2. Persona ↔ Proxy 对齐

| persona.timezoneId | 推荐代理出口 |
|--------------------|--------------|
| `Europe/London` | 英国 / 西欧 |
| `Europe/Berlin` | 德国 / 中欧 |
| `America/Los_Angeles` | 美国西海岸 |
| `America/New_York` | 美国东海岸 |

创建流程：

1. 创建 Profile + 配置代理
2. 运行代理检测
3. `GET /api/v1/profiles/:id/persona/preview` — 查看 `suggestedTimezoneId` 与 `warnings`
4. 若不一致：`POST .../persona/regenerate`（使用最新 proxy geo hints）

## 3. 启动前校验

- Launch API 返回 `warnings`（含 timezone mismatch）
- 可选：`blockOnGeoMismatch: true` → HTTP 409 `GEO_TIMEZONE_MISMATCH`
- Desktop：启动后展示 warning toast

## 4. 本地 Gate（L1）

```powershell
cd chromium/fingerprint/intent-base/validation/scripts

# 核心 5 gate（preview + JS timezone）
node verify_geo_timezone.mjs --profile <id>

# 可选：附带 BrowserScan HTML 解析
node verify_geo_timezone.mjs --profile <id> --artifact path/to/browserscan.html
```

## 5. 外部验收（L3 / L4）

### 5.1 一键签收（推荐）

```powershell
# 必须：geo 匹配代理；authenticity 门槛默认 ≥90%
validation/scripts/run_rc2_external.ps1 -ProfileId <id>
```

产出：`validation/artifacts/rc2-external/<timestamp>/`

- `external-sites/html/*.html` + `screenshots/*.png`
- `signoff-report.json` — 自动化 gate 结果
- `l4_signoff_checklist.md` — PILOT 签署清单（可附 Release PR）

### 5.2 分步命令

```powershell
# L3 采集
pnpm --filter @intent-base/validation run collect-external -- \
  --profile <id> --preset p1-external --timeout-ms 120000 \
  --output validation/artifacts/rc2-external/<ts>/external-sites

# L4 BrowserScan 解析
node verify_browserscan_signoff.mjs --dir validation/artifacts/rc2-external/<ts>/external-sites

# L3 CreepJS 解析
node verify_creepjs_external.mjs --dir validation/artifacts/rc2-external/<ts>/external-sites

# 合并签收
node verify_external_signoff.mjs --dir validation/artifacts/rc2-external/<ts>/external-sites \
  --profile <id> --min-authenticity 90
```

### 5.3 weekly 趋势归档

```powershell
pnpm --filter @intent-base/validation run collect-external-weekly -- --profile <id>
```

写入 `validation/artifacts/external-weekly/weekly-index.json`（GA 要求 4 周无 P0）。

### 5.4 BrowserScan 签署项（L4）

自动化 gate（`verify_browserscan_signoff.mjs`）：

- [ ] **authenticity ≥ 90%**
- [ ] **五项 warning 清零**（F-009 Canvas / F-011 version / F-012 language / F-013 timezone / F-014 WebGL）
- [ ] **Time Zone Based on IP** ≈ **Time Zone (JS)**

CreepJS L3 gate（`verify_creepjs_external.mjs`）：

- [ ] WebGL / Canvas 2d / Audio / Fonts / Worker / Screen 块无 `lies` / `bold-fail`
- [ ] Intl 无 `bold-fail`（F-012）
- [ ] Timezone 无 `bold-fail`（F-013；no-geo 批次可用 `--skip-geo-gates` 跳过）
- [ ] Stealth：`hasBadWebGL === false`

**严格 HTML 签收（GA，非 console fallback）**：

```powershell
# 仅采集 CreepJS + 严格 HTML gate
validation/scripts/run_rc2_creepjs_html.ps1 -ProfileId <id>

# 解析已有归档（不采集）
validation/scripts/run_rc2_creepjs_html.ps1 -ProfileId <id> -SkipCollect `
  -ArtifactDir validation/artifacts/rc2-no-geo/<ts>/external-sites

# 分步
pnpm --filter @intent-base/validation run collect-external -- \
  --profile <id> --preset creepjs-external --timeout-ms 180000 \
  --output validation/artifacts/rc2-creepjs-html/<ts>/external-sites

node validation/scripts/verify_creepjs_external.mjs \
  --dir validation/artifacts/rc2-creepjs-html/<ts>/external-sites \
  --strict-html --skip-geo-gates --output validation/artifacts/rc2-creepjs-html/<ts>
```

产出：`creepjs-external-report.json`、`creepjs-html-checklist.md`

## 6. 负向对照（预期 FAIL）

无 geo 匹配代理时 `verify_geo_timezone` 应 **exit 1** — 这是预期行为，不是回归。

可对已有 artifact 仅跑解析（不采集）：

```powershell
validation/scripts/run_rc2_external.ps1 -ProfileId <id> \
  -ArtifactDir validation/artifacts/external-sites/f001-rerun-2026-07-05T00-42-25 \
  -SkipCollect -AllowNoGeo
```

预期：**sign-off FAIL**（~60% authenticity，五项 warning 仍在）。

## 7. 相关文档

- [F013-PR6-AUDIT.md](./F013-PR6-AUDIT.md)
- [detail/browserscan-solutions.md](../detail/browserscan-solutions.md) §F-013
- [Intent-base-v1.2.0-PR6-实施方案.md](../Intent-base-v1.2.0-PR6-实施方案.md)
