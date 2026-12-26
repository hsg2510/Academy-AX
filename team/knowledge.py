"""Shared input to the vault and the channel-local search projection."""

from dataclasses import dataclass


@dataclass(frozen=True)
class Source:
    key: str
    kind: str
    title: str
    text: str
    origin: str
    ts: str = ""
    author: str = ""
    thread: str = ""
    role: str = ""
