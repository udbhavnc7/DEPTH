from urllib.parse import quote

import pytest
from fastapi.testclient import TestClient


@pytest.fixture(scope="module")
def client(engine):
    from depth.api.app import app

    return TestClient(app)


def test_corpora(client):
    d = client.get("/api/corpora").json()
    assert {v["version"] for v in d["corpora"][0]["versions"]} == {"16", "17"}
    assert d["stale"] is False


def test_search_and_trace_and_chunk(client):
    d = client.post("/api/search", json={"query": "max_connections", "version": "16", "method": "hybrid"}).json()
    hits = d["results"]["hybrid"]["hits"]
    assert hits and all(h["version"] == "16" for h in hits)
    assert client.get(f"/api/traces/{d['trace_id']}").status_code == 200
    c = client.get("/api/chunks/" + quote(hits[0]["chunk_id"], safe="")).json()
    assert c["chunk"]["id"] == hits[0]["chunk_id"]
    path = "/api/chunks/" + quote(hits[0]["chunk_id"], safe="")
    assert client.get(path, params={"hash": c["chunk"]["hash"]}).status_code == 200
    assert client.get(path, params={"hash": "stale"}).status_code == 409
    assert client.post("/api/saved", json={"trace_id": d["trace_id"]}).status_code == 200


def test_bad_inputs(client):
    assert client.post("/api/search", json={"query": "x", "version": "9"}).status_code == 400
    assert client.post("/api/search", json={"query": "x", "method": "nope"}).status_code == 400
    assert client.get("/api/chunks/nope").status_code == 404


def test_ask_rejects_unindexed_version(client):
    r = client.post("/api/ask", json={"query": "How do I set transaction_timeout?", "version": "15"})
    assert r.status_code == 400 and "unknown version" in r.json()["detail"]


def test_spa_fallback_stays_in_dist(client):
    from depth import config
    if not config.UI_DIST.exists():
        return
    r = client.get("/..%2F..%2Fpyproject.toml")
    assert "[project]" not in r.text
