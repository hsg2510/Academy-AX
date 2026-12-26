"""Domain contracts shared by Slack, team journal and workers."""

from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True)
class Message:
    team: str
    channel: str
    ts: str
    thread: str
    user: str
    text: str
    workspace: str = "https://ax-academy.slack.com"

    @property
    def source(self) -> str:
        suffix = "" if self.ts == self.thread else f"?thread_ts={self.thread}&cid={self.channel}"
        return f"{self.workspace}/archives/{self.channel}/p{self.ts.replace('.', '')}{suffix}"


class Model(Protocol):
    def __call__(self, role: str, prompt: str) -> str: ...
