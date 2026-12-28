//! `sync-config.json`: the sync settings. The app and the CLI's `sync` read it;
//! only the app's settings screen writes it.

use std::path::Path;

use serde::{Deserialize, Serialize};

use super::connection::Connection;
use crate::services::files;
use crate::utils::error::SyncError;

const SYNC_CONFIG_FILENAME: &str = "sync-config.json";

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
pub struct SyncConfig {
    /// The bucket, its region and the public half of this device's key. The secret half is
    /// not here: this file may come from a Nix store that everyone can read (`key.rs`).
    #[serde(default)]
    pub bucket_url: String,
    #[serde(default)]
    pub region: String,
    #[serde(default)]
    pub key_id: String,
    /// A file with a connection code in it (`connection.rs`), such as the one sops writes.
    /// Where one is named, the three above come from it, and so does the secret.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub connection_file: String,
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
    /// user connects again, a config that was merely corrupt gets overwritten.
    pub fn load(base_dir: &Path) -> Result<Option<Self>, SyncError> {
        Ok(Self::load_given(base_dir)?.map(|(config, _)| config))
    }

    /// The same, with the connection a file gives where the settings name one.
    ///
    /// Both come out of one reading of that file. It can be replaced at any moment, and the
    /// URL of one connection with the secret of another would reach the wrong bucket.
    pub(super) fn load_given(
        base_dir: &Path,
    ) -> Result<Option<(Self, Option<Connection>)>, SyncError> {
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
        let mut config: Self = serde_json::from_str(&content).map_err(|e| corrupt(&e))?;
        let given = config.connection_in_file()?;
        if let Some(connection) = &given {
            config.bucket_url.clone_from(&connection.bucket_url);
            config.region.clone_from(&connection.region);
            config.key_id.clone_from(&connection.key_id);
        }
        Ok(Some((config, given)))
    }

    /// The whole connection, for settings that name a file with one. `None` for those that do
    /// not. A file that is not there is an error: it was named, so somebody meant to sync.
    fn connection_in_file(&self) -> Result<Option<Connection>, SyncError> {
        if self.connection_file.is_empty() {
            return Ok(None);
        }
        let unread = |why: &str| {
            SyncError::new(
                "connectionFileUnread",
                format!(
                    "Could not read the connection file {}: {why}",
                    self.connection_file
                ),
            )
        };
        let code = files::read_if_present(Path::new(&self.connection_file))
            .map_err(|e| unread(&e.plain_message()))?
            .ok_or_else(|| unread("it is not there"))?;
        Connection::from_code(&code)
            .map(Some)
            .map_err(|e| unread(&e.message))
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

    /// Whether it says where to sync. Two of the three are as good as none.
    #[must_use]
    pub const fn has_bucket(&self) -> bool {
        !self.bucket_url.is_empty() && !self.region.is_empty() && !self.key_id.is_empty()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn connected() -> SyncConfig {
        SyncConfig {
            bucket_url: "https://s3.example.com/notes".to_string(),
            region: "auto".to_string(),
            key_id: "key".to_string(),
            ..SyncConfig::default()
        }
    }

    #[test]
    fn sync_config_save_creates_missing_directory() {
        let dir = tempfile::tempdir().unwrap();
        // On first launch app_data_dir itself does not exist yet
        let base = dir.path().join("not-yet-created");
        connected().save(&base).unwrap();
        assert_eq!(SyncConfig::load(&base).unwrap(), Some(connected()));
    }

    #[test]
    fn sync_config_round_trips_when_to_sync() {
        for (auto_sync, sync_on_start) in [(true, false), (false, true)] {
            let dir = tempfile::tempdir().unwrap();
            let config = SyncConfig {
                auto_sync,
                sync_on_start,
                ..connected()
            };
            config.save(dir.path()).unwrap();
            assert_eq!(SyncConfig::load(dir.path()).unwrap(), Some(config));
        }
    }

    /// A file from before the bucket names the Worker synced through then. The choice of
    /// when to sync still counts, and there is nowhere to sync to until the device is
    /// connected.
    #[test]
    fn sync_config_reads_a_file_from_before_the_bucket() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(
            dir.path().join(SYNC_CONFIG_FILENAME),
            r#"{"workers_url":"https://sync.example.com","auto_sync":true}"#,
        )
        .unwrap();

        let config = SyncConfig::load(dir.path()).unwrap().unwrap();

        assert!(config.auto_sync);
        assert!(!config.sync_on_start);
        assert!(!config.has_bucket());
    }

    /// Settings written by hand can lack any of the three.
    #[test]
    fn a_config_that_lacks_a_part_has_no_bucket() {
        let without = |part: fn(&mut SyncConfig) -> &mut String| {
            let mut config = connected();
            part(&mut config).clear();
            config
        };

        assert!(connected().has_bucket());
        for config in [
            without(|c| &mut c.bucket_url),
            without(|c| &mut c.region),
            without(|c| &mut c.key_id),
        ] {
            assert!(!config.has_bucket(), "{config:?}");
        }
    }

    #[test]
    fn sync_config_load_missing_file() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(SyncConfig::load(dir.path()).unwrap(), None);
    }

    /// Returning a corrupt config as "not configured" opens the settings screen blank. The
    /// moment a bucket is entered there, a config that was merely unreadable gets overwritten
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
