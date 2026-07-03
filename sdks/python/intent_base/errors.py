"""Typed errors for the intent-base Python SDK.

Every failure raised by the SDK is an :class:`IntentBaseError` (or subclass)
that preserves the machine-readable ``code`` from the Profile Service so callers
can branch on it without parsing messages.
"""

from __future__ import annotations

from typing import Any, Dict, Optional


class IntentBaseError(Exception):
    """Base class for every error raised by the SDK."""

    def __init__(
        self,
        code: str,
        message: str,
        *,
        status: Optional[int] = None,
        profile_id: Optional[str] = None,
        cause: Optional[BaseException] = None,
        details: Optional[Dict[str, Any]] = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status
        self.profile_id = profile_id
        self.cause = cause
        self.details = details or {}
        if cause is not None:
            self.__cause__ = cause

    def __repr__(self) -> str:  # pragma: no cover - debug aid
        return (
            f"{type(self).__name__}(code={self.code!r}, message={self.message!r}, "
            f"status={self.status!r}, profile_id={self.profile_id!r})"
        )


class ProfileNotFoundError(IntentBaseError):
    pass


class ProfileAlreadyRunningError(IntentBaseError):
    pass


class ProfileValidationError(IntentBaseError):
    pass


class ProxyCheckFailedError(IntentBaseError):
    pass


class ChromiumNotFoundError(IntentBaseError):
    pass


class ChromiumLaunchFailedError(IntentBaseError):
    pass


class CdpEndpointTimeoutError(IntentBaseError):
    pass


class CdpConnectError(IntentBaseError):
    pass


class ServiceUnavailableError(IntentBaseError):
    pass


class ServiceBadResponseError(IntentBaseError):
    pass


class RequestTimeoutError(IntentBaseError):
    pass


# Service-side codes (see services/profile-service/src/error.rs) plus the
# SDK-only transport codes the document mandates.
_CODE_TO_CLASS: Dict[str, type] = {
    "PROFILE_NOT_FOUND": ProfileNotFoundError,
    "PROFILE_ALREADY_RUNNING": ProfileAlreadyRunningError,
    "PROFILE_RUNNING": ProfileAlreadyRunningError,
    "PROFILE_VALIDATION": ProfileValidationError,
    "BROWSER_ARG_FORBIDDEN": ProfileValidationError,
    "PROXY_CHECK_FAILED": ProxyCheckFailedError,
    "PROXY_CONFIG_MISSING": ProxyCheckFailedError,
    "CHROMIUM_NOT_FOUND": ChromiumNotFoundError,
    "CHROMIUM_LAUNCH_FAILED": ChromiumLaunchFailedError,
    "CHROMIUM_EXITED_EARLY": ChromiumLaunchFailedError,
    "CDP_ENDPOINT_TIMEOUT": CdpEndpointTimeoutError,
    "CDP_ENDPOINT_INVALID": CdpConnectError,
    "CDP_CONNECT_FAILED": CdpConnectError,
    "SERVICE_UNAVAILABLE": ServiceUnavailableError,
    "SERVICE_BAD_RESPONSE": ServiceBadResponseError,
    "REQUEST_TIMEOUT": RequestTimeoutError,
}


def map_api_error(
    code: str,
    message: str,
    status: Optional[int] = None,
    *,
    profile_id: Optional[str] = None,
    cause: Optional[BaseException] = None,
    details: Optional[Dict[str, Any]] = None,
) -> IntentBaseError:
    """Build the typed error for a service ``code``.

    Unknown codes fall back to the base :class:`IntentBaseError` while still
    preserving the original code so callers never lose information.
    """

    cls = _CODE_TO_CLASS.get(code, IntentBaseError)
    return cls(
        code,
        message,
        status=status,
        profile_id=profile_id,
        cause=cause,
        details=details,
    )
