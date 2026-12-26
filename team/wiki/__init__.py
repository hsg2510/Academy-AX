"""Channel-local wiki. Rebuild only pages still owned by this projector."""

import json
import re
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import Optional

from team.contracts import Model
from team.knowledge import Source

from . import notes, synthesis, timeline


def _write(path, text):
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with NamedTemporaryFile(mode="w", encoding="utf-8", delete=False, dir=path.parent) as f:
        f.write(text)
    Path(f.name).replace(path)


class Wiki:
    def __init__(self, vault: Path, cache: Path):
        self.vault = vault.parent.resolve() / vault.name
        self.state = cache.parent.resolve() / cache.name / "wiki/state.json"
        if self.state.resolve() != self.state or self.vault.resolve() != self.vault:
            raise ValueError("위키 경로를 확인하세요.")

    def _load(self):
        return json.loads(self.state.read_text()) if self.state.is_file() else {}

    def _path(self, name):
        path = self.vault / (name + ".md")
        if path.resolve() != path or self.vault not in path.parents or ".." in path.parts:
            return None
        return path

    def _apply(self, pages, old):
        owned = {}
        conflicts = 0
        for name in sorted(set(pages) | set(old)):
            path = self._path(name)
            if path is None or (path.exists() and not path.is_file()):
                conflicts += 1
                continue
            previous = notes.digest(path.read_text()) if path.exists() else None
            if previous and old.get(name) != previous:
                conflicts += 1
                continue
            if name not in pages:
                if previous:
                    path.unlink()
                continue
            owned[name] = notes.digest(pages[name])
            if owned[name] != previous:
                _write(path, pages[name])
        return owned, conflicts

    def build(self, sources: list[Source], model: Optional[Model] = None, *, automatic=False) -> dict:
        state = self._load()
        events = []
        eligible = []
        for source in sources:
            if not re.fullmatch(r"[A-Za-z0-9_.-]+", source.key) or not re.fullmatch(
                r"[a-z]+", source.kind
            ):
                raise ValueError("잘못된 위키 자료 경로")
            marker = timeline.event(source)
            if marker:
                events.append(marker)
            elif source.kind not in ("draft", "approved") and source.text.strip():
                eligible.append(source)
        events.sort(key=lambda e: (timeline.stamp(e["ts"]), e["uid"]))
        failures = dict(state.get("failures", {}))
        eligible, aliases = notes.sections(eligible)
        extracted, stats = notes.collect(eligible, state.get("notes", {}), model, failures, automatic)
        pending = {notes.fingerprint(s) for s in eligible} - set(extracted)
        failures = {k: v for k, v in failures.items() if k in pending}
        pages, visible = timeline.render(events)
        stats["deduplicated"] = sum(len(items) for items in aliases.values())
        material, grouped = notes.render(eligible, extracted, aliases, state.get("files", {}))
        groups, analysis, attempts = synthesis.compare(grouped, state, model, automatic, stats)
        notes.concepts(material, grouped, groups, analysis)
        pages.update(material)
        visible.update(material)
        files, conflicts = self._apply(pages, state.get("files", {}))
        new = dict(
            failures=failures,
            analysis=analysis,
            attempts=attempts,
            notes=extracted,
            files=files,
            visible=sorted(visible & set(files)),
            events=events,
        )
        if state != new:
            _write(self.state, json.dumps(new, ensure_ascii=False, sort_keys=True))
        return dict(stats, pages=len(files), conflicts=conflicts, decisions=len(timeline.active(events)))

    def decisions(self, at: str = "") -> str:
        return timeline.summary(self._load().get("events", []), at)

    def pages(self) -> list[Source]:
        result = []
        state = self._load()
        for name in state.get("visible", []):
            path = self._path(name)
            if not path or not path.is_file():
                continue
            text = path.read_text()
            if notes.digest(text) == state["files"][name]:
                title = text.partition("\n")[0].lstrip("# ")
                result.append(
                    Source("wiki-" + notes.digest(name)[:20], "wiki", title, text, name + ".md")
                )
        return result
