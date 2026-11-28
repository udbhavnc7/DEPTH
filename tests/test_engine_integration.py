"""Acceptance criteria from the blueprint, run against the real index."""
import pytest

from depth.generation.answer import ask
from depth.models import Query
from depth.retrieval.engine import METHODS


@pytest.mark.parametrize("method", [m for m in METHODS if "rerank" not in m])
def test_version_filter_is_strict(engine, method):
    for v in engine.available_versions():
        r = engine.search(Query("max_connections default connections", v), method, top_k=20)
        assert r.hits and all(engine.chunk(h.chunk_id).version == v for h in r.hits)
        for lst in r.lists.values():
            assert all(engine.chunk(h.chunk_id).version == v for h in lst)


def test_exact_identifier_searchable(engine):
    r = engine.search(Query("pg_basebackup -D", "17"), "bm25", top_k=3)
    assert any("D-DIRECTORY-PGDATA" in h.chunk_id for h in r.hits)
    r = engine.search(Query("40P01", "16"), "bm25", top_k=1)
    assert "CLASS-40" in r.hits[0].chunk_id


def test_answer_citations_resolve_and_are_verbatim(engine):
    r = ask(engine, "What is the default value of max_connections?", "17")
    assert r["status"] == "answered" and r["citations_verified"]
    assert any("100" in s["text"] for s in r["answer"])
    for c in r["citations"]:
        chunk = engine.chunk(c["chunk_id"])
        assert chunk.version == "17" and chunk.hash == c["hash"] and c["url"] == chunk.doc_url


def test_wrong_version_identifier(engine):
    r = ask(engine, "How do I set transaction_timeout?", "16")
    assert r["status"] == "not_in_version" and "17" in r["message"]


def test_missing_version_asks(engine):
    assert ask(engine, "transaction_timeout", None)["status"] == "needs_version"


def test_unanswerable_abstains(engine):
    r = ask(engine, "How do I configure Kubernetes autoscaling for Postgres pods?", "17")
    assert r["status"] == "abstain" and "answer" not in r
