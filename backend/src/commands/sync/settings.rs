//! The sync settings screen's commands. The config file lives in core
//! (`magical_merchant_core::domain::sync::settings`).

use magical_merchant_core::domain::sync::settings::SyncConfig;
use tauri::{AppHandle, Runtime};

use crate::commands::error::CommandError;
use crate::services::tauri::app_base_dir;

/// A config that could not be read comes back as `kind: "configCorrupt"`.
///
/// Substituting the default would open the settings screen blank, and the connection
/// entered again would then overwrite the broken file
#[tauri::command]
pub(crate) fn get_sync_config<R: Runtime>(
    handle: AppHandle<R>,
) -> Result<SyncConfig, CommandError> {
    let base_dir = app_base_dir(&handle)?;
    Ok(SyncConfig::load(&base_dir)?.unwrap_or_default())
}

/// Changes when this device syncs, and nothing else. Where it syncs is only ever changed by
/// a connection that was tried (`connection.rs`).
#[tauri::command]
pub(crate) fn save_sync_timing<R: Runtime>(
    handle: AppHandle<R>,
    auto_sync: bool,
    sync_on_start: bool,
) -> Result<(), CommandError> {
    let base_dir = app_base_dir(&handle)?;
    let config = SyncConfig {
        auto_sync,
        sync_on_start,
        ..SyncConfig::load(&base_dir)?.unwrap_or_default()
    };
    config.save(&base_dir).map_err(CommandError::from)
}

#[tauri::command]
pub(crate) fn is_sync_config_editable<R: Runtime>(
    handle: AppHandle<R>,
) -> Result<bool, CommandError> {
    let base_dir = app_base_dir(&handle)?;
    Ok(SyncConfig::is_editable(&base_dir))
}

/// What the sync settings commands answer, called through a mock app over a temporary
/// data directory.
#[cfg(test)]
#[allow(
    clippy::significant_drop_tightening,
    reason = "a test app holds the data directory until the test ends"
)]
mod tests {
    use super::*;
    use crate::test_app::test_app;

    #[test]
    fn when_to_sync_is_saved_without_touching_where() {
        let app = test_app();
        let connected = SyncConfig {
            bucket_url: "https://r2.example.com/notes".to_string(),
            region: "auto".to_string(),
            key_id: "key-id".to_string(),
            ..SyncConfig::default()
        };
        connected.save(app.base()).unwrap();

        for (auto_sync, sync_on_start) in [(true, false), (false, true)] {
            save_sync_timing(app.handle(), auto_sync, sync_on_start).unwrap();

            let saved = get_sync_config(app.handle()).unwrap();
            let expected = SyncConfig {
                auto_sync,
                sync_on_start,
                ..connected.clone()
            };
            assert_eq!(saved, expected);
        }
    }

    #[test]
    fn get_sync_config_of_a_broken_file_is_config_corrupt() {
        let app = test_app();
        std::fs::write(app.base().join("sync-config.json"), "{ not json").unwrap();

        let refused = get_sync_config(app.handle()).unwrap_err();

        assert_eq!(refused.kind, "configCorrupt");
    }
}
