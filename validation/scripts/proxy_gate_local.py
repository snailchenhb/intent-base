"""Local proxy gate matrix for P0 acceptance (no paid proxy, no gost required).

Spins up a stdlib HTTP CONNECT proxy with Basic auth on 127.0.0.1 and drives the
Profile Service proxy API (`PUT /proxy` + `POST /proxy/check`) across the
`ProxyErrorCode` branches reproducible on a single machine.

With `--extended`, also exercises `TLS_FAILED`, `EXIT_IP_FAILED`, and `HTTP_FAILED`
by pointing `proxyType=https` at a TLS-alert listener (handshake failure) and
spawning a short-lived profile-service instance whose exit-IP endpoint is a
local mock HTTP server.

Usage (service must already be running for the base matrix):
  python proxy_gate_local.py [--service-url http://127.0.0.1:17390] [--extended]
"""

import argparse
import base64
import json
import os
import select
import socket
import ssl
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

PROXY_HOST = "127.0.0.1"
PROXY_PORT = 18080
TLS_PROXY_PORT = 18443
MOCK_EXIT_BAD_JSON_PORT = 18081
MOCK_EXIT_HTTP500_PORT = 18082
EXT_SERVICE_PORT = 17391
PROXY_USER = "ibuser"
PROXY_PASS = "ibpass"

HERE = Path(__file__).resolve().parent
REPO_ROOT = HERE.parent.parent
ARTIFACT_ROOT = HERE.parent / "artifacts" / "proxy"


def unresolvable_host() -> str:
    """Syntactically invalid DNS label (>63 octets) — deterministic DNS_FAILED."""
    return "a" * 300


class ConnectProxy:
    """Minimal threaded HTTP CONNECT proxy enforcing Basic auth."""

    def __init__(self, host, port, user, password):
        self.host = host
        self.port = port
        self.expected = "Basic " + base64.b64encode(
            f"{user}:{password}".encode()
        ).decode()
        self._srv = None
        self._thread = None
        self._stop = threading.Event()
        self.connect_count = 0
        self.auth_failures = 0

    def start(self):
        self._srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self._srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self._srv.bind((self.host, self.port))
        self._srv.listen(16)
        self._srv.settimeout(0.5)
        self._thread = threading.Thread(target=self._serve, daemon=True)
        self._thread.start()

    def stop(self):
        self._stop.set()
        if self._thread:
            self._thread.join(timeout=3)
        if self._srv:
            self._srv.close()

    def _serve(self):
        while not self._stop.is_set():
            try:
                client, _ = self._srv.accept()
            except socket.timeout:
                continue
            except OSError:
                break
            threading.Thread(
                target=self._handle, args=(client,), daemon=True
            ).start()

    def _handle(self, client):
        try:
            client.settimeout(10)
            header = b""
            while b"\r\n\r\n" not in header:
                chunk = client.recv(4096)
                if not chunk:
                    return
                header += chunk
                if len(header) > 65536:
                    return
            head_text = header.decode("latin-1", "replace")
            request_line = head_text.split("\r\n", 1)[0]
            parts = request_line.split()
            if len(parts) < 2:
                client.sendall(b"HTTP/1.1 400 Bad Request\r\n\r\n")
                return

            auth = None
            for line in head_text.split("\r\n")[1:]:
                if line.lower().startswith("proxy-authorization:"):
                    auth = line.split(":", 1)[1].strip()
                    break
            if auth != self.expected:
                self.auth_failures += 1
                client.sendall(
                    b"HTTP/1.1 407 Proxy Authentication Required\r\n"
                    b'Proxy-Authenticate: Basic realm="intent-base"\r\n'
                    b"Content-Length: 0\r\n\r\n"
                )
                return

            method = parts[0].upper()
            if method == "CONNECT":
                self._handle_connect(client, parts[1])
                return
            if method in ("GET", "HEAD"):
                self._handle_http_forward(client, method, parts[1], head_text)
                return

            client.sendall(b"HTTP/1.1 405 Method Not Allowed\r\n\r\n")
        except OSError:
            pass
        finally:
            try:
                client.close()
            except OSError:
                pass

    def _handle_connect(self, client, target):
        self.connect_count += 1
        host, _, port = target.partition(":")
        port = int(port or "443")
        try:
            upstream = socket.create_connection((host, port), timeout=10)
        except OSError:
            client.sendall(b"HTTP/1.1 502 Bad Gateway\r\n\r\n")
            return
        client.sendall(b"HTTP/1.1 200 Connection Established\r\n\r\n")
        self._pipe(client, upstream)

    def _handle_http_forward(self, client, method, target_url, head_text):
        """Forward absolute-URI proxy GET/HEAD (used for http:// exit-IP checks)."""
        self.connect_count += 1
        parsed = urllib.parse.urlparse(target_url)
        host = parsed.hostname
        if not host:
            client.sendall(b"HTTP/1.1 400 Bad Request\r\n\r\n")
            return
        port = parsed.port or (443 if parsed.scheme == "https" else 80)
        path = parsed.path or "/"
        if parsed.query:
            path += "?" + parsed.query
        try:
            upstream = socket.create_connection((host, port), timeout=10)
        except OSError:
            client.sendall(b"HTTP/1.1 502 Bad Gateway\r\n\r\n")
            return

        lines = head_text.split("\r\n")
        forward_lines = [f"{method} {path} {lines[0].split()[2] if len(lines[0].split()) > 2 else 'HTTP/1.1'}"]
        saw_host = False
        for line in lines[1:]:
            if not line:
                continue
            lower = line.lower()
            if lower.startswith("proxy-authorization:"):
                continue
            if lower.startswith("proxy-connection:"):
                continue
            if lower.startswith("host:"):
                saw_host = True
            forward_lines.append(line)
        if not saw_host:
            host_header = f"Host: {host}" if port in (80, 443) else f"Host: {host}:{port}"
            forward_lines.append(host_header)
        forward_lines.append("")
        forward_lines.append("")
        upstream.sendall("\r\n".join(forward_lines).encode("latin-1"))
        self._pipe(client, upstream)

    @staticmethod
    def _pipe(a, b):
        sockets = [a, b]
        a.setblocking(False)
        b.setblocking(False)
        while True:
            readable, _, errored = select.select(sockets, [], sockets, 30)
            if errored or not readable:
                break
            for src in readable:
                dst = b if src is a else a
                try:
                    data = src.recv(65536)
                except OSError:
                    return
                if not data:
                    return
                try:
                    dst.sendall(data)
                except OSError:
                    return


# TLS fatal alert (handshake_failure) — fallback when no cert material is available.
_TLS_ALERT_HANDSHAKE_FAILURE = b"\x15\x03\x03\x00\x02\x02\x28"


def find_tls_material():
    """Locate self-signed TLS fixtures (monorepo WebPageReplay certs)."""
    candidates = [
        REPO_ROOT.parent.parent
        / "src"
        / "third_party"
        / "catapult"
        / "third_party"
        / "webpagereplay",
        HERE / "fixtures",
    ]
    for directory in candidates:
        cert = directory / "wpr_cert.pem"
        key = directory / "wpr_key.pem"
        if not cert.is_file():
            cert = directory / "proxy_tls_cert.pem"
        if not key.is_file():
            key = directory / "proxy_tls_key.pem"
        if cert.is_file() and key.is_file() and key.stat().st_size > 200:
            return cert, key
    return None, None


def make_tls_server_context(cert_file, key_file):
    """Build a server SSLContext; WPR fixtures use 1024-bit RSA (needs SECLEVEL=1)."""
    last_error = None
    for seclevel in (None, "DEFAULT@SECLEVEL=1", "DEFAULT:@SECLEVEL=1"):
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        if seclevel:
            try:
                ctx.set_ciphers(seclevel)
            except ssl.SSLError as exc:
                last_error = exc
                continue
        try:
            ctx.load_cert_chain(certfile=str(cert_file), keyfile=str(key_file))
            return ctx
        except ssl.SSLError as exc:
            last_error = exc
    raise last_error or ssl.SSLError("could not load TLS certificate chain")


class TlsConnectProxy(ConnectProxy):
    """CONNECT proxy that terminates TLS with an untrusted/self-signed cert."""

    def __init__(self, host, port, user, password, cert_file, key_file):
        super().__init__(host, port, user, password)
        self._ctx = make_tls_server_context(cert_file, key_file)

    def _serve(self):
        while not self._stop.is_set():
            try:
                client, _ = self._srv.accept()
            except socket.timeout:
                continue
            except OSError:
                break
            threading.Thread(
                target=self._accept_tls, args=(client,), daemon=True
            ).start()

    def _accept_tls(self, client):
        try:
            tls_client = self._ctx.wrap_socket(client, server_side=True)
            self._handle(tls_client)
        except (ssl.SSLError, OSError):
            pass
        finally:
            try:
                client.close()
            except OSError:
                pass


class TlsRejectProxy:
    """Accepts TCP, reads ClientHello, returns TLS fatal alert -> TLS_FAILED."""

    def __init__(self, host, port):
        self.host = host
        self.port = port
        self._srv = None
        self._thread = None
        self._stop = threading.Event()
        self.rejections = 0

    def start(self):
        self._srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self._srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self._srv.bind((self.host, self.port))
        self._srv.listen(16)
        self._srv.settimeout(0.5)
        self._thread = threading.Thread(target=self._serve, daemon=True)
        self._thread.start()

    def stop(self):
        self._stop.set()
        if self._thread:
            self._thread.join(timeout=3)
        if self._srv:
            self._srv.close()

    def _serve(self):
        while not self._stop.is_set():
            try:
                client, _ = self._srv.accept()
            except socket.timeout:
                continue
            except OSError:
                break
            threading.Thread(target=self._handle, args=(client,), daemon=True).start()

    def _handle(self, client):
        try:
            client.settimeout(5)
            client.recv(4096)
            client.sendall(_TLS_ALERT_HANDSHAKE_FAILURE)
            self.rejections += 1
        except OSError:
            pass
        finally:
            try:
                client.close()
            except OSError:
                pass


def api(method, url, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    if data is not None:
        req.add_header("content-type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            raw = resp.read().decode()
            return resp.status, (json.loads(raw) if raw else None)
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode()
        try:
            parsed = json.loads(raw) if raw else None
        except json.JSONDecodeError:
            parsed = {"raw": raw}
        return exc.code, parsed


def run_check(service_url, profile_id, proxy_body):
    put_status, put_resp = api(
        "PUT", f"{service_url}/api/v1/profiles/{profile_id}/proxy", proxy_body
    )
    if put_status >= 400:
        return {"putStatus": put_status, "putResponse": put_resp, "check": None}
    chk_status, chk_resp = api(
        "POST",
        f"{service_url}/api/v1/profiles/{profile_id}/proxy/check",
        {"force": True},
    )
    return {"putStatus": put_status, "check": chk_resp, "checkStatus": chk_status}


class MockExitIpHandler(BaseHTTPRequestHandler):
    """Tiny exit-IP mock. Set `response_mode` on the server instance."""

    def log_message(self, _fmt, *_args):
        return

    def do_GET(self):
        mode = getattr(self.server, "response_mode", "bad_json")
        if mode == "http500":
            self.send_response(500)
            self.send_header("Content-Type", "text/plain")
            self.end_headers()
            self.wfile.write(b"internal error")
            return
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        # Missing `ip` field -> EXIT_IP_FAILED
        self.wfile.write(b'{"address":"203.0.113.7"}')


class MockExitIpServer:
    def __init__(self, port, response_mode):
        self.port = port
        self.response_mode = response_mode
        self._httpd = None
        self._thread = None

    def start(self):
        server = HTTPServer((PROXY_HOST, self.port), MockExitIpHandler)
        server.response_mode = self.response_mode
        self._httpd = server
        self._thread = threading.Thread(target=server.serve_forever, daemon=True)
        self._thread.start()
        time.sleep(0.2)

    def stop(self):
        if self._httpd:
            self._httpd.shutdown()
            self._httpd.server_close()


def wait_for_health(service_url, timeout_s=60):
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(
                f"{service_url}/api/v1/health", timeout=5
            ) as resp:
                if resp.status == 200:
                    return True
        except (urllib.error.URLError, TimeoutError, OSError):
            time.sleep(0.5)
    return False


def find_profile_service_exe():
    candidates = [
        REPO_ROOT / "target" / "release" / "profile-service.exe",
        REPO_ROOT / "target" / "debug" / "profile-service.exe",
    ]
    for path in candidates:
        if path.is_file():
            return path
    return None


def spawn_profile_service(port, exit_ip_endpoint):
    exe = find_profile_service_exe()
    if not exe:
        return None, "profile-service binary not found (cargo build -p profile-service)"
    data_dir = REPO_ROOT / "runtime-ci-proxy-gate"
    data_dir.mkdir(parents=True, exist_ok=True)
    log_path = data_dir / "profile-service-ext.log"
    env = os.environ.copy()
    env["INTENT_BASE_PORT"] = str(port)
    env["INTENT_BASE_DATA_DIR"] = str(data_dir)
    env["INTENT_BASE_PROXY_EXIT_IP_ENDPOINT"] = exit_ip_endpoint
    if "INTENT_BASE_CHROMIUM_PATH" not in env:
        chrome = REPO_ROOT / "runtime" / "bin" / "chromium" / "chrome.exe"
        if chrome.is_file():
            env["INTENT_BASE_CHROMIUM_PATH"] = str(chrome)
    with open(log_path, "ab", buffering=0) as logf:
        proc = subprocess.Popen(
            [str(exe)],
            cwd=str(REPO_ROOT),
            env=env,
            stdout=logf,
            stderr=logf,
        )
    service_url = f"http://127.0.0.1:{port}"
    if not wait_for_health(service_url):
        proc.kill()
        return None, f"spawned service on {port} did not become healthy"
    return proc, service_url


def run_extended_cases(cases, proxy_body_template):
    """Exercise exit-IP endpoint variants via a spawned profile-service."""
    mock_bad = MockExitIpServer(MOCK_EXIT_BAD_JSON_PORT, "bad_json")
    mock_500 = MockExitIpServer(MOCK_EXIT_HTTP500_PORT, "http500")
    mock_bad.start()
    mock_500.start()

    scenarios = [
        (
            "exit_ip_failed",
            "EXIT_IP_FAILED",
            f"http://127.0.0.1:{MOCK_EXIT_BAD_JSON_PORT}/",
        ),
        (
            "http_failed",
            "HTTP_FAILED",
            f"http://127.0.0.1:{MOCK_EXIT_HTTP500_PORT}/",
        ),
    ]

    for name, expected, endpoint in scenarios:
        proc, service_or_err = spawn_profile_service(EXT_SERVICE_PORT, endpoint)
        if proc is None:
            cases.append(
                {
                    "case": name,
                    "expected": expected,
                    "observed": f"SKIP: {service_or_err}",
                    "pass": False,
                    "raw": None,
                }
            )
            print(f"[SKIP] {name}: {service_or_err}")
            continue
        try:
            ts = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H-%M-%SZ")
            status, created = api(
                "POST",
                f"{service_or_err}/api/v1/profiles",
                {"name": f"proxy-gate-ext-{name}-{ts}", "tags": ["proxy-gate"]},
            )
            if status >= 400 or not created:
                observed = f"failed to create profile on ext service: {status}"
                cases.append(
                    {
                        "case": name,
                        "expected": expected,
                        "observed": observed,
                        "pass": False,
                        "raw": None,
                    }
                )
                print(f"[FAIL] {name}: {observed}")
                continue
            ext_profile_id = created["id"]
            result = run_check(
                service_or_err, ext_profile_id, proxy_body_template
            )
            api("DELETE", f"{service_or_err}/api/v1/profiles/{ext_profile_id}")
            chk = result.get("check") or {}
            got = chk.get("errorCode") if chk.get("status") == "failed" else (
                "SUCCESS" if chk.get("status") == "success" else None
            )
            passed = got == expected
            observed = json.dumps(
                {
                    "status": chk.get("status"),
                    "errorCode": chk.get("errorCode"),
                    "exitIpEndpoint": endpoint,
                }
            )
            cases.append(
                {
                    "case": name,
                    "expected": expected,
                    "observed": observed,
                    "pass": passed,
                    "raw": result,
                }
            )
            print(f"[{'PASS' if passed else 'FAIL'}] {name}: {observed}")
        finally:
            proc.kill()
            proc.wait(timeout=10)

    mock_bad.stop()
    mock_500.stop()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--service-url",
        default=os.environ.get("INTENT_BASE_SERVICE_URL", "http://127.0.0.1:17390"),
    )
    parser.add_argument(
        "--extended",
        action="store_true",
        help="Also run TLS_FAILED / EXIT_IP_FAILED / HTTP_FAILED cases",
    )
    args = parser.parse_args()
    service = args.service_url.rstrip("/")

    ts = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H-%M-%SZ")
    out_dir = ARTIFACT_ROOT / ts
    out_dir.mkdir(parents=True, exist_ok=True)

    proxy = ConnectProxy(PROXY_HOST, PROXY_PORT, PROXY_USER, PROXY_PASS)
    proxy.start()
    time.sleep(0.3)

    tls_proxy = None
    if args.extended:
        cert_file, key_file = find_tls_material()
        if cert_file and key_file:
            try:
                tls_proxy = TlsConnectProxy(
                    PROXY_HOST,
                    TLS_PROXY_PORT,
                    PROXY_USER,
                    PROXY_PASS,
                    cert_file,
                    key_file,
                )
                print(f"TLS proxy using {cert_file.name} on {TLS_PROXY_PORT}")
            except ssl.SSLError as exc:
                print(
                    f"TLS proxy cert load failed ({exc}); using TLS-alert fallback "
                    f"on {TLS_PROXY_PORT}",
                    file=sys.stderr,
                )
                tls_proxy = TlsRejectProxy(PROXY_HOST, TLS_PROXY_PORT)
        else:
            tls_proxy = TlsRejectProxy(PROXY_HOST, TLS_PROXY_PORT)
            print(
                "TLS proxy: no cert fixtures found, using TLS-alert fallback "
                f"on {TLS_PROXY_PORT}",
                file=sys.stderr,
            )
        tls_proxy.start()
        time.sleep(0.3)

    # Dedicated throwaway profile so we never pollute real ones.
    status, created = api(
        "POST",
        f"{service}/api/v1/profiles",
        {"name": f"proxy-gate-{ts}", "tags": ["proxy-gate"]},
    )
    if status >= 400 or not created:
        proxy.stop()
        print(f"failed to create profile: {status} {created}", file=sys.stderr)
        sys.exit(1)
    profile_id = created["id"]
    print("created throwaway profile", profile_id)

    cases = []

    def record(name, expected, proxy_body, expect_put_reject=False):
        result = run_check(service, profile_id, proxy_body)
        if expect_put_reject:
            got = None
            put_code = None
            if isinstance(result["putResponse"], dict):
                put_code = result["putResponse"].get("code") or result[
                    "putResponse"
                ].get("error")
            passed = result["putStatus"] >= 400
            observed = f"PUT {result['putStatus']} code={put_code}"
        else:
            chk = result.get("check") or {}
            got = chk.get("errorCode") if chk.get("status") == "failed" else (
                "SUCCESS" if chk.get("status") == "success" else None
            )
            passed = got == expected
            observed = json.dumps(
                {
                    "status": chk.get("status"),
                    "errorCode": chk.get("errorCode"),
                    "exitIp": chk.get("exitIp"),
                    "latencyMs": chk.get("latencyMs"),
                }
            )
        cases.append(
            {
                "case": name,
                "expected": expected,
                "observed": observed,
                "pass": passed,
                "raw": result,
            }
        )
        print(f"[{'PASS' if passed else 'FAIL'}] {name}: {observed}")

    record(
        "success_http_auth",
        "SUCCESS",
        {
            "proxyType": "http",
            "host": PROXY_HOST,
            "port": PROXY_PORT,
            "username": PROXY_USER,
            "password": PROXY_PASS,
            "bypassList": [],
        },
    )
    record(
        "auth_failed",
        "AUTH_FAILED",
        {
            "proxyType": "http",
            "host": PROXY_HOST,
            "port": PROXY_PORT,
            "username": PROXY_USER,
            "password": "wrong-password",
            "bypassList": [],
        },
    )
    record(
        "tcp_refused",
        "TCP_REFUSED",
        {"proxyType": "http", "host": "127.0.0.1", "port": 9, "bypassList": []},
    )
    record(
        "dns_failed",
        "DNS_FAILED",
        {
            "proxyType": "http",
            "host": unresolvable_host(),
            "port": 8080,
            "bypassList": [],
        },
    )
    record(
        "tcp_timeout",
        "TCP_TIMEOUT",
        {
            "proxyType": "http",
            "host": "10.255.255.1",
            "port": 8080,
            "bypassList": [],
        },
    )
    # Empty host / port 0 -> rejected at PUT time (config validation).
    record(
        "invalid_config",
        "INVALID_CONFIG(PUT 4xx)",
        {"proxyType": "http", "host": "", "port": 0, "bypassList": []},
        expect_put_reject=True,
    )

    success_proxy_body = {
        "proxyType": "http",
        "host": PROXY_HOST,
        "port": PROXY_PORT,
        "username": PROXY_USER,
        "password": PROXY_PASS,
        "bypassList": [],
    }

    if args.extended and tls_proxy is not None:
        record(
            "tls_failed",
            "TLS_FAILED",
            {
                "proxyType": "https",
                "host": PROXY_HOST,
                "port": TLS_PROXY_PORT,
                "username": PROXY_USER,
                "password": PROXY_PASS,
                "bypassList": [],
            },
        )
        run_extended_cases(cases, success_proxy_body)

    # Cleanup: drop proxy config + delete throwaway profile.
    api("DELETE", f"{service}/api/v1/profiles/{profile_id}/proxy")
    del_status, _ = api("DELETE", f"{service}/api/v1/profiles/{profile_id}")
    print("deleted throwaway profile ->", del_status)

    proxy.stop()
    if tls_proxy is not None:
        tls_proxy.stop()

    passed = sum(1 for c in cases if c["pass"])
    pending = {}
    if not args.extended:
        pending = {
            "TLS_FAILED": "pass --extended (TLS alert listener + proxyType=https)",
            "HTTP_FAILED": "pass --extended (mock 500 exit-IP endpoint)",
            "EXIT_IP_FAILED": "pass --extended (mock JSON without `ip`)",
        }
    report = {
        "checkedAt": datetime.now(timezone.utc).isoformat(),
        "serviceUrl": service,
        "profileId": profile_id,
        "localProxy": {
            "host": PROXY_HOST,
            "port": PROXY_PORT,
            "connectTunnels": proxy.connect_count,
            "authRejections": proxy.auth_failures,
        },
        "exitIpEndpoint": os.environ.get(
            "INTENT_BASE_PROXY_EXIT_IP_ENDPOINT", "https://api.ipify.org?format=json"
        ),
        "total": len(cases),
        "passed": passed,
        "extended": args.extended,
        "pendingCodes": pending,
        "cases": cases,
    }
    (out_dir / "proxy_gate_matrix.json").write_text(
        json.dumps(report, indent=2), encoding="utf-8"
    )

    lines = [
        "# Proxy gate — local matrix",
        "",
        f"- checkedAt: {report['checkedAt']}",
        f"- serviceUrl: {service}",
        f"- local CONNECT proxy: {PROXY_HOST}:{PROXY_PORT} "
        f"(tunnels={proxy.connect_count}, 407s={proxy.auth_failures})",
        f"- result: {passed}/{len(cases)} cases matched expected code",
        "",
        "| case | expected | observed | pass |",
        "| --- | --- | --- | --- |",
    ]
    for c in cases:
        lines.append(
            f"| {c['case']} | `{c['expected']}` | {c['observed']} | "
            f"{'✅' if c['pass'] else '❌'} |"
        )
    if pending:
        lines += [
            "",
            "## Optional extended matrix",
            "",
            "Re-run with `--extended` to cover `TLS_FAILED`, `EXIT_IP_FAILED`, "
            "and `HTTP_FAILED` (requires `target/release/profile-service.exe`).",
        ]
    (out_dir / "summary.md").write_text("\n".join(lines), encoding="utf-8")

    print("\nwrote", out_dir / "proxy_gate_matrix.json")
    print("wrote", out_dir / "summary.md")
    sys.exit(0 if passed == len(cases) else 2)


if __name__ == "__main__":
    main()
