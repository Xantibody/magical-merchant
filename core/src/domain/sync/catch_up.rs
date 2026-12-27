//! Reading what this device has missed, whether that is one entry or a year of them.
//!
//! Every so many entries the device that wrote the last one also leaves a snapshot: an
//! entry like any other, which puts every file there is. A device far behind starts from
//! the newest one and reads only what was written after it. The log itself is never cut:
//! a device coming back would find its next number free and write there, long after
//! everyone else has moved past it.

use std::collections::BTreeMap;

use futures_util::stream::{self, StreamExt};

use super::SyncProgress;
use super::base::Base;
use super::entry::{Change, Entry};
use super::storage::{LOG, SNAPSHOTS, Storage, name_of, read_entry, unreadable};
use crate::utils::error::SyncError;

/// How many entries lie between two snapshots. A device further behind than this has one
/// to start from, so nobody ever reads many more entries than that.
pub(crate) const SNAPSHOT_EVERY: u64 = 200;

/// A phone's line spends its time waiting for answers, not receiving them.
const READS_AT_ONCE: usize = 8;

/// What the log says since the last agreement.
#[derive(Debug)]
pub(crate) struct Missed {
    /// The last entry it takes in.
    pub(crate) number: u64,
    /// Every file that changed, as the last entry about it left it; `None` when deleted.
    pub(crate) files: BTreeMap<String, Option<Vec<u8>>>,
}

/// `None` when there is nothing new. Being told so takes one request, and so does finding
/// out how much there is.
pub(crate) async fn missed<S: Storage + Sync, P: FnMut(SyncProgress) + Send>(
    storage: &S,
    base: &Base,
    snapshot_every: u64,
    on_progress: &mut P,
) -> Result<Option<Missed>, SyncError> {
    let next = base.applied() + 1;
    let Some(entry) = read_entry(storage, &name_of(LOG, next)).await? else {
        return Ok(None);
    };
    let last = newest(storage, LOG, next).await?.unwrap_or(next);
    let snapshot = if last - base.applied() > snapshot_every {
        newest(storage, SNAPSHOTS, base.applied()).await?
    } else {
        None
    };

    // What a snapshot does not hold is gone, though the entry that said so is not read
    let (mut files, from): (BTreeMap<_, _>, _) = if let Some(number) = snapshot {
        let agreed = base.files()?.into_iter();
        (agreed.map(|file| (file.key, None)).collect(), number + 1)
    } else {
        (by_key(entry).collect(), next + 1)
    };
    let names: Vec<String> = snapshot
        .map(|number| name_of(SNAPSHOTS, number))
        .into_iter()
        .chain((from..=last).map(|number| name_of(LOG, number)))
        .collect();

    let total = names.len();
    let mut entries = stream::iter(names)
        .map(|name| async move {
            let entry = read_entry(storage, &name).await?;
            entry.ok_or_else(|| SyncError::other(format!("{name} is missing from the bucket")))
        })
        .buffered(READS_AT_ONCE);
    for done in 0..total {
        on_progress(SyncProgress { done, total });
        if let Some(entry) = entries.next().await {
            files.extend(by_key(entry?));
        }
    }
    if total > 0 {
        on_progress(SyncProgress { done: total, total });
    }

    Ok(Some(Missed {
        // The snapshot may have been made after the log was listed
        number: snapshot.map_or(last, |number| number.max(last)),
        files,
    }))
}

/// Puts every file down under the number just written.
pub(crate) async fn leave_snapshot<S: Storage + Sync>(
    storage: &S,
    base: &Base,
) -> Result<(), SyncError> {
    let mut changes = Vec::new();
    for file in base.files()? {
        if let Some(content) = base.read(&file.key)? {
            changes.push(Change {
                key: file.key,
                content: Some(content),
            });
        }
    }
    let name = name_of(SNAPSHOTS, base.applied());
    let written = Entry { changes }
        .render()
        .map_err(|e| unreadable(&name, &e))?;
    storage.create(&name, written).await.map(|_| ())
}

fn by_key(entry: Entry) -> impl Iterator<Item = (String, Option<Vec<u8>>)> {
    entry.changes.into_iter().map(|c| (c.key, c.content))
}

/// The highest number in `place` above `after`.
async fn newest<S: Storage + Sync>(
    storage: &S,
    place: &str,
    after: u64,
) -> Result<Option<u64>, SyncError> {
    let names = storage.list(place, &name_of(place, after)).await?;
    let number = |name: &String| name.strip_prefix(place)?.parse().ok();
    Ok(names.iter().rev().find_map(number))
}
