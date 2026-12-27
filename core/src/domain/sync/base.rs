//! What this device and the bucket last agreed on: a copy of every file, how far the log
//! has been read, and the entry on its way out.
//!
//! The copy is what a merge starts from. It lies outside `data/` and is never synced; a
//! device that loses it reads the log again from the start.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use super::diff::LocalFile;
use super::entry::Entry;
use super::scan;
use crate::services::files;
use crate::utils::error::CoreError;

/// Directly under the app's data directory, beside `data/`.
pub(crate) const BASE_DIR: &str = ".sync-base";

#[derive(Debug)]
pub struct Base {
    dir: PathBuf,
    mark: Mark,
}

/// One file, written in one piece: that an entry is agreed on and that it is no longer to
/// be sent become true at the same moment.
#[derive(Debug, Default, Serialize, Deserialize)]
struct Mark {
    /// The bucket all of this was agreed with. Another one has a log of its own.
    bucket: String,
    /// The last entry of the log that the copies hold. 0 before the first one.
    applied: u64,
    /// The entry being sent as number `applied + 1`, as it goes out.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    sending: Option<String>,
}

impl Base {
    /// What was agreed with `bucket`. Starts over, with nothing agreed, when it was agreed
    /// with another one or cannot be read: every file is then compared with the log anew,
    /// and none is deleted for want of a copy.
    pub fn open(base_dir: &Path, bucket: &str) -> Result<Self, CoreError> {
        let dir = base_dir.join(BASE_DIR);
        let mark = files::read_bytes_if_present(&dir.join("mark.json"))?
            .and_then(|mark| serde_json::from_slice::<Mark>(&mark).ok())
            .filter(|mark| mark.bucket == bucket);
        if let Some(mark) = mark {
            return Ok(Self { dir, mark });
        }
        files::remove_dir_all_if_dir(&dir)?;
        let mark = Mark {
            bucket: bucket.to_string(),
            ..Mark::default()
        };
        let base = Self { dir, mark };
        // At once, so that the copies of a first sync that stops halfway still count
        base.save()?;
        Ok(base)
    }

    #[must_use]
    pub const fn applied(&self) -> u64 {
        self.mark.applied
    }

    /// The entry whose write was begun and never heard to have failed or landed.
    pub fn sending(&self) -> Result<Option<Entry>, CoreError> {
        let parsed = self
            .mark
            .sending
            .as_ref()
            .map(|e| Entry::parse(e.as_bytes()));
        parsed
            .transpose()
            .map_err(|e| CoreError::Parse(e.to_string()))
    }

    /// Notes down the entry before it goes out.
    pub fn hold(&mut self, entry: &Entry) -> Result<(), CoreError> {
        let written = entry
            .render()
            .map_err(|e| CoreError::Parse(e.to_string()))?;
        self.mark.sending = Some(String::from_utf8_lossy(&written).into_owned());
        self.save()
    }

    /// For an entry that is known never to have landed.
    pub fn let_go(&mut self) -> Result<(), CoreError> {
        self.mark.sending = None;
        self.save()
    }

    /// The copies now hold the log up to `number`, the entry being sent included.
    pub fn advance(&mut self, number: u64) -> Result<(), CoreError> {
        self.mark.applied = number;
        self.mark.sending = None;
        self.save()
    }

    fn save(&self) -> Result<(), CoreError> {
        let path = self.dir.join("mark.json");
        files::ensure_dir(&path)?;
        let mark = serde_json::to_vec(&self.mark).map_err(|e| CoreError::Parse(e.to_string()))?;
        files::write_atomic(&path, mark)
    }

    /// The agreed content of one file, `None` when it does not exist.
    pub fn read(&self, key: &str) -> Result<Option<Vec<u8>>, CoreError> {
        files::read_bytes_if_present(&self.copy_of(key))
    }

    pub fn agree(&self, key: &str, content: Option<&[u8]>) -> Result<(), CoreError> {
        let path = self.copy_of(key);
        let Some(content) = content else {
            return files::remove_if_present(&path);
        };
        files::ensure_dir(&path)?;
        files::write_atomic(&path, content)
    }

    pub fn files(&self) -> Result<Vec<LocalFile>, CoreError> {
        scan::scan_tree(&self.dir.join("files"), &self.dir.join("scan-cache.json"))
    }

    fn copy_of(&self, key: &str) -> PathBuf {
        self.dir.join("files").join(key)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::sync::entry::Change;
    use std::fs;

    const BUCKET: &str = "https://r2.example.com/notes";

    fn entry(text: &str) -> Entry {
        Entry {
            changes: vec![Change {
                key: "notes/a.md".to_string(),
                content: Some(format!("\"{text}\"\n").into_bytes()),
            }],
        }
    }

    fn keys(base: &Base) -> Vec<String> {
        base.files().unwrap().into_iter().map(|f| f.key).collect()
    }

    #[test]
    fn a_device_that_never_synced_has_agreed_on_nothing() {
        let dir = tempfile::tempdir().unwrap();

        let base = Base::open(dir.path(), BUCKET).unwrap();

        assert_eq!(base.applied(), 0);
        assert_eq!(base.sending().unwrap(), None);
        assert_eq!(keys(&base), Vec::<String>::new());
        assert_eq!(base.read("notes/a.md").unwrap(), None);
    }

    /// The first sync may stop halfway. What it got done is not to be done again.
    #[test]
    fn what_the_first_sync_agreed_on_counts_before_it_is_finished() {
        let dir = tempfile::tempdir().unwrap();
        let base = Base::open(dir.path(), BUCKET).unwrap();
        base.agree("notes/a.md", Some(b"one")).unwrap();

        let base = Base::open(dir.path(), BUCKET).unwrap();

        assert_eq!(base.applied(), 0);
        assert_eq!(keys(&base), ["notes/a.md"]);
    }

    #[test]
    fn what_was_agreed_on_is_there_the_next_time() {
        let dir = tempfile::tempdir().unwrap();
        let mut base = Base::open(dir.path(), BUCKET).unwrap();
        base.agree("notes/a.md", Some(b"one")).unwrap();
        base.agree("notes/gone.md", Some(b"two")).unwrap();
        base.agree("notes/gone.md", None).unwrap();
        base.advance(7).unwrap();

        let base = Base::open(dir.path(), BUCKET).unwrap();

        assert_eq!(base.applied(), 7);
        assert_eq!(keys(&base), ["notes/a.md"]);
        assert_eq!(base.read("notes/a.md").unwrap(), Some(b"one".to_vec()));
    }

    /// The write may have landed although no answer came back. The next sync has to know
    /// the entry it is looking at for its own.
    #[test]
    fn an_entry_on_its_way_out_is_remembered_until_it_is_settled() {
        let dir = tempfile::tempdir().unwrap();
        let reopen = || Base::open(dir.path(), BUCKET).unwrap();
        let mut base = reopen();

        base.hold(&entry("one")).unwrap();
        assert_eq!(reopen().sending().unwrap(), Some(entry("one")));
        assert_eq!(reopen().applied(), 0);

        base.advance(1).unwrap();
        assert_eq!(reopen().sending().unwrap(), None);
        assert_eq!(reopen().applied(), 1);

        base.hold(&entry("two")).unwrap();
        base.let_go().unwrap();
        assert_eq!(reopen().sending().unwrap(), None);
        assert_eq!(reopen().applied(), 1);
    }

    /// Kept, the copies would make every file missing from the other bucket look deleted.
    #[test]
    fn what_was_agreed_with_another_bucket_does_not_count() {
        let dir = tempfile::tempdir().unwrap();
        let mut base = Base::open(dir.path(), BUCKET).unwrap();
        base.agree("notes/a.md", Some(b"one")).unwrap();
        base.advance(7).unwrap();

        let base = Base::open(dir.path(), "https://r2.example.com/other").unwrap();

        assert_eq!(base.applied(), 0);
        assert_eq!(keys(&base), Vec::<String>::new());
    }

    #[test]
    fn copies_without_a_readable_mark_do_not_count() {
        for damage in [None, Some("{\"bucket\":"), Some("")] {
            let dir = tempfile::tempdir().unwrap();
            let mut base = Base::open(dir.path(), BUCKET).unwrap();
            base.agree("notes/a.md", Some(b"one")).unwrap();
            base.advance(7).unwrap();
            let mark = dir.path().join(BASE_DIR).join("mark.json");
            match damage {
                None => fs::remove_file(&mark).unwrap(),
                Some(text) => fs::write(&mark, text).unwrap(),
            }

            let base = Base::open(dir.path(), BUCKET).unwrap();

            assert_eq!(base.applied(), 0, "mark: {damage:?}");
            assert_eq!(keys(&base), Vec::<String>::new(), "mark: {damage:?}");
        }
    }
}
