"""Chunker: one chunk per section unless the section exceeds the word budget, in which case
it is split on unit boundaries. Code blocks are never split unless a single block alone exceeds
twice the budget, in which case it is split on line boundaries and marked as a continuation."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

from depth import config
from depth.corpus.parse import Section, Unit, parse_html
from depth.models import Chunk

MAX_WORDS = 220
MIN_WORDS = 4


def _words(text: str) -> int:
    return len(text.split())


def _render(unit: Unit) -> str:
    return f"```\n{unit.text}\n```" if unit.kind == "code" else unit.text


def _split_code(unit: Unit, max_words: int) -> list[Unit]:
    parts, cur = [], []
    for line in unit.text.split("\n"):
        cur.append(line)
        if _words("\n".join(cur)) >= max_words:
            parts.append(Unit("code", "\n".join(cur)))
            cur = []
    if cur:
        parts.append(Unit("code", "\n".join(cur)))
    return parts


def chunk_section(sec: Section, url_template: str, max_words: int = MAX_WORDS) -> list[Chunk]:
    units: list[Unit] = []
    for u in sec.units:
        if u.kind == "code" and _words(u.text) > 2 * max_words:
            units.extend(_split_code(u, max_words))
        else:
            units.append(u)
    groups: list[list[Unit]] = [[]]
    count = 0
    for u in units:
        w = _words(u.text)
        if groups[-1] and count + w > max_words:
            groups.append([])
            count = 0
        groups[-1].append(u)
        count += w
    base = url_template.format(version=sec.version, page=sec.page)
    url = f"{base}#{sec.url_anchor}" if sec.url_anchor else base
    chunks, offset = [], 0
    section_text = "\n\n".join(_render(u) for u in units)
    for n, g in enumerate(groups):
        text = "\n\n".join(_render(u) for u in g)
        start = section_text.find(text, offset)
        offset = start + len(text)
        if _words(text) < MIN_WORDS and len(groups) == 1 and not any(u.kind == "code" for u in g):
            continue
        code_words = sum(_words(u.text) for u in g if u.kind == "code")
        chunks.append(Chunk(
            id=f"pg{sec.version}/{sec.page}#{sec.anchor}/{n}",
            doc_url=url,
            version=sec.version,
            page=sec.page,
            anchor=sec.anchor,
            heading=sec.heading,
            text=text,
            offsets=(start, offset),
            hash=hashlib.sha256(text.encode()).hexdigest()[:16],
            kind="code-heavy" if code_words > _words(text) / 2 else "prose",
        ))
    return chunks


def build_chunks(log=print, manifest: dict | None = None) -> list[Chunk]:
    if manifest is None:
        manifest = json.loads(config.MANIFEST_PATH.read_text())
    chunks: list[Chunk] = []
    seen: dict[tuple[str, str], str] = {}
    dupes = 0
    for doc in manifest["documents"]:
        if doc.get("status") != 200:
            continue
        raw = config.RAW_DIR / doc["version"] / f"{doc['page']}.html"
        html = raw.read_bytes()
        if hashlib.sha256(html).hexdigest() != doc["sha256"]:
            raise ValueError(f"snapshot hash mismatch for {raw}; re-run `depth fetch`")
        try:
            sections = parse_html(html.decode("utf-8", errors="replace"), doc["page"], doc["version"])
        except Exception as exc:  # malformed docs must not abort the whole build
            log(f"  WARN failed to parse {raw}: {exc}")
            continue
        ids: set[str] = set()
        for sec in sections:
            for c in chunk_section(sec, manifest["url_template"]):
                key = (c.version, c.hash)
                if key in seen:
                    dupes += 1
                    continue
                while c.id in ids:
                    c.id += "+"
                ids.add(c.id)
                seen[key] = c.id
                chunks.append(c)
    log(f"  {len(chunks)} chunks ({dupes} duplicate chunks dropped)")
    return chunks


def save_chunks(chunks: list[Chunk], path: Path = config.CHUNKS_PATH) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w") as f:
        for c in chunks:
            f.write(json.dumps(c.to_dict()) + "\n")


def load_chunks(path: Path = config.CHUNKS_PATH) -> list[Chunk]:
    with path.open() as f:
        return [Chunk.from_dict(json.loads(line)) for line in f]
