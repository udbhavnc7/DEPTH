-- Public corpus metadata. No user text, notes, or saved decisions.
PRAGMA foreign_keys=ON;
BEGIN;
CREATE TABLE snapshot(
 id TEXT PRIMARY KEY NOT NULL, major TEXT NOT NULL CHECK(major IN ('16','17')),
 captured_at TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('building','ready','stale','retired')),
 manifest_sha TEXT NOT NULL CHECK(length(manifest_sha)=64),
 model_revision TEXT NOT NULL, tokenizer_revision TEXT NOT NULL,
 artifact_key TEXT NOT NULL UNIQUE, license_key TEXT NOT NULL);
CREATE UNIQUE INDEX one_ready ON snapshot(major) WHERE state='ready';
CREATE TABLE section(
 snapshot_id TEXT NOT NULL REFERENCES snapshot, id TEXT NOT NULL,
 url TEXT NOT NULL, heading TEXT NOT NULL, page_sha TEXT NOT NULL CHECK(length(page_sha)=64),
 PRIMARY KEY(snapshot_id,id));
CREATE TABLE chunk(
 snapshot_id TEXT NOT NULL, id TEXT NOT NULL, section_id TEXT NOT NULL,
 ordinal INTEGER NOT NULL CHECK(ordinal>=0), body TEXT NOT NULL,
 sha TEXT NOT NULL CHECK(length(sha)=64), tokens INTEGER NOT NULL CHECK(tokens>0),
 vector_row INTEGER NOT NULL CHECK(vector_row>=0),
 PRIMARY KEY(snapshot_id,id), UNIQUE(snapshot_id,vector_row), UNIQUE(snapshot_id,section_id,ordinal),
 FOREIGN KEY(snapshot_id,section_id) REFERENCES section);
CREATE TABLE fact(
 snapshot_id TEXT NOT NULL, predicate TEXT NOT NULL, value TEXT NOT NULL CHECK(value IN ('supported','unsupported','defined')),
 chunk_id TEXT NOT NULL, review_revision TEXT NOT NULL,
 PRIMARY KEY(snapshot_id,predicate,chunk_id),
 FOREIGN KEY(snapshot_id,chunk_id) REFERENCES chunk);
PRAGMA user_version=1;
COMMIT;
