"""DTOs for the intent-base Python SDK.

These mirror the Profile Service API contract defined in
``crates/intent-base-types/src/browser.rs``. The HTTP layer speaks camelCase
on the wire; these dataclasses use snake_case and are built via
``LaunchProfileResponse.from_api``.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Mapping, Optional


@dataclass(frozen=True)
class LaunchProfileResponse:
    """Successful ``POST /api/v1/profiles/:id/launch`` body."""

    profile_id: str
    status: str
    pid: int
    cdp_endpoint: str
    devtools_port: int
    user_data_path: str
    browser_log_path: str

    @classmethod
    def from_api(cls, body: Mapping[str, Any]) -> "LaunchProfileResponse":
        return cls(
            profile_id=str(body.get("profileId", "")),
            status=str(body.get("status", "")),
            pid=int(body.get("pid", 0)),
            cdp_endpoint=str(body.get("cdpEndpoint", "")),
            devtools_port=int(body.get("devtoolsPort", 0)),
            user_data_path=str(body.get("userDataPath", "")),
            browser_log_path=str(body.get("browserLogPath", "")),
        )


@dataclass(frozen=True)
class LaunchProfileResult:
    """Handles returned by ``launch_profile``.

    ``browser`` / ``context`` / ``page`` are Playwright objects (typed as
    ``Any`` so the base SDK does not depend on Playwright). Call ``close()`` to
    disconnect from the browser and stop the Playwright driver; the underlying
    Profile keeps running unless ``auto_stop`` was requested at launch time.
    """

    browser: Any
    context: Any
    page: Any
    metadata: LaunchProfileResponse
    _closer: Optional[Any] = None

    @property
    def profile_id(self) -> str:
        return self.metadata.profile_id

    @property
    def cdp_endpoint(self) -> str:
        return self.metadata.cdp_endpoint

    def close(self) -> None:
        """Disconnect from the browser and tear down the Playwright driver."""
        if self._closer is not None:
            self._closer()
