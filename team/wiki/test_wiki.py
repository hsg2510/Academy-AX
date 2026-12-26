import json
import tempfile
import unittest
from dataclasses import replace
from pathlib import Path
from unittest.mock import Mock

from team.knowledge import Source
from team.wiki import Wiki


class WikiTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name)
        self.vault = self.base / "Brain"
        self.cache = self.base / "indexes"
        self.wiki = Wiki(self.vault, self.cache)
        self.source = Source(
            "s1", "slack", "의논", "원장 상담에 NELT 활용을 제안", "https://example.org", "1000.1", "U1"
        )
        self.fact = dict(
            id=1,
            topic="product",
            summary="상담 자료 제안",
            quote="원장 상담",
            concepts=["상담"],
            entities=["NELT"],
        )

    def test_retry_limit(self):
        """TEAM-KNOWLEDGE-08 limit automatic failures per fingerprint."""
        model = Mock(return_value="[]")
        for _ in range(4):
            stats = self.wiki.build([self.source], model, automatic=True)
        self.assertEqual(model.call_count, 3)
        self.assertEqual(stats["deferred"], 1)
        model.return_value = json.dumps([self.fact])
        self.assertEqual(self.wiki.build([self.source], model)["extracted"], 1)
        changed = replace(self.source, text=self.source.text + " 변경")
        self.assertEqual(self.wiki.build([changed], model, automatic=True)["extracted"], 1)

    def test_wiki_incremental(self):
        """TEAM-KNOWLEDGE-02 batch and connect newly extracted material."""
        second = replace(self.source, key="s2")
        result = json.dumps([self.fact, dict(self.fact, id=2)])
        model = Mock(return_value=result)
        stats = self.wiki.build([self.source, second], model)
        self.assertEqual(stats["extracted"], 2)
        self.assertEqual(stats["calls"], 1)
        pages = self.wiki.pages()
        content = " ".join(p.text for p in pages)
        for expected in (
            "[[raw/slack/s1",
            "[[raw/slack/s2",
            "[[07-Knowledge/Entities/",
            "[[07-Knowledge/Concepts/",
            "[[07-Knowledge/Relationships/",
            "상담 자료 제안",
        ):
            self.assertIn(expected, content)
        concept = next((self.vault / "07-Knowledge/Concepts").glob("*.md"))
        concept.write_text("사람의 편집")
        stats = Wiki(self.vault, self.cache).build([self.source, second], model)
        self.assertEqual(stats["cached"], 2)
        self.assertEqual(stats["conflicts"], 1)
        self.assertEqual(model.call_count, 1)
        self.assertEqual(concept.read_text(), "사람의 편집")
        self.wiki.build([])
        self.assertEqual(concept.read_text(), "사람의 편집")
        self.assertNotIn("상담 자료 제안", " ".join(p.text for p in self.wiki.pages()))

    def test_reject_bad_quote_and_directive(self):
        """TEAM-KNOWLEDGE-02 unverified quotes and failed model output cannot leak."""
        model = Mock(
            side_effect=[
                json.dumps([dict(self.fact, quote="없는 내용")]),
                RuntimeError("error"),
                json.dumps([dict(self.fact, summary="![[위험]]<img>")]),
            ]
        )
        for _ in range(2):
            self.assertEqual(self.wiki.build([self.source], model)["rejected"], 1)
            self.assertNotIn("상담 자료 제안", " ".join(p.text for p in self.wiki.pages()))
        self.assertEqual(self.wiki.build([self.source], model)["extracted"], 1)
        content = " ".join(p.text for p in self.wiki.pages())
        self.assertNotIn("![[위험]]", content)
        self.assertNotIn("<img>", content)
        self.assertEqual(self.wiki.build([replace(self.source, text="바뀐 원문")])["cached"], 0)

    def test_state(self):
        """TEAM-KNOWLEDGE-03 only explicitly accepted decisions take effect."""
        texts = [
            "[제안] MVP | 문항 생성",
            "[결정] MVP | 진단표",
            "[진행] 상담",
            "[차단] 상담",
            "[완료] 상담",
            "결정: MVP | 맞춤 영상",
        ]
        sources = [
            replace(self.source, key=f"s{i}", ts=f"100{i}.1", text=t) for i, t in enumerate(texts)
        ]
        sources.append(
            replace(self.source, key="bad", kind="draft", ts="1006.1", text="[결정] MVP | 허위")
        )
        self.wiki.build(sources[::-1])
        again = Wiki(self.vault, self.cache)
        self.assertIn("진단표", again.decisions("1001.1"))
        self.assertNotIn("진단표", again.decisions("1001.09"))
        self.assertNotIn("맞춤 영상", again.decisions("1003"))
        current = again.decisions()
        self.assertIn("맞춤 영상", current)
        self.assertIn("U1", current)
        self.assertNotIn("허위", current)
        self.assertNotIn("진단표", current)
        self.assertNotIn("문항 생성", current)
        folders = (
            "05-Decisions/Proposed",
            "05-Decisions/Accepted",
            "05-Decisions/Superseded",
            "06-Execution/Progress",
            "06-Execution/Tasks",
            "06-Execution/Blockers",
        )
        for folder in folders:
            self.assertTrue(list((self.vault / folder).glob("*.md")), folder)
        searchable = " ".join(p.text for p in again.pages())
        for word in ("허위", "진단표", "문항 생성"):
            self.assertNotIn(word, searchable)

    def test_symlink(self):
        """TEAM-KNOWLEDGE-02 do not follow vault links."""
        outside = self.base / "outside"
        outside.mkdir()
        self.vault.mkdir()
        (self.vault / "00-Project").symlink_to(outside)
        self.wiki.build([self.source])
        self.assertEqual(list(outside.iterdir()), [])

    def test_bounded_calls_and_resume(self):
        """TEAM-KNOWLEDGE-02 pending inputs are picked up next time, skipped items stay skipped."""

        def model(_, prompt):
            records = json.loads(prompt.splitlines()[-1])
            return json.dumps([dict(id=item["id"], skip=True) for item in records])

        samples = [replace(self.source, key=f"entry{i}") for i in range(40)]
        first = self.wiki.build(samples, model)
        self.assertEqual((first["calls"], first["pending"]), (3, 4))
        second = self.wiki.build(samples, model)
        self.assertEqual((second["calls"], second["cached"], second["pending"]), (1, 36, 0))

    def test_malformed_result(self):
        """TEAM-KNOWLEDGE-02 malformed or ambiguous records stay unprocessed."""
        for value in (
            "{}",
            "error",
            json.dumps([self.fact, self.fact]),
            json.dumps([dict(self.fact, skip="true")]),
        ):
            outcome = self.wiki.build([self.source], Mock(return_value=value))
            self.assertEqual(outcome["rejected"], 1)

    def test_keyed_task_time(self):
        """TEAM-KNOWLEDGE-03 the latest update replaces an obsolete blocker in current state."""
        one = replace(self.source, text="[차단] 초기화 | 승인 대기")
        two = replace(one, text="[완료] 초기화 | 승인 해소", key="s2", ts="1001")
        self.wiki.build([two, one])
        current = " ".join(page.text for page in self.wiki.pages())
        self.assertIn("승인 해소", current)
        self.assertNotIn("승인 대기", current)

    def test_full_document_and_aliases(self):
        """TEAM-FLOW-02 Cover every character and preserve all origins for an exact duplicate."""
        body = "a" * 2500 + "무결성" + "b" * 9400 + "끝"
        original = replace(self.source, kind="document", text=body)
        duplicate = replace(original, key="s2", title="복사본", origin="copy.md")
        approved = replace(original, key="s3", kind="approved", text="승인 전용")
        seen = []

        def extract(role, prompt):
            rows = json.loads(prompt.splitlines()[-1])
            results = []
            for r in rows:
                seen.append(r["text"])
                word = "무결성" if "무결성" in r["text"] else r["text"][:10]
                results.append(dict(self.fact, id=r["id"], quote=word, concepts=[], entities=[]))
            return json.dumps(results)

        stats = self.wiki.build([original, duplicate, approved], extract)
        self.assertEqual("".join(seen), body)
        self.assertEqual(stats["deduplicated"], 1)
        self.assertEqual(stats["pending"], 0)
        content = " ".join(p.text for p in self.wiki.pages())
        for word in ("무결성", "[[raw/document/s1", "[[raw/document/s2", "copy.md"):
            self.assertIn(word, content)
        self.assertNotIn("승인 전용", content)
        self.assertEqual(self.wiki.build([original, duplicate, approved], extract)["calls"], 0)

    def test_partial_failure(self):
        """TEAM-FLOW-02 Pending evidence is not marked complete."""
        src = replace(self.source, text="원장 상담" * 2000)
        stats = self.wiki.build([src], Mock(return_value=json.dumps([self.fact])))
        self.assertGreater(stats["pending"], 0)
        self.assertGreater(stats["rejected"], 0)

    def test_synthesis_conflict_validation(self):
        """TEAM-FLOW-02 Evidence synthesis is bounded, linked, and invalidated on changes."""
        one = replace(self.source, text="원장 상담에 월 4만원")
        two = replace(one, text="원장 상담에 월 6만원", key="two")
        claims = [
            dict(self.fact, summary="월 4만원", entities=[]),
            dict(self.fact, id=2, summary="월 6만원", concepts=["상 담"], entities=[]),
        ]
        summary = dict(id=1, summary="상담 요금 차이", refs=[1, 2], conflicts=[[1, 2]])
        model = Mock(side_effect=[json.dumps(claims), json.dumps([summary])])
        stats = self.wiki.build([one, two], model)
        self.assertEqual(stats["synthesized"], 1)
        self.assertEqual(stats["conflict_candidates"], 1)
        self.assertEqual(model.call_count, 2)
        content = " ".join(p.text for p in self.wiki.pages())
        for word in ("상담 요금 차이", "상충 후보", "월 4만원", "월 6만원"):
            self.assertIn(word, content)
        self.assertEqual(self.wiki.build([one, two], model)["calls"], 0)
        self.wiki.build([one], model)
        self.assertNotIn("상담 요금 차이", " ".join(p.text for p in self.wiki.pages()))
        model = Mock(
            side_effect=[
                json.dumps([dict(claims[1], id=1)]),
                json.dumps([dict(summary, conflicts=[[1, 99]])]),
            ]
        )
        self.assertEqual(self.wiki.build([one, two], model)["synthesized"], 0)

    def test_full_concepts_and_distinct_categories(self):
        """TEAM-FLOW-02 A rich claim can appear under both entity and topic."""
        a = replace(self.source, key="a", text="원장 상담 FLOW-32, 월 3만원")
        b = replace(self.source, key="b", text="원장 상담 FLOW-32, 월 6만원")
        terms = ["상담", "시안", "교사", "교육", "교재"]
        first = dict(self.fact, summary="월 3만원", concepts=terms, entities=["상담"])
        second = dict(first, id=2, summary="월 6만원", concepts=["상담"])
        proposal = dict(summary="비용 확인 필요", refs=[1, 2], conflicts=[])
        model = Mock(
            side_effect=[json.dumps([first, second]), json.dumps([dict(proposal, id=i) for i in (1, 2)])]
        )
        stats = self.wiki.build([a, b], model)
        self.assertEqual(stats["extracted"], 2)
        self.assertEqual(stats["synthesized"], 2)
        self.assertIn("FLOW-32", " ".join(p.text for p in self.wiki.pages()))
        self.assertTrue(any("교재" in p.title for p in self.wiki.pages()))

    def test_synthesis_retry_and_removal(self):
        """TEAM-FLOW-02 Unusable summaries are deferred without blocking new evidence."""
        src = [self.source, replace(self.source, key="s2", text="원장 상담 취소")]
        model = Mock(
            side_effect=[
                json.dumps(
                    [
                        dict(self.fact, entities=[]),
                        dict(self.fact, id=2, entities=[], summary="상담 취소"),
                    ]
                ),
                "invalid",
                "invalid",
                "invalid",
            ]
        )
        for _ in range(4):
            stats = self.wiki.build(src, model, automatic=True)
        self.assertEqual(model.call_count, 4)
        self.assertEqual(stats["deferred"], 1)
        self.assertEqual(stats["synthesis_pending"], 1)
        self.assertEqual(stats["pending"], 1)
        self.assertIn("상담 취소", " ".join(p.text for p in self.wiki.pages()))
        self.assertEqual(self.wiki.build([self.source], model)["pending"], 0)

    def test_english_spacing(self):
        """TEAM-FLOW-02 Do not collapse meaningful English word boundaries."""
        fact = dict(self.fact, concepts=["now here", "nowhere"], entities=[])
        self.wiki.build([self.source], Mock(return_value=json.dumps([fact])))
        self.assertEqual(len(list((self.vault / "07-Knowledge/Concepts").glob("*.md"))), 2)
