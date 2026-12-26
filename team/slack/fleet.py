"""Only the secretary listens. Each role posts using its own bot identity."""

import logging
from types import SimpleNamespace

from ..settings import CHANNEL, TEAM
from ..worker import ROLES
from . import _identity, _Session, connect


class Fleet:
    def __init__(self, bots):
        self._bots = dict(bots)
        self.identities = {bot.user_id: role for role, bot in bots.items()}
        if set(bots) != set(ROLES) or len(self.identities) != len(ROLES):
            raise ValueError("one distinct bot per role required")

    def post(self, role, m, draft):
        self._bots[role].post(m, draft)

    def upload(self, m, paths):
        from ..deliverables import upload

        upload(self._bots["secretary"].socket.web_client, m, paths)

    def close(self):
        self._bots["secretary"].close()


def start(receive, settings):
    from slack_sdk.web import WebClient

    tokens = {r: settings["AX_" + r.upper() + "_BOT"] for r in ROLES}
    app = settings["AX_SECRETARY_APP"]
    if not app.startswith("xapp-") or not all(t.startswith("xoxb-") for t in tokens.values()):
        raise ValueError("invalid tokens")
    bots = {}
    for role, token in tokens.items():
        logger = logging.Logger("ax." + role, level=logging.CRITICAL + 1)
        client = WebClient(token=token, logger=logger, retry_handlers=[])
        uid = _identity(client, TEAM, CHANNEL)
        bots[role] = _Session(TEAM, CHANNEL, uid, SimpleNamespace(web_client=client))
    fleet = Fleet(bots)

    def accept(m):
        return m.user not in fleet.identities and receive(m)

    listener = connect(TEAM, CHANNEL, accept, app, tokens["secretary"])
    try:
        return Fleet(dict(bots, secretary=listener))
    except Exception:
        listener.close()
        raise
