"""AX-HERMES-06 — the project copy has distinct source and validation scopes."""

import json
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

from . import Sandbox


class Project(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name).resolve()

    def put(self, name, body="pass\n"):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(body)
        return path

    def test_access(self):
        self.put("team/runtime.py")
        self.put("team/test_runtime.py")
        self.put("docs/specs/test.md")
        self.put("team/skills/review/SKILL.md")
        self.put("package.json", "{}")
        self.put("team/slack.json")
        self.put("team/random.txt")
        self.put("team/data/local.py")
        self.put("team/design/assets/local.txt")
        self.put("team/roles/local.md")
        self.put("team/skills/review/hidden.md")
        (self.root / "team/linked.py").symlink_to(self.root / "team/runtime.py")
        for key, path in (
            ("API_KEY", "team/data.py"),
            ("token", "team/source.py"),
            ("password", "team/test_private_data.py"),
        ):
            self.put(path, f"{key} = 'not-public'")
        self.put("team/budget.py", "token = _deadline.set(0)")
        self.put("team/roles/config.yaml", "secret" + ": not-public")
        self.put("docs/internal.md")
        with patch("team.sandbox.IMAGE") as image, patch("team.sandbox._docker") as cli:
            image.read_text.return_value = "sha256:" + "1" * 64
            for role in ("research", "engineering"):
                with Sandbox(role, self.root):
                    payload = json.loads(cli.call_args.kwargs["payload"])
                    expected = {
                        "team/runtime.py",
                        "team/test_runtime.py",
                        "docs/specs/test.md",
                        "team/skills/review/SKILL.md",
                        "package.json",
                        "team/budget.py",
                    }
                    self.assertEqual(set(payload), expected if role == "engineering" else set())

    def test_validation_excluded_from_patch(self):
        self.put("team/runtime.py")
        self.put("package.json", "{}")
        with patch("team.sandbox.IMAGE") as image, patch("team.sandbox._docker") as cli:
            image.read_text.return_value = "sha256:" + "1" * 64
            with Sandbox("engineering", self.root) as box:
                cli.return_value = 0, json.dumps({"team/runtime.py": "print('hello')\n"})
                result = box.patch()
                self.assertIn("+++ b/team/runtime.py", result)
                self.assertNotIn("package.json", result)
                for path in ["package.json", "docs/specs/a.md", "team/../stolen.py", "team/.env"]:
                    cli.return_value = 0, json.dumps({path: "change"})
                    with self.assertRaises(ValueError):
                        box.patch()

    def test_symlink_ancestor(self):
        self.put("outside/specs/read.md")
        (self.root / "docs").symlink_to(self.root / "outside")
        with patch("team.sandbox.IMAGE") as image, patch("team.sandbox._docker") as cli:
            image.read_text.return_value = "sha256:" + "1" * 64
            with Sandbox("engineering", self.root):
                self.assertEqual(json.loads(cli.call_args.kwargs["payload"]), {})

    def test_service_credentials(self):
        from .source import changes, snapshot

        name = "team/adapter.py"
        for prefix in ("xapp-1-", "xoxb-", "gho_", "ghp_", "ghu_", "ghs_", "ghr_", "github_pat_"):
            with self.subTest(prefix=prefix):
                body = f'AX_SECRETARY_APP = "{prefix}{"a" * 32}"'
                self.put(name, body)
                self.assertFalse(snapshot(self.root, engineering=True, support=True))
                with self.assertRaises(ValueError):
                    changes({}, {name: body}, engineering=True)

    def test_project_self_contained(self):
        from .source import snapshot

        copy = snapshot(Path(__file__).resolve().parents[2], engineering=True, support=True)
        for name in (
            "team/__main__.py",
            "team/sandbox/source.py",
            "team/sandbox/test_project.py",
            "team/runtime.py",
            "team/invoke.py",
            "team/slack/__init__.py",
            "team/roles/secretary.md",
            "team/roles/config.yaml",
            "team/skills/ax-work/SKILL.md",
            "team/test_team.py",
            "team/test_runtime.py",
            "docs/specs/agent-runtime.md",
            "team/slack/apps/secretary.json",
            "package.json",
            "pnpm-lock.yaml",
            "scripts/team",
            "scripts/eslint/max-lines-per-class.mjs",
        ):
            self.assertIn(name, copy.keys())


class MapInputs(unittest.TestCase):
    """AX-HERMES-07 The real map and a bounded reference tree accompany only Engineering."""

    def test_listener_without_map_pins_in_generic_support(self):
        """AX-RUN-11 The map verifier and its file list must come from the same version."""
        from . import source

        repo = Path(__file__).resolve().parents[2]
        pins = "team/sandbox/map-pins.json"
        with patch.object(source, "SUPPORT", source.SUPPORT - {pins}):
            copy = source.snapshot(repo, engineering=True, support=True)
            self.assertEqual(copy[pins], (repo / pins).read_text())
            self.assertIn("docs/code-map.html", copy.keys())
            self.assertNotIn(pins, source.snapshot(repo, support=True).keys())
            self.assertFalse(source.allowed(pins, engineering=True))

    def test_missing_or_changed_map_pins_stop_before_docker(self):
        """AX-RUN-11 A stale list can be fixed, but absent or changed pins must fail."""
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch("team.sandbox.IMAGE") as image,
            patch("team.sandbox._docker") as docker,
        ):
            image.read_text.return_value = "sha256:" + "1" * 64
            root = Path(tmp).resolve()
            files = self._inputs()
            pins = root / "team/sandbox/map-pins.json"
            for name, text in files.items():
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                if path != pins:
                    path.write_text(text)
            for content in (None, '{"html":"changed"}'):
                if content:
                    pins.write_text(content)
                with self.assertRaisesRegex(ValueError, "missing or changed pins") as failed:
                    with Sandbox("engineering", root):
                        self.fail("invalid project reached container")
                self.assertEqual(type(failed.exception).__name__, "MapPinsMismatch")
            docker.assert_not_called()

    def test_missing_generator_module(self):
        """AX-RUN-11 A file excluded during scanning must not leave an unusable copy."""
        from . import source

        repo = Path(__file__).resolve().parents[2]
        clean = source.clean
        with patch.object(
            source, "clean", lambda text, name: name != "scripts/code-map/explain.py" and clean(text, name)
        ):
            with self.assertRaisesRegex(ValueError, "incomplete code map"):
                source.snapshot(repo, engineering=True, support=True)

    def test_full_project(self):
        from .source import TOTAL, snapshot

        repo = Path(__file__).resolve().parents[2]
        source = snapshot(repo, engineering=True, support=True)
        revision = (repo / "scripts/code-map/revision").read_text().strip()
        path = f".ade/code-map/{revision}.json"
        for name in (
            "scripts/code-map/build.py",
            "scripts/code-map/explain.py",
            "scripts/code-map/flows.py",
            "scripts/code-map/narrative.py",
            "scripts/code-map/sandbox.json",
            "team/sandbox/map-pins.json",
            "scripts/code-map/changes.py",
        ):
            self.assertIn(name, source.keys())
            self.assertEqual(source[name], (repo / name).read_text())
        archive = "scripts/code-map/reviewed.zip"
        self.assertNotIn(archive, source)
        if repo == Path("/work/repo"):
            self.assertEqual(source["docs/code-map.html"], (repo / "docs/code-map.html").read_text())
        else:
            from .code_map import attach

            files = self._inputs()
            files["scripts/code-map/core.json"] = "local change"
            with tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp).resolve()
                (root / archive).parent.mkdir(parents=True)
                (root / archive).write_bytes((repo / archive).read_bytes())
                # The host need not have a live HTML file at all.
                attach(root, files)
            with zipfile.ZipFile(repo / archive) as reviewed:
                for name in (
                    "docs/code-map.html",
                    "scripts/code-map/template.html",
                    "scripts/code-map/core.json",
                    "scripts/code-map/knowledge.json",
                    "scripts/code-map/special.json",
                ):
                    self.assertEqual(source[name], reviewed.read(name).decode())
                    self.assertEqual(files[name], source[name])
        self.assertNotIn(path, source)
        from .code_map import _reference
        baseline = json.loads(_reference(source["docs/code-map.html"]))
        self.assertIn("team/invoke.py", baseline.keys())
        self.assertTrue(all(k.startswith(("team/", "docs/specs/")) for k in baseline))
        self.assertLessEqual(sum(len(text.encode()) for text in source.values()), TOTAL)
        self.assertFalse(any(k.startswith(".git/") for k in source))
        for other in (snapshot(repo), snapshot(repo, engineering=True)):
            self.assertNotIn(path, other.keys())
            self.assertNotIn("docs/code-map.html", other.keys())

    def test_tampering(self):
        from .source import snapshot

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            (root / "docs").mkdir()
            (root / "scripts/code-map").mkdir(parents=True)
            (root / "docs/code-map.html").write_text("unexpected")
            (root / "scripts/code-map/revision").write_text("a" * 40)
            (root / "scripts/code-map/build.py").write_text("print(1)")
            with self.assertRaises(ValueError):
                snapshot(root, engineering=True, support=True)

    def test_missing_pins(self):
        """AX-CODE-06 Reject an incomplete or altered validation copy before starting Docker."""
        from .code_map import attach, REVISION, REFERENCE

        repo = Path(__file__).resolve().parents[2]
        files = {
            "scripts/code-map/revision": REVISION,
            "scripts/code-map/sandbox.json": json.dumps(dict(revision=REVISION, sha256=REFERENCE)),
        }
        for extra in ({}, {"team/sandbox/map-pins.json": '{"html": "changed"}'}):
            with self.assertRaisesRegex(ValueError, "missing or changed pins"):
                attach(repo, {**files, **extra})

    def _inputs(self):
        from .code_map import PINS, REVISION, REFERENCE

        return {
            "team/sandbox/map-pins.json": json.dumps(PINS),
            "scripts/code-map/revision": REVISION,
            "scripts/code-map/sandbox.json": json.dumps(dict(revision=REVISION, sha256=REFERENCE)),
        }

    def test_changed_html_not_allowed(self):
        from .code_map import attach

        with patch("team.sandbox.code_map._read", return_value=b"changed"):
            with self.assertRaisesRegex(ValueError, "input mismatch"):
                attach(Path("/work/repo"), self._inputs())

    def test_reviewed_archive(self):
        """AX-CODE-09 A missing or tampered archive never falls back to the live HTML."""
        from .code_map import attach

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            archive = root / "scripts/code-map/reviewed.zip"
            archive.parent.mkdir(parents=True)
            files = self._inputs()
            original = files.copy()
            with self.assertRaisesRegex(ValueError, "missing or linked"):
                attach(root, files)
            archive.write_bytes(b"changed")
            with patch("zipfile.ZipFile", side_effect=AssertionError("unverified archive")):
                with self.assertRaisesRegex(ValueError, "archive mismatch"):
                    attach(root, files)
            self.assertEqual(files, original)
