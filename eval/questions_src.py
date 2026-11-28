"""Source of the hand-judged benchmark (questions.jsonl is generated from this file).

Each entry: (question, version, category, gold, expect)
  gold   = "ANCHOR" (grade 2) or "ANCHOR:1" (partial relevance, grade 1); pages are resolved
           per version by scripts so anchors stay readable.
  expect = substrings an answer should contain (optional answer-accuracy check).
Splits are assigned by topic (primary page) so that dev and test never share a section.
"""
import json
import sys
from pathlib import Path

E, S, T, X, V, W, U, M = ("exact_identifier", "semantic", "troubleshooting", "cross_section",
                          "version_specific", "wrong_version", "unanswerable", "missing_version")
Q = [
 ("max_connections default", "17", E, ["GUC-MAX-CONNECTIONS"], ["100"]),
 ("shared_buffers", "16", E, ["GUC-SHARED-BUFFERS"], ["128"]),
 ("work_mem hash_mem_multiplier", "17", E, ["GUC-WORK-MEM", "GUC-HASH-MEM-MULTIPLIER"], []),
 ("statement_timeout", "16", E, ["GUC-STATEMENT-TIMEOUT"], []),
 ("idle_in_transaction_session_timeout", "17", E, ["GUC-IDLE-IN-TRANSACTION-SESSION-TIMEOUT"], []),
 ("deadlock_timeout default", "16", E, ["GUC-DEADLOCK-TIMEOUT"], ["1s"]),
 ("SQLSTATE 40P01", "17", E, ["ERRCODES-TABLE::CLASS-40-TRANSACTION-ROLLBACK"], ["deadlock_detected"]),
 ("error code 23505", "16", E, ["ERRCODES-TABLE::CLASS-23-INTEGRITY-CONSTRAINT-VIOLATION"], ["unique_violation"]),
 ("53300 too_many_connections", "17", E, ["ERRCODES-TABLE::CLASS-53-INSUFFICIENT-RESOURCES"], []),
 ("pg_basebackup -D", "17", E, ["APP-PGBASEBACKUP::OPTIONS::D-DIRECTORY-PGDATA-DIRECTORY"], []),
 ("pg_basebackup -d connstr", "17", E, ["APP-PGBASEBACKUP::OPTIONS::D-CONNSTR-DBNAME-CONNSTR"], []),
 ("pg_dump -Fc custom format", "16", E, ["PG-DUMP-OPTIONS::F-FORMAT-FORMAT-FORMAT", "PG-DUMP-OPTIONS::F-FORMAT-FORMAT-FORMAT::C-CUSTOM"], []),
 ("pg_dump --exclude-table-data", "17", E, ["PG-DUMP-OPTIONS::EXCLUDE-TABLE-DATA-PATTERN"], []),
 ("pg_stat_statements.track", "16", E, ["PGSTATSTATEMENTS-CONFIG-PARAMS::PG-STAT-STATEMENTS-TRACK-ENUM"], []),
 ("pg_stat_statements.max", "17", E, ["PGSTATSTATEMENTS-CONFIG-PARAMS::PG-STAT-STATEMENTS-MAX-INTEGER"], []),
 ("wal_level logical", "16", E, ["GUC-WAL-LEVEL"], []),
 ("max_wal_size", "17", E, ["GUC-MAX-WAL-SIZE", "WAL-CONFIGURATION:1"], []),
 ("VACUUM SKIP_LOCKED", "17", E, ["SQL-VACUUM::PARAMETERS::SKIP-LOCKED"], []),
 ("VACUUM BUFFER_USAGE_LIMIT", "16", E, ["SQL-VACUUM::PARAMETERS::BUFFER-USAGE-LIMIT", "GUC-VACUUM-BUFFER-USAGE-LIMIT:1"], []),
 ("COPY ON_ERROR", "17", E, ["SQL-COPY::PARAMETERS::ON-ERROR"], []),
 ("EXPLAIN SERIALIZE option", "17", E, ["SQL-EXPLAIN::PARAMETERS::SERIALIZE"], []),
 ("EXPLAIN GENERIC_PLAN", "16", E, ["SQL-EXPLAIN::PARAMETERS::GENERIC-PLAN"], []),
 ("CREATE INDEX CONCURRENTLY", "16", E, ["SQL-CREATEINDEX::PARAMETERS::CONCURRENTLY", "SQL-CREATEINDEX-CONCURRENTLY"], []),
 ("PQconnectdbParams", "17", E, ["LIBPQ-PQCONNECTDBPARAMS"], []),
 ("require_auth libpq", "16", E, ["LIBPQ-CONNECT-REQUIRE-AUTH"], []),
 ("jsonb_path_query", "17", E, ["FUNCTIONS-JSON-PROCESSING-TABLE"], []),
 ("JSON_TABLE COLUMNS", "17", E, ["FUNCTIONS-SQLJSON-TABLE", "FUNCTIONS-SQLJSON-TABLE::COLUMNS-JSON-TABLE-COLUMN"], []),
 ("pg_stat_checkpointer view", "17", E, ["MONITORING-PG-STAT-CHECKPOINTER-VIEW", "PG-STAT-CHECKPOINTER-VIEW"], []),
 ("pg_stat_io", "16", E, ["MONITORING-PG-STAT-IO-VIEW", "PG-STAT-IO-VIEW"], []),
 ("hot_standby_feedback", "17", E, ["GUC-HOT-STANDBY-FEEDBACK"], []),
 ("summarize_wal", "17", E, ["GUC-SUMMARIZE-WAL"], []),
 ("allow_alter_system", "17", E, ["GUC-ALLOW-ALTER-SYSTEM"], []),
 ("password_encryption scram-sha-256", "16", E, ["GUC-PASSWORD-ENCRYPTION", "AUTH-PASSWORD::SCRAM-SHA-256:1"], []),
 ("random_page_cost SSD", "17", E, ["GUC-RANDOM-PAGE-COST"], []),
 ("log_min_duration_statement", "16", E, ["GUC-LOG-MIN-DURATION-STATEMENT"], []),
 ("autovacuum_vacuum_scale_factor", "17", E, ["GUC-AUTOVACUUM-VACUUM-SCALE-FACTOR", "AUTOVACUUM:1"], []),
 ("MERGE RETURNING", "17", E, ["SQL-MERGE::PARAMETERS::OUTPUT-EXPRESSION", "SQL-MERGE::SYNOPSIS:1", "SQL-MERGE::DESCRIPTION:1", "RELEASE-17-MERGE:1"], []),
 ("pg_hba.conf hostssl", "16", E, ["AUTH-PG-HBA-CONF::HOSTSSL"], []),
 ("include_dir pg_hba.conf", "17", E, ["AUTH-PG-HBA-CONF::INCLUDE-DIR"], []),
 ("io_combine_limit", "17", E, ["GUC-IO-COMBINE-LIMIT"], []),
 ("How many concurrent client connections can the server accept by default?", "16", S, ["GUC-MAX-CONNECTIONS"], ["100"]),
 ("How much memory can a sort or hash operation use before spilling to temporary files?", "17", S, ["GUC-WORK-MEM", "GUC-HASH-MEM-MULTIPLIER:1"], []),
 ("How can I automatically kill sessions that stay idle inside an open transaction?", "16", S, ["GUC-IDLE-IN-TRANSACTION-SESSION-TIMEOUT"], []),
 ("How do I log queries that take longer than a few seconds?", "17", S, ["GUC-LOG-MIN-DURATION-STATEMENT", "GUC-LOG-STATEMENT-SAMPLE-RATE:1"], []),
 ("Why must tables be vacuumed regularly to avoid transaction ID wraparound?", "16", S, ["VACUUM-FOR-WRAPAROUND"], []),
 ("What index type suits very large tables whose values correlate with physical order, like timestamps?", "17", S, ["INDEXES-TYPES-BRIN"], []),
 ("Which index type supports jsonb containment queries?", "16", S, ["JSON-INDEXING", "INDEXES-TYPES-GIN"], []),
 ("What anomalies can occur under the repeatable read isolation level?", "17", S, ["XACT-REPEATABLE-READ", "MVCC-ISOLEVEL-TABLE:1", "TRANSACTION-ISO:1"], []),
 ("How do I speed up loading a large amount of data into a new table?", "16", S, ["POPULATE-COPY-FROM", "POPULATE:1", "POPULATE-RM-INDEXES:1", "POPULATE-WORK-MEM:1", "POPULATE-MAX-WAL-SIZE:1", "DISABLE-AUTOCOMMIT:1"], []),
 ("How do I see the plan the planner chose together with actual run times?", "17", S, ["USING-EXPLAIN-ANALYZE", "SQL-EXPLAIN::PARAMETERS::ANALYZE"], []),
 ("How do I keep the primary from removing WAL that a standby still needs?", "16", S, ["STREAMING-REPLICATION-SLOTS", "GUC-WAL-KEEP-SIZE:1"], []),
 ("How can I make commits wait until a standby has confirmed the transaction?", "17", S, ["SYNCHRONOUS-REPLICATION", "SYNCHRONOUS-REPLICATION-CONFIG", "GUC-SYNCHRONOUS-STANDBY-NAMES:1", "GUC-SYNCHRONOUS-COMMIT:1"], []),
 ("How can a table be split into smaller physical pieces by date range?", "16", S, ["DDL-PARTITIONING-DECLARATIVE", "DDL-PARTITIONING-DECLARATIVE-EXAMPLE", "DDL-PARTITIONING-OVERVIEW-RANGE:1"], []),
 ("How do I restore the database to the state it was in at a specific point in time?", "17", S, ["BACKUP-PITR-RECOVERY", "CONTINUOUS-ARCHIVING:1"], []),
 ("How do I copy completed WAL segments to an archive location?", "16", S, ["BACKUP-ARCHIVING-WAL", "GUC-ARCHIVE-COMMAND", "GUC-ARCHIVE-MODE:1"], []),
 ("Which password authentication method protects against password sniffing?", "17", S, ["AUTH-PASSWORD::SCRAM-SHA-256", "AUTH-PASSWORD:1"], []),
 ("How do I restrict which client IP addresses may connect?", "16", S, ["AUTH-PG-HBA-CONF::ADDRESS", "AUTH-PG-HBA-CONF:1", "GUC-LISTEN-ADDRESSES:1"], []),
 ("How can I find which queries consume the most total execution time?", "17", S, ["PGSTATSTATEMENTS", "PGSTATSTATEMENTS-PG-STAT-STATEMENTS", "PGSTATSTATEMENTS-SAMPLE-OUTPUT:1"], []),
 ("How do I see what each server process is currently doing?", "16", S, ["MONITORING-PG-STAT-ACTIVITY-VIEW", "PG-STAT-ACTIVITY-VIEW"], []),
 ("How do I change a server configuration parameter from SQL so that it persists?", "17", S, ["SQL-ALTERSYSTEM::DESCRIPTION", "SQL-ALTERSYSTEM:1"], []),
 ("How do I add a new column to an existing table?", "16", S, ["SQL-ALTERTABLE-DESC-ADD-COLUMN"], []),
 ("How do I set up logical replication of a table to another server?", "17", S, ["LOGICAL-REPLICATION-SUBSCRIPTION-EXAMPLES", "SQL-CREATESUBSCRIPTION::DESCRIPTION:1"], []),
 ("Can a function run automatically whenever a DDL command executes?", "16", S, ["EVENT-TRIGGERS"], []),
 ("How much memory should the shared buffer cache get on a dedicated database server?", "17", S, ["GUC-SHARED-BUFFERS"], ["25%"]),
 ("How does the planner weigh random disk reads against sequential reads?", "16", S, ["GUC-RANDOM-PAGE-COST", "GUC-SEQ-PAGE-COST:1"], []),
 ("How do I import a CSV file into a table?", "17", S, ["SQL-COPY::FILE-FORMATS::CSV-FORMAT", "SQL-COPY:1", "SQL-COPY::EXAMPLES:1", "SQL-COPY::PARAMETERS::FORMAT:1"], []),
 ("How do I back up a single database as a SQL script?", "16", S, ["APP-PGDUMP", "PG-DUMP-DESCRIPTION"], []),
 ("How can I take a base backup of a running cluster?", "17", S, ["APP-PGBASEBACKUP::DESCRIPTION", "BACKUP-BASE-BACKUP"], []),
 ("How do I make a column generate sequential numbers automatically?", "16", S, ["SQL-CREATETABLE-PARMS-GENERATED-IDENTITY"], []),
 ("How do I turn fields of a JSON document into relational rows and columns?", "17", S, ["FUNCTIONS-SQLJSON-TABLE", "FUNCTIONS-JSON-PROCESSING-TABLE:1"], []),
 ("FATAL: sorry, too many clients already", "17", T, ["GUC-MAX-CONNECTIONS", "GUC-SUPERUSER-RESERVED-CONNECTIONS:1", "GUC-RESERVED-CONNECTIONS:1", "ERRCODES-TABLE::CLASS-53-INSUFFICIENT-RESOURCES:1"], []),
 ("ERROR: deadlock detected - how do I avoid it?", "16", T, ["LOCKING-DEADLOCKS", "GUC-DEADLOCK-TIMEOUT:1", "ERRCODES-TABLE::CLASS-40-TRANSACTION-ROLLBACK:1"], []),
 ("could not serialize access due to concurrent update", "17", T, ["XACT-REPEATABLE-READ", "XACT-SERIALIZABLE:1"], []),
 ("database is not accepting commands to avoid wraparound data loss", "16", T, ["VACUUM-FOR-WRAPAROUND"], []),
 ("queries on the standby are canceled due to conflict with recovery", "17", T, ["HOT-STANDBY-CONFLICT", "GUC-HOT-STANDBY-FEEDBACK:1"], []),
 ("log warns that checkpoints are occurring too frequently", "16", T, ["WAL-CONFIGURATION", "GUC-MAX-WAL-SIZE:1", "GUC-CHECKPOINT-WARNING:1", "GUC-CHECKPOINT-TIMEOUT:1"], []),
 ("the postgres process was killed by the Linux OOM killer", "17", T, ["LINUX-MEMORY-OVERCOMMIT"], []),
 ("server fails at startup: could not create shared memory segment", "16", T, ["SYSVIPC", "KERNEL-RESOURCES:1", "LINUX-HUGE-PAGES:1"], []),
 ("table file keeps growing even after deleting rows; disk space is not released", "17", T, ["VACUUM-FOR-SPACE-RECOVERY", "SQL-VACUUM::PARAMETERS::FULL:1"], []),
 ("pg_wal fills the disk because archive_command keeps failing", "16", T, ["BACKUP-ARCHIVING-WAL", "GUC-ARCHIVE-COMMAND:1"], []),
 ("an inactive replication slot makes pg_wal grow without bound", "17", T, ["STREAMING-REPLICATION-SLOTS", "GUC-MAX-SLOT-WAL-KEEP-SIZE"], []),
 ("connection rejected: no pg_hba.conf entry for host", "16", T, ["AUTH-PG-HBA-CONF"], []),
 ("a query hangs; how do I tell whether it is waiting for a lock?", "17", T, ["GUC-LOG-LOCK-WAITS", "MONITORING-PG-STAT-ACTIVITY-VIEW:1", "PG-STAT-ACTIVITY-VIEW:1", "WAIT-EVENT-LOCK-TABLE:1"], []),
 ("autovacuum is not keeping up with a heavily updated table", "16", T, ["AUTOVACUUM", "GUC-AUTOVACUUM-VACUUM-SCALE-FACTOR:1", "GUC-AUTOVACUUM-VACUUM-COST-LIMIT:1", "GUC-AUTOVACUUM-MAX-WORKERS:1"], []),
 ("canceling statement due to statement timeout", "17", T, ["GUC-STATEMENT-TIMEOUT"], []),
 ("building an index blocks writes on a busy production table", "16", T, ["SQL-CREATEINDEX-CONCURRENTLY", "SQL-CREATEINDEX::PARAMETERS::CONCURRENTLY"], []),
 ("out of shared memory; you might need to increase max_locks_per_transaction", "17", T, ["GUC-MAX-LOCKS-PER-TRANSACTION"], []),
 ("huge pages are not used even though huge_pages is set to try", "17", T, ["GUC-HUGE-PAGES", "LINUX-HUGE-PAGES", "GUC-HUGE-PAGES-STATUS:1"], []),
 ("one malformed row makes COPY abort the whole load", "17", T, ["SQL-COPY::PARAMETERS::ON-ERROR"], []),
 ("pg_dump of a large database takes too long", "16", T, ["PG-DUMP-OPTIONS::J-NJOBS-JOBS-NJOBS", "PG-DUMP-OPTIONS::F-FORMAT-FORMAT-FORMAT::D-DIRECTORY:1"], []),
 ("What must be configured on the primary before a streaming replica can connect?", "17", X, ["PREPARING-PRIMARY-FOR-STANDBY", "STREAMING-REPLICATION", "GUC-WAL-LEVEL:1", "GUC-MAX-WAL-SENDERS:1", "STREAMING-REPLICATION-AUTHENTICATION:1"], []),
 ("How do incremental backups work end to end, from WAL summarization to combining backups?", "17", X, ["BACKUP-INCREMENTAL-BACKUP", "GUC-SUMMARIZE-WAL", "APP-PGCOMBINEBACKUP::DESCRIPTION", "APP-PGBASEBACKUP::OPTIONS::I-OLD-MANIFEST-FILE-INCREMENTAL-OLD-MANIFEST-FIL"], []),
 ("How does autovacuum_freeze_max_age relate to preventing wraparound?", "16", X, ["GUC-AUTOVACUUM-FREEZE-MAX-AGE", "VACUUM-FOR-WRAPAROUND"], []),
 ("How do maintenance_work_mem and max_parallel_maintenance_workers affect CREATE INDEX?", "17", X, ["GUC-MAINTENANCE-WORK-MEM", "GUC-MAX-PARALLEL-MAINTENANCE-WORKERS", "SQL-CREATEINDEX::NOTES:1"], []),
 ("Which lock does VACUUM FULL take compared with plain VACUUM?", "16", X, ["SQL-VACUUM::PARAMETERS::FULL", "LOCKING-TABLES::ACCESS-EXCLUSIVE-ACCESSEXCLUSIVELOCK", "LOCKING-TABLES::SHARE-UPDATE-EXCLUSIVE-SHAREUPDATEEXCLUSIVELOCK", "SQL-VACUUM::DESCRIPTION:1"], []),
 ("How do I enable pg_stat_statements and which server setting does it need?", "17", X, ["PGSTATSTATEMENTS", "GUC-SHARED-PRELOAD-LIBRARIES"], []),
 ("How do statement_timeout, lock_timeout and idle_session_timeout differ?", "16", X, ["GUC-STATEMENT-TIMEOUT", "GUC-LOCK-TIMEOUT", "GUC-IDLE-SESSION-TIMEOUT"], []),
 ("How do partition pruning and constraint exclusion differ?", "17", X, ["DDL-PARTITION-PRUNING", "DDL-PARTITIONING-CONSTRAINT-EXCLUSION", "GUC-ENABLE-PARTITION-PRUNING:1"], []),
 ("How do I require SSL for remote connections on the server and in pg_hba.conf?", "16", X, ["GUC-SSL", "AUTH-PG-HBA-CONF::HOSTSSL"], []),
 ("What does logical replication need: wal_level and replication slots", "17", X, ["GUC-WAL-LEVEL", "GUC-MAX-REPLICATION-SLOTS:1", "LOGICAL-REPLICATION-SUBSCRIPTION-SLOT:1"], []),
 ("What are the highlights of this major release?", "17", V, ["RELEASE-17-HIGHLIGHTS"], []),
 ("What are the highlights of this major release?", "16", V, ["RELEASE-16-HIGHLIGHTS"], []),
 ("What changed in server configuration in this major release?", "17", V, ["RELEASE-17-SERVER-CONFIG"], []),
 ("What changed in server configuration in this major release?", "16", V, ["RELEASE-16-SERVER-CONFIG"], []),
 ("Which statistics view reports checkpoint counts and timing?", "16", V, ["MONITORING-PG-STAT-BGWRITER-VIEW", "PG-STAT-BGWRITER-VIEW"], []),
 ("Which statistics view reports checkpoint counts and timing?", "17", V, ["MONITORING-PG-STAT-CHECKPOINTER-VIEW", "PG-STAT-CHECKPOINTER-VIEW"], []),
 ("What incompatibilities should I expect when migrating to this version?", "17", V, ["RELEASE-17-MIGRATION"], []),
 ("What incompatibilities should I expect when migrating to this version?", "16", V, ["RELEASE-16-MIGRATION"], []),
 ("What does pg_dump --filter do?", "17", V, ["PG-DUMP-OPTIONS::FILTER-FILENAME"], []),
 ("Which parameters size the SLRU caches for transaction status?", "17", V, ["GUC-TRANSACTION-BUFFERS", "GUC-SUBTRANSACTION-BUFFERS:1", "GUC-COMMIT-TIMESTAMP-BUFFERS:1"], []),
 ("What happened to old_snapshot_threshold?", "17", V, ["RELEASE-17-MIGRATION"], []),
 ("Is db_user_namespace still supported?", "17", V, ["RELEASE-17-MIGRATION"], []),
 ("transaction_timeout", "16", W, [], []),
 ("How do I combine incremental backups with pg_combinebackup?", "16", W, [], []),
 ("JSON_TABLE", "16", W, [], []),
 ("summarize_wal", "16", W, [], []),
 ("pg_stat_checkpointer", "16", W, [], []),
 ("allow_alter_system", "16", W, [], []),
 ("COPY ON_ERROR option", "16", W, [], []),
 ("sync_replication_slots", "16", W, [], []),
 ("io_combine_limit", "16", W, [], []),
 ("pg_wait_events view", "16", W, [], []),
 ("wal_summary_keep_time", "16", W, [], []),
 ("pg_basebackup --incremental", "16", W, [], []),
 ("How do I configure Kubernetes autoscaling for Postgres pods?", "17", U, [], []),
 ("What is the default value of max_magic_buffers?", "16", U, [], []),
 ("How do I enable Oracle-style automatic undo tablespaces?", "17", U, [], []),
 ("What port does MySQL listen on by default?", "16", U, [], []),
 ("How do I configure PgBouncer transaction pooling mode?", "17", U, [], []),
 ("What is the price of a PostgreSQL enterprise license?", "16", U, [], []),
 ("How do I build an HNSW vector index with pgvector?", "17", U, [], []),
 ("Which AWS RDS instance class should I choose?", "16", U, [], []),
 ("How do I tune the Redis maxmemory-policy?", "17", U, [], []),
 ("What does the setting quantum_cache_mode do?", "16", U, [], []),
 ("transaction_timeout", None, M, [], []),
 ("Which statistics view reports checkpoint counts and timing?", None, M, [], []),
 ("What changed in server configuration in this major release?", None, M, [], []),
 ("pg_combinebackup", None, M, [], []),
 ("What is the default for max_connections?", None, M, [], []),
]

# Topic groups held out for dev (tuning + calibration). Everything else is test.
DEV_TOPICS = {"runtime-config-client", "runtime-config-locks", "routine-vacuuming", "indexes-types",
              "sql-copy", "app-pgdump", "warm-standby", "errcodes-appendix", "auth-pg-hba-conf",
              "auth-password", "populate", "release-16", "sql-explain", "using-explain"}


def build(sections: dict) -> list[dict]:
    """sections: {(version, anchor): page}"""
    out, errors = [], []
    for i, (q, v, cat, gold, expect) in enumerate(Q, 1):
        g = []
        for item in gold:
            anchor, _, grade = item.partition(":1") if item.endswith(":1") else (item, "", "")
            anchor = item[:-2] if item.endswith(":1") else item
            page = sections.get((v, anchor))
            if page is None:
                errors.append(f"q{i} [{v}] unknown anchor {anchor}")
                continue
            g.append({"page": page, "anchor": anchor, "grade": 1 if item.endswith(":1") else 2})
        primary = g[0]["page"] if g else None
        split = ("dev" if primary in DEV_TOPICS else "test") if primary else ("dev" if i % 3 == 0 else "test")
        out.append({"id": f"q{i:03d}", "question": q, "version": v, "category": cat, "split": split,
                    "answerable": cat not in (W, U, M), "expected_status":
                    {W: "not_in_version|abstain", U: "abstain|not_in_version", M: "needs_version"}.get(cat, "answered"),
                    "gold": g, "expect": expect})
    if errors:
        print("\n".join(errors), file=sys.stderr)
    assign_group_splits(out)
    return out


def assign_group_splits(rows: list[dict]) -> None:
    """Questions that share a judged section (same version + anchor) or a primary page form one group,
    and a whole group goes to one split, so no judged section is used for both tuning and testing."""
    parent = list(range(len(rows)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    seen: dict = {}
    for i, r in enumerate(rows):
        keys = [("sec", r["version"], g["anchor"]) for g in r["gold"]]
        if r["gold"]:
            keys.append(("page", r["gold"][0]["page"]))
        for k in keys:
            if k in seen:
                parent[find(i)] = find(seen[k])
            else:
                seen[k] = i
    groups: dict[int, list[int]] = {}
    for i, r in enumerate(rows):
        if r["gold"]:
            groups.setdefault(find(i), []).append(i)
    for members in groups.values():
        dev_votes = sum(rows[i]["gold"][0]["page"] in DEV_TOPICS for i in members)
        split = "dev" if 2 * dev_votes > len(members) else "test"
        for i in members:
            rows[i]["split"] = split


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
    from depth.corpus.chunk import load_chunks

    secs = {(c.version, c.anchor): c.page for c in load_chunks()}
    rows = build(secs)
    path = Path(__file__).with_name("questions.jsonl")
    path.write_text("".join(json.dumps(r) + "\n" for r in rows))
    from collections import Counter
    print(len(rows), "questions", dict(Counter(r["split"] for r in rows)), dict(Counter(r["category"] for r in rows)))
