"""Single-use loopback setup. Never echo submitted values or request paths."""

import json
import re
import secrets
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Event
from urllib.parse import parse_qs


def setup(keys, target):
    path = "/" + secrets.token_hex(24)
    done = Event()
    fields = "".join(
        f'<label>{k}<input name="{k}" type="password" required autocomplete="off"></label>' for k in keys
    )
    html = f"""<!doctype html><html lang="ko"><meta charset="utf-8"><title>Academy-AX · Slack</title>
    <style>body{{margin:5vh auto;max-width:560px;font:16px system-ui;color:#18233a;background:#f7f9fc}}
    form{{background:white;padding:32px;border-radius:16px}}label{{font:13px monospace;color:#344762}}
    input,button{{display:block;width:100%;box-sizing:border-box;padding:10px;border:1px solid #ccd5e0;
    border-radius:6px;margin:6px 0 16px}}button{{background:#144cb3;color:white;font-weight:bold}}</style>
    <h1>Academy-AX · Slack 연결</h1><p>이 Mac의 팀 전용 폴더에 저장하고 입력 창을 닫습니다.</p>
    <form method="post" autocomplete="off">{fields}<button>이 Mac에 저장</button></form></html>"""

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def respond(self, content):
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Referrer-Policy", "same-origin")
            self.send_header(
                "Content-Security-Policy",
                "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
            )
            self.end_headers()
            self.wfile.write(content.encode())

        def allowed(self):
            return self.path == path and self.headers.get("Host") == host and not done.is_set()

        def do_GET(self):
            if self.allowed():
                return self.respond(html)
            self.send_error(404)

        def do_POST(self):
            if not self.allowed() or self.headers.get("Origin") != "http://" + host:
                return self.send_error(403)
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 8192:
                return self.send_error(400)
            data = parse_qs(self.rfile.read(size).decode())
            values = {k: data.get(k, [""])[0].strip() for k in keys}
            for k, v in values.items():
                if not re.fullmatch(("xapp-" if k.endswith("APP") else "xoxb-") + r"[a-zA-Z0-9_-]+", v):
                    return self.send_error(400)
            if len(set(values.values())) != len(keys):
                return self.send_error(400)
            with target.open("x") as out:
                json.dump(values, out)
            self.respond("저장했습니다.")
            done.set()

    if target.exists():
        raise ValueError("이미 등록된 토큰이 있습니다.")
    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        host = f"127.0.0.1:{server.server_port}"
        server.timeout = 0.25
        print("http://" + host + path, flush=True)
        end = time.monotonic() + 1800
        while not done.is_set() and time.monotonic() < end:
            server.handle_request()
