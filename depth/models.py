"""Data contracts from the blueprint: Chunk, Query, Hit, EvidencePack."""
from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Optional


@dataclass
class Chunk:
    id: str
    doc_url: str
    version: str
    page: str
    anchor: str
    heading: list[str]
    text: str
    offsets: tuple[int, int]
    hash: str
    kind: str = "prose"  # prose | code-heavy

    @property
    def heading_str(self) -> str:
        return " > ".join(self.heading)

    def to_dict(self) -> dict:
        d = asdict(self)
        d["offsets"] = list(self.offsets)
        return d

    @classmethod
    def from_dict(cls, d: dict) -> "Chunk":
        d = dict(d)
        d["offsets"] = tuple(d["offsets"])
        return cls(**d)


@dataclass
class Query:
    text: str
    version: Optional[str] = None
    route: Optional[str] = None


@dataclass
class Hit:
    chunk_id: str
    source: str
    rank: int
    score: float
    contributions: dict = field(default_factory=dict)

    def to_dict(self) -> dict:
        return asdict(self)


@dataclass
class EvidencePack:
    chunk_ids: list[str]
    retrieval_config: dict
    index_version: str
    source_hashes: dict

    def to_dict(self) -> dict:
        return asdict(self)
