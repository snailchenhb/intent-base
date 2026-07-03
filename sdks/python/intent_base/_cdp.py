"""CDP endpoint normalization helpers.

The Profile Service returns a websocket browser endpoint
(``ws://127.0.0.1:<port>/devtools/browser/<uuid>``). Playwright's
``connect_over_cdp`` accepts either that websocket URL or an ``http://`` base
URL, so normalization is mostly validation plus stripping a trailing slash.
"""

from __future__ import annotations

from .errors import CdpConnectError


def is_websocket_endpoint(endpoint: str) -> bool:
    return endpoint.startswith("ws://") or endpoint.startswith("wss://")


def normalize_cdp_endpoint(endpoint: str, *, profile_id: str | None = None) -> str:
    """Validate and normalize a CDP endpoint for Playwright/Puppeteer.

    Raises :class:`CdpConnectError` (code ``CDP_CONNECT_FAILED``) when the
    endpoint is empty or uses an unsupported scheme.
    """

    value = (endpoint or "").strip()
    if not value:
        raise CdpConnectError(
            "CDP_CONNECT_FAILED",
            "service returned an empty CDP endpoint",
            profile_id=profile_id,
        )

    if is_websocket_endpoint(value):
        return value

    if value.startswith("http://") or value.startswith("https://"):
        return value.rstrip("/")

    raise CdpConnectError(
        "CDP_CONNECT_FAILED",
        f"unsupported CDP endpoint scheme: {value}",
        profile_id=profile_id,
    )
