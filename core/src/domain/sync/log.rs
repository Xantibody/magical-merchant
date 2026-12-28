//! One sync over the change log in the bucket.
//!
//! The log is a row of numbered entries, each written once and never again. Writing the
//! next number therefore proves that nothing newer was there, so a save is one request:
//! only when the number turns out to be taken does the device read what it has missed,
//! bring both sides together and try the number after that.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use super::base::{BASE_DIR, Base};
use super::catch_up::{Missed, SNAPSHOT_EVERY, leave_snapshot, missed};
use super::conflict_copy::{conflict_copy_path, conflict_filename};
use super::entry::{Change, Entry, is_safe_key};
use super::lock::SyncLock;
use super::merge::{Outcome, Versions, settle};
use super::repair::repair_tree;
use super::scan;
use super::storage::{LOG, Storage, name_of, read_entry, unreadable};
use super::{SyncIssue, SyncProgress, SyncResult};
use crate::domain::data;
use crate::domain::note::NoteFilename;
use crate::domain::note::conflicts::conflicts_dir;
use crate::domain::note::kind::{CODEX_DIR, NOTES_DIR};
use crate::services::files;
use crate::utils::clock::UtcStamp;
use crate::utils::error::{CoreError, SyncError};

/// How often another device may take the number this one was about to write.
const MAX_TURNS: usize = 20;

/// With fewer files than this, assume the user really deleted them all and let it through.
const WHOLESALE_DELETION_THRESHOLD: usize = 3;

/// One sync. `on_progress` hears how far reading has come when there is more than one entry
/// to read, so a device that was away for long does not look stuck.
pub async fn run<S: Storage + Sync, P: FnMut(SyncProgress) + Send>(
    storage: &S,
    base_dir: &Path,
    on_progress: P,
) -> Result<SyncResult, SyncError> {
    run_over(storage, base_dir, SNAPSHOT_EVERY, on_progress).await
}

/// The body. The distance between snapshots is an argument for the tests alone: devices
/// that disagree on it still understand each other, but there is no reason to have any.
async fn run_over<S: Storage + Sync, P: FnMut(SyncProgress) + Send>(
    storage: &S,
    base_dir: &Path,
    snapshot_every: u64,
    on_progress: P,
) -> Result<SyncResult, SyncError> {
    // Bind it to a name: `let _ = ` would release it immediately
    let _lock = SyncLock::acquire(base_dir)?;

    repair_tree(base_dir);

    let mut sync = LogSync {
        storage,
        base_dir,
        data_dir: data::data_dir(base_dir),
        base: Base::open(base_dir, storage.url())?,
        snapshot_every,
        on_progress,
        read: 0,
        result: SyncResult::default(),
    };
    sync.settle_up().await?;
    Ok(sync.result)
}

struct LogSync<'a, S, P> {
    storage: &'a S,
    base_dir: &'a Path,
    data_dir: PathBuf,
    base: Base,
    snapshot_every: u64,
    on_progress: P,
    /// Entries reported as read so far. Others go on writing during a sync, and reading
    /// theirs as well goes on from here instead of starting the count again.
    read: usize,
    result: SyncResult,
}

impl<S: Storage + Sync, P: FnMut(SyncProgress) + Send> LogSync<'_, S, P> {
    /// Until nothing is left to send and nothing to receive.
    async fn settle_up(&mut self) -> Result<(), SyncError> {
        if let Some(entry) = self.base.sending()? {
            // The last sync never heard whether this one landed. Asked again word for word,
            // so that either way it is known before anything newer goes out
            if !self.send(&entry).await? {
                self.receive().await?;
            }
        } else if self.base.applied() == 0 {
            // The first sync of a device: every file it has is a change, and sending them
            // all only to hear that the log began long ago is the biggest upload there is
            self.receive().await?;
        }

        for _ in 0..MAX_TURNS {
            let changes = self.local_changes()?;
            if changes.is_empty() {
                if !self.receive().await? {
                    return Ok(());
                }
            } else if self.send(&Entry { changes }).await? {
                return Ok(());
            } else {
                self.receive().await?;
            }
        }
        Err(SyncError::new(
            "stalled",
            "Sync gave up: other devices kept writing at the same moment. Try again; if it \
             keeps happening, report it.",
        ))
    }

    /// Writes `entry` as the next number. `false` when another device was first.
    async fn send(&mut self, entry: &Entry) -> Result<bool, SyncError> {
        let number = self.base.applied() + 1;
        let written = entry
            .render()
            .map_err(|e| unreadable(&name_of(LOG, number), &e))?;
        self.base.hold(entry)?;

        let landed = self.storage.create(&name_of(LOG, number), written).await?
            || read_entry(self.storage, &name_of(LOG, number))
                .await?
                .as_ref()
                == Some(entry);
        if !landed {
            self.base.let_go()?;
            return Ok(false);
        }

        for Change { key, content } in &entry.changes {
            self.base.agree(key, content.as_deref())?;
            if content.is_some() {
                self.result.uploaded += 1;
            } else {
                self.result.deleted_remote += 1;
            }
        }
        self.base.advance(number)?;
        if number.is_multiple_of(self.snapshot_every) {
            // The sync is done as it is. A snapshot that did not get through leaves more
            // entries to read, until the next one is due
            let _ = leave_snapshot(self.storage, &self.base).await;
        }
        Ok(true)
    }

    /// Reads the log to its end and brings what it says into the files here. `false` when
    /// there was nothing new.
    ///
    /// A file changed in several entries is settled once, with what the last one says:
    /// step by step, twenty edits of a note also edited here would leave twenty copies.
    async fn receive(&mut self) -> Result<bool, SyncError> {
        let before = self.read;
        let mut report = |SyncProgress { done, total }| {
            self.read = before + total;
            (self.on_progress)(SyncProgress {
                done: before + done,
                total: self.read,
            });
        };
        let missed = missed(self.storage, &self.base, self.snapshot_every, &mut report);
        let Some(Missed { number, files }) = missed.await? else {
            return Ok(false);
        };

        // A file that moved is a new one and a deleted one. The new one first, so it is
        // never nowhere
        let (arriving, leaving): (Vec<_>, Vec<_>) = files
            .into_iter()
            .partition(|(_, content)| content.is_some());
        for (key, content) in arriving.into_iter().chain(leaving) {
            // A file that cannot be brought in stops the sync here. Counted as read, the
            // entry would never be looked at again and the file would stay behind for good
            self.take(&key, content.as_deref())?;
        }
        // Promoted to a Codex there and edited here: the same ID in both places. Before
        // the changes are gathered, so that the leftover is not sent to every device
        let _ = crate::relocate_duplicate_ids(self.base_dir);

        self.base.advance(number)?;
        Ok(true)
    }

    /// Brings one file to what both sides did to it. The file is read here and not in a
    /// scan before the download, so an edit made while waiting for the network counts.
    fn take(&mut self, key: &str, theirs: Option<&[u8]>) -> Result<(), SyncError> {
        if !is_safe_key(key) {
            self.result.errors.push(SyncIssue::UnsafeKey {
                key: key.to_string(),
            });
            return Ok(());
        }
        let path = self.data_dir.join(key);
        let failed = |step: &'static str| {
            move |e: CoreError| SyncError::other(format!("{step} {key}: {}", e.plain_message()))
        };
        let (unread, unwritten) = (failed("read"), failed("write"));
        let ours = files::read_bytes_if_present(&path).map_err(unread)?;
        let base = self.base.read(key).map_err(unread)?;

        let versions = Versions {
            base: base.as_deref(),
            ours: ours.as_deref(),
            theirs,
        };
        match settle(key, versions) {
            Outcome::Keep => {}
            Outcome::Write(content) => {
                if ours.is_some() && ours != base {
                    self.keep_in_history(key).map_err(unwritten)?;
                }
                files::ensure_dir(&path).map_err(unwritten)?;
                // Overwriting in place, a crash while writing would leave half a note
                files::write_atomic(&path, content).map_err(unwritten)?;
                self.result.downloaded += 1;
            }
            Outcome::Delete => {
                files::remove_if_present(&path).map_err(failed("delete"))?;
                self.result.deleted_local += 1;
            }
            Outcome::Conflict => {
                self.set_aside(key, theirs.unwrap_or_default())
                    .map_err(unwritten)?;
                self.result.conflicts += 1;
            }
        }
        self.base.agree(key, theirs).map_err(unwritten)
    }

    /// A merge rewrites text nobody has looked at yet, so the text before it stays
    /// reachable the way it does for any other rewrite. Only a note has a history.
    fn keep_in_history(&self, key: &str) -> Result<(), CoreError> {
        let Some((NOTES_DIR | CODEX_DIR, name)) = key.split_once('/') else {
            return Ok(());
        };
        let Ok(name) = NoteFilename::parse(name) else {
            return Ok(());
        };
        crate::snapshot_note(self.base_dir, &name).map(|_| ())
    }

    /// Their version of a file that stays as it is here, outside `data/`.
    fn set_aside(&self, key: &str, theirs: &[u8]) -> Result<(), CoreError> {
        let copy = conflict_copy_path(&conflict_filename(key, UtcStamp::now()))
            .unwrap_or_else(|| key.to_string());
        let target = conflicts_dir(self.base_dir).join(copy);
        files::ensure_dir(&target)?;
        // A sync that stopped after this comes to the same conflict again, under a later name
        let copies = target.parent().map(files::walk_files).unwrap_or_default();
        if copies
            .iter()
            .any(|copy| files::read(copy).is_ok_and(|text| text == theirs))
        {
            return Ok(());
        }
        // Two conflicts of one file within a second ask for the same name, and the second
        // must not replace the first
        let arriving = target.with_file_name(format!("{}copy", files::TEMP_PREFIX));
        files::write_atomic(&arriving, theirs)?;
        files::rename_without_clobber(&arriving, &target).map(|_| ())
    }

    /// What this device did since the last agreement.
    fn local_changes(&self) -> Result<Vec<Change>, SyncError> {
        let agreed = self.base.files()?;
        let here = scan::scan_local_files(self.base_dir)?;
        // A data directory that was wiped or is not mounted looks like this, and sending
        // it would empty every other device as well
        if here.is_empty() && agreed.len() >= WHOLESALE_DELETION_THRESHOLD {
            return Err(SyncError::new(
                "unsafeDeletion",
                format!(
                    "Sync stopped: all {} files are gone from this device. To get them back, \
                     delete {BASE_DIR} in the app data directory and sync again.",
                    agreed.len()
                ),
            ));
        }

        let kept: HashSet<&str> = here.iter().map(|f| f.key.as_str()).collect();
        let deleted = agreed.iter().filter(|f| !kept.contains(f.key.as_str()));
        let mut changes: Vec<Change> = deleted
            .map(|f| Change {
                key: f.key.clone(),
                content: None,
            })
            .collect();

        let agreed: HashMap<&str, &str> = agreed
            .iter()
            .map(|f| (f.key.as_str(), f.content_hash.as_str()))
            .collect();
        for file in &here {
            if agreed.get(file.key.as_str()) == Some(&file.content_hash.as_str()) {
                continue;
            }
            // Gone since the scan: the next sync sees a deleted file
            let path = self.data_dir.join(&file.key);
            if let Some(content) = files::read_bytes_if_present(&path)? {
                changes.push(Change {
                    key: file.key.clone(),
                    content: Some(content),
                });
            }
        }
        changes.sort_by(|a, b| a.key.cmp(&b.key));
        Ok(changes)
    }
}

#[cfg(test)]
mod tests {
    use super::super::storage::SNAPSHOTS;
    use super::*;
    use crate::services::s3::{Address, Bucket};
    use magical_merchant_test_bucket::{KEY_ID, REGION, SECRET, TestBucket};
    use std::collections::BTreeMap;
    use std::fs;
    use std::future::Future;
    use std::ops::RangeInclusive;
    use std::sync::Mutex;
    use tempfile::TempDir;

    const NOTE: &str = "notes/20261226_101500.md";
    const BODY: &str = "# Title\n\nfirst\n\nsecond\n";

    struct Device {
        dir: TempDir,
        bucket: Bucket,
    }

    impl Device {
        fn new(server: &TestBucket) -> Self {
            let address = Address {
                url: &server.url,
                region: REGION,
            };
            Self {
                dir: tempfile::tempdir().unwrap(),
                bucket: Bucket::new(reqwest::Client::new(), address, KEY_ID, SECRET).unwrap(),
            }
        }

        /// Two devices that hold the same `NOTE`.
        async fn pair(server: &TestBucket) -> (Self, Self) {
            let (one, other) = (Self::new(server), Self::new(server));
            one.write(NOTE, BODY);
            one.sync().await;
            other.sync().await;
            assert_eq!(other.read(NOTE).as_deref(), Some(BODY));
            (one, other)
        }

        fn path(&self, key: &str) -> PathBuf {
            data::data_dir(self.dir.path()).join(key)
        }

        fn write(&self, key: &str, text: &str) {
            fs::create_dir_all(self.path(key).parent().unwrap()).unwrap();
            fs::write(self.path(key), text).unwrap();
        }

        fn read(&self, key: &str) -> Option<String> {
            fs::read_to_string(self.path(key)).ok()
        }

        fn delete(&self, key: &str) {
            fs::remove_file(self.path(key)).unwrap();
        }

        async fn sync(&self) -> SyncResult {
            let result = sync_over(&self.bucket, self).await.unwrap();
            assert_eq!(result.errors, []);
            result
        }

        /// Every file under `dir` of the app's data directory, with its text.
        fn files(&self, dir: &str) -> BTreeMap<String, String> {
            let root = self.dir.path().join(dir);
            files::walk_files(&root)
                .into_iter()
                .map(|path| {
                    let key = path.strip_prefix(&root).unwrap().to_str().unwrap();
                    (key.to_string(), fs::read_to_string(&path).unwrap())
                })
                .collect()
        }

        fn conflict_copies(&self) -> Vec<String> {
            self.files("conflicts").into_values().collect()
        }
    }

    async fn sync_over<S: Storage + Sync>(
        storage: &S,
        device: &Device,
    ) -> Result<SyncResult, SyncError> {
        run(storage, device.dir.path(), |_| {}).await
    }

    /// The bucket behind a line that fails, with every request it was asked for.
    struct Line<'a> {
        bucket: &'a Bucket,
        fault: Mutex<Fault>,
        requests: Mutex<Vec<String>>,
    }

    #[derive(Clone, Copy, PartialEq, Eq)]
    enum Fault {
        None,
        /// The next write lands, and its answer does not come back.
        LoseAnswer,
        /// The next write does not even reach the bucket.
        LoseWrite,
        /// Every write is told that the name is taken.
        Refuse,
        /// Snapshots do not get through, everything else does.
        LoseSnapshots,
    }

    impl<'a> Line<'a> {
        fn new(device: &'a Device, fault: Fault) -> Self {
            Self {
                bucket: &device.bucket,
                fault: Mutex::new(fault),
                requests: Mutex::default(),
            }
        }

        fn requests(&self) -> Vec<String> {
            std::mem::take(&mut *self.requests.lock().unwrap())
        }
    }

    impl Storage for Line<'_> {
        fn url(&self) -> &str {
            self.bucket.url()
        }

        async fn get(&self, name: &str) -> Result<Option<Vec<u8>>, SyncError> {
            self.requests.lock().unwrap().push(format!("get {name}"));
            self.bucket.get(name).await
        }

        async fn list(&self, prefix: &str, after: &str) -> Result<Vec<String>, SyncError> {
            let request = format!("list {prefix} after {after}");
            self.requests.lock().unwrap().push(request);
            self.bucket.list(prefix, after).await
        }

        async fn create(&self, name: &str, content: Vec<u8>) -> Result<bool, SyncError> {
            self.requests.lock().unwrap().push(format!("create {name}"));
            let fault = *self.fault.lock().unwrap();
            if fault == Fault::Refuse {
                return Ok(false);
            }
            if fault == Fault::LoseSnapshots && !name.starts_with(SNAPSHOTS) {
                return self.bucket.create(name, content).await;
            }
            *self.fault.lock().unwrap() = Fault::None;
            if fault != Fault::LoseWrite {
                let created = self.bucket.create(name, content).await?;
                if fault == Fault::None {
                    return Ok(created);
                }
            }
            Err(SyncError::new("network", "the line went dead"))
        }
    }

    /// The app spawns the sync on a runtime of several threads, which takes a `Send` future.
    #[test]
    fn a_sync_can_be_spawned() {
        const fn spawnable<F: Future + Send>(_: &F) {}
        let bucket = Bucket::new(
            reqwest::Client::new(),
            Address {
                url: "http://127.0.0.1:1/notes",
                region: REGION,
            },
            KEY_ID,
            SECRET,
        );
        spawnable(&run(&bucket.unwrap(), Path::new(""), |_| {}));
    }

    /// The app and the CLI run as separate processes over one directory. The second to come
    /// leaves the files alone too: a repair moves them while the first is reading them.
    #[tokio::test]
    async fn a_sync_beside_a_running_one_is_refused_before_it_touches_anything() {
        let server = TestBucket::start().await;
        let device = Device::new(&server);
        let copy = "notes/20260320_033440.sync-conflict-20260511-031336.md";
        device.write(copy, BODY);
        let running = SyncLock::acquire(device.dir.path()).unwrap();
        let line = Line::new(&device, Fault::None);

        let refused = sync_over(&line, &device).await.unwrap_err();

        assert_eq!(refused.kind, "busy");
        assert_eq!(line.requests(), Vec::<String>::new());
        assert_eq!(device.read(copy).as_deref(), Some(BODY));

        drop(running);
        sync_over(&line, &device).await.unwrap();
        assert_eq!(device.read(copy), None);
    }

    #[tokio::test]
    async fn what_one_device_has_reaches_a_new_one() {
        let server = TestBucket::start().await;
        let (one, other) = (Device::new(&server), Device::new(&server));
        one.write(NOTE, BODY);
        one.write("scrawl/2026-12-26.md", "- [09:00:00] hello\n");

        assert_eq!(one.sync().await.uploaded, 2);
        assert_eq!(other.sync().await.downloaded, 2);

        assert_eq!(other.files("data"), one.files("data"));
    }

    /// The largest upload there is would only be told that the number is taken.
    #[tokio::test]
    async fn a_new_device_reads_before_it_sends() {
        let server = TestBucket::start().await;
        Device::pair(&server).await;
        let fresh = Device::new(&server);
        fresh.write("notes/20261226_120000.md", "mine\n");
        let line = Line::new(&fresh, Fault::None);

        sync_over(&line, &fresh).await.unwrap();

        assert_eq!(
            line.requests(),
            [
                "get log/0000000001",
                "list log/ after log/0000000001",
                "create log/0000000002"
            ]
        );
    }

    #[tokio::test]
    async fn a_deleted_file_is_deleted_everywhere() {
        let server = TestBucket::start().await;
        let (one, other) = Device::pair(&server).await;

        one.delete(NOTE);
        assert_eq!(one.sync().await.deleted_remote, 1);
        assert_eq!(other.sync().await.deleted_local, 1);

        assert_eq!(other.read(NOTE), None);
    }

    /// The everyday case, a save on one device, has to stay cheap: it happens on a phone.
    #[tokio::test]
    async fn a_save_is_one_request_and_so_is_finding_nothing_new() {
        let server = TestBucket::start().await;
        let (one, _) = Device::pair(&server).await;
        let line = Line::new(&one, Fault::None);

        one.write(NOTE, "# Title\n\nedited\n");
        sync_over(&line, &one).await.unwrap();
        assert_eq!(line.requests(), ["create log/0000000002"]);

        sync_over(&line, &one).await.unwrap();
        assert_eq!(line.requests(), ["get log/0000000003"]);
    }

    #[tokio::test]
    async fn edits_of_separate_places_are_both_kept() {
        let server = TestBucket::start().await;
        let (one, other) = Device::pair(&server).await;
        one.write(NOTE, "# Title\n\nFIRST\n\nsecond\n");
        other.write(NOTE, "# Title\n\nfirst\n\nSECOND\n");

        one.sync().await;
        other.sync().await;
        one.sync().await;

        for device in [&one, &other] {
            assert_eq!(
                device.read(NOTE).as_deref(),
                Some("# Title\n\nFIRST\n\nSECOND\n")
            );
            assert_eq!(device.conflict_copies(), Vec::<String>::new());
        }
        let before: Vec<String> = other.files("history").into_values().collect();
        assert_eq!(before, ["# Title\n\nfirst\n\nSECOND\n"]);
        // The text that arrived replaced nothing that was only here
        assert_eq!(one.files("history"), BTreeMap::new());
    }

    /// The device that finds out keeps its own text, and the text it did not take is at hand.
    #[tokio::test]
    async fn edits_of_one_line_leave_the_other_text_as_a_copy() {
        let server = TestBucket::start().await;
        let (one, other) = Device::pair(&server).await;
        one.write(NOTE, "# Title\n\none\n\nsecond\n");
        other.write(NOTE, "# Title\n\nother\n\nsecond\n");

        one.sync().await;
        assert_eq!(other.sync().await.conflicts, 1);
        one.sync().await;

        for device in [&one, &other] {
            assert_eq!(
                device.read(NOTE).as_deref(),
                Some("# Title\n\nother\n\nsecond\n")
            );
        }
        assert_eq!(other.conflict_copies(), ["# Title\n\none\n\nsecond\n"]);
        assert_eq!(one.conflict_copies(), Vec::<String>::new());
    }

    /// However often the other device saved in the meantime, there is one text of theirs
    /// to look at: the last one.
    #[tokio::test]
    async fn a_note_edited_many_times_elsewhere_leaves_one_copy() {
        let server = TestBucket::start().await;
        let (one, other) = Device::pair(&server).await;
        other.write(NOTE, "# Title\n\nother\n\nsecond\n");
        for word in ["a", "b", "c"] {
            one.write(NOTE, &format!("# Title\n\n{word}\n\nsecond\n"));
            one.sync().await;
        }

        other.sync().await;

        assert_eq!(other.conflict_copies(), ["# Title\n\nc\n\nsecond\n"]);
    }

    #[tokio::test]
    async fn conflicts_within_one_second_do_not_replace_each_other() {
        let server = TestBucket::start().await;
        let (one, other) = Device::pair(&server).await;
        for (ours, theirs) in [("a", "b"), ("c", "d")] {
            other.write(NOTE, &format!("# Title\n\n{ours}\n\nsecond\n"));
            one.write(NOTE, &format!("# Title\n\n{theirs}\n\nsecond\n"));
            one.sync().await;
            other.sync().await;
            one.sync().await;
        }

        let mut copies = other.conflict_copies();
        copies.sort();
        assert_eq!(
            copies,
            ["# Title\n\nb\n\nsecond\n", "# Title\n\nd\n\nsecond\n"]
        );
    }

    #[tokio::test]
    async fn an_edit_wins_over_a_deletion_on_either_side() {
        let server = TestBucket::start().await;
        let (one, other) = Device::pair(&server).await;

        one.delete(NOTE);
        other.write(NOTE, "# Title\n\nedited\n");
        one.sync().await;
        other.sync().await;
        one.sync().await;
        assert_eq!(one.read(NOTE).as_deref(), Some("# Title\n\nedited\n"));

        one.write(NOTE, "# Title\n\nedited again\n");
        other.delete(NOTE);
        one.sync().await;
        other.sync().await;
        assert_eq!(
            other.read(NOTE).as_deref(),
            Some("# Title\n\nedited again\n")
        );
    }

    /// The write landed and nobody said so. The next edit builds on a text this device does
    /// not know to be in the log, and must not come out as a conflict with itself.
    #[tokio::test]
    async fn a_lost_answer_does_not_turn_the_next_edit_into_a_conflict() {
        let server = TestBucket::start().await;
        let (one, other) = Device::pair(&server).await;
        one.write(NOTE, "# Title\n\none\n\nsecond\n");
        let line = Line::new(&one, Fault::LoseAnswer);
        assert_eq!(sync_over(&line, &one).await.unwrap_err().kind, "network");

        one.write(NOTE, "# Title\n\none, continued\n\nsecond\n");
        let result = one.sync().await;
        other.sync().await;

        assert_eq!((result.uploaded, result.conflicts), (2, 0));
        assert_eq!(one.conflict_copies(), Vec::<String>::new());
        assert_eq!(
            other.read(NOTE).as_deref(),
            Some("# Title\n\none, continued\n\nsecond\n")
        );
    }

    /// The write that got no answer never landed, and another device has the number now.
    #[tokio::test]
    async fn a_lost_write_goes_out_again_under_the_next_free_number() {
        let server = TestBucket::start().await;
        let (one, other) = Device::pair(&server).await;
        one.write(NOTE, "# Title\n\nFIRST\n\nsecond\n");
        let line = Line::new(&one, Fault::LoseWrite);
        sync_over(&line, &one).await.unwrap_err();
        other.write(NOTE, "# Title\n\nfirst\n\nSECOND\n");
        other.sync().await;

        line.requests();
        sync_over(&line, &one).await.unwrap();
        other.sync().await;

        // Told that the number is taken, it reads on before it sends anything again
        assert_eq!(
            line.requests(),
            [
                "create log/0000000002",
                "get log/0000000002",
                "get log/0000000002",
                "list log/ after log/0000000002",
                "create log/0000000003",
            ]
        );
        for device in [&one, &other] {
            assert_eq!(
                device.read(NOTE).as_deref(),
                Some("# Title\n\nFIRST\n\nSECOND\n")
            );
        }
    }

    #[tokio::test]
    async fn devices_that_sync_at_the_same_moment_all_get_through() {
        let server = TestBucket::start().await;
        let (one, other) = Device::pair(&server).await;
        let third = Device::new(&server);
        let key = |n: usize| format!("notes/20261226_12000{n}.md");
        for (n, device) in [&one, &other, &third].into_iter().enumerate() {
            device.write(&key(n), "new\n");
        }

        tokio::join!(one.sync(), other.sync(), third.sync());
        tokio::join!(one.sync(), other.sync(), third.sync());

        assert_eq!(one.files("data").len(), 4);
        assert_eq!(other.files("data"), one.files("data"));
        assert_eq!(third.files("data"), one.files("data"));
    }

    #[tokio::test]
    async fn a_sync_that_never_gets_a_number_gives_up() {
        let server = TestBucket::start().await;
        let (one, _) = Device::pair(&server).await;
        one.write(NOTE, "# Title\n\nedited\n");

        let line = Line::new(&one, Fault::Refuse);

        assert_eq!(sync_over(&line, &one).await.unwrap_err().kind, "stalled");
    }

    /// Stopped halfway through what came in, the next sync ends up where an undisturbed
    /// one would have.
    #[tokio::test]
    async fn a_sync_that_stopped_halfway_is_finished_by_the_next() {
        let server = TestBucket::start().await;
        let (one, other) = Device::pair(&server).await;
        one.write(NOTE, "# Title\n\nFIRST\n\nsecond\n");
        one.write("notes/20261226_120000.md", "blocked\n");
        one.write("notes/20261226_130000.md", "last\n");
        one.sync().await;
        other.write(NOTE, "# Title\n\nfirst\n\nSECOND\n");
        // A directory where the file should go cannot be written over
        let blocked = other.path("notes/20261226_120000.md");
        fs::create_dir_all(blocked.join("in the way")).unwrap();

        let stopped = sync_over(&other.bucket, &other).await.unwrap_err();
        assert!(stopped.message.contains("20261226_120000"), "{stopped}");
        fs::remove_dir_all(&blocked).unwrap();
        other.sync().await;
        one.sync().await;

        assert_eq!(
            other.read(NOTE).as_deref(),
            Some("# Title\n\nFIRST\n\nSECOND\n")
        );
        assert_eq!(other.files("data").len(), 3);
        assert_eq!(one.files("data"), other.files("data"));
        assert_eq!(other.conflict_copies(), Vec::<String>::new());
    }

    /// Stopped after the copy was made, the next sync comes to the same conflict again.
    #[tokio::test]
    async fn a_conflict_met_twice_leaves_one_copy() {
        let server = TestBucket::start().await;
        let (one, other) = Device::pair(&server).await;
        one.write(NOTE, "# Title\n\none\n\nsecond\n");
        one.write("notes/20261226_120000.md", "blocked\n");
        one.sync().await;
        let fresh = Device::new(&server);
        let blocked = |device: &Device| device.path("notes/20261226_120000.md").join("in the way");
        for device in [&other, &fresh] {
            device.write(NOTE, "# Title\n\nother\n\nsecond\n");
            fs::create_dir_all(blocked(device)).unwrap();

            sync_over(&device.bucket, device).await.unwrap_err();
            // The copy of what was agreed on did not get written either
            fs::remove_dir_all(device.dir.path().join(BASE_DIR).join("files")).unwrap();
            sync_over(&device.bucket, device).await.unwrap_err();

            assert_eq!(device.conflict_copies(), ["# Title\n\none\n\nsecond\n"]);
        }
    }

    /// A note that became a Codex arrives as a new file and a deleted one.
    #[tokio::test]
    async fn a_moved_file_is_not_deleted_before_it_has_arrived() {
        let server = TestBucket::start().await;
        let (one, other) = Device::pair(&server).await;
        let codex = NOTE.replace(NOTES_DIR, CODEX_DIR);
        one.delete(NOTE);
        one.write(&codex, BODY);
        one.sync().await;
        fs::create_dir_all(other.path(&codex).join("in the way")).unwrap();

        sync_over(&other.bucket, &other).await.unwrap_err();

        assert_eq!(other.read(NOTE).as_deref(), Some(BODY));
    }

    /// Nothing of what follows can be trusted to mean what it seems to, and nothing this
    /// build would write belongs after it.
    #[tokio::test]
    async fn an_entry_of_a_newer_app_stops_the_sync_before_anything_changes() {
        let server = TestBucket::start().await;
        let (one, other) = Device::pair(&server).await;
        one.write(NOTE, "# Title\n\nedited\n");
        one.sync().await;
        let newer = br#"{"format":2,"changes":[]}"#.to_vec();
        assert!(one.bucket.create("log/0000000003", newer).await.unwrap());
        other.write("notes/20261226_120000.md", "mine\n");
        let before = other.files("data");

        for _ in 0..2 {
            let refused = sync_over(&other.bucket, &other).await.unwrap_err();
            assert_eq!(refused.kind, "tooOld");
        }

        assert_eq!(other.files("data"), before);
        assert_eq!(other.bucket.get("log/0000000004").await.unwrap(), None);
    }

    /// Everything here is still here, and none of it was deleted there.
    #[tokio::test]
    async fn a_move_to_an_empty_bucket_takes_every_file_along() {
        let (old, new) = (TestBucket::start().await, TestBucket::start().await);
        let (one, _) = Device::pair(&old).await;
        let moved = Device {
            dir: one.dir,
            ..Device::new(&new)
        };
        let fresh = Device::new(&new);

        moved.sync().await;
        fresh.sync().await;

        assert_eq!(moved.read(NOTE).as_deref(), Some(BODY));
        assert_eq!(fresh.read(NOTE).as_deref(), Some(BODY));
    }

    /// Two devices that already hold the same notes, joined for the first time.
    #[tokio::test]
    async fn files_that_are_already_the_same_are_not_touched() {
        let server = TestBucket::start().await;
        let (one, other) = (Device::new(&server), Device::new(&server));
        for device in [&one, &other] {
            device.write(NOTE, BODY);
        }
        one.write("scrawl/2026-12-26.md", "- [09:00:00] one\n");
        other.write("scrawl/2026-12-26.md", "- [10:00:00] other\n");

        one.sync().await;
        let result = other.sync().await;
        one.sync().await;

        assert_eq!((result.downloaded, result.conflicts), (1, 0));
        assert_eq!(
            other.read("scrawl/2026-12-26.md").as_deref(),
            Some("- [09:00:00] one\n- [10:00:00] other\n")
        );
        assert_eq!(one.files("data"), other.files("data"));
    }

    #[tokio::test]
    async fn an_emptied_data_directory_does_not_empty_the_other_devices() {
        let server = TestBucket::start().await;
        let (one, _) = Device::pair(&server).await;
        one.write("notes/20261226_120000.md", "a\n");
        one.write("notes/20261226_130000.md", "b\n");
        one.sync().await;
        let whole = one.files("data");
        fs::remove_dir_all(data::data_dir(one.dir.path())).unwrap();

        let refused = sync_over(&one.bucket, &one).await.unwrap_err();
        assert_eq!(refused.kind, "unsafeDeletion");

        // What the message tells the reader to do
        fs::remove_dir_all(one.dir.path().join(BASE_DIR)).unwrap();
        one.sync().await;
        assert_eq!(one.files("data"), whole);
    }

    #[tokio::test]
    async fn a_key_that_points_outside_is_passed_over() {
        let server = TestBucket::start().await;
        let one = Device::new(&server);
        let entry = Entry {
            changes: vec![
                Change {
                    key: "../outside.md".to_string(),
                    content: Some(b"no".to_vec()),
                },
                Change {
                    key: NOTE.to_string(),
                    content: Some(b"yes".to_vec()),
                },
            ],
        };
        let written = entry.render().unwrap();
        assert!(one.bucket.create("log/0000000001", written).await.unwrap());

        let result = sync_over(&one.bucket, &one).await.unwrap();

        assert!(
            matches!(&result.errors[..], [SyncIssue::UnsafeKey { key }] if key == "../outside.md")
        );
        assert_eq!(one.read(NOTE).as_deref(), Some("yes"));
        assert!(!one.dir.path().join("outside.md").exists());
    }

    /// The edit made here while the note became a Codex there has no place of its own any
    /// more. It is set aside at once, not first handed to every device as a note.
    #[tokio::test]
    async fn a_note_promoted_elsewhere_is_not_brought_back_by_an_edit_here() {
        let server = TestBucket::start().await;
        let (one, other) = Device::pair(&server).await;
        let codex = NOTE.replace(NOTES_DIR, CODEX_DIR);
        one.delete(NOTE);
        one.write(&codex, BODY);
        other.write(NOTE, "# Title\n\nedited here\n");

        one.sync().await;
        other.sync().await;
        one.sync().await;

        for device in [&one, &other] {
            let keys: Vec<String> = device.files("data").into_keys().collect();
            assert_eq!(keys, [codex.as_str()]);
        }
        assert_eq!(other.conflict_copies(), ["# Title\n\nedited here\n"]);
        assert_eq!(one.conflict_copies(), Vec::<String>::new());
    }

    /// Away for longer than from one snapshot to the next. A file deleted meanwhile is not
    /// named in anything this device reads.
    #[tokio::test]
    async fn a_device_far_behind_starts_from_the_newest_snapshot() {
        let server = TestBucket::start().await;
        let (one, other) = Device::pair(&server).await;
        let step = |n: usize| format!("notes/20261226_1200{n:02}.md");
        one.write(&step(0), "soon deleted\n");
        one.sync().await;
        other.sync().await;
        one.delete(&step(0));
        for n in 1..=10 {
            one.write(&step(n), "new\n");
            run_over(&one.bucket, one.dir.path(), 5, |_| {})
                .await
                .unwrap();
        }
        one.write(NOTE, "# Title\n\nFIRST\n\nsecond\n");
        one.sync().await;
        other.write(NOTE, "# Title\n\nfirst\n\nSECOND\n");
        other.write(&step(99), "never sent\n");

        let line = Line::new(&other, Fault::None);
        run_over(&line, other.dir.path(), 5, |_| {}).await.unwrap();
        one.sync().await;

        let mut requests = line.requests();
        // Read at once, so in no fixed order
        requests[5..9].sort();
        assert_eq!(
            requests,
            [
                "create log/0000000003",
                "get log/0000000003",
                "get log/0000000003",
                "list log/ after log/0000000003",
                "list snapshot/ after snapshot/0000000002",
                "get log/0000000011",
                "get log/0000000012",
                "get log/0000000013",
                "get snapshot/0000000010",
                "create log/0000000014",
            ]
        );
        assert_eq!(other.read(&step(0)), None);
        assert_eq!(other.read(&step(99)).as_deref(), Some("never sent\n"));
        assert_eq!(
            other.read(NOTE).as_deref(),
            Some("# Title\n\nFIRST\n\nSECOND\n")
        );
        assert_eq!(one.files("data"), other.files("data"));
    }

    /// One new note per entry, from devices that are not there to run.
    fn others_write(server: &TestBucket, numbers: RangeInclusive<u64>) {
        for number in numbers {
            let change = Change {
                key: format!("notes/20261226_{number:06}.md"),
                content: Some(b"new\n".to_vec()),
            };
            let entry = Entry {
                changes: vec![change],
            };
            let path = server.objects().as_ref().join(name_of(LOG, number));
            fs::write(path, entry.render().unwrap()).unwrap();
        }
    }

    /// A device in daily use is never that far behind, and asking costs it a request.
    #[tokio::test]
    async fn a_snapshot_is_asked_for_only_when_it_spares_reading() {
        for (last, asked) in [(6, false), (7, true)] {
            let server = TestBucket::start().await;
            let (_, other) = Device::pair(&server).await;
            others_write(&server, 2..=last);
            let line = Line::new(&other, Fault::None);

            run_over(&line, other.dir.path(), 5, |_| {}).await.unwrap();

            let requests = line.requests();
            let asks = |request: &String| request.starts_with("list snapshot/");
            assert_eq!(requests.iter().any(asks), asked, "{requests:?}");
        }
    }

    /// Nothing the device does itself: the log is all there is, and it is enough.
    #[tokio::test]
    async fn a_long_absence_reports_how_far_it_has_come() {
        let server = TestBucket::start().await;
        let (_, other) = Device::pair(&server).await;
        others_write(&server, 2..=301);

        let mut heard = Vec::new();
        run(&other.bucket, other.dir.path(), |progress| {
            heard.push(progress);
        })
        .await
        .unwrap();

        let expected: Vec<SyncProgress> = (0..=299)
            .map(|done| SyncProgress { done, total: 299 })
            .collect();
        assert_eq!(heard, expected);
        assert_eq!(other.files("data").len(), 301);
    }

    /// The others do not wait: what they write in the meantime is more to read, and not a
    /// reason to start counting again.
    #[tokio::test]
    async fn a_report_never_goes_back_when_more_arrives_in_the_meantime() {
        let server = TestBucket::start().await;
        let (_, other) = Device::pair(&server).await;
        others_write(&server, 2..=4);

        let mut heard = Vec::new();
        run(
            &other.bucket,
            other.dir.path(),
            |SyncProgress { done, total }| {
                if heard.len() == 2 {
                    others_write(&server, 5..=7);
                }
                heard.push((done, total));
            },
        )
        .await
        .unwrap();

        assert_eq!(heard, [(0, 2), (1, 2), (2, 2), (2, 4), (3, 4), (4, 4)]);
        assert_eq!(other.files("data").len(), 7);
    }

    #[tokio::test]
    async fn one_new_entry_is_not_worth_a_report() {
        let server = TestBucket::start().await;
        let (one, other) = Device::pair(&server).await;
        one.write(NOTE, "# Title\n\nedited\n");
        one.sync().await;

        let mut heard = Vec::new();
        let result = run(&other.bucket, other.dir.path(), |p| heard.push(p)).await;

        assert_eq!(result.unwrap().downloaded, 1);
        assert_eq!(heard, []);
    }

    /// It is made for others, after this device's own change is safe.
    #[tokio::test]
    async fn a_snapshot_that_does_not_get_through_is_no_failure() {
        let server = TestBucket::start().await;
        let (one, other) = Device::pair(&server).await;
        one.write(NOTE, "# Title\n\nedited\n");
        let line = Line::new(&one, Fault::LoseSnapshots);

        run_over(&line, one.dir.path(), 2, |_| {}).await.unwrap();
        run_over(&other.bucket, other.dir.path(), 2, |_| {})
            .await
            .unwrap();

        assert_eq!(
            line.requests(),
            ["create log/0000000002", "create snapshot/0000000002"]
        );
        assert_eq!(other.read(NOTE).as_deref(), Some("# Title\n\nedited\n"));
    }

    /// Numbers that come out the same on every run of one seed (xorshift).
    struct Dice(u64);

    impl Dice {
        fn roll(&mut self, sides: usize) -> usize {
            self.0 ^= self.0 << 13;
            self.0 ^= self.0 >> 7;
            self.0 ^= self.0 << 17;
            usize::try_from(self.0 % sides as u64).unwrap()
        }
    }

    /// Three devices write, delete and sync in any order over a line that drops requests,
    /// with a snapshot every few entries.
    /// Once the line is good again they all hold the same files, and every Scrawl record
    /// is there exactly once.
    #[tokio::test]
    async fn devices_agree_in_the_end_whatever_happened_on_the_way() {
        const DAY: &str = "scrawl/2026-12-26.md";
        for seed in 1..=12_u64 {
            let server = TestBucket::start().await;
            let devices = [(); 3].map(|()| Device::new(&server));
            let mut dice = Dice(seed.wrapping_mul(0x9e37_79b9_7f4a_7c15));
            let mut records = Vec::new();

            for step in 0..80 {
                let device = &devices[dice.roll(3)];
                let note = format!("notes/20261226_12000{}.md", dice.roll(3));
                match dice.roll(10) {
                    0..=2 => {
                        let record =
                            format!("- [{:02}:00:{:02}] n{step}", dice.roll(24), step % 60);
                        let day = device.read(DAY).unwrap_or_default();
                        device.write(DAY, &format!("{day}{record}\n"));
                        records.push(record);
                    }
                    3..=5 => {
                        let text = device
                            .read(&note)
                            .unwrap_or_else(|| "# T\n\na\n\nb\n\nc\n\nd\n".to_string());
                        let mut lines: Vec<String> = text.lines().map(str::to_string).collect();
                        let at = dice.roll(lines.len());
                        lines[at] = format!("edit {step}");
                        device.write(&note, &(lines.join("\n") + "\n"));
                    }
                    6 if device.path(&note).exists() => device.delete(&note),
                    _ => {
                        let faults = [Fault::None, Fault::LoseAnswer, Fault::LoseWrite];
                        let line = Line::new(device, faults[dice.roll(3)]);
                        if let Err(e) = run_over(&line, device.dir.path(), 4, |_| {}).await {
                            assert_eq!(e.kind, "network", "seed {seed}, step {step}: {e}");
                        }
                    }
                }
            }
            for device in devices.iter().chain(&devices) {
                device.sync().await;
            }

            let agreed = devices[0].files("data");
            for device in &devices {
                assert_eq!(device.files("data"), agreed, "seed {seed}");
            }
            let mut kept: Vec<&str> = agreed.get(DAY).map_or("", String::as_str).lines().collect();
            kept.sort_unstable();
            records.sort_unstable();
            assert_eq!(kept, records, "seed {seed}");
        }
    }
}
