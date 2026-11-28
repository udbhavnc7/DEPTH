"""Identifier-aware tokenizer.

Every token yields normalized word terms. Technical identifiers (snake_case, dotted names,
command-line flags, SQLSTATE codes, hyphenated terms) additionally yield the whole identifier as
one term, and a case-preserving ``=`` term so that ``-D`` and ``-d`` stay distinguishable."""
from __future__ import annotations

import re

TOKEN_RE = re.compile(
    r"(?<![\w-])--?[A-Za-z][\w-]*(?:=)?"          # flags: -D, --pgdata, --incremental
    r"|[A-Za-z0-9_$]+(?:[.:-][A-Za-z0-9_$]+)*"     # words, snake_case, dotted.names, 40P01
)
SPLIT_RE = re.compile(r"[._:$-]+")
SQLSTATE_RE = re.compile(r"^(?=.*\d)[0-9A-Z]{5}$")

STOPWORDS = frozenset(
    "a an and are as at be been but by can could do does for from has have how i if in into is it "
    "its me my of on or should so than that the their them then there these they this to was we "
    "were what when where which while who why will with would you your".split()
)


def stem(word: str) -> str:
    """Conservative suffix stripping (plural / -ing / -ed). Identifiers are never stemmed."""
    if len(word) <= 3 or not word.isalpha():
        return word
    for suf, rep in (("sses", "ss"), ("ies", "y"), ("ing", ""), ("ed", ""), ("es", "e"), ("s", "")):
        if word.endswith(suf) and not word.endswith(("ss", "us", "is")) or (suf == "sses" and word.endswith(suf)):
            base = word[: -len(suf)] + rep
            if len(base) >= 3:
                return base
            return word
    return word


def is_identifier(tok: str) -> bool:
    if tok.startswith("-"):
        return True
    if SQLSTATE_RE.match(tok):
        return True
    if any(ch in tok for ch in "_.$:") or ("-" in tok and not tok.startswith("-")):
        return True
    return bool(re.search(r"[a-z][A-Z]", tok))  # camelCase / PQconnectdb


def tokenize(text: str, keep_stopwords: bool = False) -> list[str]:
    terms: list[str] = []
    for m in TOKEN_RE.finditer(text):
        tok = m.group(0).rstrip("=")
        if not tok:
            continue
        if is_identifier(tok):
            low = tok.lower()
            terms.append(low)
            terms.append("=" + tok)
            if "." in low:
                terms.extend(p for p in low.split(".") if p and ("_" in p or "-" in p))
            for part in SPLIT_RE.split(low):
                if part and (keep_stopwords or part not in STOPWORDS):
                    terms.append(stem(part))
        else:
            low = tok.lower()
            if not keep_stopwords and low in STOPWORDS:
                continue
            terms.append(stem(low))
    return terms


def identifiers(text: str) -> list[str]:
    """Raw identifiers in a query (used for routing and per-version presence checks)."""
    out = []
    for m in TOKEN_RE.finditer(text):
        tok = m.group(0).rstrip("=")
        if tok and is_identifier(tok) and len(tok) > 2:
            out.append(tok)
    return out
