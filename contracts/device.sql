-- R1 device schema, initial installation. Enable foreign keys on EVERY connection.
PRAGMA foreign_keys=ON;
BEGIN;
CREATE TABLE project(
 id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
 major TEXT NOT NULL CHECK(major IN ('16','17')), changed_at TEXT NOT NULL
);
CREATE TABLE decision(
 id TEXT PRIMARY KEY NOT NULL, save_key TEXT NOT NULL UNIQUE,
 project_id TEXT REFERENCES project ON DELETE SET NULL,
 prior_id TEXT REFERENCES decision ON DELETE SET NULL,
 title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 120),
 question TEXT NOT NULL CHECK(length(question) BETWEEN 1 AND 512),
 mode TEXT NOT NULL CHECK(mode IN ('text','sqlstate')),
 saved_at TEXT NOT NULL, CHECK(prior_id IS NULL OR prior_id<>id),
 CHECK(mode<>'sqlstate' OR (length(question)=5 AND question NOT GLOB '*[^A-Z0-9]*'))
);
CREATE INDEX decision_recent ON decision(saved_at DESC);
CREATE TABLE capture(
 decision_id TEXT NOT NULL REFERENCES decision ON DELETE CASCADE,
 side INTEGER NOT NULL CHECK(side IN (0,1)),
 major TEXT NOT NULL CHECK(major IN ('16','17')), snapshot TEXT NOT NULL,
 captured_at TEXT NOT NULL, finding TEXT NOT NULL, predicate TEXT,
 verdict TEXT NOT NULL CHECK(verdict IN ('supported','unsupported','defined','unknown')),
 PRIMARY KEY(decision_id,side), UNIQUE(decision_id,major,snapshot)
);
CREATE TABLE evidence(
 decision_id TEXT NOT NULL, side INTEGER NOT NULL, chunk_id TEXT NOT NULL,
 heading TEXT NOT NULL, source_url TEXT NOT NULL,
 excerpt TEXT NOT NULL CHECK(length(excerpt) BETWEEN 1 AND 4096),
 start_byte INTEGER NOT NULL CHECK(start_byte>=0), end_byte INTEGER NOT NULL CHECK(end_byte>start_byte),
 sha256 TEXT NOT NULL CHECK(length(sha256)=64 AND sha256 NOT GLOB '*[^0-9a-f]*'),
 PRIMARY KEY(decision_id,side,chunk_id),
 FOREIGN KEY(decision_id,side) REFERENCES capture ON DELETE CASCADE
);
CREATE TABLE note(decision_id TEXT PRIMARY KEY NOT NULL REFERENCES decision ON DELETE CASCADE,
 body TEXT NOT NULL CHECK(length(body)<=4000), updated_at TEXT NOT NULL);
CREATE TABLE collection(id TEXT PRIMARY KEY NOT NULL,name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80));
CREATE TABLE membership(
 collection_id TEXT NOT NULL REFERENCES collection ON DELETE CASCADE,
 decision_id TEXT NOT NULL REFERENCES decision ON DELETE CASCADE,
 PRIMARY KEY(collection_id,decision_id));
CREATE TABLE recent(
 id TEXT PRIMARY KEY NOT NULL, query TEXT NOT NULL CHECK(length(query) BETWEEN 1 AND 512),
 major TEXT NOT NULL CHECK(major IN ('16','17')), snapshot TEXT NOT NULL, searched_at TEXT NOT NULL);
CREATE INDEX recent_time ON recent(searched_at DESC);
CREATE TABLE preference(key TEXT PRIMARY KEY NOT NULL,value TEXT NOT NULL);
PRAGMA user_version=1;
COMMIT;
