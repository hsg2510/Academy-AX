"""Channel-local history. No remotes, application repository, or global Git identity."""

import re
import subprocess
from pathlib import Path


class Versions:
    def __init__(self, vault: Path):
        self.home = vault.parent / "history.git"
        self.vault = vault.resolve()
        if self.home.is_symlink() or vault.is_symlink():
            raise ValueError("unsafe history path")
        if not self.home.exists():
            self.git("init", "--bare", "--initial-branch=main", str(self.home))

    def git(self, *args):
        env = dict(
            PATH="/usr/bin:/bin",
            HOME=str(self.home.parent),
            GIT_CONFIG_NOSYSTEM="1",
            GIT_CONFIG_GLOBAL="/dev/null",
            GIT_LITERAL_PATHSPECS="1",
        )
        flags = [
            "-c",
            "core.hooksPath=/dev/null",
            "-c",
            "user.name=Academy AX",
            "-c",
            "user.email=wiki@localhost",
            "-c",
            "core.quotePath=false",
        ]
        if args[0] != "init":
            flags += ["--git-dir=" + str(self.home), "--work-tree=" + str(self.vault)]
        return subprocess.run(
            ["git", *flags, *args], cwd=self.vault, env=env, check=True, capture_output=True
        ).stdout

    def save(self):
        paths = [
            p.relative_to(self.vault)
            for p in self.vault.rglob("*.md")
            if p.is_file()
            and p.resolve() == p
            and p.stat().st_nlink == 1
            and all(not part.startswith(".") for part in p.relative_to(self.vault).parts)
        ]
        self.git("read-tree", "--empty")
        for start in range(0, len(paths), 100):
            self.git("add", "-f", "--", *paths[start : start + 100])
        tree = self.git("write-tree").strip().decode()
        if self.git("for-each-ref", "refs/heads/main"):
            if tree == self.git("rev-parse", "HEAD^{tree}").strip().decode():
                return self.git("rev-parse", "HEAD").strip().decode()
        self.git("commit", "--allow-empty", "-m", "Academy-AX wiki snapshot")
        return self.git("rev-parse", "HEAD").strip().decode()

    def history(self):
        return self.git("log", "-20", "--format=%H %cI %s").decode()

    def restore(self, rev, destination):
        if not re.fullmatch("[0-9a-f]{40}", rev) or destination.exists():
            raise ValueError("specify full revision and new path")
        paths = self.git("ls-tree", "-rz", "--name-only", rev).decode().split("\0")
        destination.mkdir(mode=0o700)
        for name in filter(None, paths):
            target = destination / name
            if not target.resolve().is_relative_to(destination.resolve()) or target.suffix != ".md":
                raise ValueError("invalid history entry")
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(self.git("show", rev + ":" + name))
