//! The secret half of the key this device signs with. The rest of the connection is no
//! secret and lies in `sync-config.json`.
//!
//! Each secret is kept under the ID of its key. A device that moves to another key then
//! holds both until the settings name the new one, and is never left with the settings of
//! one and the secret of the other.

use std::path::Path;

/// What the sync asks of the place the secrets are in.
pub trait Secrets {
    fn keep(&self, key_id: &str, secret: &str) -> Result<(), String>;
    fn read(&self, key_id: &str) -> Result<Option<String>, String>;
    fn forget(&self, key_id: &str) -> Result<(), String>;
}

/// The keyring.
#[cfg(not(target_os = "android"))]
#[derive(Debug, Clone, Copy)]
pub struct DeviceSecrets;

#[cfg(not(target_os = "android"))]
impl DeviceSecrets {
    const SERVICE: &str = "com.magical-merchant.app.bucket";

    #[must_use]
    pub const fn new(_base_dir: &Path) -> Self {
        Self
    }
}

#[cfg(not(target_os = "android"))]
impl Secrets for DeviceSecrets {
    fn keep(&self, key_id: &str, secret: &str) -> Result<(), String> {
        crate::services::keyring::store(Self::SERVICE, key_id, secret)
    }

    fn read(&self, key_id: &str) -> Result<Option<String>, String> {
        crate::services::keyring::get(Self::SERVICE, key_id)
    }

    fn forget(&self, key_id: &str) -> Result<(), String> {
        crate::services::keyring::clear(Self::SERVICE, key_id)
    }
}

/// Files in the app's own directory, which the OS closes to other apps.
///
/// AIDEV-NOTE: Android has no store the keyring crate knows, and there it falls back to one in memory that forgets everything
#[cfg(any(target_os = "android", test))]
#[derive(Debug, Clone)]
pub struct FileSecrets {
    base_dir: std::path::PathBuf,
}

#[cfg(target_os = "android")]
pub type DeviceSecrets = FileSecrets;

#[cfg(any(target_os = "android", test))]
impl FileSecrets {
    #[must_use]
    pub fn new(base_dir: &Path) -> Self {
        Self {
            base_dir: base_dir.to_path_buf(),
        }
    }

    /// The ID comes from outside, so it is spelled in letters a file name can hold.
    fn path(&self, key_id: &str) -> std::path::PathBuf {
        use base64::Engine as _;
        use base64::engine::general_purpose::URL_SAFE_NO_PAD;

        let name = format!("bucket-secret-{}", URL_SAFE_NO_PAD.encode(key_id));
        self.base_dir.join(name)
    }
}

#[cfg(any(target_os = "android", test))]
impl Secrets for FileSecrets {
    fn keep(&self, key_id: &str, secret: &str) -> Result<(), String> {
        let path = self.path(key_id);
        crate::services::files::ensure_dir(&path).map_err(|e| e.plain_message())?;
        crate::services::files::write_owner_only(&path, secret).map_err(|e| e.plain_message())
    }

    fn read(&self, key_id: &str) -> Result<Option<String>, String> {
        crate::services::files::read_if_present(&self.path(key_id)).map_err(|e| e.plain_message())
    }

    fn forget(&self, key_id: &str) -> Result<(), String> {
        crate::services::files::remove_if_present(&self.path(key_id)).map_err(|e| e.plain_message())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt as _;

    #[test]
    fn each_key_has_a_secret_of_its_own() {
        let dir = tempfile::tempdir().unwrap();
        let secrets = FileSecrets::new(dir.path());

        secrets.keep("one", "first").unwrap();
        secrets.keep("other", "second").unwrap();
        secrets.forget("one").unwrap();

        assert_eq!(secrets.read("one"), Ok(None));
        assert_eq!(secrets.read("other"), Ok(Some("second".to_string())));
    }

    #[test]
    fn a_secret_stays_in_the_directory_whatever_its_key_is_called() {
        let dir = tempfile::tempdir().unwrap();
        let base = dir.path().join("app");
        let secrets = FileSecrets::new(&base);

        secrets.keep("../../a/b", "secret").unwrap();

        let files: Vec<_> = std::fs::read_dir(&base).unwrap().flatten().collect();
        assert_eq!(files.len(), 1);
        let mode = files[0].metadata().unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o600);
    }
}
