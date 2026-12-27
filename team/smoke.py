"""Real Hermes with a local, synthetic Chat Completions endpoint."""

import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread

from .model import Hermes
from .profiles import initialize


class Local(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        self.send_error(404)

    def do_POST(self):
        if self.path != "/v1/chat/completions":
            self.send_error(404)
            return
        request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if request.get("tools"):
            self.send_error(400)
            return
        message = dict(role="assistant", content="검증 완료")
        response = json.dumps(
            dict(
                id="chatcmpl-test",
                object="chat.completion",
                created=1,
                model="sample",
                choices=[dict(index=0, message=message, finish_reason="stop")],
                usage=dict(prompt_tokens=9, completion_tokens=2, total_tokens=11),
            )
        ).encode()
        if request.get("stream"):
            stream = json.loads(response)
            stream["object"] += ".chunk"
            stream["choices"][0]["delta"] = stream["choices"][0].pop("message")
            response = ("data: " + json.dumps(stream) + "\n\ndata: [DONE]\n\n").encode()
        self.send_response(200)
        self.send_header(
            "Content-Type", "text/event-stream" if request.get("stream") else "application/json"
        )
        self.send_header("Content-Length", str(len(response)))
        self.end_headers()
        self.wfile.write(response)


if __name__ == "__main__":
    with TemporaryDirectory() as tmp, ThreadingHTTPServer(("127.0.0.1", 0), Local) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        initialize(Path(tmp))
        model = Hermes(
            Path(tmp),
            dict(
                AX_KEY="fake", AX_MODEL="sample", AX_URL=f"http://127.0.0.1:{server.server_port}/v1"
            ),
        )
        if model("secretary", "샘플") != "검증 완료":
            raise ValueError("smoke failed")
        server.shutdown()
        print("Hermes OK (local mock model)")
