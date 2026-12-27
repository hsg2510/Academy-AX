"""Install only this user's Academy-AX map watcher, independent of a terminal."""
import argparse
import os
import plistlib
import shutil
import subprocess
from pathlib import Path

LABEL = "local.academy-ax.code-map"
ROOT = Path(__file__).resolve().parents[2]
HOME = Path.home()
STATE = HOME / "Library/Application Support/Academy-AX/code-map"
PLIST = HOME / "Library/LaunchAgents" / (LABEL + ".plist")
DOMAIN = f"gui/{os.getuid()}"
LOG = HOME / "Library/Logs" / (LABEL + ".log")


def launch(*args, check=True):
    return subprocess.run(["/bin/launchctl", *args], check=check)


def stop():
    if PLIST.exists():
        config = plistlib.loads(PLIST.read_bytes())
        if config.get("Label") != LABEL or config["ProgramArguments"][-1] != str(ROOT):
            raise SystemExit("Another checkout owns this watcher")
        launch("bootout", DOMAIN + "/" + LABEL, check=False)


def install():
    STATE.mkdir(mode=0o700, parents=True, exist_ok=True)
    PLIST.parent.mkdir(parents=True, exist_ok=True)
    LOG.parent.mkdir(parents=True, exist_ok=True)
    # A branch switch must not execute a different Python program in the background.
    executable = STATE / "build.py"
    for name in ("build.py", "narrative.py", "flows.py", "explain.py", "changes.py"):
        shutil.copyfile(ROOT / "scripts/code-map" / name, STATE / name)
    python = HOME / ".local/share/academy-ax/hermes/.venv/bin/python"
    if not python.is_file():
        python = Path("/usr/bin/python3")
    config = dict(
        Label=LABEL,
        ProgramArguments=[str(python), "-IB", str(executable), "--ai", "--watch", str(ROOT)],
        RunAtLoad=True,
        KeepAlive=True,
        ProcessType="Background",
        StandardErrorPath=str(LOG),
        StandardOutPath=str(LOG),
    )
    PLIST.write_bytes(plistlib.dumps(config))
    launch("bootstrap", DOMAIN, str(PLIST))
    print(LOG)


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["install", "remove", "status"])
    action = parser.parse_args().action
    if action == "status":
        launch("print", DOMAIN + "/" + LABEL)
    else:
        stop()
        if action == "install":
            install()
        else:
            PLIST.unlink(missing_ok=True)
            for name in ("build.py", "narrative.py", "flows.py", "explain.py", "changes.py"):
                (STATE / name).unlink(missing_ok=True)
