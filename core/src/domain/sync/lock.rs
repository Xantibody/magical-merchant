//! One sync at a time over one data directory, whichever process asks.

use std::path::Path;

use crate::services::files::{self, LockFile};
use crate::utils::error::SyncError;

/// Kept outside `data/`. Inside, the lock file itself would become a sync target.
const LOCK_FILENAME: &str = ".sync.lock";

/// Cross-process mutual exclusion for sync. Syncing is allowed only while this is alive;
/// dropping it releases the lock.
///
/// The app's "syncing" flag (`AtomicBool`) only works inside one process.
/// When two syncs run at once, they overwrite `.sync-state.json` last-writer-wins, and a
/// key that `to_local_state` dropped as "not on disk" vanishes from the other's state.
/// On the next sync it comes back as a difference and becomes a false conflict copy
/// (`diff.rs`). The exclusion has to span processes, so it lives on the filesystem.
///
/// Two things start a sync, the app and the CLI's `sync`, and they can run at the same
/// time from separate processes. The one that comes second is refused with `kind: "busy"`.
///
/// The lock itself is an advisory lock on the open file descriptor, so the OS reliably
/// removes it whether the process dies from a panic or gets killed.
/// Nobody has to delete "a lock file left over from the last crash" by hand.
#[derive(Debug)]
pub(super) struct SyncLock {
    // Held for its drop, which releases the lock
    _file: LockFile,
}

impl SyncLock {
    /// Returns `busy` without waiting when the lock cannot be taken.
    /// The next write runs a sync again anyway, so skipping is cheaper than freezing in a queue.
    pub(super) fn acquire(base_dir: &Path) -> Result<Self, SyncError> {
        let path = base_dir.join(LOCK_FILENAME);
        // Right after the first launch the app data directory itself may not exist yet
        files::ensure_dir(&path).map_err(|e| {
            SyncError::other(format!(
                "Failed to prepare the sync lock directory ({}): {}",
                base_dir.display(),
                e.plain_message()
            ))
        })?;

        let file = LockFile::open(&path).map_err(|e| {
            SyncError::other(format!(
                "Failed to open the sync lock ({}): {}",
                path.display(),
                e.plain_message()
            ))
        })?;

        match file.try_lock() {
            Ok(true) => Ok(Self { _file: file }),
            Ok(false) => Err(SyncError::new(
                "busy",
                "Another sync is already running. Try again in a moment.",
            )),
            // No sync when it is unclear whether the lock was taken.
            // Going ahead without exclusion costs more
            Err(e) => Err(SyncError::other(format!(
                "Failed to lock {}: {}",
                path.display(),
                e.plain_message()
            ))),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    /// Tells the child process which directory to try to lock.
    const CHILD_DIR_ENV: &str = "MM_SYNC_LOCK_TEST_DIR";

    /// The binary relaunches itself, so the test name is the child process's entry point.
    /// Built from where this module sits, minus the crate name the harness leaves out, so
    /// moving the module does not leave the child running nothing.
    fn child_test() -> String {
        let module = module_path!();
        let module = module.split_once("::").map_or(module, |(_, rest)| rest);
        format!("{module}::a_second_process_cannot_take_a_held_lock")
    }

    #[test]
    fn the_lock_file_lives_outside_the_synced_tree() {
        let dir = tempfile::tempdir().unwrap();
        let _lock = SyncLock::acquire(dir.path()).unwrap();

        assert!(dir.path().join(LOCK_FILENAME).exists());
        assert!(!dir.path().join("data").exists());
    }

    #[test]
    fn the_lock_is_released_on_drop() {
        let dir = tempfile::tempdir().unwrap();
        {
            let _lock = SyncLock::acquire(dir.path()).unwrap();
        }

        assert!(SyncLock::acquire(dir.path()).is_ok());
    }

    /// Running two threads would not prove "across processes", so this launches one more
    /// copy of the test binary and runs this same test as the child.
    #[test]
    fn a_second_process_cannot_take_a_held_lock() {
        // The side launched as the child. It tries the lock and reports the result to the parent
        if let Ok(dir) = std::env::var(CHILD_DIR_ENV) {
            match SyncLock::acquire(Path::new(&dir)) {
                Ok(_) => println!("child: acquired"),
                Err(e) => println!("child: {}", e.kind),
            }
            return;
        }

        let dir = tempfile::tempdir().unwrap();
        let _held = SyncLock::acquire(dir.path()).unwrap();

        let out = Command::new(std::env::current_exe().unwrap())
            .args([child_test().as_str(), "--exact", "--nocapture"])
            .env(CHILD_DIR_ENV, dir.path())
            .output()
            .unwrap();

        let stdout = String::from_utf8_lossy(&out.stdout);
        assert!(
            stdout.contains("child: busy"),
            "the child process should have been refused; it said:\n{stdout}{}",
            String::from_utf8_lossy(&out.stderr)
        );
    }

    /// So the test above cannot degrade into "meant to launch a child but ran nothing",
    /// this also checks that the child can take the lock when it is free.
    #[test]
    fn a_second_process_takes_a_free_lock() {
        let dir = tempfile::tempdir().unwrap();

        let out = Command::new(std::env::current_exe().unwrap())
            .args([child_test().as_str(), "--exact", "--nocapture"])
            .env(CHILD_DIR_ENV, dir.path())
            .output()
            .unwrap();

        let stdout = String::from_utf8_lossy(&out.stdout);
        assert!(
            stdout.contains("child: acquired"),
            "the child process should have taken the free lock; it said:\n{stdout}{}",
            String::from_utf8_lossy(&out.stderr)
        );
    }
}
