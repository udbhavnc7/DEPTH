use crate::{
    is_valid_identifier, is_valid_pg_doc_url, is_valid_utc_rfc3339, sha256_hex, ChunkId, Major,
    Product, ProtocolError, Sha256Hex, SnapshotId,
};
use ring::signature::{UnparsedPublicKey, ED25519};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

#[cfg(any(test, feature = "pack-signer"))]
use ring::signature::{Ed25519KeyPair, KeyPair};

/// Pinned Ed25519 verifying public key (32 bytes) for official DEPTH PostgreSQL chapter packs.
/// Only the public key ships in the mobile binary (`not(feature = "pack-signer")`).
pub const DEFAULT_PACK_PUBLIC_KEY: [u8; 32] = [
    91, 101, 72, 115, 14, 193, 163, 142, 149, 112, 91, 29, 111, 101, 90, 165, 224, 144, 150, 51,
    125, 36, 69, 138, 52, 241, 217, 182, 121, 183, 90, 21,
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PackChunk {
    pub chunk_id: ChunkId,
    pub heading: String,
    pub url: String,
    pub body: String,
    pub sha256: Sha256Hex,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SignedChapterPack {
    pub id: String,
    pub product: Product,
    pub major: Major,
    pub snapshot: SnapshotId,
    pub section_id: String,
    pub title: String,
    pub source_url: String,
    pub captured_at: String,
    pub size_bytes: u64,
    pub content_sha256: Sha256Hex,
    pub signature_hex: String,
    pub chunks: Vec<PackChunk>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ChapterPackSummary {
    pub id: String,
    pub product: Product,
    pub major: Major,
    pub snapshot: SnapshotId,
    pub section_id: String,
    pub title: String,
    pub source_url: String,
    pub captured_at: String,
    pub size_bytes: u64,
    pub content_sha256: Sha256Hex,
}

pub fn encode_hex(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        use std::fmt::Write as _;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

pub fn decode_hex(hex: &str) -> Result<Vec<u8>, ProtocolError> {
    if !hex.len().is_multiple_of(2) {
        return Err(ProtocolError::InvalidPack("odd hex signature length".to_string()));
    }
    let mut out = Vec::with_capacity(hex.len() / 2);
    let bytes = hex.as_bytes();
    let (pairs, _) = bytes.as_chunks::<2>();
    for pair in pairs {
        let s = std::str::from_utf8(pair)
            .map_err(|_| ProtocolError::InvalidPack("non-utf8 signature hex".to_string()))?;
        let val = u8::from_str_radix(s, 16)
            .map_err(|_| ProtocolError::InvalidPack("invalid signature hex digit".to_string()))?;
        out.push(val);
    }
    Ok(out)
}

pub fn compute_pack_content_sha256(chunks: &[PackChunk]) -> String {
    let mut hasher = Sha256::new();
    for c in chunks {
        hasher.update(c.chunk_id.as_str().as_bytes());
        hasher.update(b"\n");
        hasher.update(c.heading.as_bytes());
        hasher.update(b"\n");
        hasher.update(c.url.as_bytes());
        hasher.update(b"\n");
        hasher.update(c.sha256.as_str().as_bytes());
        hasher.update(b"\n");
    }
    encode_hex(&hasher.finalize())
}

#[allow(clippy::too_many_arguments)]
pub fn pack_signing_message(
    id: &str,
    product: Product,
    major: Major,
    snapshot: &SnapshotId,
    section_id: &str,
    source_url: &str,
    captured_at: &str,
    size_bytes: u64,
    content_sha256: &Sha256Hex,
) -> Vec<u8> {
    format!(
        "depth-pack-v1|{}|{:?}|{}|{}|{}|{}|{}|{}|{}",
        id,
        product,
        major.as_str(),
        snapshot.as_str(),
        section_id,
        source_url,
        captured_at,
        size_bytes,
        content_sha256.as_str()
    )
    .into_bytes()
}

impl SignedChapterPack {
    pub fn summary(&self) -> ChapterPackSummary {
        ChapterPackSummary {
            id: self.id.clone(),
            product: self.product,
            major: self.major,
            snapshot: self.snapshot.clone(),
            section_id: self.section_id.clone(),
            title: self.title.clone(),
            source_url: self.source_url.clone(),
            captured_at: self.captured_at.clone(),
            size_bytes: self.size_bytes,
            content_sha256: self.content_sha256.clone(),
        }
    }

    pub fn verify(&self) -> Result<(), ProtocolError> {
        self.verify_with_key(&DEFAULT_PACK_PUBLIC_KEY)
    }

    pub fn verify_with_key(&self, public_key: &[u8]) -> Result<(), ProtocolError> {
        if self.product != Product::Postgresql {
            return Err(ProtocolError::InvalidPack(
                "unsupported product catalog in chapter pack".to_string(),
            ));
        }
        if !is_valid_identifier(&self.id) || !is_valid_identifier(&self.section_id) {
            return Err(ProtocolError::InvalidPack(
                "invalid chapter pack identifiers".to_string(),
            ));
        }
        if self.title.trim().is_empty() || self.title.len() > 200 {
            return Err(ProtocolError::InvalidPack("invalid chapter pack title".to_string()));
        }
        self.snapshot.validate()?;
        if !is_valid_utc_rfc3339(&self.captured_at) {
            return Err(ProtocolError::InvalidTimestamp(self.captured_at.clone()));
        }
        if !is_valid_pg_doc_url(&self.source_url, Some(self.major)) {
            return Err(ProtocolError::InvalidUrl(self.source_url.clone()));
        }
        if self.chunks.is_empty() {
            return Err(ProtocolError::InvalidPack("chapter pack contains no chunks".to_string()));
        }

        let mut total_body_bytes: u64 = 0;
        for chunk in &self.chunks {
            chunk.chunk_id.validate()?;
            chunk.sha256.validate()?;
            if chunk.heading.trim().is_empty() || chunk.body.is_empty() {
                return Err(ProtocolError::InvalidPack("empty chunk in chapter pack".to_string()));
            }
            if !is_valid_pg_doc_url(&chunk.url, Some(self.major)) {
                return Err(ProtocolError::InvalidUrl(chunk.url.clone()));
            }
            let actual_sha = sha256_hex(chunk.body.as_bytes());
            if actual_sha != chunk.sha256.as_str() {
                return Err(ProtocolError::InvalidPack(format!(
                    "chunk '{}' digest mismatch",
                    chunk.chunk_id
                )));
            }
            total_body_bytes += chunk.body.len() as u64;
        }
        if self.size_bytes < total_body_bytes {
            return Err(ProtocolError::InvalidPack(
                "chapter pack size_bytes tampered".to_string(),
            ));
        }

        self.content_sha256.validate()?;
        let computed_content = compute_pack_content_sha256(&self.chunks);
        if computed_content != self.content_sha256.as_str() {
            return Err(ProtocolError::InvalidPack(
                "chapter pack content digest mismatch".to_string(),
            ));
        }

        let sig_bytes = decode_hex(&self.signature_hex)?;
        if sig_bytes.len() != 64 {
            return Err(ProtocolError::InvalidPack(
                "ed25519 signature must be 64 bytes".to_string(),
            ));
        }
        let msg = pack_signing_message(
            &self.id,
            self.product,
            self.major,
            &self.snapshot,
            &self.section_id,
            &self.source_url,
            &self.captured_at,
            self.size_bytes,
            &self.content_sha256,
        );
        UnparsedPublicKey::new(&ED25519, public_key)
            .verify(&msg, &sig_bytes)
            .map_err(|_| {
                ProtocolError::InvalidPack("ed25519 signature verification failed".to_string())
            })?;
        Ok(())
    }
}

#[cfg(any(test, feature = "pack-signer"))]
pub const DEV_PACK_SEED: &[u8; 32] = b"DEPTH-R2-PACK-DEV-SIGNING-KEY-01";

#[cfg(any(test, feature = "pack-signer"))]
#[allow(clippy::too_many_arguments)]
pub fn build_signed_chapter_pack_with_seed(
    id: String,
    major: Major,
    snapshot: SnapshotId,
    section_id: String,
    title: String,
    source_url: String,
    captured_at: String,
    chunks: Vec<PackChunk>,
    seed: &[u8; 32],
) -> Result<SignedChapterPack, ProtocolError> {
    let keypair = Ed25519KeyPair::from_seed_unchecked(seed)
        .map_err(|_| ProtocolError::InvalidPack("invalid ed25519 seed".to_string()))?;
    let size_bytes: u64 = chunks.iter().map(|c| c.body.len() as u64).sum();
    let content_sha256 = Sha256Hex::parse(compute_pack_content_sha256(&chunks))?;
    let msg = pack_signing_message(
        &id,
        Product::Postgresql,
        major,
        &snapshot,
        &section_id,
        &source_url,
        &captured_at,
        size_bytes.max(1),
        &content_sha256,
    );
    let sig = keypair.sign(&msg);
    let pack = SignedChapterPack {
        id,
        product: Product::Postgresql,
        major,
        snapshot,
        section_id,
        title,
        source_url,
        captured_at,
        size_bytes: size_bytes.max(1),
        content_sha256,
        signature_hex: encode_hex(sig.as_ref()),
        chunks,
    };
    pack.verify_with_key(keypair.public_key().as_ref())?;
    Ok(pack)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn verifies_signed_chapter_pack_and_rejects_tamper() {
        let kp = Ed25519KeyPair::from_seed_unchecked(DEV_PACK_SEED).unwrap();
        assert_eq!(kp.public_key().as_ref(), &DEFAULT_PACK_PUBLIC_KEY);

        let body = "MERGE performs conditional INSERT, UPDATE, or DELETE actions.".to_string();
        let chunk = PackChunk {
            chunk_id: ChunkId::parse("c16-sql-merge-001").unwrap(),
            heading: "MERGE".to_string(),
            url: "https://www.postgresql.org/docs/16/sql-merge.html".to_string(),
            sha256: Sha256Hex::parse(sha256_hex(body.as_bytes())).unwrap(),
            body,
        };
        let pack = build_signed_chapter_pack_with_seed(
            "pack-16-merge".to_string(),
            Major::V16,
            SnapshotId::parse("pg16-pack-01").unwrap(),
            "sec-16-sql-merge".to_string(),
            "PostgreSQL 16: MERGE".to_string(),
            "https://www.postgresql.org/docs/16/sql-merge.html".to_string(),
            "2026-12-19T00:00:00Z".to_string(),
            vec![chunk],
            DEV_PACK_SEED,
        )
        .unwrap();
        pack.verify().unwrap();

        // Tamper chunk body -> rejected
        let mut tampered_body = pack.clone();
        tampered_body.chunks[0].body = "TAMPERED".to_string();
        assert!(tampered_body.verify().is_err());

        // Tamper signature -> rejected
        let mut tampered_sig = pack.clone();
        tampered_sig.signature_hex = "00".repeat(64);
        assert!(tampered_sig.verify().is_err());
    }
}
