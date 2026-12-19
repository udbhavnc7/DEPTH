use depth_device_store::{
    build_editor_companion_preview, build_public_handoff_markdown,
    build_public_upgrade_checklist_markdown, default_catalog_gates,
    extract_sqlstate_candidates, parse_manifest_hints, select_catalog_gate,
    CatalogApprovalGate, CollectionRecord, CreateRecallCardInput, CreateReviewRunInput,
    DeviceStore, EditorCompanionPreview, InstalledChapterPackSummary, InvestigationRecord,
    LocalPackSearchHit, ManifestHintResult, ProjectProductProfile, ProjectRecord,
    PublicHandoffInput, RecallCardRecord, RecentRecord, ReviewRowResultUpdate, ReviewRunRecord,
    SaveDecisionInput, SavedDecision, SqlstateExtraction, StorageUsage,
};
use depth_protocol::{
    is_valid_pg_doc_url,
    pack::{ChapterPackSummary, SignedChapterPack},
    Answer, Catalog, ErrorResponse, Major, Query, Results, SnapshotId,
};
use serde::{de::DeserializeOwned, Serialize};
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;
use tauri::Manager;

struct MobileState {
    store: Mutex<DeviceStore>,
    db_path: Option<PathBuf>,
    http: reqwest::Client,
    api_origin: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct RuntimeInfo {
    pub app_version: &'static str,
    pub build_channel: &'static str,
    pub fixture_mode_allowed: bool,
    pub api_origin_configured: bool,
}

fn validate_api_origin(origin: &str) -> Result<String, String> {
    let trimmed = origin.trim().trim_end_matches('/');
    let parsed = reqwest::Url::parse(trimmed).map_err(|_| "Invalid API origin".to_string())?;
    if !parsed.username().is_empty() || parsed.password().is_some() || parsed.path() != "/" {
        return Err("API origin cannot contain credentials or paths".to_string());
    }
    let host = parsed.host_str().unwrap_or("");
    let is_dev_local =
        cfg!(debug_assertions) && parsed.scheme() == "http" && (host == "127.0.0.1" || host == "localhost");
    if parsed.scheme() == "https" || is_dev_local {
        Ok(trimmed.to_string())
    } else {
        Err("Only HTTPS API origins are allowed in release builds".to_string())
    }
}

#[tauri::command]
fn runtime_info(state: tauri::State<'_, MobileState>) -> RuntimeInfo {
    RuntimeInfo {
        app_version: env!("CARGO_PKG_VERSION"),
        build_channel: if cfg!(debug_assertions) {
            "development"
        } else {
            "production"
        },
        fixture_mode_allowed: cfg!(debug_assertions),
        api_origin_configured: state.api_origin.is_some(),
    }
}

#[tauri::command]
fn validate_official_source_url(url: String) -> Result<String, String> {
    if is_valid_pg_doc_url(&url, None) {
        Ok(url)
    } else {
        Err("Only verified PostgreSQL 16 or 17 manual URLs may be opened.".to_string())
    }
}

#[tauri::command]
fn inspect_error_paste(raw_paste: String) -> SqlstateExtraction {
    extract_sqlstate_candidates(&raw_paste)
}

#[tauri::command]
fn preview_public_handoff(input: PublicHandoffInput) -> Result<String, String> {
    build_public_handoff_markdown(&input).map_err(|e| e.to_string())
}

#[tauri::command]
fn list_projects(state: tauri::State<'_, MobileState>) -> Result<Vec<ProjectRecord>, String> {
    let guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard.list_projects().map_err(|e| e.to_string())
}

#[tauri::command]
fn upsert_project(state: tauri::State<'_, MobileState>, project: ProjectRecord) -> Result<(), String> {
    let mut guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard.upsert_project(&project).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_project(state: tauri::State<'_, MobileState>, project_id: String) -> Result<(), String> {
    let mut guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard.delete_project(&project_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_decision(
    state: tauri::State<'_, MobileState>,
    input: SaveDecisionInput,
) -> Result<SavedDecision, String> {
    let mut guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard.save_decision(&input).map_err(|e| e.to_string())
}

#[tauri::command]
fn search_saved_decisions(
    state: tauri::State<'_, MobileState>,
    text_filter: Option<String>,
    major_filter: Option<String>,
    collection_id: Option<String>,
    project_id: Option<String>,
) -> Result<Vec<SavedDecision>, String> {
    let guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard
        .search_decisions(
            text_filter.as_deref(),
            major_filter.as_deref(),
            collection_id.as_deref(),
            project_id.as_deref(),
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn update_decision_note(
    state: tauri::State<'_, MobileState>,
    decision_id: String,
    body: String,
    updated_at: String,
) -> Result<(), String> {
    let mut guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard
        .set_note(&decision_id, &body, &updated_at)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_decision(state: tauri::State<'_, MobileState>, decision_id: String) -> Result<(), String> {
    let mut guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard.delete_decision(&decision_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn list_collections(state: tauri::State<'_, MobileState>) -> Result<Vec<CollectionRecord>, String> {
    let guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard.list_collections().map_err(|e| e.to_string())
}

#[tauri::command]
fn create_collection(
    state: tauri::State<'_, MobileState>,
    id: String,
    name: String,
) -> Result<(), String> {
    let mut guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard.create_collection(&id, &name).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_collection_membership(
    state: tauri::State<'_, MobileState>,
    collection_id: String,
    decision_id: String,
    member: bool,
) -> Result<(), String> {
    let mut guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard
        .set_membership(&collection_id, &decision_id, member)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn record_recent_search(
    state: tauri::State<'_, MobileState>,
    recent: RecentRecord,
    history_enabled: bool,
    private_mode: bool,
) -> Result<(), String> {
    let mut guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard
        .record_recent(&recent, history_enabled, private_mode)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_recent_searches(state: tauri::State<'_, MobileState>) -> Result<Vec<RecentRecord>, String> {
    let guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard.list_recents().map_err(|e| e.to_string())
}

#[tauri::command]
fn clear_recent_searches(state: tauri::State<'_, MobileState>) -> Result<(), String> {
    let mut guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard.clear_recents().map_err(|e| e.to_string())
}

#[tauri::command]
fn storage_usage(state: tauri::State<'_, MobileState>) -> Result<StorageUsage, String> {
    let guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard.storage_usage().map_err(|e| e.to_string())
}

#[tauri::command]
fn erase_local_library(state: tauri::State<'_, MobileState>) -> Result<(), String> {
    let mut guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard.erase_all().map_err(|e| e.to_string())?;
    if let Some(ref db_path) = state.db_path {
        let _ = std::fs::remove_file(db_path.with_extension("v1.bak"));
    }
    Ok(())
}

#[tauri::command]
fn create_review_run(
    state: tauri::State<'_, MobileState>,
    input: CreateReviewRunInput,
) -> Result<ReviewRunRecord, String> {
    let mut guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard.create_review_run(&input).map_err(|e| e.to_string())
}

#[tauri::command]
fn list_review_runs(state: tauri::State<'_, MobileState>) -> Result<Vec<ReviewRunRecord>, String> {
    let guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard.list_review_runs().map_err(|e| e.to_string())
}

#[tauri::command]
fn update_review_row_result(
    state: tauri::State<'_, MobileState>,
    update: ReviewRowResultUpdate,
) -> Result<(), String> {
    let mut guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard
        .update_review_row_result(&update)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn set_review_row_human_status(
    state: tauri::State<'_, MobileState>,
    run_id: String,
    decision_id: String,
    human_status: String,
    updated_at: String,
) -> Result<(), String> {
    let mut guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard
        .set_review_row_human_status(&run_id, &decision_id, &human_status, &updated_at)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn set_review_run_status(
    state: tauri::State<'_, MobileState>,
    run_id: String,
    status: String,
    updated_at: String,
) -> Result<(), String> {
    let mut guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard
        .set_review_run_status(&run_id, &status, &updated_at)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn preview_upgrade_checklist(run: ReviewRunRecord) -> Result<String, String> {
    build_public_upgrade_checklist_markdown(&run).map_err(|e| e.to_string())
}

async fn read_api_error_or_status(resp: reqwest::Response, label: &str) -> String {
    let status = resp.status();
    let code = status.as_u16();
    if let Ok(err) = resp.json::<ErrorResponse>().await {
        if err.validate().is_ok() {
            if let Ok(json) = serde_json::to_string(&err) {
                return format!("DEPTH_API_ERROR:{code}:{json}");
            }
        }
    }
    format!("{label} request failed with HTTP {status}")
}

async fn get_json_endpoint<T: DeserializeOwned>(
    state: &MobileState,
    path: &str,
    label: &str,
) -> Result<T, String> {
    let origin = state
        .api_origin
        .as_deref()
        .ok_or_else(|| "API origin not configured".to_string())?;
    let resp = state
        .http
        .get(format!("{origin}{path}"))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(read_api_error_or_status(resp, label).await);
    }
    resp.json::<T>().await.map_err(|e| e.to_string())
}

async fn post_json_endpoint<T: DeserializeOwned, B: Serialize>(
    state: &MobileState,
    path: &str,
    body: &B,
    label: &str,
) -> Result<T, String> {
    let origin = state
        .api_origin
        .as_deref()
        .ok_or_else(|| "API origin not configured".to_string())?;
    let resp = state
        .http
        .post(format!("{origin}{path}"))
        .json(body)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(read_api_error_or_status(resp, label).await);
    }
    resp.json::<T>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn fetch_corpora(state: tauri::State<'_, MobileState>) -> Result<Catalog, String> {
    let catalog: Catalog = get_json_endpoint(&state, "/v1/corpora", "Catalog").await?;
    catalog.validate().map_err(|e| e.to_string())?;
    Ok(catalog)
}

#[tauri::command]
async fn search_passages(
    state: tauri::State<'_, MobileState>,
    query: Query,
) -> Result<Results, String> {
    query.validate().map_err(|e| e.to_string())?;
    let results: Results = post_json_endpoint(&state, "/v1/search", &query, "Search").await?;
    results.validate().map_err(|e| e.to_string())?;
    if results.scope != query.scope {
        return Err("Scope mismatch in server response".to_string());
    }
    Ok(results)
}

#[tauri::command]
async fn ask_explanation(
    state: tauri::State<'_, MobileState>,
    query: Query,
) -> Result<Answer, String> {
    query.validate().map_err(|e| e.to_string())?;
    let answer: Answer = post_json_endpoint(&state, "/v1/ask", &query, "Explanation").await?;
    answer.validate().map_err(|e| e.to_string())?;
    if answer.results.scope != query.scope {
        return Err("Scope mismatch in explanation response".to_string());
    }
    Ok(answer)
}

#[tauri::command]
fn create_investigation(
    state: tauri::State<'_, MobileState>,
    id: String,
    title: String,
    created_at: String,
) -> Result<InvestigationRecord, String> {
    let mut guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard
        .create_investigation(&id, &title, &created_at)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_investigations(state: tauri::State<'_, MobileState>) -> Result<Vec<InvestigationRecord>, String> {
    let guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard.list_investigations().map_err(|e| e.to_string())
}

#[tauri::command]
fn attach_decision_to_investigation(
    state: tauri::State<'_, MobileState>,
    investigation_id: String,
    decision_id: String,
    added_at: String,
) -> Result<(), String> {
    let mut guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard
        .attach_decision_to_investigation(&investigation_id, &decision_id, &added_at)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn reorder_investigation_items(
    state: tauri::State<'_, MobileState>,
    investigation_id: String,
    ordered_decision_ids: Vec<String>,
    updated_at: String,
) -> Result<(), String> {
    let mut guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard
        .reorder_investigation_items(&investigation_id, &ordered_decision_ids, &updated_at)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_investigation(
    state: tauri::State<'_, MobileState>,
    investigation_id: String,
) -> Result<(), String> {
    let mut guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard
        .delete_investigation(&investigation_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn create_recall_card(
    state: tauri::State<'_, MobileState>,
    input: CreateRecallCardInput,
) -> Result<RecallCardRecord, String> {
    let mut guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard.create_recall_card(&input).map_err(|e| e.to_string())
}

#[tauri::command]
fn list_recall_cards(state: tauri::State<'_, MobileState>) -> Result<Vec<RecallCardRecord>, String> {
    let guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard.list_recall_cards().map_err(|e| e.to_string())
}

#[tauri::command]
fn mark_recall_card_reviewed(
    state: tauri::State<'_, MobileState>,
    card_id: String,
    reviewed_at: String,
) -> Result<(), String> {
    let mut guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard
        .mark_recall_card_reviewed(&card_id, &reviewed_at)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_recall_card(state: tauri::State<'_, MobileState>, card_id: String) -> Result<(), String> {
    let mut guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard.delete_recall_card(&card_id).map_err(|e| e.to_string())
}

#[tauri::command]
async fn fetch_available_chapter_packs(
    state: tauri::State<'_, MobileState>,
) -> Result<Vec<ChapterPackSummary>, String> {
    get_json_endpoint(&state, "/v1/packs", "Chapter packs").await
}

#[tauri::command]
async fn download_chapter_pack_for_staging(
    state: tauri::State<'_, MobileState>,
    snapshot: String,
    section_id: String,
) -> Result<SignedChapterPack, String> {
    let path = format!("/v1/packs/{snapshot}/{section_id}");
    let pack: SignedChapterPack = get_json_endpoint(&state, &path, "Chapter pack").await?;
    pack.verify().map_err(|e| e.to_string())?;
    Ok(pack)
}

#[tauri::command]
fn stage_chapter_pack(
    state: tauri::State<'_, MobileState>,
    pack: SignedChapterPack,
    staged_at: String,
) -> Result<String, String> {
    let mut guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard
        .stage_chapter_pack(&pack, &staged_at)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn commit_staged_chapter_pack(
    state: tauri::State<'_, MobileState>,
    stage_id: String,
    installed_at: String,
) -> Result<InstalledChapterPackSummary, String> {
    let mut guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard
        .commit_staged_chapter_pack(&stage_id, &installed_at)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn abort_staged_chapter_pack(
    state: tauri::State<'_, MobileState>,
    stage_id: String,
) -> Result<(), String> {
    let mut guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard
        .abort_staged_chapter_pack(&stage_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn install_chapter_pack(
    state: tauri::State<'_, MobileState>,
    pack: SignedChapterPack,
    installed_at: String,
) -> Result<InstalledChapterPackSummary, String> {
    let mut guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard
        .install_chapter_pack(&pack, &installed_at)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_installed_chapter_packs(
    state: tauri::State<'_, MobileState>,
) -> Result<Vec<InstalledChapterPackSummary>, String> {
    let guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard
        .list_installed_chapter_packs()
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn remove_chapter_pack(
    state: tauri::State<'_, MobileState>,
    pack_id: String,
) -> Result<(), String> {
    let mut guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard.remove_chapter_pack(&pack_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn search_chapter_packs_local(
    state: tauri::State<'_, MobileState>,
    major_filter: Option<String>,
    query: String,
    limit: usize,
) -> Result<Vec<LocalPackSearchHit>, String> {
    let guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard
        .search_chapter_packs_local(major_filter.as_deref(), &query, limit)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_catalog_approval_gates() -> Vec<CatalogApprovalGate> {
    default_catalog_gates()
}

#[tauri::command]
fn select_external_catalog_gate(catalog_id: String) -> Result<CatalogApprovalGate, String> {
    let gates = default_catalog_gates();
    select_catalog_gate(&catalog_id, &gates)
}

#[tauri::command]
fn set_project_product_profile(
    state: tauri::State<'_, MobileState>,
    project_id: String,
    product: String,
    selected_version: String,
    updated_at: String,
) -> Result<ProjectProductProfile, String> {
    let mut guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard
        .set_project_product_profile(&project_id, &product, &selected_version, &updated_at)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_project_product_profiles(
    state: tauri::State<'_, MobileState>,
) -> Result<Vec<ProjectProductProfile>, String> {
    let guard = state.store.lock().map_err(|_| "store lock failed".to_string())?;
    guard
        .list_project_product_profiles()
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn parse_manifest_hints_local(filename: String, raw_content: String) -> ManifestHintResult {
    parse_manifest_hints(&filename, &raw_content)
}

#[tauri::command]
fn preview_editor_companion(
    selected_token: String,
    major: String,
    snapshot: String,
    had_file_path: bool,
    had_surrounding_code: bool,
    had_private_notes: bool,
) -> Result<EditorCompanionPreview, String> {
    let maj = Major::parse(&major).ok_or_else(|| "Unsupported major release".to_string())?;
    let snap = SnapshotId::parse(&snapshot).map_err(|e| e.to_string())?;
    build_editor_companion_preview(
        &selected_token,
        maj,
        snap,
        had_file_path,
        had_surrounding_code,
        had_private_notes,
    )
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let dir = app.path().app_local_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let db_path = dir.join("depth_device.sqlite");
            let store = DeviceStore::open(&db_path)
                .map_err(|e| std::io::Error::other(e.to_string()))?;
            let api_origin = option_env!("DEPTH_API_ORIGIN")
                .and_then(|o| validate_api_origin(o).ok())
                .or_else(|| {
                    std::env::var("DEPTH_API_ORIGIN")
                        .ok()
                        .and_then(|o| validate_api_origin(&o).ok())
                });
            let http = reqwest::Client::builder()
                .timeout(Duration::from_secs(14))
                .build()
                .map_err(|e| std::io::Error::other(e.to_string()))?;
            app.manage(MobileState {
                store: Mutex::new(store),
                db_path: Some(db_path),
                http,
                api_origin,
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            runtime_info,
            validate_official_source_url,
            inspect_error_paste,
            preview_public_handoff,
            list_projects,
            upsert_project,
            delete_project,
            save_decision,
            search_saved_decisions,
            update_decision_note,
            delete_decision,
            list_collections,
            create_collection,
            set_collection_membership,
            record_recent_search,
            list_recent_searches,
            clear_recent_searches,
            storage_usage,
            erase_local_library,
            create_review_run,
            list_review_runs,
            update_review_row_result,
            set_review_row_human_status,
            set_review_run_status,
            preview_upgrade_checklist,
            fetch_corpora,
            search_passages,
            ask_explanation,
            create_investigation,
            list_investigations,
            attach_decision_to_investigation,
            reorder_investigation_items,
            delete_investigation,
            create_recall_card,
            list_recall_cards,
            mark_recall_card_reviewed,
            delete_recall_card,
            fetch_available_chapter_packs,
            download_chapter_pack_for_staging,
            stage_chapter_pack,
            commit_staged_chapter_pack,
            abort_staged_chapter_pack,
            install_chapter_pack,
            list_installed_chapter_packs,
            remove_chapter_pack,
            search_chapter_packs_local,
            list_catalog_approval_gates,
            select_external_catalog_gate,
            set_project_product_profile,
            list_project_product_profiles,
            parse_manifest_hints_local,
            preview_editor_companion,
        ])
        .run(tauri::generate_context!())
        .expect("error while running DEPTH application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_disallowed_outbound_urls_and_origins() {
        assert!(validate_official_source_url(
            "https://www.postgresql.org/docs/16/sql-merge.html".to_string()
        )
        .is_ok());
        assert!(validate_official_source_url(
            "https://www.postgresql.org/docs/18/sql-merge.html".to_string()
        )
        .is_err());
        assert!(validate_official_source_url("javascript:alert(1)".to_string()).is_err());
        assert!(validate_api_origin("https://api.depth.example").is_ok());
        assert!(validate_api_origin("https://user@api.depth.example").is_err());
    }
}
