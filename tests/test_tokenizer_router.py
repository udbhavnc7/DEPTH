from depth.index.tokenizer import identifiers, stem, tokenize
from depth.retrieval.router import classify


def test_identifiers_are_kept_whole_and_split():
    terms = tokenize("Set max_connections and pg_stat_statements.track")
    assert "max_connections" in terms and "=max_connections" in terms
    assert {"max", "connection"} <= set(terms)
    assert "pg_stat_statements.track" in terms and "pg_stat_statements" in terms


def test_flags_and_case_sensitive_terms():
    upper, lower = tokenize("pg_basebackup -D"), tokenize("pg_basebackup -d")
    assert "=-D" in upper and "=-D" not in lower
    assert "-d" in upper and "-d" in lower  # normalized form still matches


def test_sqlstate_codes():
    assert "40p01" in tokenize("SQLSTATE 40P01")
    assert identifiers("error 40P01 and 23505") == ["40P01", "23505"]


def test_stopwords_and_stemming():
    assert "the" not in tokenize("the connections")
    assert stem("connections") == "connection"
    assert stem("max_connections") == "max_connections"


def test_router():
    assert classify("max_connections")["route"] == "lexical"
    assert classify("how do I stop idle sessions from holding locks forever")["route"] == "semantic"
    assert classify("tuning work_mem for a reporting workload with big sorts")["route"] == "hybrid"
