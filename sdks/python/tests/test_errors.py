from intent_base.errors import (
    CdpConnectError,
    IntentBaseError,
    ProfileAlreadyRunningError,
    ProfileNotFoundError,
    ProxyCheckFailedError,
    ServiceUnavailableError,
    map_api_error,
)


def test_map_known_codes_to_typed_errors():
    assert isinstance(map_api_error("PROFILE_NOT_FOUND", "x"), ProfileNotFoundError)
    assert isinstance(
        map_api_error("PROFILE_ALREADY_RUNNING", "x"), ProfileAlreadyRunningError
    )
    assert isinstance(map_api_error("PROXY_CHECK_FAILED", "x"), ProxyCheckFailedError)
    assert isinstance(map_api_error("CDP_CONNECT_FAILED", "x"), CdpConnectError)
    assert isinstance(
        map_api_error("SERVICE_UNAVAILABLE", "x"), ServiceUnavailableError
    )


def test_profile_running_alias_maps_to_already_running():
    assert isinstance(
        map_api_error("PROFILE_RUNNING", "x"), ProfileAlreadyRunningError
    )


def test_unknown_code_falls_back_to_base_but_preserves_code():
    err = map_api_error("SOME_NEW_CODE", "boom", 500, profile_id="p1")
    assert isinstance(err, IntentBaseError)
    assert err.code == "SOME_NEW_CODE"
    assert err.message == "boom"
    assert err.status == 500
    assert err.profile_id == "p1"


def test_error_str_is_message():
    err = map_api_error("PROFILE_NOT_FOUND", "missing profile")
    assert str(err) == "missing profile"
