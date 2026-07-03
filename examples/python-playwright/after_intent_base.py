"""Migration target: the same flow driven through the intent-base Python SDK.

Differences from ``before_plain_playwright.py``:

- No ``playwright.chromium.launch(...)``. The Profile Service owns the patched
  Chromium, the persistent ``user-data-dir``, the fingerprint persona and the
  proxy. The SDK only *connects* over CDP.
- No ``browser.new_context(...)``: we reuse ``result.context`` so cookies and
  localStorage live in the Profile's persistent user-data-dir.
- No ``storage_state=...``: persistence comes from the Profile, not the script.

Prerequisites:
- Profile Service running (default http://127.0.0.1:17390).
- A Profile created in the desktop app; export its id as INTENT_BASE_PROFILE_ID.

Run:
    pip install -r requirements.txt
    playwright install chromium
    set INTENT_BASE_PROFILE_ID=profile_123   # PowerShell: $env:INTENT_BASE_PROFILE_ID="profile_123"
    python after_intent_base.py
"""

import os
from pathlib import Path

from intent_base import launch_profile

PROFILE_ID = os.environ["INTENT_BASE_PROFILE_ID"]
TARGET_URL = os.environ.get("TARGET_URL", "https://example.com")
ARTIFACTS = Path(__file__).resolve().parent / "artifacts"


def main() -> None:
    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    result = launch_profile(PROFILE_ID)
    try:
        page = result.page
        page.goto(TARGET_URL)
        print("profileId:", result.profile_id)
        print("title:", page.title())
        page.screenshot(
            path=str(ARTIFACTS / "python-playwright.png"), full_page=True
        )
    finally:
        # close() disconnects + stops the Playwright driver; the Profile keeps
        # running (pass auto_stop=True to launch_profile to also stop it).
        result.close()


if __name__ == "__main__":
    main()
