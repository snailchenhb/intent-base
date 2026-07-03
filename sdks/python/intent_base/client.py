"""Public synchronous API for the intent-base Python SDK.

``launch_profile`` asks the local Profile Service to start the Profile's
Chromium, then connects Playwright to the returned CDP endpoint. The SDK never
launches Chromium itself and never passes isolation-critical browser args.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from ._http import IntentBaseHttpClient
from .errors import CdpConnectError
from .models import LaunchProfileResponse, LaunchProfileResult
from .playwright import connect_playwright


def launch_profile(
    profile_id: str,
    *,
    service_url: Optional[str] = None,
    extra_args: Optional[List[str]] = None,
    timeout_ms: Optional[int] = None,
    auto_stop: bool = False,
) -> LaunchProfileResult:
    """Launch ``profile_id`` and return a connected Playwright handle.

    Set ``auto_stop=True`` to also stop the Profile on ``result.close()``;
    otherwise only the CDP connection and Playwright driver are torn down and
    the Profile keeps running.
    """

    http = IntentBaseHttpClient(service_url, timeout_ms)
    metadata: LaunchProfileResponse = http.launch_profile(profile_id, extra_args)

    browser, context, page, driver = connect_playwright(
        metadata.cdp_endpoint, profile_id=profile_id
    )

    def _close() -> None:
        try:
            browser.close()
        finally:
            try:
                driver.stop()
            finally:
                if auto_stop:
                    try:
                        http.stop_profile(profile_id)
                    except Exception:  # noqa: BLE001 - best effort on close
                        pass

    return LaunchProfileResult(
        browser=browser,
        context=context,
        page=page,
        metadata=metadata,
        _closer=_close,
    )


def stop_profile(
    profile_id: str,
    *,
    service_url: Optional[str] = None,
    timeout_ms: Optional[int] = None,
) -> Dict[str, Any]:
    """Stop a running Profile via the Profile Service."""
    return IntentBaseHttpClient(service_url, timeout_ms).stop_profile(profile_id)


def profile_status(
    profile_id: str,
    *,
    service_url: Optional[str] = None,
    timeout_ms: Optional[int] = None,
) -> Dict[str, Any]:
    """Fetch the current lifecycle status of a Profile."""
    return IntentBaseHttpClient(service_url, timeout_ms).status(profile_id)
