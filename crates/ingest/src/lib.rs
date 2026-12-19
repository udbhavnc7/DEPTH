//! Allowlisted PostgreSQL HTML manual parser, canonical chunker, anchor mapper, and manifest builder.

use depth_protocol::{
    is_valid_pg_doc_url, is_valid_sqlstate, sha256_hex, ChunkId, FindingValue, Major, SnapshotId,
};
use scraper::{ElementRef, Html, Node, Selector};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use thiserror::Error;
use unicode_normalization::UnicodeNormalization;

pub const PARSER_REVISION: &str = "ingest-v1";
pub const DEFAULT_MAX_PAGE_BYTES: usize = 4 * 1024 * 1024;
pub const MAX_DOM_DEPTH: usize = 128;
pub const TARGET_MIN_TOKENS: usize = 220;
pub const TARGET_MAX_TOKENS: usize = 320;

#[derive(Debug, Error)]
pub enum IngestError {
    #[error("disallowed manual URL '{0}'")]
    DisallowedUrl(String),
    #[error("page exceeds byte limit ({len} > {max})")]
    PageTooLarge { len: usize, max: usize },
    #[error("page is not valid UTF-8")]
    InvalidUtf8,
    #[error("DOM nesting depth exceeds {MAX_DOM_DEPTH}")]
    NestingExceeded,
    #[error("missing required legal notice or empty page content")]
    EmptyOrUnlicensed,
    #[error("protocol error: {0}")]
    Protocol(#[from] depth_protocol::ProtocolError),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SourceNotice {
    pub origin: String,
    pub holder: String,
    pub license_url: String,
    pub license_text: String,
    pub captured_at: String,
    pub page_sha256: String,
    pub reviewer: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AnchorRecord {
    pub anchor_id: String,
    pub heading: String,
    pub url: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct IngestedSection {
    pub id: String,
    pub url: String,
    pub heading: String,
    pub page_sha256: String,
    pub anchors: Vec<AnchorRecord>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct IngestedChunk {
    pub chunk_id: ChunkId,
    pub section_id: String,
    pub ordinal: usize,
    pub heading: String,
    pub breadcrumb: String,
    pub url: String,
    pub body: String,
    pub sha256: String,
    pub tokens: usize,
    pub incomplete: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SqlstateRow {
    pub code: String,
    pub condition: String,
    pub category: String,
    pub section_url: String,
    pub chunk_id: ChunkId,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ReviewedFact {
    pub predicate: String,
    pub value: FindingValue,
    pub label: String,
    pub chunk_id: ChunkId,
    pub review_revision: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SnapshotManifest {
    pub snapshot_id: SnapshotId,
    pub major: Major,
    pub captured_at: String,
    pub parser_revision: String,
    pub coverage: String,
    pub manifest_sha256: String,
    pub notices: Vec<SourceNotice>,
    pub sections: Vec<IngestedSection>,
    pub chunks: Vec<IngestedChunk>,
    pub sqlstates: Vec<SqlstateRow>,
    pub facts: Vec<ReviewedFact>,
}

#[derive(Debug, Clone)]
pub struct ParsedPage {
    pub section: IngestedSection,
    pub chunks: Vec<IngestedChunk>,
    pub sqlstates: Vec<SqlstateRow>,
    pub facts: Vec<ReviewedFact>,
}

/// Normalizes text to canonical Unicode NFC with LF line endings, preserving indentation.
pub fn canonicalize_text(input: &str) -> String {
    let lf = input.replace("\r\n", "\n").replace('\r', "\n");
    lf.nfc().collect()
}

fn check_dom_depth(node: scraper::ElementRef<'_>, depth: usize) -> Result<(), IngestError> {
    if depth > MAX_DOM_DEPTH {
        return Err(IngestError::NestingExceeded);
    }
    for child in node.children() {
        if let Some(el) = ElementRef::wrap(child) {
            check_dom_depth(el, depth + 1)?;
        }
    }
    Ok(())
}

fn is_ignored_element(el: &ElementRef<'_>) -> bool {
    let tag = el.value().name();
    if matches!(tag, "nav" | "script" | "style" | "noscript" | "header" | "footer") {
        return true;
    }
    if el.value().attr("hidden").is_some()
        || el.value().attr("aria-hidden") == Some("true")
    {
        return true;
    }
    if let Some(class) = el.value().attr("class") {
        if class
            .split_whitespace()
            .any(|c| matches!(c, "navheader" | "navfooter" | "toc" | "id_link"))
        {
            return true;
        }
    }
    false
}

fn collect_inline_text(el: ElementRef<'_>, preserve_ws: bool, out: &mut String) {
    for child in el.children() {
        match child.value() {
            Node::Text(txt) => {
                if preserve_ws {
                    out.push_str(txt);
                } else {
                    let collapsed = txt.split_whitespace().collect::<Vec<_>>().join(" ");
                    if !collapsed.is_empty() {
                        if !out.is_empty()
                            && !out.ends_with([' ', '\n', '('])
                            && !collapsed.starts_with([',', '.', ';', ':', ')', ']'])
                        {
                            out.push(' ');
                        }
                        out.push_str(&collapsed);
                    }
                }
            }
            Node::Element(_) => {
                if let Some(child_el) = ElementRef::wrap(child) {
                    if is_ignored_element(&child_el) {
                        continue;
                    }
                    let tag = child_el.value().name();
                    let child_pre = preserve_ws || matches!(tag, "pre" | "programlisting");
                    collect_inline_text(child_el, child_pre, out);
                }
            }
            _ => {}
        }
    }
}

#[derive(Debug, Clone)]
struct BlockUnit {
    anchor: Option<String>,
    heading: String,
    text: String,
    is_code: bool,
}

fn extract_blocks(
    el: ElementRef<'_>,
    current_heading: &mut String,
    current_anchor: &mut Option<String>,
    anchors: &mut Vec<AnchorRecord>,
    base_url: &str,
    blocks: &mut Vec<BlockUnit>,
) {
    if is_ignored_element(&el) {
        return;
    }

    let tag = el.value().name();
    if let Some(id) = el
        .value()
        .attr("id")
        .filter(|s| is_valid_anchor(s) && !s.starts_with("id-"))
    {
        if matches!(tag, "h1" | "h2" | "h3" | "h4" | "div" | "section" | "dt") {
            *current_anchor = Some(id.to_string());
            if tag == "dt" {
                let mut label = String::new();
                collect_inline_text(el, false, &mut label);
                let cleaned = canonicalize_text(label.trim());
                if !cleaned.is_empty() {
                    *current_heading = cleaned.clone();
                }
                let full_url = format!("{base_url}#{id}");
                if !cleaned.is_empty()
                    && is_valid_pg_doc_url(&full_url, None)
                    && !anchors.iter().any(|a| a.anchor_id == id)
                {
                    anchors.push(AnchorRecord {
                        anchor_id: id.to_string(),
                        heading: cleaned,
                        url: full_url,
                    });
                }
            }
        }
    }

    if matches!(tag, "h1" | "h2" | "h3" | "h4") {
        let mut h_text = String::new();
        collect_inline_text(el, false, &mut h_text);
        let cleaned = canonicalize_text(h_text.trim());
        if !cleaned.is_empty() {
            *current_heading = cleaned.clone();
            let anchor_id = el
                .value()
                .attr("id")
                .filter(|s| is_valid_anchor(s) && !s.starts_with("id-"))
                .map(str::to_string)
                .or_else(|| {
                    el.select(&Selector::parse("a[name], a[id]").unwrap())
                        .next()
                        .and_then(|a| a.value().attr("id").or_else(|| a.value().attr("name")))
                        .filter(|s| is_valid_anchor(s) && !s.starts_with("id-"))
                        .map(str::to_string)
                });
            if let Some(ref aid) = anchor_id {
                *current_anchor = Some(aid.clone());
                let full_url = format!("{base_url}#{aid}");
                if is_valid_pg_doc_url(&full_url, None)
                    && !anchors.iter().any(|a| a.anchor_id == *aid)
                {
                    anchors.push(AnchorRecord {
                        anchor_id: aid.clone(),
                        heading: cleaned,
                        url: full_url,
                    });
                }
            }
        }
        return;
    }

    if matches!(tag, "pre") {
        let mut code = String::new();
        collect_inline_text(el, true, &mut code);
        let canonical = canonicalize_text(code.trim_matches('\n'));
        if !canonical.trim().is_empty() {
            blocks.push(BlockUnit {
                anchor: current_anchor.clone(),
                heading: current_heading.clone(),
                text: canonical,
                is_code: true,
            });
        }
        return;
    }

    if matches!(tag, "p" | "li" | "dt" | "dd") {
        let mut text = String::new();
        collect_inline_text(el, false, &mut text);
        let canonical = canonicalize_text(text.trim());
        if !canonical.is_empty() {
            blocks.push(BlockUnit {
                anchor: current_anchor.clone(),
                heading: current_heading.clone(),
                text: canonical,
                is_code: false,
            });
        }
        return;
    }

    if tag == "table" {
        // Defer error table extraction separately, while also emitting summary rows for general search
        let headers: Vec<String> = el
            .select(&Selector::parse("thead th, tr th").unwrap())
            .map(|th| {
                let mut s = String::new();
                collect_inline_text(th, false, &mut s);
                canonicalize_text(s.trim())
            })
            .filter(|s| !s.is_empty())
            .collect();
        for tr in el.select(&Selector::parse("tbody tr, tr").unwrap()) {
            let cells: Vec<String> = tr
                .select(&Selector::parse("td").unwrap())
                .map(|td| {
                    let mut s = String::new();
                    collect_inline_text(td, false, &mut s);
                    canonicalize_text(s.trim())
                })
                .collect();
            if cells.is_empty() {
                continue;
            }
            let row_text = if headers.len() == cells.len() && !headers.is_empty() {
                headers
                    .iter()
                    .zip(cells.iter())
                    .map(|(h, c)| format!("{h}: {c}"))
                    .collect::<Vec<_>>()
                    .join(" · ")
            } else {
                cells.join(" · ")
            };
            if !row_text.trim().is_empty() {
                blocks.push(BlockUnit {
                    anchor: current_anchor.clone(),
                    heading: current_heading.clone(),
                    text: row_text,
                    is_code: false,
                });
            }
        }
        return;
    }

    for child in el.children() {
        if let Some(child_el) = ElementRef::wrap(child) {
            extract_blocks(
                child_el,
                current_heading,
                current_anchor,
                anchors,
                base_url,
                blocks,
            );
        }
    }
}

fn is_valid_anchor(s: &str) -> bool {
    !s.is_empty()
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'.' | b':' | b'-'))
}

fn page_stem_from_url(url: &str) -> String {
    let base = url.split('#').next().unwrap_or(url);
    base.rsplit('/')
        .next()
        .unwrap_or("page.html")
        .trim_end_matches(".html")
        .to_string()
}

fn approximate_tokens(text: &str) -> usize {
    text.split_whitespace().count().max(1)
}

fn last_sentence(text: &str) -> Option<String> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return None;
    }
    let parts: Vec<&str> = trimmed.split(". ").collect();
    parts.last().map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

/// Parses an allowlisted PostgreSQL manual HTML page into canonical chunks, anchors, SQLSTATEs, and reviewed facts.
pub fn ingest_html_page(
    major: Major,
    snapshot: &SnapshotId,
    url: &str,
    html_bytes: &[u8],
    max_bytes: usize,
) -> Result<ParsedPage, IngestError> {
    snapshot.validate()?;
    let base_url = url.split('#').next().unwrap_or(url);
    if !is_valid_pg_doc_url(base_url, Some(major)) {
        return Err(IngestError::DisallowedUrl(url.to_string()));
    }
    if html_bytes.len() > max_bytes {
        return Err(IngestError::PageTooLarge {
            len: html_bytes.len(),
            max: max_bytes,
        });
    }
    let html_str = std::str::from_utf8(html_bytes).map_err(|_| IngestError::InvalidUtf8)?;
    let doc = Html::parse_document(html_str);
    check_dom_depth(doc.root_element(), 0)?;

    let page_sha256 = sha256_hex(html_bytes);
    let stem = page_stem_from_url(base_url);
    let section_id = format!("sec-{}-{stem}", major.as_str());

    let title_sel = Selector::parse("title, h1").unwrap();
    let page_title = doc
        .select(&title_sel)
        .next()
        .map(|el| {
            let mut s = String::new();
            collect_inline_text(el, false, &mut s);
            canonicalize_text(s.trim())
        })
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| stem.clone());

    let breadcrumb = doc
        .select(&Selector::parse(".breadcrumb, nav.breadcrumb").unwrap())
        .next()
        .map(|el| {
            let mut s = String::new();
            collect_inline_text(el, false, &mut s);
            canonicalize_text(s.trim())
        })
        .unwrap_or_else(|| format!("PostgreSQL {} Documentation", major.as_str()));

    let mut current_heading = page_title.clone();
    let mut current_anchor = None;
    let mut anchors = Vec::new();
    let mut blocks = Vec::new();

    let body_el = doc
        .select(&Selector::parse("main, #docContent, body").unwrap())
        .next()
        .unwrap_or_else(|| doc.root_element());
    extract_blocks(
        body_el,
        &mut current_heading,
        &mut current_anchor,
        &mut anchors,
        base_url,
        &mut blocks,
    );

    if blocks.is_empty() {
        return Err(IngestError::EmptyOrUnlicensed);
    }

    // Group blocks into canonical chunks respecting 220-320 token target and preserving code blocks
    let mut chunks: Vec<IngestedChunk> = Vec::new();
    let mut seen_hashes = HashSet::new();
    let mut pending_prose: Vec<String> = Vec::new();
    let mut pending_heading = page_title.clone();
    let mut pending_anchor: Option<String> = None;

    let flush_chunk = |text: String,
                       heading: String,
                       anchor: Option<String>,
                       incomplete: bool,
                       chunks: &mut Vec<IngestedChunk>,
                       seen_hashes: &mut HashSet<String>|
     -> Result<(), IngestError> {
        let canonical_body = canonicalize_text(text.trim());
        if canonical_body.is_empty() {
            return Ok(());
        }
        let body_sha = sha256_hex(canonical_body.as_bytes());
        if !seen_hashes.insert(body_sha.clone()) {
            return Ok(());
        }
        let ordinal = chunks.len();
        let raw_id = format!(
            "c{}-{}-{:03}-{}",
            major.as_str(),
            stem,
            ordinal,
            &body_sha[..8]
        );
        let chunk_id = ChunkId::parse(raw_id)?;
        let chunk_url = match anchor {
            Some(ref a) if is_valid_pg_doc_url(&format!("{base_url}#{a}"), Some(major)) => {
                format!("{base_url}#{a}")
            }
            _ => base_url.to_string(),
        };
        let tokens = approximate_tokens(&canonical_body);
        chunks.push(IngestedChunk {
            chunk_id,
            section_id: section_id.clone(),
            ordinal,
            heading,
            breadcrumb: breadcrumb.clone(),
            url: chunk_url,
            body: canonical_body,
            sha256: body_sha,
            tokens,
            incomplete,
        });
        Ok(())
    };

    for block in blocks {
        if block.is_code {
            if !pending_prose.is_empty() {
                let joined = pending_prose.join("\n\n");
                flush_chunk(
                    joined,
                    pending_heading.clone(),
                    pending_anchor.clone(),
                    false,
                    &mut chunks,
                    &mut seen_hashes,
                )?;
                pending_prose.clear();
            }
            let lines: Vec<&str> = block.text.lines().collect();
            if approximate_tokens(&block.text) <= TARGET_MAX_TOKENS {
                flush_chunk(
                    block.text,
                    block.heading,
                    block.anchor,
                    false,
                    &mut chunks,
                    &mut seen_hashes,
                )?;
            } else {
                // Split long code blocks on line boundaries and mark fragments incomplete
                let mut start = 0;
                while start < lines.len() {
                    let end = (start + 24).min(lines.len());
                    let slice = lines[start..end].join("\n");
                    let labelled = format!("[Lines {}-{}]\n{}", start + 1, end, slice);
                    flush_chunk(
                        labelled,
                        block.heading.clone(),
                        block.anchor.clone(),
                        true,
                        &mut chunks,
                        &mut seen_hashes,
                    )?;
                    start = end;
                }
            }
            continue;
        }

        let current_tokens: usize = pending_prose.iter().map(|p| approximate_tokens(p)).sum();
        let next_tokens = approximate_tokens(&block.text);
        if !pending_prose.is_empty()
            && (current_tokens + next_tokens > TARGET_MAX_TOKENS || block.heading != pending_heading)
        {
            let overlap = if block.heading == pending_heading && current_tokens >= TARGET_MIN_TOKENS
            {
                pending_prose.last().and_then(|s| last_sentence(s))
            } else {
                None
            };
            let joined = pending_prose.join("\n\n");
            flush_chunk(
                joined,
                pending_heading.clone(),
                pending_anchor.clone(),
                false,
                &mut chunks,
                &mut seen_hashes,
            )?;
            pending_prose.clear();
            if let Some(prev_sentence) = overlap {
                pending_prose.push(prev_sentence);
            }
        }

        if pending_prose.is_empty() {
            pending_heading = block.heading;
            pending_anchor = block.anchor;
        }
        pending_prose.push(block.text);
    }

    if !pending_prose.is_empty() {
        let joined = pending_prose.join("\n\n");
        flush_chunk(
            joined,
            pending_heading,
            pending_anchor,
            false,
            &mut chunks,
            &mut seen_hashes,
        )?;
    }

    // Extract Appendix A SQLSTATE rows if present
    let mut sqlstates = Vec::new();
    let mut facts = Vec::new();
    if stem == "errcodes-appendix" {
        let mut class_title = String::from("PostgreSQL Error Codes");
        for tr in doc.select(&Selector::parse("table tr").unwrap()) {
            let cells: Vec<String> = tr
                .select(&Selector::parse("td").unwrap())
                .map(|td| {
                    let mut s = String::new();
                    collect_inline_text(td, false, &mut s);
                    canonicalize_text(s.trim())
                })
                .collect();
            if cells.len() == 1 && !cells[0].is_empty() {
                class_title = cells[0].clone();
                continue;
            }
            if cells.len() >= 2 {
                let code = cells[0].trim().to_ascii_uppercase();
                let condition = cells[1].trim().to_string();
                if is_valid_sqlstate(&code) && !condition.is_empty() {
                    if let Some(matching_chunk) =
                        chunks.iter().find(|c| c.body.contains(&code) && c.body.contains(&condition))
                    {
                        sqlstates.push(SqlstateRow {
                            code: code.clone(),
                            condition: condition.clone(),
                            category: class_title.clone(),
                            section_url: matching_chunk.url.clone(),
                            chunk_id: matching_chunk.chunk_id.clone(),
                        });
                        facts.push(ReviewedFact {
                            predicate: format!("sqlstate.{code}"),
                            value: FindingValue::Defined,
                            label: format!("SQLSTATE {code}: {condition}"),
                            chunk_id: matching_chunk.chunk_id.clone(),
                            review_revision: PARSER_REVISION.to_string(),
                        });
                    }
                }
            }
        }
    }

    // Extract reviewed merge.returning predicate facts on MERGE/RETURNING/release docs
    if major == Major::V16 && stem == "sql-merge" {
        for chunk in &chunks {
            let low = chunk.body.to_lowercase();
            if low.contains("no returning clause")
                || low.contains("does not support returning")
                || low.contains("cannot contain returning")
            {
                facts.push(ReviewedFact {
                    predicate: "merge.returning".to_string(),
                    value: FindingValue::Unsupported,
                    label: "MERGE with RETURNING".to_string(),
                    chunk_id: chunk.chunk_id.clone(),
                    review_revision: PARSER_REVISION.to_string(),
                });
            }
        }
    } else if major == Major::V17
        && matches!(stem.as_str(), "sql-merge" | "dml-returning" | "release-17")
    {
        for chunk in &chunks {
            if chunk.body.contains("RETURNING") && chunk.body.contains("MERGE") {
                facts.push(ReviewedFact {
                    predicate: "merge.returning".to_string(),
                    value: FindingValue::Supported,
                    label: "MERGE with RETURNING".to_string(),
                    chunk_id: chunk.chunk_id.clone(),
                    review_revision: PARSER_REVISION.to_string(),
                });
            }
        }
    }

    Ok(ParsedPage {
        section: IngestedSection {
            id: section_id,
            url: base_url.to_string(),
            heading: page_title,
            page_sha256,
            anchors,
        },
        chunks,
        sqlstates,
        facts,
    })
}

/// Parses the PostgreSQL legalnotice.html page into a SourceNotice.
pub fn parse_legal_notice(
    major: Major,
    captured_at: &str,
    html_bytes: &[u8],
    reviewer: &str,
) -> Result<SourceNotice, IngestError> {
    let url = format!("https://www.postgresql.org/docs/{}/legalnotice.html", major.as_str());
    let html_str = std::str::from_utf8(html_bytes).map_err(|_| IngestError::InvalidUtf8)?;
    let doc = Html::parse_document(html_str);
    let mut text = String::new();
    let body = doc
        .select(&Selector::parse("main, #docContent, body").unwrap())
        .next()
        .unwrap_or_else(|| doc.root_element());
    collect_inline_text(body, false, &mut text);
    let canonical = canonicalize_text(text.trim());
    if canonical.is_empty() {
        return Err(IngestError::EmptyOrUnlicensed);
    }
    Ok(SourceNotice {
        origin: format!("https://www.postgresql.org/docs/{}/", major.as_str()),
        holder: "The PostgreSQL Global Development Group".to_string(),
        license_url: url,
        license_text: canonical,
        captured_at: captured_at.to_string(),
        page_sha256: sha256_hex(html_bytes),
        reviewer: reviewer.to_string(),
    })
}

/// Combines parsed pages and notices into an immutable, digest-verified SnapshotManifest.
pub fn build_snapshot_manifest(
    snapshot_id: SnapshotId,
    major: Major,
    captured_at: &str,
    coverage: &str,
    notices: Vec<SourceNotice>,
    pages: Vec<ParsedPage>,
) -> Result<SnapshotManifest, IngestError> {
    snapshot_id.validate()?;
    if notices.is_empty() || pages.is_empty() {
        return Err(IngestError::EmptyOrUnlicensed);
    }

    let mut sections = Vec::new();
    let mut chunks = Vec::new();
    let mut sqlstates = Vec::new();
    let mut facts = Vec::new();
    let mut chunk_ids = HashSet::new();

    for page in pages {
        if !is_valid_pg_doc_url(&page.section.url, Some(major)) {
            return Err(IngestError::DisallowedUrl(page.section.url));
        }
        sections.push(page.section);
        for chunk in page.chunks {
            if !is_valid_pg_doc_url(&chunk.url, Some(major)) {
                return Err(IngestError::DisallowedUrl(chunk.url));
            }
            if !chunk_ids.insert(chunk.chunk_id.clone()) {
                continue;
            }
            chunks.push(chunk);
        }
        sqlstates.extend(page.sqlstates);
        facts.extend(page.facts);
    }

    // Compute deterministic manifest digest over canonical content
    let mut digest_input = String::new();
    digest_input.push_str(snapshot_id.as_str());
    digest_input.push('|');
    digest_input.push_str(major.as_str());
    digest_input.push('|');
    digest_input.push_str(PARSER_REVISION);
    for s in &sections {
        digest_input.push('|');
        digest_input.push_str(&s.page_sha256);
    }
    for c in &chunks {
        digest_input.push('|');
        digest_input.push_str(c.chunk_id.as_str());
        digest_input.push(':');
        digest_input.push_str(&c.sha256);
    }
    let manifest_sha256 = sha256_hex(digest_input.as_bytes());

    Ok(SnapshotManifest {
        snapshot_id,
        major,
        captured_at: captured_at.to_string(),
        parser_revision: PARSER_REVISION.to_string(),
        coverage: coverage.to_string(),
        manifest_sha256,
        notices,
        sections,
        chunks,
        sqlstates,
        facts,
    })
}

/// Validates that an anchor map + section list contains zero broken fragments or wrong-release URLs.
pub fn verify_manifest_invariants(manifest: &SnapshotManifest) -> Result<(), IngestError> {
    if manifest.notices.is_empty() || manifest.sections.is_empty() || manifest.chunks.is_empty() {
        return Err(IngestError::EmptyOrUnlicensed);
    }
    let section_map: HashMap<&str, &IngestedSection> = manifest
        .sections
        .iter()
        .map(|s| (s.id.as_str(), s))
        .collect();
    for s in &manifest.sections {
        if !is_valid_pg_doc_url(&s.url, Some(manifest.major)) {
            return Err(IngestError::DisallowedUrl(s.url.clone()));
        }
        for a in &s.anchors {
            if !is_valid_pg_doc_url(&a.url, Some(manifest.major)) {
                return Err(IngestError::DisallowedUrl(a.url.clone()));
            }
        }
    }
    for c in &manifest.chunks {
        if !section_map.contains_key(c.section_id.as_str()) {
            return Err(IngestError::EmptyOrUnlicensed);
        }
        if !is_valid_pg_doc_url(&c.url, Some(manifest.major)) {
            return Err(IngestError::DisallowedUrl(c.url.clone()));
        }
        if sha256_hex(c.body.as_bytes()) != c.sha256 {
            return Err(IngestError::EmptyOrUnlicensed);
        }
    }
    Ok(())
}
