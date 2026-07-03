"""Migration baseline: a minimal plain-Playwright script.

This is what a typical automation script looks like *before* migrating to
intent-base. It launches Chromium itself, creates an ephemeral context (no
persistent profile, no managed fingerprint, no managed proxy) and visits a
page. Kept here only for side-by-side comparison with ``after_intent_base.py``.

Run:
    pip install -r requirements.txt
    playwright install chromium
    python before_plain_playwright.py
"""

import os

from playwright.sync_api import sync_playwright

TARGET_URL = os.environ.get("TARGET_URL", "https://example.com")


def main() -> None:
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=False)
        context = browser.new_context()
        page = context.new_page()
        page.goto(TARGET_URL)
        print("title:", page.title())
        browser.close()


if __name__ == "__main__":
    main()
