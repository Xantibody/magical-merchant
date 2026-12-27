//! The secret half of the key this device signs with. The rest of the connection is no
//! secret and lies in `sync-config.json`.
//!
//! AIDEV-NOTE: Android has no store the keyring crate knows, and there it falls back to one in memory that forgets everything. The secret is kept in a file in the app's own directory instead, which the OS closes to other apps

use std::path::Path;

#[cfg(target_os = "android")]
mod store {
    use std::path::{Path, PathBuf};

    use crate::services::files;

    fn path(base_dir: &Path) -> PathBuf {
        base_dir.join("bucket-secret")
    }

    pub(super) fn keep(base_dir: &Path, secret: &str) -> Result<(), String> {
        let path = path(base_dir);
        files::ensure_dir(&path).map_err(|e| e.plain_message())?;
        files::write_owner_only(&path, secret).map_err(|e| e.to_string())
    }

    pub(super) fn read(base_dir: &Path) -> Result<Option<String>, String> {
        files::read_if_present(&path(base_dir)).map_err(|e| e.plain_message())
    }

    pub(super) fn forget(base_dir: &Path) -> Result<(), String> {
        files::remove_if_present(&path(base_dir)).map_err(|e| e.plain_message())
    }
}

#[cfg(not(target_os = "android"))]
mod store {
    use std::path::Path;

    use crate::services::keyring;

    const SERVICE: &str = "com.magical-merchant.app";
    const ACCOUNT: &str = "bucket-secret";

    pub(super) fn keep(_base_dir: &Path, secret: &str) -> Result<(), String> {
        keyring::store(SERVICE, ACCOUNT, secret)
    }

    pub(super) fn read(_base_dir: &Path) -> Result<Option<String>, String> {
        keyring::get(SERVICE, ACCOUNT)
    }

    pub(super) fn forget(_base_dir: &Path) -> Result<(), String> {
        keyring::clear(SERVICE, ACCOUNT)
    }
}

pub fn keep_secret(base_dir: &Path, secret: &str) -> Result<(), String> {
    store::keep(base_dir, secret)
}

pub fn read_secret(base_dir: &Path) -> Result<Option<String>, String> {
    store::read(base_dir)
}

pub fn forget_secret(base_dir: &Path) -> Result<(), String> {
    store::forget(base_dir)
}
