"""Playwright connection helpers.

Playwright is an optional dependency. Importing this module without Playwright
installed raises a clear :class:`CdpConnectError` telling the user to install
it, rather than a bare ``ModuleNotFoundError``.
"""

from __future__ import annotations

from typing import Any, Tuple

from ._cdp import normalize_cdp_endpoint
from .errors import CdpConnectError


def _require_sync_playwright(profile_id: str | None = None):
    try:
        from playwright.sync_api import sync_playwright  # type: ignore
    except ImportError as exc:  # pragma: no cover - import guard
        raise CdpConnectError(
            "CDP_CONNECT_FAILED",
            "Playwright is required for launch_profile. Install it with "
            "`pip install \"intent-base[playwright]\"` then run `playwright install chromium`.",
            profile_id=profile_id,
            cause=exc,
        ) from exc
    return sync_playwright


def _require_async_playwright(profile_id: str | None = None):
    try:
        from playwright.async_api import async_playwright  # type: ignore
    except ImportError as exc:  # pragma: no cover - import guard
        raise CdpConnectError(
            "CDP_CONNECT_FAILED",
            "Playwright is required for launch_profile_async. Install it with "
            "`pip install \"intent-base[playwright]\"` then run `playwright install chromium`.",
            profile_id=profile_id,
            cause=exc,
        ) from exc
    return async_playwright


def connect_playwright(
    cdp_endpoint: str,
    *,
    profile_id: str | None = None,
) -> Tuple[Any, Any, Any, Any]:
    """Connect to an already-launched browser over CDP (sync API).

    Returns ``(browser, context, page, driver)`` where ``driver`` is the
    started Playwright instance the caller must stop on close.
    """

    endpoint = normalize_cdp_endpoint(cdp_endpoint, profile_id=profile_id)
    sync_playwright = _require_sync_playwright(profile_id)

    driver = sync_playwright().start()
    try:
        browser = driver.chromium.connect_over_cdp(endpoint)
    except Exception as exc:  # noqa: BLE001 - normalize any connect failure
        driver.stop()
        raise CdpConnectError(
            "CDP_CONNECT_FAILED",
            f"failed to connect to CDP endpoint: {exc}",
            profile_id=profile_id,
            cause=exc,
        ) from exc

    context = browser.contexts[0] if browser.contexts else browser.new_context()
    page = context.pages[0] if context.pages else context.new_page()
    return browser, context, page, driver


async def connect_playwright_async(
    cdp_endpoint: str,
    *,
    profile_id: str | None = None,
) -> Tuple[Any, Any, Any, Any]:
    """Connect to an already-launched browser over CDP (async API)."""

    endpoint = normalize_cdp_endpoint(cdp_endpoint, profile_id=profile_id)
    async_playwright = _require_async_playwright(profile_id)

    driver = await async_playwright().start()
    try:
        browser = await driver.chromium.connect_over_cdp(endpoint)
    except Exception as exc:  # noqa: BLE001
        await driver.stop()
        raise CdpConnectError(
            "CDP_CONNECT_FAILED",
            f"failed to connect to CDP endpoint: {exc}",
            profile_id=profile_id,
            cause=exc,
        ) from exc

    contexts = browser.contexts
    context = contexts[0] if contexts else await browser.new_context()
    pages = context.pages
    page = pages[0] if pages else await context.new_page()
    return browser, context, page, driver
