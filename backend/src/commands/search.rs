//! The search field's question.

use magical_merchant_core::{SearchFilter, SearchHit};
use tauri::{AppHandle, Runtime};

use super::error::CommandError;
use crate::services::tauri::{app_base_dir, off_main_thread};

/// The records with a word and a tag, narrowed by kind and period. The filter goes down to
/// core rather than over the results, because the results are capped.
#[tauri::command]
pub(crate) async fn search_records<R: Runtime>(
    handle: AppHandle<R>,
    query: String,
    tags: Vec<String>,
    filter: SearchFilter,
) -> Result<Vec<SearchHit>, CommandError> {
    let base_dir = app_base_dir(&handle)?;
    off_main_thread(move || {
        magical_merchant_core::search_records(&base_dir, &query, &tags, &filter)
            .map_err(CommandError::from)
    })
    .await
}
