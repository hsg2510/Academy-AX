"""AX-RUN-01 deterministic boundaries on the host. See smoke for a live daemon."""

import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from . import Sandbox, options
from .source import changes, snapshot


class Safety(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name).resolve()
        self.src = self.root / "src"
        self.src.mkdir()

    def test_snapshot(self):
        """AX-RUN-01 only intentional public sources."""
        (self.src / "app.py").write_text("print(42)")
        (self.src / ".env").write_text("NO")
        (self.src / "keys.py").write_text("API_KEY = 'sample-value'")
        (self.src / "credential.py").write_text("NO")
        (self.src / "exec.py").write_text("NO")
        (self.src / "exec.py").chmod(0o755)
        (self.root / "personal.py").write_text("NO")
        (self.src / "outside.py").symlink_to(self.root / "personal.py")
        (self.root / "tests").symlink_to(self.root)
        self.assertEqual(snapshot(self.root), {"src/app.py": "print(42)"})

    def test_policy(self):
        """AX-RUN-01 no host mount, network, privilege, timeout fallback."""
        flags = options("test", "research", "IMAGE")
        for part in (
            "--read-only",
            "--cap-drop=ALL",
            "--network=none",
            "--security-opt=no-new-privileges",
            "--pull=never",
            "--pids-limit=64",
        ):
            self.assertIn(part, flags)
        self.assertFalse(set(flags) & {"--privileged", "-v", "--mount", "--device"})
        with self.assertRaises(ValueError):
            Sandbox("root", self.root)
        with patch("team.sandbox._docker", side_effect=RuntimeError()) as call:
            with self.assertRaises(RuntimeError), Sandbox("engineering", self.root) as box:
                box.run("echo HOST")
            self.assertNotIn("echo HOST", repr(call.call_args_list))

    def test_change_policy(self):
        """AX-RUN-01 report paths and text never blindly trusted."""
        before = {"src/a.py": "pass"}
        for target in (
            "../test.py",
            "src/.env",
            "team/a.py",
            "src/a.py\n+++ b/b.py",
            "src/../../app/x.ts",
            "src/.gitignore",
            "src/config.json",
            "/src/app.ts",
        ):
            with self.assertRaises(ValueError, msg=target):
                changes(before, {target: "unsafe"})
        with self.assertRaises(ValueError):
            changes(before, {"src/a.py": "\0"})
        self.assertIn("+++ b/src/a.py", changes(before, {"src/a.py": "print(1)\n"}))
        self.assertIn("+++ /dev/null", changes(before, {}))
        self.assertFalse(changes(before, before))
        self.assertFalse(Sandbox("research", self.root).patch())

    def test_untrusted_source(self):
        """AX-RUN-01 hard links, generated trees and ambiguous patches."""
        import os

        file = self.src / "good.ts"
        file.write_text("export const n=1")
        os.link(file, self.src / "hard.ts")
        generated = self.src / "node_modules"
        generated.mkdir()
        (generated / "third.ts").write_text("third")
        (self.src / "large.ts").write_bytes(b"x" * (128 * 1024 + 1))
        self.assertEqual(snapshot(self.root), {})
        for data in ("API_KEY='demo'", "a\rb", "a\x1b[1m", "a\u2028b", "x" * 131073):
            with self.assertRaises(ValueError):
                changes({}, {"src/test.py": data})

    def test_cli_failure_and_close(self):
        """AX-RUN-01 never fall back to a local shell after errors or timeouts."""
        with patch("team.sandbox.IMAGE") as image, patch("team.sandbox._docker") as cli:
            image.read_text.return_value = "sha256:" + "a" * 64
            cli.side_effect = [(0, ""), (0, ""), RuntimeError("sandbox timeout"), (0, "")]
            with Sandbox("engineering", self.root) as box:
                name = box.name
                with self.assertRaisesRegex(RuntimeError, "sandbox timeout"):
                    box.run("echo LOCAL")
                with self.assertRaises(RuntimeError):
                    box.run("echo LOCAL")
            self.assertEqual(cli.call_count, 4)
            self.assertEqual(
                cli.call_args_list[2].args[0],
                ["exec", "--workdir", "/work/repo", name, "/bin/sh", "-c", "echo LOCAL"],
            )
            self.assertEqual(cli.call_args_list[3].args[0], ["rm", "--force", name])
