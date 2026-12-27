//! Whether a release APK could be signed.
//!
//! Gradle reads `keystore.properties` itself, and says what is wrong with it only when
//! it signs: after Rust and R8, minutes in, and for a path it could not find without
//! naming the file. `just android::build-release` asks here first.

use std::fs;
use std::path::Path;

use anyhow::{Context, Result, bail};

/// Where `app/build.gradle.kts` looks the file up (`rootProject.file`), so the only place
/// it may be.
const PROPERTIES: &str = "backend/gen/android/keystore.properties";

pub(crate) fn check(repo: &Path) -> Result<()> {
    let text = fs::read_to_string(repo.join(PROPERTIES)).with_context(|| {
        format!(
            "cannot read {PROPERTIES}. Copy android/keystore.properties.example there and \
             fill it in (android/signing.md)"
        )
    })?;

    let value = |key: &str| {
        text.lines()
            .filter(|line| !line.trim_start().starts_with(['#', '!']))
            .filter_map(|line| line.split_once('='))
            .find(|(name, _)| name.trim() == key)
            .map(|(_, value)| value.trim())
            .filter(|value| !value.is_empty())
            .with_context(|| format!("{PROPERTIES}: {key} is empty"))
    };
    for key in ["storePassword", "keyAlias", "keyPassword"] {
        value(key)?;
    }

    let store = value("storeFile")?;
    // Gradle's file() resolves anything else against the app module, "~" included
    if !Path::new(store).is_absolute() {
        bail!("{PROPERTIES}: storeFile must be an absolute path, not {store}");
    }
    if !Path::new(store).is_file() {
        bail!("{PROPERTIES}: storeFile {store} does not exist");
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A repository whose `keystore.properties` says `properties`, beside a `test.jks`.
    fn repo(properties: &str) -> tempfile::TempDir {
        let repo = tempfile::tempdir().unwrap();
        let path = repo.path().join(PROPERTIES);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(repo.path().join("test.jks"), "").unwrap();
        let jks = repo.path().join("test.jks");
        fs::write(path, properties.replace("JKS", &jks.to_string_lossy())).unwrap();
        repo
    }

    fn refusal(properties: &str) -> String {
        check(repo(properties).path()).unwrap_err().to_string()
    }

    #[test]
    fn a_filled_in_file_passes() {
        let repo = repo(
            "# mine\nstoreFile=JKS\nstorePassword=a=b\nkeyAlias = magical-merchant\nkeyPassword=x\n",
        );
        check(repo.path()).unwrap();
    }

    #[test]
    fn a_missing_file_says_where_the_example_is() {
        let empty = tempfile::tempdir().unwrap();
        let refusal = check(empty.path()).unwrap_err().to_string();
        assert!(refusal.contains(PROPERTIES), "{refusal}");
        assert!(refusal.contains("android/signing.md"), "{refusal}");
    }

    #[test]
    fn each_value_left_empty_is_named() {
        let filled = "storeFile=JKS\nstorePassword=x\nkeyAlias=x\nkeyPassword=x\n";
        for key in ["storeFile", "storePassword", "keyAlias", "keyPassword"] {
            let emptied: String = filled
                .lines()
                .map(|line| match line.split_once('=') {
                    Some((name, _)) if name == key => format!("{key}=\n"),
                    _ => format!("{line}\n"),
                })
                .collect();
            let refusal = refusal(&emptied);
            assert!(refusal.contains(&format!("{key} is empty")), "{refusal}");
        }
    }

    #[test]
    fn a_home_directory_written_as_a_tilde_is_refused() {
        let refusal = refusal("storeFile=~/a.jks\nstorePassword=x\nkeyAlias=x\nkeyPassword=x\n");
        assert!(refusal.contains("absolute path"), "{refusal}");
    }

    #[test]
    fn a_keystore_that_is_not_there_is_named() {
        let refusal =
            refusal("storeFile=/no/such.jks\nstorePassword=x\nkeyAlias=x\nkeyPassword=x\n");
        assert!(refusal.contains("/no/such.jks"), "{refusal}");
    }
}
