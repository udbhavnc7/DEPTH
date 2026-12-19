//! Restricted Lua 5.4 runtime (`mlua`) for pure scoring, fusion, and evidence selection policies.

use depth_protocol::sha256_hex;
use mlua::{HookTriggers, Lua, LuaOptions, StdLib, Table, Value, VmState};
use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use thiserror::Error;

pub const LUA_MEMORY_LIMIT_BYTES: usize = 16 * 1024 * 1024;
pub const LUA_MAX_INSTRUCTIONS_PER_CALL: u64 = 5_000_000;

const TOKENS_LUA: &str = include_str!("../../../policies/lua/tokens.lua");
const CLASSIFY_LUA: &str = include_str!("../../../policies/lua/classify.lua");
const BM25_LUA: &str = include_str!("../../../policies/lua/bm25.lua");
const FUSE_LUA: &str = include_str!("../../../policies/lua/fuse.lua");
const EVIDENCE_LUA: &str = include_str!("../../../policies/lua/evidence.lua");
const REVIEW_LUA: &str = include_str!("../../../policies/lua/review.lua");

#[derive(Debug, Error)]
pub enum LuaPolicyError {
    #[error("lua runtime error: {0}")]
    Runtime(#[from] mlua::Error),
    #[error("policy validation error: {0}")]
    Validation(String),
    #[error("policy digest mismatch: expected {expected}, got {actual}")]
    DigestMismatch { expected: String, actual: String },
}

#[derive(Debug, Clone, PartialEq)]
pub struct FusedCandidate {
    pub chunk_id: String,
    pub lexical_rank: Option<u32>,
    pub dense_rank: Option<u32>,
    pub lexical_part: f64,
    pub dense_part: f64,
    pub total: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PostingInput {
    pub doc_ord: usize,
    pub tf: u32,
}

/// Computes deterministic SHA-256 over all bundled pure Lua policies.
pub fn bundled_policy_digest() -> String {
    let mut joined = String::new();
    for src in [TOKENS_LUA, CLASSIFY_LUA, BM25_LUA, FUSE_LUA, EVIDENCE_LUA, REVIEW_LUA] {
        joined.push_str(src);
        joined.push('\n');
    }
    sha256_hex(joined.as_bytes())
}

pub struct LuaPolicyEngine {
    lua: Lua,
    bm25_mod: Table,
    fuse_mod: Table,
    evidence_mod: Table,
    classify_mod: Table,
    review_mod: Table,
    budget_counter: Arc<AtomicU64>,
    pub policy_digest: String,
}

impl LuaPolicyEngine {
    /// Creates an isolated Lua 5.4 runtime with OS/IO/package/debug APIs stripped and bounded memory + instructions.
    pub fn new(expected_digest: Option<&str>) -> Result<Self, LuaPolicyError> {
        let actual = bundled_policy_digest();
        if let Some(expected) = expected_digest {
            if expected != actual {
                return Err(LuaPolicyError::DigestMismatch {
                    expected: expected.to_string(),
                    actual,
                });
            }
        }

        let libs = StdLib::MATH | StdLib::STRING | StdLib::TABLE | StdLib::UTF8;
        let lua = Lua::new_with(libs, LuaOptions::default())?;
        lua.set_memory_limit(LUA_MEMORY_LIMIT_BYTES)?;

        let globals = lua.globals();
        for forbidden in ["dofile", "loadfile", "load", "os", "io", "debug", "package", "require", "collectgarbage"] {
            globals.set(forbidden, Value::Nil)?;
        }

        let counter = Arc::new(AtomicU64::new(0));
        let counter_hook = counter.clone();
        lua.set_hook(
            HookTriggers::new().every_nth_instruction(10_000),
            move |_lua, _debug| {
                let count = counter_hook.fetch_add(10_000, Ordering::Relaxed) + 10_000;
                if count > LUA_MAX_INSTRUCTIONS_PER_CALL {
                    Err(mlua::Error::RuntimeError(
                        "lua policy instruction limit exceeded".to_string(),
                    ))
                } else {
                    Ok(VmState::Continue)
                }
            },
        );

        let bm25_mod: Table = lua.load(BM25_LUA).set_name("bm25.lua").eval()?;
        let fuse_mod: Table = lua.load(FUSE_LUA).set_name("fuse.lua").eval()?;
        let evidence_mod: Table = lua.load(EVIDENCE_LUA).set_name("evidence.lua").eval()?;
        let classify_mod: Table = lua.load(CLASSIFY_LUA).set_name("classify.lua").eval()?;
        let review_mod: Table = lua.load(REVIEW_LUA).set_name("review.lua").eval()?;

        Ok(Self {
            lua,
            bm25_mod,
            fuse_mod,
            evidence_mod,
            classify_mod,
            review_mod,
            budget_counter: counter,
            policy_digest: actual,
        })
    }

    fn reset_budget(&self) {
        self.budget_counter.store(0, Ordering::Relaxed);
    }

    /// Evaluates a raw expression inside the sandbox (for security regression tests).
    pub fn eval_sandboxed_bool(&self, expr: &str) -> Result<bool, LuaPolicyError> {
        self.reset_budget();
        let val: bool = self.lua.load(expr).eval()?;
        Ok(val)
    }

    /// Scores posting batches via `policies/lua/bm25.lua` and validates finite, non-negative, bounded results.
    #[allow(clippy::too_many_arguments)]
    pub fn score_bm25_batch(
        &self,
        postings: &[PostingInput],
        n_docs: usize,
        df: usize,
        doc_lengths: &[u32],
        mean_length: f64,
        k1: f64,
        b: f64,
    ) -> Result<Vec<(usize, f64)>, LuaPolicyError> {
        if postings.is_empty() {
            return Ok(Vec::new());
        }
        self.reset_budget();

        let lua_postings = self.lua.create_table_with_capacity(postings.len(), 0)?;
        let mut eligible_ords = HashSet::with_capacity(postings.len());
        for (i, p) in postings.iter().enumerate() {
            eligible_ords.insert(p.doc_ord);
            let row = self.lua.create_table_with_capacity(0, 2)?;
            row.set("doc_ord", (p.doc_ord + 1) as i64)?;
            row.set("tf", p.tf as i64)?;
            lua_postings.set(i + 1, row)?;
        }

        let lua_lengths = self.lua.create_table_with_capacity(doc_lengths.len(), 0)?;
        for (i, &len) in doc_lengths.iter().enumerate() {
            lua_lengths.set(i + 1, len as i64)?;
        }

        let func: mlua::Function = self.bm25_mod.get("score_term_postings")?;
        let res_table: Table = func.call((
            lua_postings,
            n_docs as i64,
            df as i64,
            lua_lengths,
            mean_length,
            k1,
            b,
        ))?;

        let mut out = Vec::with_capacity(postings.len());
        for pair in res_table.sequence_values::<Table>() {
            let row = pair?;
            let one_based_ord: i64 = row.get("doc_ord")?;
            let score: f64 = row.get("score")?;
            if one_based_ord < 1 {
                return Err(LuaPolicyError::Validation("invalid ordinal from lua bm25".to_string()));
            }
            let ord = (one_based_ord - 1) as usize;
            if !eligible_ords.contains(&ord) {
                return Err(LuaPolicyError::Validation(
                    "lua bm25 returned ineligible doc ordinal".to_string(),
                ));
            }
            if !score.is_finite() || score < 0.0 {
                return Err(LuaPolicyError::Validation(
                    "lua bm25 returned non-finite or negative score".to_string(),
                ));
            }
            out.push((ord, score));
        }
        Ok(out)
    }

    /// Runs `policies/lua/fuse.lua` over distinct lexical and dense ID lists, validating subset membership and order.
    pub fn fuse_rrf(
        &self,
        k: u32,
        lexical_ids: &[String],
        dense_ids: &[String],
    ) -> Result<Vec<FusedCandidate>, LuaPolicyError> {
        self.reset_budget();
        let allowed_ids: HashSet<&str> = lexical_ids
            .iter()
            .chain(dense_ids.iter())
            .map(String::as_str)
            .collect();

        let input = self.lua.create_table_with_capacity(0, 3)?;
        input.set("k", k as i64)?;

        let lex_tbl = self.lua.create_table_with_capacity(lexical_ids.len(), 0)?;
        for (i, id) in lexical_ids.iter().enumerate() {
            lex_tbl.set(i + 1, id.as_str())?;
        }
        input.set("lexical", lex_tbl)?;

        let dense_tbl = self.lua.create_table_with_capacity(dense_ids.len(), 0)?;
        for (i, id) in dense_ids.iter().enumerate() {
            dense_tbl.set(i + 1, id.as_str())?;
        }
        input.set("dense", dense_tbl)?;

        let func: mlua::Function = self.fuse_mod.get("fuse")?;
        let rows_tbl: Table = func.call(input)?;

        let mut out = Vec::new();
        let mut seen = HashSet::new();
        for pair in rows_tbl.sequence_values::<Table>() {
            let row = pair?;
            let chunk_id: String = row.get("chunk_id")?;
            if !allowed_ids.contains(chunk_id.as_str()) {
                return Err(LuaPolicyError::Validation(format!(
                    "lua fuse fabricated or leaked foreign chunk_id '{chunk_id}'"
                )));
            }
            if !seen.insert(chunk_id.clone()) {
                return Err(LuaPolicyError::Validation(
                    "lua fuse emitted duplicate chunk_id".to_string(),
                ));
            }
            let lexical_rank: Option<u32> = row.get("lexical_rank")?;
            let dense_rank: Option<u32> = row.get("dense_rank")?;
            let lexical_part: f64 = row.get("lexical_part")?;
            let dense_part: f64 = row.get("dense_part")?;
            let total: f64 = row.get("total")?;

            if !lexical_part.is_finite()
                || !dense_part.is_finite()
                || !total.is_finite()
                || lexical_part < 0.0
                || dense_part < 0.0
            {
                return Err(LuaPolicyError::Validation(
                    "non-finite or negative RRF score from lua".to_string(),
                ));
            }

            out.push(FusedCandidate {
                chunk_id,
                lexical_rank,
                dense_rank,
                lexical_part,
                dense_part,
                total,
            });
        }
        Ok(out)
    }

    /// Validates a manually constructed or Lua-returned candidate list against an allowed snapshot set (for host boundary enforcement).
    pub fn validate_fused_subset(
        allowed_snapshot_ids: &HashSet<&str>,
        candidates: &[FusedCandidate],
    ) -> Result<(), LuaPolicyError> {
        let mut seen = HashSet::new();
        for c in candidates {
            if !allowed_snapshot_ids.contains(c.chunk_id.as_str()) {
                return Err(LuaPolicyError::Validation(format!(
                    "foreign chunk_id '{}' rejected by Rust host",
                    c.chunk_id
                )));
            }
            if !seen.insert(c.chunk_id.as_str()) {
                return Err(LuaPolicyError::Validation(
                    "duplicate chunk_id rejected".to_string(),
                ));
            }
            if !c.total.is_finite() || c.lexical_part < 0.0 || c.dense_part < 0.0 {
                return Err(LuaPolicyError::Validation("invalid rank contribution".to_string()));
            }
        }
        Ok(())
    }

    pub fn classify_query(
        &self,
        has_underscore: bool,
        has_dot: bool,
        has_flag: bool,
        has_sqlstate: bool,
        word_count: usize,
    ) -> Result<String, LuaPolicyError> {
        self.reset_budget();
        let tbl = self.lua.create_table_with_capacity(0, 5)?;
        tbl.set("has_underscore", has_underscore)?;
        tbl.set("has_dot", has_dot)?;
        tbl.set("has_flag", has_flag)?;
        tbl.set("has_sqlstate", has_sqlstate)?;
        tbl.set("word_count", word_count as i64)?;
        let func: mlua::Function = self.classify_mod.get("classify")?;
        let label: String = func.call(tbl)?;
        match label.as_str() {
            "identifier" | "concept" | "mixed" => Ok(label),
            _ => Err(LuaPolicyError::Validation(
                "unexpected query classification label".to_string(),
            )),
        }
    }

    pub fn select_evidence_pack(
        &self,
        candidates: &[(&str, usize)],
        max_chunks: usize,
        max_tokens: usize,
    ) -> Result<Vec<String>, LuaPolicyError> {
        self.reset_budget();
        let allowed: HashSet<&str> = candidates.iter().map(|(id, _)| *id).collect();
        let tbl = self.lua.create_table_with_capacity(candidates.len(), 0)?;
        for (i, (id, tokens)) in candidates.iter().enumerate() {
            let row = self.lua.create_table_with_capacity(0, 2)?;
            row.set("chunk_id", *id)?;
            row.set("tokens", (*tokens).max(1) as i64)?;
            tbl.set(i + 1, row)?;
        }
        let func: mlua::Function = self.evidence_mod.get("select_pack")?;
        let chosen: Table = func.call((tbl, max_chunks as i64, max_tokens as i64))?;
        let mut out = Vec::new();
        for item in chosen.sequence_values::<String>() {
            let cid = item?;
            if !allowed.contains(cid.as_str()) {
                return Err(LuaPolicyError::Validation(
                    "evidence policy returned non-candidate chunk_id".to_string(),
                ));
            }
            out.push(cid);
        }
        Ok(out)
    }

    pub fn suggest_review_label(
        &self,
        left: Option<(&str, &str, &str)>,
        right: Option<(&str, &str, &str)>,
    ) -> Result<String, LuaPolicyError> {
        self.reset_budget();
        let make_side = |s: Option<(&str, &str, &str)>| -> Result<Value, mlua::Error> {
            match s {
                None => Ok(Value::Nil),
                Some((pred, val, excerpt)) => {
                    let t = self.lua.create_table_with_capacity(0, 3)?;
                    t.set("predicate", pred)?;
                    t.set("value", val)?;
                    t.set("excerpt", excerpt)?;
                    Ok(Value::Table(t))
                }
            }
        };
        let func: mlua::Function = self.review_mod.get("suggest_label")?;
        let label: String = func.call((make_side(left)?, make_side(right)?))?;
        let valid = [
            "capability_changed",
            "wording_changed",
            "equivalent_evidence",
            "needs_review",
            "insufficient_evidence",
        ];
        if valid.contains(&label.as_str()) {
            Ok(label)
        } else {
            Err(LuaPolicyError::Validation(
                "unexpected review label".to_string(),
            ))
        }
    }

    /// Sums per-term Lua BM25 scores into accumulated document totals.
    pub fn accumulate_bm25(
        &self,
        term_batches: &[(&[PostingInput], usize)],
        n_docs: usize,
        doc_lengths: &[u32],
        mean_length: f64,
        k1: f64,
        b: f64,
    ) -> Result<HashMap<usize, f64>, LuaPolicyError> {
        let mut totals = HashMap::new();
        for (postings, df) in term_batches {
            let batch_scores =
                self.score_bm25_batch(postings, n_docs, *df, doc_lengths, mean_length, k1, b)?;
            for (ord, score) in batch_scores {
                *totals.entry(ord).or_insert(0.0) += score;
            }
        }
        Ok(totals)
    }
}
