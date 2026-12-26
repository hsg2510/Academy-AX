"""TEAM-FLOW-06 offline fixtures matching the Codex CLI event stream."""

import json
import unittest
from unittest.mock import Mock, patch

from team.inquiry import run
from team.inquiry.public import observations, query_web

URLS = ["https://learn.microsoft.com/azure/", "https://www.elastic.co/guide"]
TOPIC = "RRF 방식을 비교해줘"
SUMMARY = "공개 문서를 바탕으로 두 구현을 비교한다. "
BODY = SUMMARY * 14 + "설정 방법이 다르다 [1]. 구현 환경을 확인해야 한다 [2]."


def log(urls=URLS, sources=URLS):
    def event(kind, **values):
        return dict(type="item.completed", item=dict(type=kind, **values))

    def page(index, url):
        return dict(type="text_result", url=url, ref_id=f"turn1view{index}", title="공식 문서")

    payload = [
        event("web_search", action={"type": "search"}, results=[]),
        event("web_search", action={"type": "other"}, results=[page(i, v) for i, v in enumerate(urls)]),
        event(
            "agent_message",
            text=json.dumps(
                [dict(url=v, fact="솔루션의 방식 별 비교 결과를 확인했다.") for v in sources]
            ),
        ),
        dict(type="turn.completed"),
    ]
    return "\n".join(map(json.dumps, payload))


class Inquiry(unittest.TestCase):
    def test_workflow(self):
        """TEAM-FLOW-06 AX-RUN-07 unmodified prompt, quotes and links; no arbitrary short-answer threshold."""
        question = "AX-Academy <@U456> https://example.com 010-0000-0000 API key 설명 " * 80
        model = Mock(return_value="짧은 결론 [문서](https://example.com) <표>")
        with patch("team.inquiry.query_web", return_value=observations(log())) as web:
            answer = run(question, "팀 맥락", model)
        web.assert_called_once_with(question)
        self.assertIn("팀 맥락", model.call_args.args[1])
        self.assertIn(model.return_value, answer)
        self.assertIn(URLS[0], answer)

    def test_evidence(self):
        """TEAM-FLOW-06 AX-RUN-07 report actual observations without vetoing sparse evidence."""
        for urls in [[], URLS[:1], URLS]:
            item = observations(log(urls))
            self.assertEqual(list(item.opened), urls)
            self.assertTrue(item.body)
        partial = observations(log().replace("turn1view", "turn1search"))
        self.assertFalse(partial.opened)
        self.assertTrue(partial.body)
        with patch("team.inquiry.query_web", return_value=partial):
            self.assertIn("열람 기록 없음", run(TOPIC, "", Mock(return_value=BODY * 100)))

    def test_no_search(self):
        item = observations(log().replace('"search"', '"other"'))
        self.assertFalse(item.searched)
        with self.assertRaises(RuntimeError):
            observations("")

    def test_isolation(self):
        """TEAM-FLOW-06 only web mode can run, no parent env or team folder."""
        with patch(
            "team.inquiry.public.subprocess.run", return_value=Mock(returncode=0, stdout=log())
        ) as child:
            query_web("RRF")
            cli = child.call_args.args[0]
            self.assertIn("read-only", cli)
            self.assertIn('web_search="live"', cli)
            self.assertIn("--ignore-user-config", cli)
            self.assertIn("--ephemeral", cli)
            self.assertIn("shell_tool", cli)
            self.assertIn("apps", cli)
            self.assertEqual(set(child.call_args.kwargs["env"]), {"PATH", "LANG", "CODEX_HOME", "HOME"})

    def test_partial(self):
        """AX-RUN-07 preserve actual page records across live search timeouts."""
        import subprocess

        events = log().splitlines()[1]
        with patch(
            "team.inquiry.public.subprocess.run",
            side_effect=subprocess.TimeoutExpired("codex", 1, output=(events + "\n{").encode()),
        ):
            item = query_web(TOPIC)
        self.assertTrue(item.partial)
        self.assertIn(URLS[0], item.body)

    def test_partial_fallback(self):
        """AX-RUN-07 don't print a provider payload as the finished report when both stages time out."""
        from .public import Evidence

        with patch(
            "team.inquiry.query_web",
            return_value=Evidence('{"private_raw":"snippet"}', tuple(URLS), True, True),
        ):
            result = run(TOPIC, "", Mock(side_effect=TimeoutError))
        self.assertIn(URLS[0], result)
        self.assertNotIn("private_raw", result)
