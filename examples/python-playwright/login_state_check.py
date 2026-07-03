"""Verify Cookie / localStorage login state survives across SDK sessions.

Flow (matches the阶段10 plan):
    1. launch_profile(profile_id)
    2. open LOGIN_CHECK_URL
    3. if not logged in, prompt the user to log in manually
    4. wait for Enter
    5. record a cookies / localStorage summary
    6. close the SDK connection
    7. launch_profile(profile_id) again
    8. open the same URL
    9. verify the session is still logged in
    10. write reports/login_state_python.json

"Logged in" detection is intentionally heuristic and site-specific. Provide
LOGIN_CHECK_SELECTOR (a CSS selector only present when authenticated) for a
reliable signal; otherwise the script falls back to "any cookies present".

Run:
    set INTENT_BASE_PROFILE_ID=profile_123
    set LOGIN_CHECK_URL=https://example.com/dashboard
    set LOGIN_CHECK_SELECTOR=[data-testid=user-menu]   # optional
    python login_state_check.py
"""

import json
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Optional

from intent_base import launch_profile

PROFILE_ID = os.environ["INTENT_BASE_PROFILE_ID"]
LOGIN_CHECK_URL = os.environ.get("LOGIN_CHECK_URL", "https://example.com")
LOGIN_CHECK_SELECTOR = os.environ.get("LOGIN_CHECK_SELECTOR")

OUTPUT = (
    Path(__file__).resolve().parents[2]
    / "reports"
    / "login_state_python.json"
)


def _is_logged_in(page: Any) -> bool:
    if LOGIN_CHECK_SELECTOR:
        return page.locator(LOGIN_CHECK_SELECTOR).count() > 0
    # Fallback heuristic: any cookies on the page's origin.
    return len(page.context.cookies()) > 0


def _goto(page: Any, url: str) -> None:
    """Navigate to ``url``, tolerating mid-navigation redirects.

    Real login sites frequently redirect during load (e.g. GitHub sends
    ``/login`` to ``/sessions/verified-device`` once authenticated). Playwright
    reports that as "interrupted by another navigation"; the browser is still
    navigating, so we settle on the final page instead of failing.
    """
    try:
        page.goto(url, wait_until="domcontentloaded")
    except Exception as exc:  # noqa: BLE001 - narrow check below
        if "interrupted by another navigation" not in str(exc):
            raise
        page.wait_for_load_state("load")


def _summary(page: Any) -> Dict[str, Any]:
    cookies = page.context.cookies()
    local_keys = page.evaluate(
        "() => Object.keys(window.localStorage)"
    )
    return {
        "cookieCount": len(cookies),
        "cookieNames": sorted(c.get("name", "") for c in cookies),
        "localStorageKeys": sorted(local_keys),
        "loggedIn": _is_logged_in(page),
    }


def _session() -> Dict[str, Any]:
    # auto_stop so close() actually stops the Profile; otherwise the next
    # launch_profile hits PROFILE_ALREADY_RUNNING (close() alone only drops the
    # CDP connection, it does not terminate the browser).
    result = launch_profile(PROFILE_ID, auto_stop=True)
    try:
        page = result.page
        _goto(page, LOGIN_CHECK_URL)
        return {"pid": result.metadata.pid, **_summary(page)}
    finally:
        result.close()


def _first_session_with_manual_login() -> Dict[str, Any]:
    # auto_stop so the Profile is stopped (and its lock released) before the
    # second session below launches it again.
    result = launch_profile(PROFILE_ID, auto_stop=True)
    try:
        page = result.page
        _goto(page, LOGIN_CHECK_URL)
        if not _is_logged_in(page):
            print(
                "Not logged in. Complete the login in the opened browser, "
                "then press Enter here to continue..."
            )
            input()
            _goto(page, LOGIN_CHECK_URL)
        return {"pid": result.metadata.pid, **_summary(page)}
    finally:
        result.close()


def main() -> None:
    first = _first_session_with_manual_login()
    second = _session()

    cookie_persisted = second["cookieCount"] > 0 and bool(
        set(first["cookieNames"]) & set(second["cookieNames"])
    )
    local_persisted = bool(
        set(first["localStorageKeys"]) & set(second["localStorageKeys"])
    )

    report: Dict[str, Any] = {
        "profileId": PROFILE_ID,
        "url": LOGIN_CHECK_URL,
        "selector": LOGIN_CHECK_SELECTOR,
        "firstSession": first,
        "secondSession": second,
        "cookiePersisted": cookie_persisted,
        "localStoragePersisted": local_persisted,
        "loginStatePersisted": bool(second["loggedIn"]),
        "checkedAt": datetime.now(timezone.utc).isoformat(),
    }

    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print("wrote", OUTPUT)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
