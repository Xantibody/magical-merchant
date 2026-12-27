//! `sync-config.json`: the sync settings. The app and the CLI's `sync` read it;
//! only the app's settings screen writes it.

use std::path::Path;

use serde::{Deserialize, Serialize};
use url::Url;

use crate::services::files;
use crate::utils::error::SyncError;

const SYNC_CONFIG_FILENAME: &str = "sync-config.json";

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
pub struct SyncConfig {
    #[serde(default)]
    pub workers_url: String,
    /// The bucket, its region and the public half of this device's key. The secret half is
    /// not here: this file may come from a Nix store that everyone can read (`key.rs`).
    #[serde(default)]
    pub bucket_url: String,
    #[serde(default)]
    pub region: String,
    #[serde(default)]
    pub key_id: String,
    /// Whether to sync automatically after a successful save. Existing config files lack
    /// it, so default.
    #[serde(default)]
    pub auto_sync: bool,
    /// Whether to sync when the app starts or comes back to the foreground, so a second
    /// device does not start writing on a stale tree. Absent from older files, so default.
    #[serde(default)]
    pub sync_on_start: bool,
}

impl SyncConfig {
    /// `None` when there is no config. An unreadable one is not rounded to `None`:
    /// treated as "not configured", the settings screen opens blank, and the moment the
    /// user re-enters the URL, a config that was merely corrupt gets overwritten.
    pub fn load(base_dir: &Path) -> Result<Option<Self>, SyncError> {
        let corrupt = |e: &dyn std::fmt::Display| {
            SyncError::new(
                "configCorrupt",
                format!("Could not read {SYNC_CONFIG_FILENAME}: {e}"),
            )
        };
        let content = files::read_if_present(&base_dir.join(SYNC_CONFIG_FILENAME))
            .map_err(|e| corrupt(&e.plain_message()))?;
        let Some(content) = content else {
            return Ok(None);
        };
        serde_json::from_str(&content)
            .map(Some)
            .map_err(|e| corrupt(&e))
    }

    pub fn save(&self, base_dir: &Path) -> Result<(), SyncError> {
        Self::check_editable(base_dir)?;
        let path = base_dir.join(SYNC_CONFIG_FILENAME);
        // On first launch app_data_dir may not exist yet
        files::ensure_dir(&path).map_err(|e| SyncError::other(e.plain_message()))?;
        let content =
            serde_json::to_string_pretty(self).map_err(|e| SyncError::other(e.to_string()))?;
        files::write_atomic(&path, content).map_err(|e| SyncError::other(e.to_string()))
    }

    /// Refuses where someone else writes the config. That it is read-only does not stop a
    /// save by itself: a save puts a new file in the place of the old one, and Nix's link
    /// into its store would be gone.
    pub fn check_editable(base_dir: &Path) -> Result<(), SyncError> {
        if Self::is_editable(base_dir) {
            return Ok(());
        }
        Err(SyncError::new(
            "settingsFixed",
            format!("{SYNC_CONFIG_FILENAME} is read-only. Change it where it is written."),
        ))
    }

    /// Whether the settings screen may write the config: a missing file can be created,
    /// a read-only one is left as it is.
    #[must_use]
    pub fn is_editable(base_dir: &Path) -> bool {
        !files::is_read_only(&base_dir.join(SYNC_CONFIG_FILENAME))
    }

    #[must_use]
    pub const fn is_configured(&self) -> bool {
        !self.workers_url.is_empty()
    }

    /// Whether it says where to sync. Two of the three are as good as none.
    #[must_use]
    pub const fn has_bucket(&self) -> bool {
        !self.bucket_url.is_empty() && !self.region.is_empty() && !self.key_id.is_empty()
    }
}

/// Normalizes and validates the Workers URL before it is saved.
/// A trailing slash turns the API path into "//files", which the Worker answers with 400,
/// so it is removed.
pub fn normalize_workers_url(input: &str) -> Result<String, String> {
    let trimmed = input.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Ok(String::new());
    }
    let parsed = Url::parse(trimmed)
        .map_err(|_| "Invalid URL. Expected e.g. https://example.workers.dev".to_string())?;
    if parsed.scheme() != "https" && parsed.scheme() != "http" {
        return Err("URL must start with https:// or http://".to_string());
    }
    Ok(trimmed.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn sync_config_not_configured_when_empty() {
        let config = SyncConfig::default();
        assert!(!config.is_configured());
    }

    #[test]
    fn sync_config_is_configured() {
        let config = SyncConfig {
            workers_url: "https://sync.example.com".to_string(),
            ..SyncConfig::default()
        };
        assert!(config.is_configured());
    }

    #[test]
    fn sync_config_save_creates_missing_directory() {
        let dir = tempfile::tempdir().unwrap();
        // On first launch app_data_dir itself does not exist yet
        let base = dir.path().join("not-yet-created");
        let config = SyncConfig {
            workers_url: "https://sync.example.com".to_string(),
            ..SyncConfig::default()
        };
        config.save(&base).unwrap();
        let loaded = SyncConfig::load(&base).unwrap().unwrap();
        assert_eq!(loaded.workers_url, "https://sync.example.com");
    }

    #[test]
    fn sync_config_round_trips_auto_sync() {
        let dir = tempfile::tempdir().unwrap();
        let config = SyncConfig {
            workers_url: "https://sync.example.com".to_string(),
            auto_sync: true,
            ..SyncConfig::default()
        };
        config.save(dir.path()).unwrap();
        assert!(SyncConfig::load(dir.path()).unwrap().unwrap().auto_sync);
    }

    #[test]
    fn sync_config_defaults_auto_sync_off_for_existing_files() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(
            dir.path().join(SYNC_CONFIG_FILENAME),
            r#"{"workers_url":"https://sync.example.com"}"#,
        )
        .unwrap();
        assert!(!SyncConfig::load(dir.path()).unwrap().unwrap().auto_sync);
    }

    #[test]
    fn sync_config_round_trips_sync_on_start() {
        let dir = tempfile::tempdir().unwrap();
        let config = SyncConfig {
            workers_url: "https://sync.example.com".to_string(),
            sync_on_start: true,
            ..SyncConfig::default()
        };
        config.save(dir.path()).unwrap();
        assert!(SyncConfig::load(dir.path()).unwrap().unwrap().sync_on_start);
    }

    #[test]
    fn sync_config_defaults_sync_on_start_off_for_existing_files() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(
            dir.path().join(SYNC_CONFIG_FILENAME),
            r#"{"workers_url":"https://sync.example.com","auto_sync":true}"#,
        )
        .unwrap();
        assert!(!SyncConfig::load(dir.path()).unwrap().unwrap().sync_on_start);
    }

    #[test]
    fn normalize_workers_url_trims_trailing_slash_and_whitespace() {
        assert_eq!(
            normalize_workers_url(" https://sync.example.com/ ").unwrap(),
            "https://sync.example.com"
        );
    }

    #[test]
    fn normalize_workers_url_allows_empty_for_unconfigured() {
        assert_eq!(normalize_workers_url("").unwrap(), "");
        assert_eq!(normalize_workers_url("   ").unwrap(), "");
    }

    #[test]
    fn normalize_workers_url_rejects_invalid_scheme() {
        assert!(normalize_workers_url("ftp://example.com").is_err());
        assert!(normalize_workers_url("not a url").is_err());
        assert!(normalize_workers_url("example.workers.dev").is_err());
    }

    #[test]
    fn sync_config_load_missing_file() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(SyncConfig::load(dir.path()).unwrap(), None);
    }

    /// Returning a corrupt config as "not configured" opens the settings screen blank. The
    /// moment a URL is re-entered there, a config that was merely unreadable gets overwritten
    #[test]
    fn sync_config_load_refuses_a_corrupt_file() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join(SYNC_CONFIG_FILENAME), "{ not json").unwrap();

        let err = SyncConfig::load(dir.path()).unwrap_err();

        assert_eq!(err.kind, "configCorrupt");
        assert!(err.message.contains(SYNC_CONFIG_FILENAME));
    }

    #[test]
    fn sync_config_editable_when_missing() {
        let dir = tempfile::tempdir().unwrap();
        assert!(SyncConfig::is_editable(dir.path()));
    }

    #[test]
    fn sync_config_editable_when_writable() {
        let dir = tempfile::tempdir().unwrap();
        let config = SyncConfig::default();
        config.save(dir.path()).unwrap();
        assert!(SyncConfig::is_editable(dir.path()));
    }

    #[test]
    fn sync_config_not_editable_when_readonly() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(SYNC_CONFIG_FILENAME);
        fs::write(&path, "{}").unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o444)).unwrap();
        assert!(!SyncConfig::is_editable(dir.path()));

        let refused = SyncConfig::default().save(dir.path()).unwrap_err();
        assert_eq!(refused.kind, "settingsFixed");
        assert_eq!(fs::read_to_string(&path).unwrap(), "{}");
    }
}
