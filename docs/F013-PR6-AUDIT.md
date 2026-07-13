# F-013 PR6.0 Audit — Geo / Timezone (BrowserScan)

> Date: 2026-07-12  
> Scope: PR6.0 root-cause audit — IP geo vs persona timezone  
> Profile: `profile_4cd650c103ec46dd90debdb0866fb867`  
> Persona: `timezoneId: Europe/London`

## Executive summary

BrowserScan **-10% Different time zones** 是 **IP GeoIP 与 JS persona 时区** 交叉比对 tell，**无法**通过 renderer hook 消除。Stage 4 已有 `check_proxy_geo_consistency`（warn only）；PR6 产品化为 preview API、launch warnings、可选 block。

---

## Hypothesis ruling

| ID | Hypothesis | Verdict | PR6 response |
|----|------------|---------|--------------|
| **H1** | IP TZ ≠ persona TZ → BrowserScan -10% | **Confirmed** | geo 匹配代理 + PILOT.md |
| **H2** | 创建时无 proxy geo → seed 随机 TZ | **Confirmed** | persona/preview + regenerate |
| **H3** | Launch warnings 不可见 | **Confirmed** → **PR6.2 fixed** | `LaunchProfileResponse.warnings` |
| **H4** | 外部归档未文档化 geo 要求 | **Confirmed** → **PR6.3** | PILOT.md + verify_geo_timezone |
| **H5** | CI 未覆盖 geo gate | **Open** | PR6.5 |

---

## Baseline (no geo-matched proxy)

| 检测面 | 值 |
|--------|-----|
| persona.timezoneId | `Europe/London` |
| proxy geo (typical dev) | `America/Los_Angeles` 或无代理 |
| BrowserScan | IP TZ ≠ JS TZ → **-10%** |

证据：`validation/artifacts/external-sites/f001-rerun-2026-07-05/`

---

## PR6 交付（进行中）

| Item | Status |
|------|--------|
| `GET .../persona/preview` | ✅ |
| `LaunchProfileResponse.warnings` | ✅ |
| `blockOnGeoMismatch` → 409 | ✅ |
| `verify_geo_timezone.mjs` | ✅ |
| `docs/PILOT.md` | ✅ |
| `lookup_geo` (ip-api / env) | ✅ PR6.4 |
| geo-matched BrowserScan 签署 | ⏳ 需 UK/EU 代理 |
| weekly CI + archive | ✅ PR6.4/6.5 |

---

## 验证命令

```powershell
curl http://127.0.0.1:17390/api/v1/profiles/<id>/persona/preview
node validation/scripts/verify_geo_timezone.mjs --profile <id>
```

参考：[Intent-base-v1.2.0-PR6-实施方案.md](../Intent-base-v1.2.0-PR6-实施方案.md)
