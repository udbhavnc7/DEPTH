use depth_api::{build_operator_router, build_public_router, build_team_router, ApiConfig, AppState, TeamState};
use depth_index::{
    build_snapshot_index, load_dense_artifact, load_manifest_artifact, CatalogRegistry,
};
use depth_ingest::{
    build_snapshot_manifest, ingest_html_page, parse_legal_notice, DEFAULT_MAX_PAGE_BYTES,
};
use depth_protocol::{Major, SnapshotId, SnapshotState};
use depth_retrieval::DenseEncoder;
use std::path::Path;
use std::sync::Arc;

fn load_registry_from_dir(root: &Path) -> Result<CatalogRegistry, Box<dyn std::error::Error>> {
    let mut reg = CatalogRegistry::new();
    for entry in std::fs::read_dir(root)? {
        let path = entry?.path();
        if path.extension().and_then(|e| e.to_str()) == Some("json")
            && path
                .file_name()
                .and_then(|n| n.to_str())
                .map(|n| n.ends_with(".manifest.json"))
                .unwrap_or(false)
        {
            match load_manifest_artifact(&path) {
                Ok(manifest) => {
                    let dense_path =
                        path.with_file_name(format!("{}.dense.json", manifest.snapshot_id));
                    let dense = if dense_path.exists() {
                        load_dense_artifact(&dense_path, manifest.chunks.len()).ok()
                    } else {
                        None
                    };
                    let idx = build_snapshot_index(&manifest, SnapshotState::Ready, dense)?;
                    reg.register(idx)?;
                }
                Err(_) => {
                    continue;
                }
            }
        }
    }
    Ok(reg)
}

fn build_dev_seed_registry() -> CatalogRegistry {
    let legal = "<html><body><main><p>PostgreSQL Copyright.</p></main></body></html>";
    let merge16 = "<html><body><main><h1>MERGE</h1><pre>MERGE INTO target USING source ON cond WHEN MATCHED THEN DO NOTHING</pre><p>There is no RETURNING clause with MERGE.</p></main></body></html>";
    let merge17 = "<html><body><main><h1>MERGE</h1><pre>[ RETURNING { * | output_expression [ [ AS ] output_name ] } [, ...] ]</pre><p>MERGE supports RETURNING and merge_action().</p></main></body></html>";
    let err_html = "<html><body><main><h1>Appendix A. PostgreSQL Error Codes</h1><table><tr><td>23505</td><td>unique_violation</td></tr><tr><td>23503</td><td>foreign_key_violation</td></tr></table></main></body></html>";

    let s16 = SnapshotId::parse("pg16-seed").unwrap();
    let s17 = SnapshotId::parse("pg17-seed").unwrap();
    let n16 = parse_legal_notice(Major::V16, "2026-12-18T00:00:00Z", legal.as_bytes(), "dev").unwrap();
    let n17 = parse_legal_notice(Major::V17, "2026-12-18T00:00:00Z", legal.as_bytes(), "dev").unwrap();
    let m16 = build_snapshot_manifest(
        s16.clone(),
        Major::V16,
        "2026-12-18T00:00:00Z",
        "Development seed (MERGE + Appendix A)",
        vec![n16],
        vec![
            ingest_html_page(Major::V16, &s16, "https://www.postgresql.org/docs/16/sql-merge.html", merge16.as_bytes(), DEFAULT_MAX_PAGE_BYTES).unwrap(),
            ingest_html_page(Major::V16, &s16, "https://www.postgresql.org/docs/16/errcodes-appendix.html", err_html.as_bytes(), DEFAULT_MAX_PAGE_BYTES).unwrap(),
        ],
    ).unwrap();
    let m17 = build_snapshot_manifest(
        s17.clone(),
        Major::V17,
        "2026-12-18T00:00:00Z",
        "Development seed (MERGE + Appendix A)",
        vec![n17],
        vec![
            ingest_html_page(Major::V17, &s17, "https://www.postgresql.org/docs/17/sql-merge.html", merge17.as_bytes(), DEFAULT_MAX_PAGE_BYTES).unwrap(),
            ingest_html_page(Major::V17, &s17, "https://www.postgresql.org/docs/17/errcodes-appendix.html", err_html.as_bytes(), DEFAULT_MAX_PAGE_BYTES).unwrap(),
        ],
    ).unwrap();
    let mut reg = CatalogRegistry::new();
    reg.register(build_snapshot_index(&m16, SnapshotState::Ready, None).unwrap()).unwrap();
    reg.register(build_snapshot_index(&m17, SnapshotState::Ready, None).unwrap()).unwrap();
    reg
}

fn build_optional_encoder() -> Option<Arc<dyn DenseEncoder>> {
    #[cfg(any(feature = "fastembed-onnx", feature = "fastembed-onnx-dynamic"))]
    {
        if let Ok(model_dir) = std::env::var("DEPTH_MODEL_DIR") {
            if !model_dir.trim().is_empty() {
                if let Ok(enc) =
                    depth_retrieval::fastembed_cpu::FastEmbedBgeSmall::new(Path::new(&model_dir))
                {
                    return Some(Arc::new(enc));
                }
            }
        }
    }
    None
}

#[tokio::main]
async fn main() {
    let config = ApiConfig::from_env();
    let registry = match std::env::var("DEPTH_CATALOG_ROOT") {
        Ok(root) if !root.trim().is_empty() => load_registry_from_dir(Path::new(&root))
            .expect("failed to load catalog artifacts from DEPTH_CATALOG_ROOT"),
        _ => build_dev_seed_registry(),
    };
    let encoder = build_optional_encoder();
    let bind_addr = std::env::var("DEPTH_BIND_ADDR").unwrap_or_else(|_| "127.0.0.1:8080".to_string());
    let state = AppState::with_components(registry, &config, config.build_provider(), encoder);
    let app = build_public_router(state.clone());
    let listener = tokio::net::TcpListener::bind(&bind_addr)
        .await
        .expect("failed to bind public API address");
    println!("DEPTH API listening on http://{bind_addr}");

    if let Ok(op_addr) = std::env::var("DEPTH_OPERATOR_BIND_ADDR") {
        let op_addr = op_addr.trim().to_string();
        if !op_addr.is_empty() && config.operator_token.is_some() {
            let op_app = build_operator_router(state);
            let op_listener = tokio::net::TcpListener::bind(&op_addr)
                .await
                .expect("failed to bind private operator API address");
            println!("DEPTH Operator API listening on http://{op_addr}");
            tokio::spawn(async move {
                let _ = axum::serve(op_listener, op_app).await;
            });
        }
    }

    if let Ok(team_addr) = std::env::var("DEPTH_TEAM_BIND_ADDR") {
        let team_addr = team_addr.trim().to_string();
        if !team_addr.is_empty() {
            let team_state = match std::env::var("DEPTH_TEAM_DB") {
                Ok(db) if !db.trim().is_empty() => TeamState::open(Path::new(db.trim()))
                    .expect("failed to open persistent team SQLite store"),
                _ => TeamState::in_memory().expect("failed to initialize team store"),
            };
            let team_app = build_team_router(team_state);
            let team_listener = tokio::net::TcpListener::bind(&team_addr)
                .await
                .expect("failed to bind isolated team API address");
            println!("DEPTH Team API listening on http://{team_addr}");
            tokio::spawn(async move {
                let _ = axum::serve(team_listener, team_app).await;
            });
        }
    }

    axum::serve(listener, app).await.expect("server exited");
}
