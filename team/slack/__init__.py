"""Slack transport for one internal public channel. Persistence belongs to receive."""

import logging
import re
import sys
from dataclasses import dataclass, replace
from typing import Callable, Optional, Protocol

from team.contracts import Message

from .formatting import escape, render

_TIMESTAMP = re.compile(r"[0-9]{10,12}\.[0-9]{6}")


def _valid(pattern: str, value: object) -> bool:
    return isinstance(value, str) and re.fullmatch(pattern, value) is not None


def _message(payload: object, team: str, channel: str, bot: str) -> Optional[Message]:
    if not isinstance(payload, dict) or payload.get("type") != "event_callback":
        return None
    if payload.get("team_id") != team or payload.get("is_ext_shared_channel"):
        return None
    event = payload.get("event")
    if not isinstance(event, dict) or event.get("type") != "message":
        return None
    if event.get("channel") != channel or event.get("channel_type") != "channel":
        return None
    if event.get("team", team) != team or event.get("subtype") not in (None, "file_share"):
        return None
    user, text, ts = event.get("user"), event.get("text"), event.get("ts")
    if user == bot or not _valid("[UW][A-Z0-9]+", user) or "bot_id" in event or "bot_profile" in event:
        return None
    if not isinstance(text, str) or not text.strip() or len(text) > 40000:
        return None
    if event.get("subtype") == "file_share":
        files = event.get("files")
        if (
            not re.fullmatch(r"(?:<@[A-Z0-9]+>\s*)?\[등록\]", text.strip())
            or not isinstance(files, list)
            or len(files) != 1
        ):
            return None
        file = files[0]
        if not isinstance(file, dict) or not _valid("F[A-Z0-9]{1,30}", file.get("id")):
            return None
        text = "[등록] " + file["id"]
    thread = event.get("thread_ts", ts)
    if not all(isinstance(t, str) and _TIMESTAMP.fullmatch(t) for t in (thread, ts)):
        return None
    return Message(team, channel, ts, thread, user, text)


def _listener(team, channel, bot, receive, response):
    def process(client, req):
        try:
            if req.type == "events_api":
                message = _message(req.payload, team, channel, bot)
                if message:
                    # False marks a duplicate already persisted by an earlier delivery.
                    receive(message)
            client.send_socket_mode_response(response(envelope_id=req.envelope_id))
        except Exception:
            # Do not propagate raw Slack payloads or signed connection URLs to SDK logs.
            print("Slack 수신 또는 확인 실패. 재전송을 기다립니다.", file=sys.stderr)

    return process


def _identity(web, team: str, channel: str) -> str:
    auth = web.auth_test()
    bot = auth.get("user_id")
    if auth.get("team_id") != team or not auth.get("bot_id") or not _valid("U[A-Z0-9]+", bot):
        raise ValueError("Slack 워크스페이스와 봇 인증을 확인하세요.")
    info = web.conversations_info(channel=channel)["channel"]
    if (
        info.get("id") != channel
        or not info.get("is_member")
        or not info.get("is_channel")
        or info.get("is_private")
        or info.get("is_ext_shared")
        or info.get("is_archived")
    ):
        raise ValueError("팀의 내부 공개 채널에 앱을 초대하세요.")
    return bot


class _Web(Protocol):
    def chat_postMessage(self, **kwargs: object) -> object: ...


class _Socket(Protocol):
    web_client: _Web

    def close(self) -> None: ...


@dataclass(frozen=True)
class _Session:
    team: str
    channel: str
    user_id: str
    socket: _Socket

    def post(self, m: Message, draft: str) -> None:
        if m.team != self.team or m.channel != self.channel or not _TIMESTAMP.fullmatch(m.thread):
            raise ValueError("Slack 발송 범위가 올바르지 않습니다.")
        if not draft.strip():
            raise ValueError("빈 답장은 보낼 수 없습니다.")
        design = re.match(
            r"AX UX · Figma v[0-9]+ · 편집 가능한 디자인\n(https://www\.figma\.com/design/[a-zA-Z0-9]+\?node-id=[0-9]+-[0-9]+)\n",
            draft,
        )
        if design:
            text, formatted = escape(draft), True
            from ..design.prototype import player

            key, node = design[1].split("/design/", 1)[1].split("?node-id=")
            play = player(key, node.replace("-", ":")).replace("&", "&amp;")
            if text[design.end() :].startswith(play + "\n"):
                text = text.replace(play, f"<{play}|프로토타입 재생>", 1)
            text = text.replace(design[1], f"<{design[1]}|Figma에서 열기>", 1)
        else:
            text, formatted = render(draft)
        if len(text) > 40000:
            raise ValueError("Slack 답장이 너무 깁니다.")
        try:
            self.socket.web_client.chat_postMessage(
                channel=self.channel,
                thread_ts=m.thread,
                text=text,
                mrkdwn=formatted,
                parse="none",
                link_names=False,
                unfurl_links=False,
                unfurl_media=False,
            )
        except Exception:
            raise RuntimeError("Slack 발송 결과가 불명확합니다. 원래 스레드를 확인하세요.") from None

    def close(self) -> None:
        self.socket.close()


def connect(
    team: str, channel: str, receive: Callable[[Message], bool], app_token: str, bot_token: str
) -> _Session:
    if not _valid("T[A-Z0-9]+", team) or not _valid("C[A-Z0-9]+", channel):
        raise ValueError("Slack 팀 ID와 공개 채널 ID를 확인하세요.")
    if not app_token.startswith("xapp-") or not bot_token.startswith("xoxb-"):
        raise ValueError("Slack 앱 토큰과 봇 토큰을 확인하세요.")
    from slack_sdk.socket_mode import SocketModeClient
    from slack_sdk.socket_mode.response import SocketModeResponse
    from slack_sdk.web import WebClient

    logger = logging.Logger("academy-ax.slack", level=logging.CRITICAL + 1)
    web = WebClient(token=bot_token, logger=logger, retry_handlers=[])
    try:
        bot = _identity(web, team, channel)
        socket = SocketModeClient(app_token=app_token, web_client=web, logger=logger)
        workspace = web.auth_test()["url"].rstrip("/")
        if not re.fullmatch(r"https://[a-zA-Z0-9-]+[.]slack[.]com", workspace):
            raise ValueError("invalid Slack URL")
        listener = _listener(
            team, channel, bot, lambda m: receive(replace(m, workspace=workspace)), SocketModeResponse
        )
        socket.socket_mode_request_listeners.append(listener)
        try:
            socket.connect()
        except Exception:
            socket.close()
            raise
        return _Session(team, channel, bot, socket)
    except Exception:
        raise RuntimeError(
            "Slack 연결 실패. 토큰, 팀 ID, 내부 공개 채널의 앱 참여를 확인하세요."
        ) from None


def backfill(records: object, team: str, channel: str, archive: Callable[[Message], bool]) -> int:
    if not isinstance(records, list):
        raise ValueError("expected event_callback array")
    count = 0
    for payload in records:
        message = _message(payload, team, channel, "")
        if message and archive(message):
            count += 1
    return count
