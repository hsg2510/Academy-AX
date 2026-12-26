"""Public HTTPS with address pinning. Slack token use has its own no-redirect boundary."""

import ipaddress
import re
import socket
import ssl
import time
from http.client import HTTPSConnection
from urllib.parse import parse_qsl, quote, urljoin, urlsplit

MAX_BYTES = 32 * 1024 * 1024


def _public(address):
    ip = ipaddress.ip_address(address)
    if not ip.is_global or ip.is_multicast or ip.is_reserved or ip.is_loopback:
        raise ValueError("private address")
    if ip.version == 6 and (ip.ipv4_mapped or ip.sixtofour or ip.teredo):
        raise ValueError("tunnel address")


def _validate(url):
    if len(url) > 4096 or re.search(r"[\\<>\s\x00-\x1f\x7f]", url):
        raise ValueError("invalid URL")
    parts = urlsplit(url)
    host = parts.hostname or ""
    if parts.scheme != "https" or parts.port not in (443, None) or "@" in parts.netloc or "%" in host:
        raise ValueError("expected public https")
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        if "." not in host or host.rstrip(".").endswith((".local", ".internal", ".localhost")):
            raise ValueError("private name")
    else:
        _public(str(address))
    return parts


class _Pinned(HTTPSConnection):
    def connect(self):
        results = socket.getaddrinfo(self.host, 443, type=socket.SOCK_STREAM)
        for _, _, _, _, address in results:
            _public(address[0])
        for family, kind, proto, _, address in results:
            sock = socket.socket(family, kind, proto)
            sock.settimeout(self.timeout)
            try:
                sock.connect(address)
            except OSError:
                sock.close()
                continue
            self.sock = self._context.wrap_socket(sock, server_hostname=self.host)
            return
        raise OSError("unreachable")


def _request(parts, token=""):
    host = parts.hostname.encode("idna").decode()
    conn = _Pinned(host, timeout=12, context=ssl.create_default_context())
    path = quote(parts.path or "/", safe="/;,:@%=-!$&'()*+~")
    if parts.query:
        path += "?" + quote(parts.query, safe="/;,:@%=-!$&'()*+~?")
    headers = {"User-Agent": "Academy-AX/1.0", "Accept-Encoding": "identity"}
    if token:
        headers["Authorization"] = "Bearer " + token
    try:
        conn.request("GET", path, headers=headers)
        response = conn.getresponse()
        if response.status != 200:
            return response.status, response.getheader("Location"), "", b""
        if (
            response.getheader("Content-Encoding", "identity") != "identity"
            or int(response.getheader("Content-Length", "0")) > MAX_BYTES
        ):
            raise ValueError("unsupported transfer")
        start = time.monotonic()
        payload = bytearray()
        while True:
            block = response.read1(65536)
            if not block:
                break
            payload.extend(block)
            if len(payload) > MAX_BYTES or time.monotonic() - start > 45:
                raise ValueError("oversize or timeout")
        if response.getheader("Content-Length") and int(response.getheader("Content-Length")) != len(
            payload
        ):
            raise ValueError("partial download")
        return 200, None, response.getheader("Content-Type", ""), bytes(payload)
    finally:
        conn.close()


def fetch(url):
    for _ in range(5):
        parts = _validate(url)
        fields = parse_qsl(
            parts.query + "&" + parts.fragment, keep_blank_values=True, max_num_fields=100
        )
        if any(
            re.search(r"token|secret|password|session|signature|api[-_]?key|credential|^sig$", key, re.I)
            for key, _ in fields
        ):
            raise ValueError("private links are not allowed")
        status, target, kind, data = _request(parts)
        if status == 200:
            return kind, data
        if status not in (301, 302, 303, 307, 308) or not target:
            raise ValueError("unavailable")
        url = urljoin(url, target)
    raise ValueError("redirect limit")


def slack_get(url, token):
    parts = _validate(url)
    api = parts.hostname == "slack.com" and parts.path == "/api/files.info"
    download = parts.hostname == "files.slack.com" and parts.path.startswith("/files-pri/")
    if not token or not (api or download):
        raise ValueError("untrusted Slack destination")
    status, _, kind, data = _request(parts, token)
    if status != 200:
        raise PermissionError("Slack file inaccessible")
    return kind, data
