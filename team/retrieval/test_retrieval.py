"""Offline integration tests with deterministic model and index adapters."""

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from team.knowledge import Source
from team.retrieval import Search, fuse


class Retrieval(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.search = Search(self.root)
        self.a = Source("one", "spec", "TEAM-42", "상담 결과지", "repo/docs/one.md")
        self.b = Source("two", "slack", "원문", "선생님", "https://example.org/2")
        self.embed = patch("team.retrieval.embed", side_effect=self.mock_embed).start()
        self.lex = patch("team.retrieval.qmd", return_value=[]).start()
        self.addCleanup(patch.stopall)

    def mock_embed(self, inputs):
        return [[1.0, 0.0] if "선생님" in x or "teacher" in x else [0.0, 1.0] for x in inputs]

    def test_cutoff_before_rerank(self):
        from dataclasses import replace

        self.search.index(
            [
                self.a,
                replace(self.b, kind="slack", ts="120.3"),
                Source("w", "wiki", "state", "미래", "00-Project/Current-State.md"),
            ]
        )

        def rerank(role, prompt):
            self.assertNotIn("미래", prompt)
            self.assertNotIn("two.md", prompt)
            return "[1]"

        self.assertEqual(self.search.query("상담", rerank, before="120.2"), [self.a])

    def test_fusion(self):
        """TEAM-KNOWLEDGE-04 two rankings contribute without repeated hits."""
        self.assertEqual(fuse(["a", "b"], ["c", "b"])[0], "b")
        self.assertEqual(fuse(["a", "a", "b"], []), ["a", "b"])

    def test_hybrid(self):
        """TEAM-KNOWLEDGE-04 contextual embedding, rerank, fallback and deletion."""
        self.search.index([self.a, self.b])
        self.assertIn("TEAM-42", str(self.embed.call_args))
        self.assertIn("one.md", str(self.embed.call_args))

        def order(role, prompt):
            self.assertEqual(role, "secretary")
            return json.dumps([2, 999, 1, 2])

        self.assertEqual(self.search.query("teacher")[0], self.b)
        self.assertEqual(self.search.query("teacher", order)[0], self.a)
        self.assertEqual(self.search.query("teacher", lambda r, p: "oops")[0], self.b)
        self.search.index([self.a])
        self.assertNotIn(self.b, Search(self.root).query("teacher"))
        self.search.index([])
        self.assertEqual(self.search.query("teacher"), [])

    def test_degraded(self):
        """TEAM-KNOWLEDGE-04 search survives embedding and QMD outage."""
        self.embed.side_effect = OSError
        self.lex.side_effect = OSError
        self.search.index([self.a, self.b])
        self.assertEqual(self.search.query("TEAM-42")[0], self.a)
        self.assertEqual(self.search.query(""), [])

    def test_stale_qmd_and_reindex(self):
        """TEAM-KNOWLEDGE-04 stale QMD identifiers cannot restore deleted text."""
        self.search.index([self.a, self.b])
        stale = next(k for k, v in self.search._read()[0].items() if v["data"]["key"] == "two")
        self.search.index([self.a])
        self.assertEqual(self.embed.call_count, 1)
        self.lex.return_value = [stale]
        self.assertNotIn(self.b, self.search.query("teacher"))
        self.assertEqual(self.search.query("선생님", lambda r, p: "[]"), [])
        self.assertEqual(self.search.query("선생님", lambda r, p: "[true,0,100000]"), [self.a])

    def test_swapped_cache_directory(self):
        """TEAM-KNOWLEDGE-04 a substituted directory is not used as a cache."""
        self.search.index([self.a])
        alternative = self.root / "other"
        self.search.chunks.rename(alternative)
        self.search.chunks.symlink_to(alternative)
        with self.assertRaises(ValueError):
            self.search.index([self.b])

    def test_large_pipe(self):
        """TEAM-KNOWLEDGE-04 stream a large Korean batch over the real Node pipe."""
        from shutil import which

        from team.retrieval import adapters

        fake = self.root / "node_modules/@huggingface/transformers"
        fake.mkdir(parents=True)
        (fake / "index.js").write_text(
            """
            exports.env = {};
            exports.pipeline = async () => {
                const extractor = async rows => ({
                    tolist: () => rows.map(row => Array(384).fill(row.endsWith("제안 ")?1:0))
                });
                extractor.tokenizer = {model_max_length: 512};
                return extractor;
            };
            """
        )
        with (
            patch.object(adapters, "TOOLS", self.root),
            patch.object(adapters, "NODE", Path(which("node") or "node")),
        ):
            vectors = adapters.embed(["passage: " + "제안 " * 170] * 110)
        self.assertEqual(len(vectors), 110)
        self.assertTrue(all(v[0] == 1 for v in vectors))


class Identifiers(unittest.TestCase):
    def test_exact_spec(self):
        """TEAM-KNOWLEDGE-04 exact criteria outrank related sections."""
        from team.retrieval import Source

        with (
            tempfile.TemporaryDirectory() as tmp,
            patch("team.retrieval.qmd", return_value=[]),
            patch("team.retrieval.embed", side_effect=OSError),
        ):
            search = Search(Path(tmp))
            search.index(
                [
                    Source("a", "document", "TEAM-BRAIN", "TEAM-BRAIN-08 about 09", "docs/team.md"),
                    Source("b", "document", "TEAM-BRAIN", "TEAM-BRAIN-09", "docs/team.md"),
                ]
            )
            self.assertEqual(search.query("TEAM-BRAIN-09")[0].key, "b")


class TimeAndLexicon(unittest.TestCase):
    def test_lexicon_and_time(self):
        """TEAM-FLOW-04 Time bounds precede model calls and aliases remain configurable."""
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch("team.retrieval.qmd", return_value=[]),
            patch("team.retrieval.embed", side_effect=OSError),
        ):
            root = Path(tmp)
            search = Search(root)
            past = Source("a", "slack", "목표", "레벨테스트", "a", "122.000001")
            rows = [
                past,
                Source("b", "wiki", "요약", "레벨테스트", "b", "100.1"),
                Source("c", "document", "문서", "레벨테스트", "c"),
                Source("d", "slack", "미래", "레벨테스트", "d", "122.000002"),
            ]
            search.index(rows)
            self.assertEqual(search.query("diagnostic assessment", as_of="122.000001"), [past])
            self.assertEqual(search.query("레벨테스트", before="122.000001", as_of="122.000001"), [])
            self.assertEqual(search.query("레벨테스트", as_of="121"), [])
            with self.assertRaises(ValueError):
                search.query("레벨테스트", as_of="nan")
            (root / "terms.json").write_text(json.dumps([["레벨테스트", "sample"]]))
            self.assertEqual(search.query("sample", as_of="122.000001"), [past])
            (root / "terms.json").write_text("bad json")
            self.assertEqual(search.query("레벨테스트", as_of="122.000001"), [past])

    def test_metrics(self):
        """TEAM-FLOW-04 Report top-k and reciprocal rank including misses."""
        from team.retrieval.benchmark import metrics

        self.assertEqual(metrics([1, 2, 0], 2), {"hit@2": 2 / 3, "mrr": 0.5})

    def test_approval_expiration(self):
        """TEAM-FLOW-04 TEAM-FLOW-03 Prevent stale approval evidence from reaching rerank."""
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch("team.retrieval.qmd", return_value=[]),
            patch("team.retrieval.embed", side_effect=OSError),
        ):
            search = Search(Path(tmp))
            accepted = Source("a", "approved", "승인", "문서 승인", "a", "123")
            stale = Source("b", "approved", "무효", "문서 무효", "b", "121")
            search.index([accepted, stale])

            def rerank(_, prompt):
                self.assertNotIn("무효", prompt)
                return "[1]"

            self.assertEqual(search.query("문서", rerank, approved_keys={"a"}), [accepted])
            self.assertEqual(search.query("문서", approved_keys=set()), [])
            self.assertEqual(search.query("문서", as_of="122", approved_keys={"a"}), [])
