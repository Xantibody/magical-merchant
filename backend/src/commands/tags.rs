//! The tags in use, for the search field's choices and the tag suggestions.

use magical_merchant_core::TagUsage;
use tauri::{AppHandle, Runtime};

use super::error::CommandError;
use crate::services::tauri::{app_base_dir, off_main_thread};

/// How many records carry each tag, most used first. Every record is read; what crosses to
/// the screen is one row per tag.
#[tauri::command]
pub(crate) async fn count_tags<R: Runtime>(
    handle: AppHandle<R>,
) -> Result<Vec<TagUsage>, CommandError> {
    let base_dir = app_base_dir(&handle)?;
    off_main_thread(move || {
        magical_merchant_core::count_tags(&base_dir).map_err(CommandError::from)
    })
    .await
}
