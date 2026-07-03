"""Public asynchronous API for the intent-base Python SDK.

Shares DTOs and error mapping with the sync client; only the Playwright and
HTTP transport are async. The returned :class:`LaunchProfileResult` exposes a
coroutine ``aclose()`` plus a synchronous ``close()`` for symmetry.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Dict, List, Optional

from ._http import IntentBaseAsyncHttpClient
from .models import LaunchProfileResponse
from .playwright import connect_playwright_async


@dataclass(frozen=True)
class AsyncLaunchProfileResult:
    browser: Any
    context: Any
    page: Any
    metadata: LaunchProfileResponse
    _driver: Any = None
    _http: Any = None
    _profile_id: str = ""
    _auto_stop: bool = False

    @property
    def profile_id(self) -> str:
        return self.metadata.profile_id

    @property
    def cdp_endpoint(self) -> str:
        return self.metadata.cdp_endpoint

    async def aclose(self) -> None:
        try:
            await self.browser.close()
        finally:
            if self._driver is not None:
                try:
                    await self._driver.stop()
                finally:
                    if self._auto_stop and self._http is not None:
                        try:
                            await self._http.stop_profile(self._profile_id)
                        except Exception:  # noqa: BLE001
                            pass


async def launch_profile_async(
    profile_id: str,
    *,
    service_url: Optional[str] = None,
    extra_args: Optional[List[str]] = None,
    timeout_ms: Optional[int] = None,
    auto_stop: bool = False,
) -> AsyncLaunchProfileResult:
    """Async variant of :func:`intent_base.launch_profile`."""

    http = IntentBaseAsyncHttpClient(service_url, timeout_ms)
    metadata = await http.launch_profile(profile_id, extra_args)

    browser, context, page, driver = await connect_playwright_async(
        metadata.cdp_endpoint, profile_id=profile_id
    )

    return AsyncLaunchProfileResult(
        browser=browser,
        context=context,
        page=page,
        metadata=metadata,
        _driver=driver,
        _http=http,
        _profile_id=profile_id,
        _auto_stop=auto_stop,
    )


async def stop_profile_async(
    profile_id: str,
    *,
    service_url: Optional[str] = None,
    timeout_ms: Optional[int] = None,
) -> Dict[str, Any]:
    return await IntentBaseAsyncHttpClient(service_url, timeout_ms).stop_profile(
        profile_id
    )


async def profile_status_async(
    profile_id: str,
    *,
    service_url: Optional[str] = None,
    timeout_ms: Optional[int] = None,
) -> Dict[str, Any]:
    return await IntentBaseAsyncHttpClient(service_url, timeout_ms).status(profile_id)
