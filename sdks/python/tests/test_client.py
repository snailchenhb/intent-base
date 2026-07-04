import httpx
import pytest
import respx

from intent_base._http import IntentBaseHttpClient
from intent_base.errors import (
    ProfileAlreadyRunningError,
    ProfileNotFoundError,
    RequestTimeoutError,
    ServiceBadResponseError,
    ServiceUnavailableError,
)

SERVICE = "http://127.0.0.1:17390"
LAUNCH_URL = f"{SERVICE}/api/v1/profiles/profile_123/launch"

LAUNCH_BODY = {
    "profileId": "profile_123",
    "status": "running",
    "pid": 4242,
    "cdpEndpoint": "ws://127.0.0.1:52341/devtools/browser/abc-123",
    "devtoolsPort": 52341,
    "userDataPath": "C:/data/profiles/profile_123/user_data",
    "browserLogPath": "C:/data/profiles/profile_123/logs/browser.log",
}


@respx.mock
def test_launch_profile_calls_correct_url_and_parses():
    route = respx.post(LAUNCH_URL).mock(
        return_value=httpx.Response(200, json=LAUNCH_BODY)
    )
    client = IntentBaseHttpClient(SERVICE)
    meta = client.launch_profile("profile_123", extra_args=["--lang=en-US"])

    assert route.called
    request = route.calls.last.request
    import json

    assert json.loads(request.content) == {"extraArgs": ["--lang=en-US"]}
    assert meta.profile_id == "profile_123"
    assert meta.pid == 4242
    assert meta.cdp_endpoint == "ws://127.0.0.1:52341/devtools/browser/abc-123"
    assert meta.devtools_port == 52341


@respx.mock
def test_non_2xx_maps_to_typed_error():
    respx.post(LAUNCH_URL).mock(
        return_value=httpx.Response(
            409, json={"code": "PROFILE_ALREADY_RUNNING", "message": "running"}
        )
    )
    with pytest.raises(ProfileAlreadyRunningError) as exc:
        IntentBaseHttpClient(SERVICE).launch_profile("profile_123")
    assert exc.value.code == "PROFILE_ALREADY_RUNNING"
    assert exc.value.status == 409


@respx.mock
def test_not_found_maps_to_profile_not_found():
    respx.post(LAUNCH_URL).mock(
        return_value=httpx.Response(
            404, json={"code": "PROFILE_NOT_FOUND", "message": "nope"}
        )
    )
    with pytest.raises(ProfileNotFoundError):
        IntentBaseHttpClient(SERVICE).launch_profile("profile_123")


@respx.mock
def test_connection_error_maps_to_service_unavailable():
    respx.post(LAUNCH_URL).mock(side_effect=httpx.ConnectError("refused"))
    with pytest.raises(ServiceUnavailableError) as exc:
        IntentBaseHttpClient(SERVICE).launch_profile("profile_123")
    assert exc.value.code == "SERVICE_UNAVAILABLE"


@respx.mock
def test_timeout_maps_to_request_timeout():
    respx.post(LAUNCH_URL).mock(side_effect=httpx.ReadTimeout("slow"))
    with pytest.raises(RequestTimeoutError) as exc:
        IntentBaseHttpClient(SERVICE).launch_profile("profile_123")
    assert exc.value.code == "REQUEST_TIMEOUT"


@respx.mock
def test_invalid_json_2xx_maps_to_bad_response():
    respx.post(LAUNCH_URL).mock(
        return_value=httpx.Response(200, content=b"not json")
    )
    with pytest.raises(ServiceBadResponseError):
        IntentBaseHttpClient(SERVICE).launch_profile("profile_123")


@respx.mock
def test_error_status_without_body_maps_to_bad_response():
    respx.post(LAUNCH_URL).mock(return_value=httpx.Response(500))
    with pytest.raises(ServiceBadResponseError) as exc:
        IntentBaseHttpClient(SERVICE).launch_profile("profile_123")
    assert exc.value.status == 500


def test_service_url_resolution_from_env(monkeypatch):
    monkeypatch.setenv("INTENT_BASE_SERVICE_URL", "http://10.0.0.1:9999/")
    client = IntentBaseHttpClient()
    assert client.service_url == "http://10.0.0.1:9999"


def test_timeout_resolution_from_env(monkeypatch):
    monkeypatch.setenv("INTENT_BASE_TIMEOUT_MS", "5000")
    client = IntentBaseHttpClient()
    assert client.timeout_ms == 5000
