//! Taking this device to a bucket, opening the one it was taken to, and leaving it.

use std::path::Path;

use super::connection::Connection;
use super::key::Secrets;
use super::settings::SyncConfig;
use super::storage::{PROBE, Storage};
use crate::services::s3::{Address, Bucket};
use crate::utils::error::SyncError;

/// The secret this device holds for a key. Where a file gives the connection, `given`, it is
/// the one in there: the keyring may still have one from another connection.
fn held_secret<K: Secrets>(
    given: Option<Connection>,
    key_id: &str,
    secrets: &K,
) -> Result<Option<String>, SyncError> {
    match given {
        Some(connection) => Ok(Some(connection.secret)),
        None => secrets.read(key_id).map_err(SyncError::other),
    }
}

/// The connection as it was typed, with the secret this device holds for that key where none
/// was.
///
/// The secret is never shown again once it is kept, so a field left empty means that one. A
/// file gives its secret to its own connection and to no other: it may have been replaced
/// since the page read the one before.
pub fn completed<K: Secrets>(
    base_dir: &Path,
    typed: &Connection,
    secrets: &K,
) -> Result<Connection, SyncError> {
    let mut connection = typed.cleaned();
    if connection.secret.is_empty() {
        let (_, given) = SyncConfig::load_given(base_dir)?.unwrap_or_default();
        if let Some(given) = &given {
            let shown = Connection {
                secret: String::new(),
                ..given.cleaned()
            };
            if shown != connection {
                return Err(SyncError::new(
                    "connectionFileChanged",
                    "This is not the connection the file gives now. Open this page again.",
                ));
            }
        }
        let held = held_secret(given, &connection.key_id, secrets)?;
        connection.secret = held.ok_or_else(|| {
            SyncError::new(
                "notAuthenticated",
                "This device holds no secret for that key. Paste it as well.",
            )
        })?;
    }
    Ok(connection)
}

/// Tries the connection, and keeps it only when it works.
pub async fn connect<K: Secrets + Sync>(
    base_dir: &Path,
    http: reqwest::Client,
    connection: &Connection,
    secrets: &K,
) -> Result<(), SyncError> {
    let connected = |config: &SyncConfig| SyncConfig {
        bucket_url: connection.bucket_url.clone(),
        region: connection.region.clone(),
        key_id: connection.key_id.clone(),
        // It would go on naming the bucket before
        connection_file: String::new(),
        ..config.clone()
    };
    // Before the secret is kept: for settings that will not name the key it would lie there
    // for nothing
    let config = SyncConfig::load(base_dir)?.unwrap_or_default();
    if connected(&config) != config {
        SyncConfig::check_editable(base_dir)?;
    }

    let address = Address {
        url: &connection.bucket_url,
        region: &connection.region,
    };
    let bucket = Bucket::new(http, address, &connection.key_id, &connection.secret)?;
    check(&bucket).await?;

    // The settings are what switches over. Until they are saved, the key before still has its
    // secret and goes on working, whatever happens in between
    secrets
        .keep(&connection.key_id, &connection.secret)
        .map_err(|e| SyncError::other(format!("The secret could not be kept: {e}")))?;
    // Read again: when to sync may have been changed while the bucket was tried
    let config = SyncConfig::load(base_dir)?.unwrap_or_default();
    let connected = connected(&config);
    // Where Nix writes the file there is nothing to change in it, only the secret to add
    if connected != config {
        connected.save(base_dir)?;
    }
    // An empty ID is no key, and some keyrings take it for any key
    if !config.key_id.is_empty() && config.key_id != connected.key_id {
        // The device is connected as it is. A secret nobody asks for again does no harm
        let _ = secrets.forget(&config.key_id);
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
pub fn open<H, K>(
    base_dir: &Path,
    http: H,
    settings_place: &str,
    secrets: &K,
) -> Result<Bucket, SyncError>
where
    H: FnOnce() -> Result<reqwest::Client, SyncError>,
    K: Secrets,
{
    let (config, given) = SyncConfig::load_given(base_dir)?.unwrap_or_default();
    if !config.has_bucket() {
        return Err(SyncError::new(
            "notConfigured",
            format!("Sync is not set up. Connect a bucket in {settings_place}."),
        ));
    }
    let held = held_secret(given, &config.key_id, secrets)?;
    let secret = held.ok_or_else(|| {
        SyncError::new(
            "notAuthenticated",
            format!(
                "This device holds no secret for the bucket's key. Connect it again in \
                 {settings_place}."
            ),
        )
    })?;
    let address = Address {
        url: &config.bucket_url,
        region: &config.region,
    };
    Bucket::new(http()?, address, &config.key_id, &secret)
}

/// Whether this device holds the secret for the key its settings name. That it still works
/// only the bucket can say.
pub fn holds_secret<K: Secrets>(base_dir: &Path, secrets: &K) -> Result<bool, SyncError> {
    let (config, given) = SyncConfig::load_given(base_dir)?.unwrap_or_default();
    if !config.has_bucket() {
        return Ok(false);
    }
    Ok(held_secret(given, &config.key_id, secrets)?.is_some())
}

/// Forgets the bucket, the key and when to sync: the device is as if it was never set up.
/// The files here stay, and so does what the bucket holds.
pub fn disconnect<K: Secrets>(base_dir: &Path, secrets: &K) -> Result<(), SyncError> {
    let Some(config) = SyncConfig::load(base_dir)? else {
        return Ok(());
    };
    // Nothing is forgotten here while the file goes on giving it
    if !config.connection_file.is_empty() {
        SyncConfig::check_editable(base_dir)?;
    }
    if !config.key_id.is_empty() {
        secrets.forget(&config.key_id).map_err(SyncError::other)?;
    }
    if SyncConfig::is_editable(base_dir) {
        SyncConfig::default().save(base_dir)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::super::key::FileSecrets;
    use super::*;
    use magical_merchant_test_bucket::{KEY_ID, REGION, SECRET, TestBucket};
    use tempfile::TempDir;

    fn to(server: &TestBucket) -> Connection {
        Connection {
            bucket_url: server.url.clone(),
            region: REGION.to_string(),
            key_id: KEY_ID.to_string(),
            secret: SECRET.to_string(),
        }
    }

    struct Device {
        dir: TempDir,
        secrets: FileSecrets,
    }

    impl Device {
        fn new() -> Self {
            let dir = TempDir::new().unwrap();
            let secrets = FileSecrets::new(dir.path());
            Self { dir, secrets }
        }

        async fn connect(&self, connection: &Connection) -> Result<(), SyncError> {
            let http = reqwest::Client::new();
            connect(self.dir.path(), http, connection, &self.secrets).await
        }

        fn open(&self) -> Result<Bucket, SyncError> {
            let http = || Ok(reqwest::Client::new());
            open(self.dir.path(), http, "Settings", &self.secrets)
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
        let wrong_secret = Connection {
            secret: "another".to_string(),
            ..to(&server)
        };

        let refused = device.connect(&wrong_secret).await.unwrap_err();

        assert_eq!(refused.kind, "notAuthenticated");
        assert_eq!(device.config(), before);
        assert_eq!(
            device.secrets.read(KEY_ID).unwrap().as_deref(),
            Some(SECRET)
        );
    }

    /// Keeps the secret, and that is the last thing the device gets to do.
    struct CutOff<'a>(&'a FileSecrets);

    impl Secrets for CutOff<'_> {
        fn keep(&self, key_id: &str, secret: &str) -> Result<(), String> {
            self.0.keep(key_id, secret)?;
            Err("the app was put away".to_string())
        }

        fn read(&self, key_id: &str) -> Result<Option<String>, String> {
            self.0.read(key_id)
        }

        fn forget(&self, key_id: &str) -> Result<(), String> {
            self.0.forget(key_id)
        }
    }

    /// The disk is full, or the app is put away at the wrong moment.
    #[tokio::test]
    async fn a_move_to_another_key_that_stops_halfway_leaves_the_one_before_working() {
        let server = TestBucket::start().await;
        let device = Device::new();
        let before = SyncConfig {
            bucket_url: "https://r2.example.com/before".to_string(),
            region: REGION.to_string(),
            key_id: "key-before".to_string(),
            ..SyncConfig::default()
        };
        before.save(device.dir.path()).unwrap();
        device.secrets.keep("key-before", "secret-before").unwrap();

        let http = reqwest::Client::new();
        let secrets = CutOff(&device.secrets);
        connect(device.dir.path(), http, &to(&server), &secrets)
            .await
            .unwrap_err();

        assert_eq!(device.config(), Some(before));
        let held = device.secrets.read("key-before").unwrap();
        assert_eq!(held.as_deref(), Some("secret-before"));
        assert!(device.open().is_ok());
    }

    #[tokio::test]
    async fn a_device_that_moved_to_another_key_forgets_the_one_before() {
        let server = TestBucket::start().await;
        let device = Device::new();
        let before = SyncConfig {
            key_id: "key-before".to_string(),
            ..SyncConfig::default()
        };
        before.save(device.dir.path()).unwrap();
        device.secrets.keep("key-before", "secret-before").unwrap();

        device.connect(&to(&server)).await.unwrap();

        assert_eq!(device.secrets.read("key-before").unwrap(), None);
        assert!(device.open().is_ok());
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

    /// The code of a device on another bucket, pasted where Nix says which bucket it is.
    #[cfg(unix)]
    #[tokio::test]
    async fn settings_that_are_fixed_take_the_secret_and_no_other_bucket() {
        use std::os::unix::fs::PermissionsExt as _;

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
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o444)).unwrap();
        let elsewhere = TestBucket::start().await;

        let refused = device.connect(&to(&elsewhere)).await.unwrap_err();
        assert_eq!(refused.kind, "settingsFixed");
        assert_eq!(device.secrets.read(KEY_ID).unwrap(), None);

        device.connect(&to(&server)).await.unwrap();
        assert_eq!(device.config(), Some(given));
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
            &FileSecrets::new(dir.path()),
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
        device.secrets.forget(KEY_ID).unwrap();

        assert_eq!(device.open().unwrap_err().kind, "notAuthenticated");
    }

    #[tokio::test]
    async fn a_device_that_left_is_as_if_never_set_up() {
        let server = TestBucket::start().await;
        let device = Device::new();
        device.connect(&to(&server)).await.unwrap();
        let syncing = SyncConfig {
            auto_sync: true,
            ..device.config().unwrap()
        };
        syncing.save(device.dir.path()).unwrap();

        disconnect(device.dir.path(), &device.secrets).unwrap();

        assert_eq!(device.secrets.read(KEY_ID).unwrap(), None);
        assert_eq!(device.config(), Some(SyncConfig::default()));
        assert_eq!(device.open().unwrap_err().kind, "notConfigured");
    }

    #[tokio::test]
    async fn a_device_knows_whether_it_holds_the_secret_its_settings_ask_for() {
        let server = TestBucket::start().await;
        let device = Device::new();
        let holds = || holds_secret(device.dir.path(), &device.secrets).unwrap();
        assert!(!holds());

        device.connect(&to(&server)).await.unwrap();
        assert!(holds());

        device.secrets.forget(KEY_ID).unwrap();
        assert!(!holds());
    }

    /// Another key's secret would not do: the bucket would call it wrong, and the reader
    /// never typed it.
    #[test]
    fn a_secret_left_empty_is_the_one_held_for_that_key() {
        let device = Device::new();
        device.secrets.keep("key-id", "held").unwrap();
        let typed = |key_id: &str| Connection {
            bucket_url: "https://r2.example.com/notes ".to_string(),
            region: "auto".to_string(),
            key_id: key_id.to_string(),
            secret: " ".to_string(),
        };

        let dir = device.dir.path();
        let whole = completed(dir, &typed("key-id"), &device.secrets).unwrap();
        assert_eq!(whole.secret, "held");
        assert_eq!(whole.bucket_url, "https://r2.example.com/notes");

        let refused = completed(dir, &typed("another"), &device.secrets).unwrap_err();
        assert_eq!(refused.kind, "notAuthenticated");
    }

    /// Leaves the device as Nix does: settings it may not write, and a connection code in a
    /// file of its own, with the line end an editor puts there.
    fn give_file(device: &Device, code: &str) -> std::path::PathBuf {
        use std::os::unix::fs::PermissionsExt as _;

        let file = device.dir.path().join("secrets/connection");
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(&file, format!("{code}\n")).unwrap();
        let settings = SyncConfig {
            connection_file: file.display().to_string(),
            auto_sync: true,
            ..SyncConfig::default()
        };
        settings.save(device.dir.path()).unwrap();
        let path = device.dir.path().join("sync-config.json");
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o444)).unwrap();
        file
    }

    #[tokio::test]
    async fn a_device_given_a_connection_file_has_nothing_to_type() {
        let server = TestBucket::start().await;
        let device = Device::new();

        give_file(&device, &to(&server).code());

        let config = device.config().unwrap();
        assert_eq!(config.bucket_url, server.url);
        assert!(config.has_bucket() && config.auto_sync);
        assert!(holds_secret(device.dir.path(), &device.secrets).unwrap());
        let bucket = device.open().unwrap();
        assert_eq!(bucket.get("log/0000000001").await.unwrap(), None);
    }

    /// What puts the file there may not have run yet, or have the wrong line in it. Told as
    /// "not set up", the reader would look for the mistake in the app.
    #[test]
    fn a_connection_file_that_cannot_be_read_is_named() {
        let connection = Connection {
            bucket_url: "https://r2.example.com/notes".to_string(),
            region: "auto".to_string(),
            key_id: "key-id".to_string(),
            secret: "secret".to_string(),
        };
        let code = connection.code();
        let cut_off = Device::new();
        let gone = Device::new();
        let files = [
            (&cut_off, give_file(&cut_off, &code[..code.len() - 4])),
            (&gone, give_file(&gone, &code)),
        ];
        std::fs::remove_file(&files[1].1).unwrap();

        for (device, file) in files {
            let refused = device.open().unwrap_err();
            assert_eq!(refused.kind, "connectionFileUnread");
            assert!(
                refused.message.contains(&file.display().to_string()),
                "{refused:?}"
            );
            assert!(!refused.message.contains("mm1-"), "{refused:?}");
        }
    }

    /// The file is a pipe here, so what was read once is gone from it. A second reading would
    /// wait for the next code, and it gets one only after the device had its time to open.
    #[test]
    fn a_connection_is_never_put_together_from_two_readings() {
        let code = |bucket: &str| {
            let connection = Connection {
                bucket_url: format!("https://r2.example.com/{bucket}"),
                region: "auto".to_string(),
                key_id: "one-key-for-both".to_string(),
                secret: "secret".to_string(),
            };
            connection.code()
        };
        let device = Device::new();
        let file = give_file(&device, "");
        std::fs::remove_file(&file).unwrap();
        let made = std::process::Command::new("mkfifo").arg(&file).status();
        assert!(made.unwrap().success());
        let (opened, wait_for_opened) = std::sync::mpsc::channel();
        let (before, after) = (code("before"), code("after"));
        let replacing = std::thread::spawn(move || {
            std::fs::write(&file, before).unwrap();
            let read_again = wait_for_opened
                .recv_timeout(std::time::Duration::from_secs(10))
                .is_err();
            if read_again {
                std::fs::write(&file, after).unwrap();
            }
            read_again
        });

        let bucket = device.open().unwrap();
        opened.send(()).ok();

        assert!(!replacing.join().unwrap(), "the file was read twice");
        assert_eq!(bucket.url(), "https://r2.example.com/before/");
    }

    /// The settings page still shows the connection before when the file is replaced. The
    /// secret of the one there now is not put to it, and neither is one the keyring has from
    /// a time the device was connected by hand.
    #[test]
    fn a_page_opened_before_the_file_changed_gets_no_secret() {
        let device = Device::new();
        let given = Connection {
            bucket_url: "https://r2.example.com/notes".to_string(),
            region: "auto".to_string(),
            key_id: "key-now".to_string(),
            secret: "secret".to_string(),
        };
        give_file(&device, &given.code());
        device.secrets.keep("key-before", "secret-before").unwrap();
        let shown = Connection {
            secret: String::new(),
            ..given
        };
        let another_key = Connection {
            key_id: "key-before".to_string(),
            ..shown.clone()
        };
        let another_bucket = Connection {
            bucket_url: "https://r2.example.com/notes-before".to_string(),
            ..shown.clone()
        };
        let another_region = Connection {
            region: "us-east-1".to_string(),
            ..shown
        };

        for before in [another_key, another_bucket, another_region] {
            let refused = completed(device.dir.path(), &before, &device.secrets);
            assert_eq!(refused.unwrap_err().kind, "connectionFileChanged");
        }
    }

    /// A phone has no such file. It is connected with the code made here.
    #[tokio::test]
    async fn the_secret_in_the_file_is_the_one_this_device_holds() {
        let server = TestBucket::start().await;
        let device = Device::new();
        give_file(&device, &to(&server).code());
        let shown = Connection {
            secret: String::new(),
            ..to(&server)
        };

        let whole = completed(device.dir.path(), &shown, &device.secrets).unwrap();

        assert_eq!(whole, to(&server));
    }

    /// The file would go on naming the bucket before, whatever was typed here.
    #[tokio::test]
    async fn moving_to_another_bucket_lets_go_of_the_file() {
        use std::os::unix::fs::PermissionsExt as _;

        let server = TestBucket::start().await;
        let elsewhere = TestBucket::start().await;
        let device = Device::new();
        give_file(&device, &to(&server).code());

        let refused = device.connect(&to(&elsewhere)).await.unwrap_err();
        assert_eq!(refused.kind, "settingsFixed");
        let refused = disconnect(device.dir.path(), &device.secrets).unwrap_err();
        assert_eq!(refused.kind, "settingsFixed");

        // The same settings written by hand are the reader's own to change
        let path = device.dir.path().join("sync-config.json");
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o644)).unwrap();
        device.connect(&to(&elsewhere)).await.unwrap();
        let config = device.config().unwrap();
        assert_eq!(config.bucket_url, elsewhere.url);
        assert_eq!(config.connection_file, "");
        assert!(config.auto_sync);
    }
}
