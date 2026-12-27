//! Taking this device to a bucket, opening the one it was taken to, and leaving it.
//!
//! What touches the keyring is passed in, so that it can be tried without one; the entries
//! pass the functions of `key.rs`.

use std::path::Path;

use super::connection::Connection;
use super::settings::SyncConfig;
use super::storage::{PROBE, Storage};
use crate::services::s3::{Address, Bucket};
use crate::utils::error::SyncError;

/// The connection as it was typed, with the secret this device holds where none was.
///
/// The secret is never shown again once it is kept, so a field left empty means that one.
pub fn completed<R>(typed: &Connection, read_secret: R) -> Result<Connection, SyncError>
where
    R: FnOnce() -> Result<Option<String>, String>,
{
    let mut connection = typed.cleaned();
    if connection.secret.is_empty() {
        connection.secret = read_secret().map_err(SyncError::other)?.ok_or_else(|| {
            SyncError::new(
                "notAuthenticated",
                "This device holds no secret access key. Paste it as well.",
            )
        })?;
    }
    Ok(connection)
}

/// Tries the connection, and keeps it only when it works.
pub async fn connect<K>(
    base_dir: &Path,
    http: reqwest::Client,
    connection: &Connection,
    keep_secret: K,
) -> Result<(), SyncError>
where
    K: FnOnce(&str) -> Result<(), String> + Send,
{
    let address = Address {
        url: &connection.bucket_url,
        region: &connection.region,
    };
    let bucket = Bucket::new(http, address, &connection.key_id, &connection.secret)?;
    check(&bucket).await?;

    keep_secret(&connection.secret)
        .map_err(|e| SyncError::other(format!("The secret could not be kept: {e}")))?;
    let config = SyncConfig::load(base_dir)?.unwrap_or_default();
    let connected = SyncConfig {
        bucket_url: connection.bucket_url.clone(),
        region: connection.region.clone(),
        key_id: connection.key_id.clone(),
        ..config.clone()
    };
    // Where Nix writes the file there is nothing to change in it, only the secret to add
    if connected != config {
        connected.save(base_dir).map_err(SyncError::other)?;
    }
    Ok(())
}

/// The log rests on one thing: a name belongs to whoever writes it first. A storage that
/// ignores the condition lets two devices write the same number, and the entry of one of
/// them is gone without a word.
async fn check<S: Storage + Sync>(storage: &S) -> Result<(), SyncError> {
    for _ in 0..2 {
        if !storage.create(PROBE, Vec::new()).await? {
            return Ok(());
        }
    }
    Err(SyncError::new(
        "conditionIgnored",
        "This storage lets a file that exists be written again (it ignores If-None-Match), \
         so two devices could wipe out each other's changes. Sync cannot use it.",
    ))
}

/// The bucket this device was taken to. `settings_place` is where the reader is sent when
/// there is none: "Settings" in the app, "the app's Settings" from the CLI.
///
/// `http` comes from the caller, which alone knows the platform's TLS setup, and is called
/// last: a device never set up hears that, even where the client cannot be built.
pub fn open<H, R>(
    base_dir: &Path,
    http: H,
    settings_place: &str,
    read_secret: R,
) -> Result<Bucket, SyncError>
where
    H: FnOnce() -> Result<reqwest::Client, SyncError>,
    R: FnOnce() -> Result<Option<String>, String>,
{
    let config = SyncConfig::load(base_dir)?.unwrap_or_default();
    if !config.has_bucket() {
        return Err(SyncError::new(
            "notConfigured",
            format!("Sync is not set up. Connect a bucket in {settings_place}."),
        ));
    }
    let secret = read_secret().map_err(SyncError::other)?.ok_or_else(|| {
        SyncError::new(
            "notAuthenticated",
            format!(
                "This device holds no key for the bucket. Connect it again in {settings_place}."
            ),
        )
    })?;
    let address = Address {
        url: &config.bucket_url,
        region: &config.region,
    };
    Bucket::new(http()?, address, &config.key_id, &secret)
}

/// Forgets the bucket and the key. The files here stay, and so does what the bucket holds.
pub fn disconnect<F>(base_dir: &Path, forget_secret: F) -> Result<(), SyncError>
where
    F: FnOnce() -> Result<(), String>,
{
    forget_secret().map_err(SyncError::other)?;
    let Some(config) = SyncConfig::load(base_dir)? else {
        return Ok(());
    };
    if SyncConfig::is_editable(base_dir) {
        let left = SyncConfig {
            bucket_url: String::new(),
            region: String::new(),
            key_id: String::new(),
            ..config
        };
        left.save(base_dir).map_err(SyncError::other)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use magical_merchant_test_bucket::{KEY_ID, REGION, SECRET, TestBucket};
    use std::sync::Mutex;
    use tempfile::TempDir;

    fn to(server: &TestBucket) -> Connection {
        Connection {
            bucket_url: server.url.clone(),
            region: REGION.to_string(),
            key_id: KEY_ID.to_string(),
            secret: SECRET.to_string(),
        }
    }

    /// A device whose keyring is a variable.
    struct Device {
        dir: TempDir,
        secret: Mutex<Option<String>>,
    }

    impl Device {
        fn new() -> Self {
            Self {
                dir: TempDir::new().unwrap(),
                secret: Mutex::new(None),
            }
        }

        async fn connect(&self, connection: &Connection) -> Result<(), SyncError> {
            let http = reqwest::Client::new();
            connect(self.dir.path(), http, connection, |secret| {
                *self.secret.lock().unwrap() = Some(secret.to_string());
                Ok(())
            })
            .await
        }

        fn secret(&self) -> Option<String> {
            self.secret.lock().unwrap().clone()
        }

        fn open(&self) -> Result<Bucket, SyncError> {
            let http = || Ok(reqwest::Client::new());
            open(self.dir.path(), http, "Settings", || Ok(self.secret()))
        }

        fn config(&self) -> Option<SyncConfig> {
            SyncConfig::load(self.dir.path()).unwrap()
        }
    }

    #[tokio::test]
    async fn a_connected_device_opens_the_bucket_from_then_on() {
        let server = TestBucket::start().await;
        let device = Device::new();

        device.connect(&to(&server)).await.unwrap();

        let bucket = device.open().unwrap();
        assert_eq!(bucket.get("log/0000000001").await.unwrap(), None);
    }

    /// The second device finds what the first one left to try the storage with.
    #[tokio::test]
    async fn every_further_device_connects_as_well() {
        let server = TestBucket::start().await;

        for _ in 0..3 {
            Device::new().connect(&to(&server)).await.unwrap();
        }
    }

    /// Kept anyway, it would replace a key that works.
    #[tokio::test]
    async fn a_connection_that_does_not_work_is_not_kept() {
        let server = TestBucket::start().await;
        let device = Device::new();
        device.connect(&to(&server)).await.unwrap();
        let before = device.config();
        let wrong_key = Connection {
            key_id: "another-key".to_string(),
            secret: "another".to_string(),
            ..to(&server)
        };

        let refused = device.connect(&wrong_key).await.unwrap_err();

        assert_eq!(refused.kind, "notAuthenticated");
        assert_eq!(device.config(), before);
        assert_eq!(device.secret().as_deref(), Some(SECRET));
    }

    /// When to sync is set elsewhere, and moving to another bucket is no reason to lose it.
    #[tokio::test]
    async fn connecting_leaves_the_other_settings_as_they_are() {
        let server = TestBucket::start().await;
        let device = Device::new();
        let before = SyncConfig {
            auto_sync: true,
            sync_on_start: true,
            ..SyncConfig::default()
        };
        before.save(device.dir.path()).unwrap();

        device.connect(&to(&server)).await.unwrap();

        let config = device.config().unwrap();
        assert!(config.has_bucket());
        assert!(config.auto_sync && config.sync_on_start);
    }

    /// The file is Nix's there, a link into the store, and saving would put a file of our
    /// own in its place.
    #[tokio::test]
    async fn a_settings_file_that_says_the_same_is_not_written_again() {
        let server = TestBucket::start().await;
        let device = Device::new();
        let given = SyncConfig {
            bucket_url: server.url.clone(),
            region: REGION.to_string(),
            key_id: KEY_ID.to_string(),
            ..SyncConfig::default()
        };
        given.save(device.dir.path()).unwrap();
        let path = device.dir.path().join("sync-config.json");
        let theirs = std::fs::read_to_string(&path).unwrap().replace('\n', " ");
        std::fs::write(&path, &theirs).unwrap();

        device.connect(&to(&server)).await.unwrap();

        assert_eq!(std::fs::read_to_string(&path).unwrap(), theirs);
        assert!(device.open().is_ok());
    }

    /// Writes over whatever is there, as a storage does that knows no conditions.
    struct Careless<'a> {
        server: &'a TestBucket,
        bucket: Bucket,
    }

    impl Storage for Careless<'_> {
        fn url(&self) -> &str {
            self.bucket.url()
        }

        async fn get(&self, name: &str) -> Result<Option<Vec<u8>>, SyncError> {
            self.bucket.get(name).await
        }

        async fn list(&self, prefix: &str, after: &str) -> Result<Vec<String>, SyncError> {
            self.bucket.list(prefix, after).await
        }

        async fn create(&self, name: &str, content: Vec<u8>) -> Result<bool, SyncError> {
            let _ = std::fs::remove_file(self.server.objects().as_ref().join(name));
            self.bucket.create(name, content).await
        }
    }

    #[tokio::test]
    async fn a_storage_that_writes_over_what_is_there_is_refused() {
        let server = TestBucket::start().await;
        let device = Device::new();
        device.connect(&to(&server)).await.unwrap();
        let storage = Careless {
            server: &server,
            bucket: device.open().unwrap(),
        };

        let refused = check(&storage).await.unwrap_err();

        assert_eq!(refused.kind, "conditionIgnored");
    }

    #[test]
    fn a_device_never_set_up_is_told_so_before_anything_is_asked() {
        let dir = TempDir::new().unwrap();

        let refused = open(
            dir.path(),
            || Err(SyncError::other("TLS setup failed")),
            "the app's Settings",
            || Err("the keyring is locked".to_string()),
        )
        .unwrap_err();

        assert_eq!(refused.kind, "notConfigured");
        assert!(
            refused.message.contains("the app's Settings"),
            "{refused:?}"
        );
    }

    #[tokio::test]
    async fn a_device_without_its_secret_is_not_the_same_as_one_never_set_up() {
        let server = TestBucket::start().await;
        let device = Device::new();
        device.connect(&to(&server)).await.unwrap();
        *device.secret.lock().unwrap() = None;

        assert_eq!(device.open().unwrap_err().kind, "notAuthenticated");
    }

    #[tokio::test]
    async fn a_device_that_left_is_as_if_never_set_up() {
        let server = TestBucket::start().await;
        let device = Device::new();
        device.connect(&to(&server)).await.unwrap();

        disconnect(device.dir.path(), || {
            *device.secret.lock().unwrap() = None;
            Ok(())
        })
        .unwrap();

        assert_eq!(device.secret(), None);
        assert_eq!(device.open().unwrap_err().kind, "notConfigured");
    }

    #[test]
    fn a_secret_left_empty_is_the_one_this_device_holds() {
        let typed = Connection {
            bucket_url: "https://r2.example.com/notes ".to_string(),
            region: "auto".to_string(),
            key_id: "key-id".to_string(),
            secret: " ".to_string(),
        };

        let whole = completed(&typed, || Ok(Some("held".to_string()))).unwrap();
        assert_eq!(whole.secret, "held");
        assert_eq!(whole.bucket_url, "https://r2.example.com/notes");

        let refused = completed(&typed, || Ok(None)).unwrap_err();
        assert_eq!(refused.kind, "notAuthenticated");
    }
}
