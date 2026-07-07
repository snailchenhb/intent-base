# Profile Service API Reference

Base URL: `http://127.0.0.1:17390/api/v1`

All JSON bodies use **camelCase**. Errors return:

```json
{ "code": "ERROR_CODE", "message": "Human-readable detail" }
```

OpenAPI machine-readable spec: [openapi.yaml](./openapi.yaml)

---

## Health

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/health` | Service liveness |

**Response 200**

```json
{ "ok": true, "service": "profile-service", "version": "1.0.0" }
```

---

## Profiles

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/profiles` | List profiles |
| `POST` | `/profiles` | Create profile |
| `GET` | `/profiles/{id}` | Profile detail |
| `PATCH` | `/profiles/{id}` | Update name/remark/tags |
| `DELETE` | `/profiles/{id}` | Delete profile (409 if running) |
| `POST` | `/profiles/from-template` | Create from template |

### Create profile

**POST** `/profiles`

```json
{
  "name": "Amazon US 01",
  "remark": "optional",
  "tags": ["amazon"],
  "seed": "optional-fixed-seed"
}
```

**201** → `ProfileDetail`

### Create from template

**POST** `/profiles/from-template`

```json
{
  "templateId": "win-en-gb-desktop",
  "name": "My UK Profile",
  "remark": null,
  "tags": ["demo"]
}
```

**201** → `{ "profile": ProfileDetail }`

---

## Import / Export

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/profiles/export?ids=a,b` | Export bundle (all if `ids` omitted) |
| `POST` | `/profiles/import/preview` | Dry-run import |
| `POST` | `/profiles/import` | Import bundle |

Import body:

```json
{
  "bundle": ProfileBundleV1,
  "strategy": "skip" | "rename" | "replace"
}
```

Schema: [profile-bundle.schema.v1.json](../schemas/profile-bundle.schema.v1.json)

---

## Templates

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/templates` | List built-in + user templates |
| `GET` | `/templates/{id}` | Template detail |
| `POST` | `/templates` | Save profile as template |

Save body:

```json
{
  "profileId": "profile_abc",
  "id": "my-template",
  "name": "Optional display name",
  "description": "Optional"
}
```

Built-in templates (v1.0.0):

| ID | Description |
|----|-------------|
| `win-en-gb-desktop` | UK English, Europe/London |
| `win-en-us-mobile` | US English, compact laptop screen |

Schema: [profile-template.schema.v1.json](../schemas/profile-template.schema.v1.json)

---

## Browser

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/profiles/{id}/launch` | Start Chromium |
| `POST` | `/profiles/{id}/stop` | Stop browser |
| `GET` | `/profiles/{id}/status` | Runtime status |

Launch **200** includes `cdpEndpoint`, `devtoolsPort`, `pid`.

---

## Persona

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/profiles/{id}/persona` | Full persona JSON |
| `POST` | `/profiles/{id}/persona/regenerate` | Regenerate from seed |

---

## Proxy

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/profiles/{id}/proxy` | Get config (no password) |
| `PUT` | `/profiles/{id}/proxy` | Upsert config |
| `DELETE` | `/profiles/{id}/proxy` | Remove config |
| `POST` | `/profiles/{id}/proxy/check` | Connectivity check |

---

## Reports

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/reports?profileId=&limit=&offset=` | Index detection runs |
| `GET` | `/reports/compare?profileId=&runA=&runB=` | Diff two summaries |

---

## Common error codes

| Code | HTTP | Meaning |
|------|------|---------|
| `PROFILE_NOT_FOUND` | 404 | Unknown profile id |
| `PROFILE_RUNNING` | 409 | Action blocked while running |
| `PROFILE_NAME_REQUIRED` | 400 | Empty name |
| `BUNDLE_EMPTY` | 400 | Import bundle has no profiles |
| `BUNDLE_SCHEMA_UNSUPPORTED` | 400 | Unsupported bundle version |
| `TEMPLATE_NOT_FOUND` | 400 | Unknown template id |
| `TEMPLATE_ID_RESERVED` | 400 | Conflicts with built-in id |

Full list: [services/profile-service/docs/errors.md](../services/profile-service/docs/errors.md)
