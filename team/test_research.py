import unittest
from unittest.mock import Mock

from .research import report


class Research(unittest.TestCase):
    def test_synthesis(self):
        search = Mock(
            side_effect=[
                [dict(url="https://a.org", snippets=["근거"])],
                [dict(url="https://b.org", snippets=["반론"])],
            ]
        )
        model = Mock(side_effect=["초안 [1] [2]", "비교 [1] 반례 [2]"])
        draft = report(["공개 질문", "사례"], search, model)
        self.assertEqual([c.args[0] for c in search.call_args_list], ["공개 질문", "사례"])
        self.assertIn("https://b.org", draft)
        self.assertIn("반례", draft)
        self.assertIn("초안", model.call_args.args[1])

    def test_flexible_citations(self):
        search = lambda q: [dict(url=f"https://{q}.org", snippets=["ok"])]
        for terms, answer in [(["a", "a"], "[1] [2]"), (["a", "b"], "[1] [3]"), (["a", "b"], "[2]")]:
            self.assertIn(answer, report(terms, search, Mock(return_value=answer)))
