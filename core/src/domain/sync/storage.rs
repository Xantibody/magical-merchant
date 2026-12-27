//! What the sync asks of the bucket, and the names it uses there.

use std::future::Future;

use super::entry::{Entry, EntryError};
use crate::services::s3::Bucket;
use crate::utils::error::SyncError;

/// Spelled as `impl Future + Send` rather than `async fn`: the sync is spawned on Tauri's
/// multi-threaded runtime, and the return of an `async fn` is not `Send` by default.
pub trait Storage {
    /// Tells this bucket from another one.
    fn url(&self) -> &str;
    fn get(&self, name: &str) -> impl Future<Output = Result<Option<Vec<u8>>, SyncError>> + Send;
    /// Every name under `prefix` that sorts after `after`, in order.
    fn list(
        &self,
        prefix: &str,
        after: &str,
    ) -> impl Future<Output = Result<Vec<String>, SyncError>> + Send;
    /// `false` when the name is taken; what is there is then untouched.
    fn create(
        &self,
        name: &str,
        content: Vec<u8>,
    ) -> impl Future<Output = Result<bool, SyncError>> + Send;
}

impl Storage for Bucket {
    fn url(&self) -> &str {
        self.url()
    }

    async fn get(&self, name: &str) -> Result<Option<Vec<u8>>, SyncError> {
        self.get(name).await
    }

    async fn list(&self, prefix: &str, after: &str) -> Result<Vec<String>, SyncError> {
        self.list(prefix, after).await
    }

    async fn create(&self, name: &str, content: Vec<u8>) -> Result<bool, SyncError> {
        self.create(name, content).await
    }
}

pub(crate) const LOG: &str = "log/";
pub(crate) const SNAPSHOTS: &str = "snapshot/";
/// Written to find out what the storage does with a name that is taken. It is empty, and it
/// stays: the next device that asks gets its answer from it.
pub(crate) const PROBE: &str = "probe";

/// Padded, so that the order of the names is the order of the numbers.
pub(crate) fn name_of(place: &str, number: u64) -> String {
    format!("{place}{number:010}")
}

pub(crate) async fn read_entry<S: Storage + Sync>(
    storage: &S,
    name: &str,
) -> Result<Option<Entry>, SyncError> {
    let content = storage.get(name).await?;
    content
        .map(|content| Entry::parse(&content).map_err(|e| unreadable(name, &e)))
        .transpose()
}

pub(crate) fn unreadable(name: &str, e: &EntryError) -> SyncError {
    match e {
        EntryError::TooNew(_) => SyncError::new(
            "tooOld",
            "A newer version of the app wrote to this bucket. Update the app on this device.",
        ),
        EntryError::Malformed(_) => SyncError::other(format!("{name} in the bucket: {e}")),
    }
}
