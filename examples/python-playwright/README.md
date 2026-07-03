# Python Playwright migration example

Shows how an existing plain-Playwright script migrates to the intent-base Python
SDK. The SDK never launches Chromium itself: it asks the local Profile Service
to start the Profile's patched Chromium (persistent `user-data-dir`, fingerprint
persona, proxy) and connects Playwright over CDP.

## Files

```text
before_plain_playwright.py   migration baseline (plain Playwright)
after_intent_base.py         migrated script (intent-base SDK)
login_state_check.py         Cookie / localStorage cross-session check
requirements.txt             local SDK + Playwright
.env.example                 environment template
```

## Setup

```powershell
# from this folder
pip install -r requirements.txt
playwright install chromium
Copy-Item .env.example .env.local
# edit .env.local: set INTENT_BASE_PROFILE_ID to a real Profile id
```

Load the env vars (PowerShell):

```powershell
Get-Content .env.local | Where-Object { $_ -and -not $_.StartsWith('#') } | ForEach-Object {
  $k,$v = $_ -split '=',2; Set-Item "Env:$k" $v
}
```

## Run

```powershell
# baseline (plain Playwright, no Profile)
python before_plain_playwright.py

# migrated (requires Profile Service running + INTENT_BASE_PROFILE_ID)
python after_intent_base.py

# login-state persistence check (two SDK sessions)
python login_state_check.py
```

## Migration diff

```text
playwright.chromium.launch(...)   -> intent_base.launch_profile(profile_id)
browser.new_context(...)          -> use result.context
context.add_cookies(...)          -> let the Profile user-data-dir persist
storage_state=...                 -> not used; persistence is the Profile's job
```

## Output

- `after_intent_base.py` -> `artifacts/python-playwright.png`
- `login_state_check.py` -> `../../reports/login_state_python.json`

## Login-state check: reading the result

`login_state_check.py` writes `cookiePersisted`, `localStoragePersisted`, and
`loginStatePersisted`. Interpret them as follows:

- **`cookiePersisted` is the authoritative signal.** If the site's auth cookies
  (e.g. GitHub's `user_session` / `logged_in`) are present in both sessions, the
  Profile's `user-data-dir` persisted the login across sessions — that is the
  thing being validated.
- **`loginStatePersisted` / `loggedIn` is a best-effort heuristic** driven by
  `LOGIN_CHECK_URL` + `LOGIN_CHECK_SELECTOR`. It can be a false negative when the
  URL redirects for authenticated users or the selector doesn't match the site's
  current DOM. Point `LOGIN_CHECK_URL` at a page that shows the logged-in UI (not
  a `/login` page that redirects) and use a selector that actually exists there.
- **`localStoragePersisted: false` is often expected** — many sites (GitHub
  included) keep auth in cookies, not `localStorage`, so an empty
  `localStorageKeys` says nothing about login persistence.

Example for GitHub (already-authenticated UI + a selector that exists on it):

```powershell
$env:LOGIN_CHECK_URL = "https://github.com"
$env:LOGIN_CHECK_SELECTOR = "img.avatar-user"
```

Site login flows may also require a manual step the script cannot automate
(email device verification, 2FA); complete it in the opened browser, then press
Enter. `_goto()` tolerates mid-navigation redirects that real login sites do.

## Notes

- The Profile Service must be running and the Profile id must exist.
- `result.close()` disconnects the SDK but leaves the Profile running; pass
  `auto_stop=True` to `launch_profile` to also stop it. If a run aborts before
  `close()`, the Profile stays `running`; stop it before rerunning (POST
  `/api/v1/profiles/<id>/stop`) or the next launch returns
  `PROFILE_ALREADY_RUNNING`.
- Never commit `.env.local`, account credentials, tokens, or the Profile's
  `user-data-dir`.
