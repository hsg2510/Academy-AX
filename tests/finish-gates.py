"""Exercise the finish command against disposable gate programs and a real Git worktree."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
STEPS = ["check", "test", "e2e", "ade qa check", "sync"]
PNPM = """#!/usr/bin/env python3
from pathlib import Path
import os, sys
step = " ".join(arg for arg in sys.argv[1:] if arg != "--silent")
with open("runs", "a") as out:
    print(step, file=out)
if step == os.getenv("FAIL"):
    sys.exit(5)
if step == "ade qa check":
    print(os.environ["REPORT"])
    if "EDIT" in os.environ:
        Path(os.environ["EDIT"]).write_text("modified")
"""
SYNC = """
import os, sys
import finish
assert finish.fingerprint() == os.environ["AX_MAP_GATE"]
with open("runs", "a") as out:
    print("sync", file=out)
if os.getenv("FAIL") == "sync":
    sys.exit(1)
"""


class Finish(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        for folder in ("scripts/code-map", "team", "docs/specs"):
            (self.root / folder).mkdir(parents=True)
        (self.root / "pnpm").write_text(PNPM)
        (self.root / "pnpm").chmod(0o700)
        (self.root / "scripts/code-map/sync.py").write_text(SYNC)
        shutil.copyfile(ROOT / "scripts/code-map/finish.py", self.root / "scripts/code-map/finish.py")
        (self.root / "team/code.py").write_text("item = 1")
        (self.root / ".gitignore").write_text("runs\n")
        self.env = {k:v for k,v in os.environ.items() if not k.startswith("GIT_")}
        self.env.update(PATH=str(self.root) + os.pathsep + os.environ["PATH"], REPORT='{"ready":true,"blockers":[]}')
        for args in (["init", "-q"], ["add", "."], ["-c","user.name=test","-c","user.email=test@example.org","commit","-qm","test"]):
            subprocess.run(["git", *args], cwd=self.root, env=self.env, check=True)

    def execute(self, expected, ok=False, **env):
        (self.root / "runs").write_text("")
        run = subprocess.run([sys.executable, "-B", "scripts/code-map/finish.py"], env={**self.env, **env},
                             cwd=self.root, capture_output=True, text=True)
        self.assertEqual((self.root / "runs").read_text().splitlines(), expected, run.stderr)
        self.assertEqual(run.returncode == 0, ok, run.stderr)

    def test_success(self):
        self.execute(STEPS, True, EDIT="docs/code-map.html")

    def test_failure(self):
        for idx, name in enumerate(STEPS):
            with self.subTest(step=name):
                self.execute(STEPS[:idx+1], FAIL=name)

    def test_qa(self):
        for report in ('{"ready":false}', '{}', '{"ready":"true"}', 'not JSON',
                       '{"ready":true,"blockers":["unresolved"]}'):
            with self.subTest(report=report):
                self.execute(STEPS[:-1], REPORT=report)

    def test_changed_during_qa(self):
        for name in ("team/code.py", "docs/specs/new.md"):
            with self.subTest(name=name):
                self.execute(STEPS[:-1], EDIT=name)


if __name__ == "__main__":
    unittest.main()
