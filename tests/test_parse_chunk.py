from depth.corpus.chunk import chunk_section
from depth.corpus.fetch import is_allowed
from depth.corpus.parse import parse_html

HTML = """<html><head><title>PostgreSQL: Documentation: 17: 19.3. Connections</title></head><body>
<div id="docContent"><div class="navheader">nav</div>
<div class="sect1" id="RUNTIME-CONFIG-CONNECTION"><div class="titlepage"><h2 class="title">19.3. Connections</h2></div>
<p>Intro paragraph about connection settings for the server.</p>
<div class="variablelist"><dl class="variablelist">
<dt id="GUC-MAX-CONNECTIONS"><span class="term"><code class="varname">max_connections</code> (<code>integer</code>)</span></dt>
<dd><p>Determines the maximum number of concurrent connections. The default is typically 100 connections.</p></dd>
</dl></div>
<div class="refsect1" id="id-1.2.3"><h2>Examples</h2><pre class="programlisting">SELECT 1;
SELECT 2;</pre></div>
<div class="table" id="T1"><p class="title">Table 1. Codes</p><table><tr><td colspan="2">Class 40 — Transaction Rollback</td></tr>
<tr><td>40P01</td><td>deadlock_detected</td></tr></table></div>
</div></div></body></html>"""


def test_parse_structure():
    secs = {s.anchor: s for s in parse_html(HTML, "runtime-config-connection", "17")}
    guc = secs["GUC-MAX-CONNECTIONS"]
    assert guc.heading == ["19.3. Connections", "max_connections (integer)"]
    assert "default is typically 100" in " ".join(u.text for u in guc.units)
    ex = secs["RUNTIME-CONFIG-CONNECTION::EXAMPLES"]  # generated ids replaced by stable slugs
    assert ex.url_anchor == "id-1.2.3"
    assert ex.units[0].kind == "code" and "SELECT 2;" in ex.units[0].text
    rows = [s for a, s in secs.items() if a.startswith("T1::CLASS-40")]
    assert rows and rows[0].units[0].text == "40P01 | deadlock_detected"
    assert all("nav" not in u.text for s in secs.values() for u in s.units)


def test_chunks_keep_code_blocks_whole_and_offsets():
    secs = parse_html(HTML, "runtime-config-connection", "17")
    tmpl = "https://www.postgresql.org/docs/{version}/{page}.html"
    for s in secs:
        for c in chunk_section(s, tmpl, max_words=8):
            assert c.text.count("```") % 2 == 0
            assert c.doc_url.startswith("https://www.postgresql.org/docs/17/runtime-config-connection.html")
            assert c.offsets[1] - c.offsets[0] == len(c.text)


def test_long_code_block_split_on_lines():
    from depth.corpus.parse import Section, Unit
    code = "\n".join(f"SELECT {i} FROM t;" for i in range(200))
    sec = Section("p", "17", "A", "A", ["H"], [Unit("code", code)])
    chunks = chunk_section(sec, "https://x/{version}/{page}.html", max_words=50)
    assert len(chunks) > 1
    assert all(c.text.startswith("```") and c.text.endswith("```") for c in chunks)


def test_allowlist_rejects_other_urls():
    al = {"url_template": "https://www.postgresql.org/docs/{version}/{page}.html", "versions": ["17"], "pages": ["sql-copy"]}
    assert is_allowed("https://www.postgresql.org/docs/17/sql-copy.html", al)
    assert not is_allowed("https://www.postgresql.org/docs/17/sql-drop.html", al)
    assert not is_allowed("https://evil.example/docs/17/sql-copy.html", al)


def test_manifest_diff():
    from depth.corpus.fetch import diff_documents
    prev = {("17", "a"): {"sha256": "x"}, ("17", "b"): {"sha256": "y"}, ("17", "c"): {"sha256": "z"}}
    docs = [{"version": "17", "page": "a", "sha256": "x"}, {"version": "17", "page": "b", "sha256": "NEW"},
            {"version": "17", "page": "c", "sha256": None}, {"version": "17", "page": "d", "sha256": "w"}]
    assert diff_documents(prev, docs) == {"added": ["17/d"], "changed": ["17/b"], "removed": ["17/c"]}


def test_operators_with_hash_survive_cleaning():
    from depth.corpus.parse import clean
    assert clean("jsonb #>> text[] → text") == "jsonb #>> text[] → text"


def test_split_units_keeps_code_with_blank_lines():
    from depth.generation.answer import split_units
    text = "Intro sentence here today.\n\n```\nSELECT 1;\n\nSELECT 2;\n```\n\nAfter the code block now."
    units = split_units(text)
    assert ("code", "```\nSELECT 1;\n\nSELECT 2;\n```") in units
    assert [k for k, _ in units] == ["text", "code", "text"]


def test_fetch_keeps_previous_snapshot_on_transient_error(tmp_path, monkeypatch):
    import hashlib
    import json

    from depth import config
    from depth.corpus import fetch

    allowlist = config.load_allowlist()
    version, page, url = fetch.allowed_urls(allowlist)[0]
    raw = tmp_path / "raw"
    (raw / version).mkdir(parents=True)
    body = b"<html>PostgreSQL 16.1 Documentation</html>"
    (raw / version / f"{page}.html").write_bytes(body)
    prev = {"version": version, "page": page, "url": url, "status": 200,
            "sha256": hashlib.sha256(body).hexdigest(), "bytes": len(body)}
    manifest = tmp_path / "manifest.json"
    manifest.write_text(json.dumps({"documents": [prev]}))
    monkeypatch.setattr(config, "RAW_DIR", raw)
    monkeypatch.setattr(config, "MANIFEST_PATH", manifest)
    monkeypatch.setattr(fetch, "allowed_urls", lambda a: [(version, page, url)])

    class Resp:
        status_code = 503
        content = b""
        text = ""

    monkeypatch.setattr(fetch.requests.Session, "get", lambda self, *a, **k: Resp())
    m = fetch.fetch_all(delay=0, force=True, log=lambda s: None)
    assert m["documents"] == [prev]
    assert m["changes"]["removed"] == []
