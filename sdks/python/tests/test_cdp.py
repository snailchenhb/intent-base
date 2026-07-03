import pytest

from intent_base._cdp import is_websocket_endpoint, normalize_cdp_endpoint
from intent_base.errors import CdpConnectError


def test_normalize_websocket_endpoint_passthrough():
    ws = "ws://127.0.0.1:52341/devtools/browser/abc-123"
    assert normalize_cdp_endpoint(ws) == ws
    assert is_websocket_endpoint(ws) is True


def test_normalize_wss_endpoint_passthrough():
    wss = "wss://example.com:443/devtools/browser/x"
    assert normalize_cdp_endpoint(wss) == wss


def test_normalize_http_endpoint_strips_trailing_slash():
    assert normalize_cdp_endpoint("http://127.0.0.1:9222/") == "http://127.0.0.1:9222"
    assert is_websocket_endpoint("http://127.0.0.1:9222") is False


def test_empty_endpoint_raises_cdp_connect_failed():
    with pytest.raises(CdpConnectError) as exc:
        normalize_cdp_endpoint("", profile_id="p1")
    assert exc.value.code == "CDP_CONNECT_FAILED"
    assert exc.value.profile_id == "p1"


def test_unsupported_scheme_raises():
    with pytest.raises(CdpConnectError) as exc:
        normalize_cdp_endpoint("tcp://127.0.0.1:9222")
    assert exc.value.code == "CDP_CONNECT_FAILED"
