"""HTTP client for the local Profile Service.

This layer has no Playwright dependency: it only speaks the Profile Service
REST API and maps every failure to a typed :class:`IntentBaseError`.
"""

from __future__ import annotations

import json
import os
from typing import Any, Dict, List, Optional

import httpx

from .errors import (
    IntentBaseError,
    RequestTimeoutError,
    ServiceBadResponseError,
    ServiceUnavailableError,
    map_api_error,
)
from .models import LaunchProfileResponse

DEFAULT_SERVICE_URL = "http://127.0.0.1:17390"
DEFAULT_TIMEOUT_MS = 30000


def resolve_service_url(service_url: Optional[str]) -> str:
    if service_url:
        return service_url.rstrip("/")
    env = os.environ.get("INTENT_BASE_SERVICE_URL")
    if env:
        return env.rstrip("/")
    return DEFAULT_SERVICE_URL


def resolve_timeout_ms(timeout_ms: Optional[int]) -> int:
    if timeout_ms is not None:
        return timeout_ms
    env = os.environ.get("INTENT_BASE_TIMEOUT_MS")
    if env:
        try:
            return int(env)
        except ValueError:
            pass
    return DEFAULT_TIMEOUT_MS


class IntentBaseHttpClient:
    """Synchronous Profile Service client built on httpx."""

    def __init__(
        self,
        service_url: Optional[str] = None,
        timeout_ms: Optional[int] = None,
    ) -> None:
        self.service_url = resolve_service_url(service_url)
        self.timeout_ms = resolve_timeout_ms(timeout_ms)

    def _url(self, profile_id: str, suffix: str) -> str:
        return f"{self.service_url}/api/v1/profiles/{profile_id}/{suffix}"

    def _request(
        self,
        method: str,
        url: str,
        *,
        profile_id: str,
        json_body: Optional[Dict[str, Any]] = None,
    ) -> Any:
        timeout = self.timeout_ms / 1000.0
        try:
            response = httpx.request(method, url, json=json_body, timeout=timeout)
        except httpx.TimeoutException as exc:
            raise RequestTimeoutError(
                "REQUEST_TIMEOUT",
                f"request to {url} timed out after {self.timeout_ms}ms",
                profile_id=profile_id,
                cause=exc,
            ) from exc
        except httpx.HTTPError as exc:
            raise ServiceUnavailableError(
                "SERVICE_UNAVAILABLE",
                f"cannot reach Profile Service at {self.service_url}: {exc}",
                profile_id=profile_id,
                cause=exc,
            ) from exc

        return self._parse(response, profile_id=profile_id)

    def _parse(self, response: httpx.Response, *, profile_id: str) -> Any:
        status = response.status_code
        text = response.text
        body: Any = None
        if text:
            try:
                body = json.loads(text)
            except json.JSONDecodeError as exc:
                if 200 <= status < 300:
                    raise ServiceBadResponseError(
                        "SERVICE_BAD_RESPONSE",
                        f"Profile Service returned invalid JSON ({status})",
                        status=status,
                        profile_id=profile_id,
                        cause=exc,
                    ) from exc
                body = None

        if 200 <= status < 300:
            return body

        if isinstance(body, dict) and "code" in body:
            raise map_api_error(
                str(body.get("code")),
                str(body.get("message", "")),
                status,
                profile_id=profile_id,
            )

        raise ServiceBadResponseError(
            "SERVICE_BAD_RESPONSE",
            f"Profile Service returned HTTP {status}",
            status=status,
            profile_id=profile_id,
        )

    def launch_profile(
        self,
        profile_id: str,
        extra_args: Optional[List[str]] = None,
    ) -> LaunchProfileResponse:
        body: Dict[str, Any] = {}
        if extra_args:
            body["extraArgs"] = extra_args
        result = self._request(
            "POST",
            self._url(profile_id, "launch"),
            profile_id=profile_id,
            json_body=body,
        )
        if not isinstance(result, dict):
            raise ServiceBadResponseError(
                "SERVICE_BAD_RESPONSE",
                "launch response was not a JSON object",
                profile_id=profile_id,
            )
        return LaunchProfileResponse.from_api(result)

    def stop_profile(self, profile_id: str) -> Dict[str, Any]:
        result = self._request(
            "POST",
            self._url(profile_id, "stop"),
            profile_id=profile_id,
        )
        return result if isinstance(result, dict) else {}

    def status(self, profile_id: str) -> Dict[str, Any]:
        result = self._request(
            "GET",
            self._url(profile_id, "status"),
            profile_id=profile_id,
        )
        return result if isinstance(result, dict) else {}


class IntentBaseAsyncHttpClient:
    """Asynchronous Profile Service client built on httpx.AsyncClient."""

    def __init__(
        self,
        service_url: Optional[str] = None,
        timeout_ms: Optional[int] = None,
    ) -> None:
        self.service_url = resolve_service_url(service_url)
        self.timeout_ms = resolve_timeout_ms(timeout_ms)

    def _url(self, profile_id: str, suffix: str) -> str:
        return f"{self.service_url}/api/v1/profiles/{profile_id}/{suffix}"

    async def _request(
        self,
        method: str,
        url: str,
        *,
        profile_id: str,
        json_body: Optional[Dict[str, Any]] = None,
    ) -> Any:
        timeout = self.timeout_ms / 1000.0
        try:
            async with httpx.AsyncClient(timeout=timeout) as client:
                response = await client.request(method, url, json=json_body)
        except httpx.TimeoutException as exc:
            raise RequestTimeoutError(
                "REQUEST_TIMEOUT",
                f"request to {url} timed out after {self.timeout_ms}ms",
                profile_id=profile_id,
                cause=exc,
            ) from exc
        except httpx.HTTPError as exc:
            raise ServiceUnavailableError(
                "SERVICE_UNAVAILABLE",
                f"cannot reach Profile Service at {self.service_url}: {exc}",
                profile_id=profile_id,
                cause=exc,
            ) from exc

        return _parse_response(response, profile_id=profile_id)

    async def launch_profile(
        self,
        profile_id: str,
        extra_args: Optional[List[str]] = None,
    ) -> LaunchProfileResponse:
        body: Dict[str, Any] = {}
        if extra_args:
            body["extraArgs"] = extra_args
        result = await self._request(
            "POST",
            self._url(profile_id, "launch"),
            profile_id=profile_id,
            json_body=body,
        )
        if not isinstance(result, dict):
            raise ServiceBadResponseError(
                "SERVICE_BAD_RESPONSE",
                "launch response was not a JSON object",
                profile_id=profile_id,
            )
        return LaunchProfileResponse.from_api(result)

    async def stop_profile(self, profile_id: str) -> Dict[str, Any]:
        result = await self._request(
            "POST",
            self._url(profile_id, "stop"),
            profile_id=profile_id,
        )
        return result if isinstance(result, dict) else {}

    async def status(self, profile_id: str) -> Dict[str, Any]:
        result = await self._request(
            "GET",
            self._url(profile_id, "status"),
            profile_id=profile_id,
        )
        return result if isinstance(result, dict) else {}


def _parse_response(response: httpx.Response, *, profile_id: str) -> Any:
    """Shared response parser for the async client (mirrors the sync logic)."""
    status = response.status_code
    text = response.text
    body: Any = None
    if text:
        try:
            body = json.loads(text)
        except json.JSONDecodeError as exc:
            if 200 <= status < 300:
                raise ServiceBadResponseError(
                    "SERVICE_BAD_RESPONSE",
                    f"Profile Service returned invalid JSON ({status})",
                    status=status,
                    profile_id=profile_id,
                    cause=exc,
                ) from exc
            body = None

    if 200 <= status < 300:
        return body

    if isinstance(body, dict) and "code" in body:
        raise map_api_error(
            str(body.get("code")),
            str(body.get("message", "")),
            status,
            profile_id=profile_id,
        )

    raise ServiceBadResponseError(
        "SERVICE_BAD_RESPONSE",
        f"Profile Service returned HTTP {status}",
        status=status,
        profile_id=profile_id,
    )


__all__ = [
    "IntentBaseHttpClient",
    "IntentBaseAsyncHttpClient",
    "IntentBaseError",
    "resolve_service_url",
    "resolve_timeout_ms",
    "DEFAULT_SERVICE_URL",
    "DEFAULT_TIMEOUT_MS",
]
