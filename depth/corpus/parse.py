"""Structure-aware HTML parser for PostgreSQL DocBook output.

Produces one Section per anchored element (sect*, refsect*, tables, variablelist entries)
while preserving code blocks verbatim and table rows as lines."""
from __future__ import annotations

import re
from dataclasses import dataclass, field

from bs4 import BeautifulSoup, NavigableString, Tag

SECTION_CLASSES = {
    "chapter", "appendix", "sect1", "sect2", "sect3", "sect4", "sect5", "section",
    "refentry", "refsect1", "refsect2", "refsect3", "refsynopsisdiv", "simplesect",
}
SKIP_CLASSES = {"navheader", "navfooter", "toc", "titlepage", "refnamediv-skip"}
CODE_TAGS = {"pre"}
HEADING_TAGS = ["h1", "h2", "h3", "h4", "h5", "h6"]
WS = re.compile(r"\s+")


@dataclass
class Unit:
    kind: str  # text | code
    text: str


@dataclass
class Section:
    page: str
    version: str
    anchor: str
    url_anchor: str
    heading: list[str]
    units: list[Unit] = field(default_factory=list)

    def add(self, kind: str, text: str) -> None:
        text = text.strip("\n") if kind == "code" else WS.sub(" ", text).strip()
        if text:
            self.units.append(Unit(kind, text))


def clean(text: str) -> str:
    return WS.sub(" ", text.replace("\u00a0", " ")).replace(" #", "").strip()


def _title(sec: Tag) -> str:
    h = sec.find(HEADING_TAGS)
    if not h:
        return ""
    return clean(h.get_text(" ")).rstrip("#").strip()


def _slug(text: str) -> str:
    return re.sub(r"[^A-Za-z0-9]+", "-", text).strip("-").upper()[:48]


def _term(dt: Tag) -> str:
    spans = dt.find_all("span", class_="term", recursive=False)
    return ", ".join(clean(s.get_text()) for s in spans) if spans else clean(dt.get_text())


def _classes(tag: Tag) -> set[str]:
    return set(tag.get("class") or [])


class _Walker:
    def __init__(self, page: str, version: str):
        self.page, self.version = page, version
        self.sections: list[Section] = []

    def new_section(self, anchor: str, url_anchor: str, heading: list[str]) -> Section:
        s = Section(self.page, self.version, anchor, url_anchor, heading)
        self.sections.append(s)
        return s

    def walk(self, node: Tag, sec: Section) -> None:
        for child in node.children:
            if isinstance(child, NavigableString):
                if child.strip():
                    sec.add("text", str(child))
                continue
            if not isinstance(child, Tag):
                continue
            cls = _classes(child)
            if cls & SKIP_CLASSES or child.name in ("script", "style", "hr"):
                continue
            if child.name in HEADING_TAGS:
                continue
            if cls & SECTION_CLASSES:
                title = _title(child) or sec.heading[-1]
                raw_id = child.get("id")
                if raw_id and not raw_id.startswith("id-"):
                    anchor, url_anchor = raw_id, raw_id
                else:
                    # Generated ids (id-1.9.4.10.6) differ between releases; use a title slug instead.
                    anchor, url_anchor = f"{sec.anchor}::{_slug(title)}", raw_id or sec.url_anchor
                self.walk(child, self.new_section(anchor, url_anchor, sec.heading + [title]))
            elif child.name == "div" and "table" in cls and child.get("id"):
                cap = child.find(["p", "caption"], class_="title") or child.find("caption")
                title = clean(cap.get_text(" ")) if cap else child["id"]
                sub = self.new_section(child["id"], child["id"], sec.heading + [title])
                self.table(child.find("table"), sub)
            elif child.name == "dl" and "variablelist" in cls:
                self.variablelist(child, sec)
            elif child.name in CODE_TAGS:
                sec.add("code", child.get_text())
            elif child.name == "table":
                self.table(child, sec)
            elif child.name in ("p", "li", "dt", "dd", "td", "th") and not child.find(["pre", "table", "dl", "div"]):
                sec.add("text", clean(child.get_text()))
            elif child.name in ("code", "a", "span", "em", "strong", "acronym", "literal", "sup"):
                sec.add("text", clean(child.get_text()))
            else:
                self.walk(child, sec)

    def variablelist(self, dl: Tag, sec: Section) -> None:
        dt = None
        for child in dl.find_all(["dt", "dd"], recursive=False):
            if child.name == "dt":
                dt = child
                continue
            term = _term(dt) if dt is not None else ""
            if dt is not None and dt.get("id"):
                anchor, url_anchor = dt["id"], dt["id"]
            else:
                anchor, url_anchor = f"{sec.anchor}::{_slug(term)}", sec.url_anchor
            sub = self.new_section(anchor, url_anchor, sec.heading + [term])
            sub.add("text", term)
            self.walk(child, sub)

    def table(self, table: Tag | None, sec: Section) -> None:
        if table is None:
            return
        group = sec
        for tr in table.find_all("tr"):
            cells = tr.find_all(["td", "th"], recursive=False)
            if not cells:
                continue
            texts = [clean(c.get_text()) for c in cells]
            if len(cells) == 1 and cells[0].get("colspan") and len(texts[0]) < 80:
                # Single spanning row = sub-heading (e.g. "Class 40 — Transaction Rollback").
                group = self.new_section(f"{sec.anchor}::{_slug(texts[0])}", sec.url_anchor,
                                         sec.heading + [texts[0]])
                continue
            group.add("text", " | ".join(t for t in texts if t))


def parse_html(html: str, page: str, version: str) -> list[Section]:
    soup = BeautifulSoup(html, "lxml")
    content = soup.find(id="docContent") or soup.body
    for tag in content.select(".navheader, .navfooter, div.toc, .id_link, a.indexterm"):
        tag.decompose()
    title_tag = soup.find("title")
    page_title = re.sub(r"^(PostgreSQL:\s*)?Documentation:\s*\d+:\s*", "", clean(title_tag.get_text())) if title_tag else page
    walker = _Walker(page, version)
    root = walker.new_section(page.upper(), "", [page_title])
    walker.walk(content, root)
    # Drop the synthetic root when every top-level element was itself a section.
    out = []
    for s in walker.sections:
        if not s.units:
            continue
        if s is root and s.heading and len(s.units) <= 1:
            continue
        out.append(s)
    # Deduplicate heading paths where the root title repeats the first section title.
    for s in out:
        if len(s.heading) >= 2 and s.heading[0] == s.heading[1]:
            s.heading = s.heading[1:]
    return out
