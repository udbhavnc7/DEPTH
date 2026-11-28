"""Query-intent router: identifier-heavy queries lean lexical, natural-language questions lean
semantic, everything else uses balanced hybrid fusion."""
from __future__ import annotations

import re

from depth.index.tokenizer import identifiers

QUESTION_WORDS = re.compile(r"\b(how|why|what|when|which|should|can|does|is there|difference|best|avoid|troubleshoot)\b", re.I)
SQL_KEYWORDS = re.compile(r"\b(VACUUM|ANALYZE|MERGE|COPY|EXPLAIN|CREATE|ALTER|INDEX|TABLE|RETURNING|JSON_TABLE)\b")


def classify(query: str) -> dict:
    words = query.split()
    idents = identifiers(query)
    kw = SQL_KEYWORDS.findall(query)
    ident_ratio = (len(idents) + 0.5 * len(kw)) / max(1, len(words))
    natural = bool(QUESTION_WORDS.search(query))
    if idents and (ident_ratio >= 0.25 or len(words) <= 4):
        route = "lexical"
    elif not idents and natural and len(words) >= 5:
        route = "semantic"
    else:
        route = "hybrid"
    return {"route": route, "identifiers": idents, "sql_keywords": kw,
            "identifier_ratio": round(ident_ratio, 3), "natural_language": natural}
