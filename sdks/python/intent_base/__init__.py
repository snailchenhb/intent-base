"""intent-base Python SDK.

Launch an isolated Profile through the local Profile Service and drive it with
Playwright over CDP::

    from intent_base import launch_profile

    result = launch_profile("profile_123")
    result.page.goto("https://example.com")
    print(result.page.title())
    result.close()
"""

from ._http import (
    DEFAULT_SERVICE_URL,
    DEFAULT_TIMEOUT_MS,
    IntentBaseAsyncHttpClient,
    IntentBaseHttpClient,
)
from .async_client import (
    AsyncLaunchProfileResult,
    launch_profile_async,
    profile_status_async,
    stop_profile_async,
)
from .client import launch_profile, profile_status, stop_profile
from .errors import (
    CdpConnectError,
    CdpEndpointTimeoutError,
    ChromiumLaunchFailedError,
    ChromiumNotFoundError,
    IntentBaseError,
    ProfileAlreadyRunningError,
    ProfileNotFoundError,
    ProfileValidationError,
    ProxyCheckFailedError,
    RequestTimeoutError,
    ServiceBadResponseError,
    ServiceUnavailableError,
    map_api_error,
)
from .models import LaunchProfileResponse, LaunchProfileResult

__all__ = [
    "launch_profile",
    "stop_profile",
    "profile_status",
    "launch_profile_async",
    "stop_profile_async",
    "profile_status_async",
    "AsyncLaunchProfileResult",
    "LaunchProfileResponse",
    "LaunchProfileResult",
    "IntentBaseHttpClient",
    "IntentBaseAsyncHttpClient",
    "DEFAULT_SERVICE_URL",
    "DEFAULT_TIMEOUT_MS",
    "map_api_error",
    "IntentBaseError",
    "ProfileNotFoundError",
    "ProfileAlreadyRunningError",
    "ProfileValidationError",
    "ProxyCheckFailedError",
    "ChromiumNotFoundError",
    "ChromiumLaunchFailedError",
    "CdpEndpointTimeoutError",
    "CdpConnectError",
    "ServiceUnavailableError",
    "ServiceBadResponseError",
    "RequestTimeoutError",
    "__version__",
]

__version__ = "1.0.0"
