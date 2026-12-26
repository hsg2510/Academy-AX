"""AX-RUN-01 real Docker smoke. Only generated test data, no Slack calls."""

import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from . import Sandbox, _docker


class Live(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.repo = Path(temporary.name).resolve()
        self.src = self.repo / "src"
        self.src.mkdir()
        (self.src / "main.py").write_text("print(42)")
        (self.src / "credential.py").write_text("PRIVATE")
        (self.repo / "host-only").write_text("SENTINEL")

    def test_research(self):
        with (
            patch.dict(os.environ, {"AX_TEST_SECRET": "EXAMPLE"}),
            Sandbox("research", self.repo) as box,
        ):
            _, cmd = _docker(["inspect", "--format", "{{json .Config.Cmd}}", box.name])
            self.assertEqual(json.loads(cmd), ["sleep", "3600"])
            _, raw = _docker(["inspect", "--format", "{{json .HostConfig}}", box.name])
            config = json.loads(raw)
            self.assertFalse(config["Binds"])
            self.assertEqual(config["NetworkMode"], "none")
            self.assertEqual(config["PidsLimit"], 64)
            self.assertEqual(config["Memory"], 384 * 1024 * 1024)
            self.assertEqual(config["NanoCpus"], 1_000_000_000)
            self.assertEqual(set(config["Tmpfs"]), {"/tmp", "/work"})
            self.assertTrue(config["ReadonlyRootfs"])
            _, mounts = _docker(["inspect", "--format", "{{json .Mounts}}", box.name])
            self.assertFalse(json.loads(mounts))
            check = f"""set -eu
test "$(id -u)" = 10002
test ! -e {self.repo}/host-only
test ! -e src/credential.py
test ! -e /var/run/docker.sock
test -z "${{AX_TEST_SECRET-}}"
python -c 'import socket,errno; assert socket.socket(socket.AF_INET, socket.SOCK_DGRAM).connect_ex(("192.0.2.1", 80))==errno.ENETUNREACH'
grep -Eq '^CapEff:[[:space:]]+0+$' /proc/self/status
grep -Eq '^NoNewPrivs:[[:space:]]+1' /proc/self/status
grep -Eq '^Seccomp:[[:space:]]+2' /proc/self/status
grep -Eq ' / [^ ]* ro,' /proc/mounts
test "$(node -p '40+2')" = 42
python src/main.py >/tmp/state"""
            self.assertEqual(box.run(check), "exit=0\n")
            self.assertEqual(box.run("cat /tmp/state"), "exit=0\n42\n")
            self.assertNotIn("exit=0", box.run("echo bad > src/main.py"))
            self.assertNotIn("exit=0", box.run("touch /etc/test"))
            self.assertFalse(box.patch())

    def test_engineering(self):
        with Sandbox("engineering", self.repo) as box:
            self.assertEqual(
                box.run(
                    "test ! -e /tmp/state && echo 'print(43)' >src/main.py && echo 'const n=1' >src/n.ts"
                ),
                "exit=0\n",
            )
            self.assertEqual(box.run("python src/main.py"), "exit=0\n43\n")
            report = box.patch()
            self.assertIn("+print(43)", report)
            self.assertIn("+++ b/src/n.ts", report)
            subprocess.run(["git", "apply", "--check"], input=report.encode(), cwd=self.repo, check=True)
            self.assertEqual((self.src / "main.py").read_text(), "print(42)")
            self.assertFalse((self.src / "n.ts").exists())
            self.assertEqual(box.run("ln -s /etc/passwd src/link.py"), "exit=0\n")
            with self.assertRaises(RuntimeError):
                box.patch()

    def test_removal(self):
        for command, label in (("sleep 10", "timeout"), ("yes", "output limit")):
            with patch("team.sandbox.TIMEOUT", 1), Sandbox("ux", self.repo) as box:
                name = box.name
                with self.assertRaisesRegex(RuntimeError, label):
                    box.run(command)
                with self.assertRaises(RuntimeError):
                    box.run("echo nope")
                _, found = _docker(["ps", "-a", "--filter", "name=" + name, "-q"])
                self.assertFalse(found.strip())
