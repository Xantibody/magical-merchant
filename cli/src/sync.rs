//! `magical-merchant sync` and the MCP server's `sync`: syncing without opening the app.
//!
//! The syncing itself is one engine in core (`log::run`), and so is opening the bucket
//! (`connect::open`); what this does is turn progress into lines. Connecting a bucket is
//! the app's job: the CLI only reads the settings and the key's secret the app has kept.

use std::path::Path;
use std::time::{Duration, Instant};

use magical_merchant_core::SyncError;
use magical_merchant_core::domain::sync::key::DeviceSecrets;
use magical_merchant_core::domain::sync::progress::Pace;
use magical_merchant_core::domain::sync::{SyncProgress, SyncResult, connect, log};
use magical_merchant_core::services::s3::desktop_http_client;

/// Where the CLI's refusals send the reader: connecting a bucket happens in the app.
const SETTINGS_PLACE: &str = "the app's Settings";

/// A line stays on a terminal and in a log, so a long read is told once a second.
const PROGRESS_EVERY: Duration = Duration::from_secs(1);

/// With nothing printed, a device that was away for long only looks stuck.
fn progress_line(progress: SyncProgress) -> String {
    format!("read {} / {}", progress.done, progress.total)
}

/// One line once it is over. The symbols are the ones the app displays.
///
/// The zero entries are printed too, not left out. The first use is to check the
/// number of files sent right after an import, and leaving them out makes that
/// impossible to count.
fn summary(result: &SyncResult) -> String {
    let deleted = result.deleted_remote + result.deleted_local;
    if result.uploaded + result.downloaded + deleted + result.conflicts == 0 {
        return "already up to date".to_string();
    }
    let kept = if result.conflicts > 0 {
        format!("  ({} kept as conflict copies)", result.conflicts)
    } else {
        String::new()
    };
    format!(
        "↑{} ↓{} −{deleted}{kept}",
        result.uploaded, result.downloaded
    )
}

/// One sync with the bucket this device was connected to. A failure comes back in words
/// for whoever asked.
pub(crate) async fn once<P>(data_dir: &Path, on_progress: P) -> Result<SyncResult, String>
where
    P: FnMut(SyncProgress) + Send,
{
    // The repair that runs before the scan is inside the engine, inside the sync lock.
    // Doing it here first would rewrite the tree while the app is syncing
    let secrets = DeviceSecrets::new(data_dir);
    let bucket = connect::open(data_dir, desktop_http_client, SETTINGS_PLACE, &secrets)
        .map_err(|e| describe_failure(&e))?;
    log::run(&bucket, data_dir, on_progress)
        .await
        .map_err(|e| describe_failure(&e))
}

pub(crate) async fn run(data_dir: &Path) -> anyhow::Result<()> {
    let mut pace = Pace::new(PROGRESS_EVERY);
    let result = once(data_dir, |progress| {
        if pace.lets_through(progress, Instant::now()) {
            eprintln!("{}", progress_line(progress));
        }
    })
    .await
    .map_err(anyhow::Error::msg)?;

    println!("{}", summary(&result));
    all_synced(&result)
}

/// Do not end in success if even one file was missed. The import is checked by the exit
/// code, so returning 0 with the counts off is no good.
fn all_synced(result: &SyncResult) -> anyhow::Result<()> {
    if result.errors.is_empty() {
        return Ok(());
    }
    for issue in &result.errors {
        eprintln!("{issue}");
    }
    anyhow::bail!("{} file(s) could not be synced", result.errors.len());
}

/// Turns an engine failure into words the CLI can use.
///
/// `busy` is the one case that goes the other way from the app UI. It is not quietly
/// turned into a success: it says that waiting is all it takes, and ends.
fn describe_failure(err: &SyncError) -> String {
    if err.kind == "busy" {
        return "the app is syncing right now; wait for it to finish".to_string();
    }
    err.message.clone()
}

#[cfg(test)]
mod tests {
    use super::*;
    use magical_merchant_core::domain::sync::SyncIssue;

    /// The import is verified by counting this line. If the zero entries vanish there
    /// is nothing to match it against
    #[test]
    fn the_summary_keeps_every_count_even_at_zero() {
        let result = SyncResult {
            uploaded: 529,
            ..SyncResult::default()
        };

        assert_eq!(summary(&result), "↑529 ↓0 −0");
    }

    /// Whichever count moved alone, the sync did something. A conflict is not mixed into
    /// the transfer counts: that a copy was kept is said separately
    #[test]
    fn the_summary_says_so_only_when_there_was_nothing_to_do() {
        let nothing = SyncResult::default;
        let rows = [
            (nothing(), "already up to date"),
            (
                SyncResult {
                    uploaded: 1,
                    ..nothing()
                },
                "↑1 ↓0 −0",
            ),
            (
                SyncResult {
                    downloaded: 1,
                    ..nothing()
                },
                "↑0 ↓1 −0",
            ),
            (
                SyncResult {
                    deleted_remote: 1,
                    ..nothing()
                },
                "↑0 ↓0 −1",
            ),
            (
                SyncResult {
                    deleted_local: 1,
                    ..nothing()
                },
                "↑0 ↓0 −1",
            ),
            (
                SyncResult {
                    conflicts: 2,
                    ..nothing()
                },
                "↑0 ↓0 −0  (2 kept as conflict copies)",
            ),
        ];

        for (result, said) in rows {
            assert_eq!(summary(&result), said);
        }
    }

    #[test]
    fn a_sync_that_missed_a_file_is_no_success() {
        let missed = SyncResult {
            uploaded: 1,
            errors: vec![SyncIssue::UnsafeKey {
                key: "../a.md".to_string(),
            }],
            ..SyncResult::default()
        };

        assert!(all_synced(&SyncResult::default()).is_ok());
        assert_eq!(
            all_synced(&missed).unwrap_err().to_string(),
            "1 file(s) could not be synced"
        );
    }

    #[test]
    fn a_long_read_says_how_far_it_has_come() {
        let line = progress_line(SyncProgress {
            done: 120,
            total: 300,
        });

        assert_eq!(line, "read 120 / 300");
    }

    /// The app ignores `busy` silently, but the CLI ends by saying that waiting is
    /// enough. Printing nothing and returning 0 would move on as if it had synced
    #[test]
    fn a_busy_app_is_explained_rather_than_ignored() {
        let err = describe_failure(&SyncError::new("busy", "Sync already in progress"));

        assert!(err.contains("wait"), "{err}");
    }

    #[test]
    fn other_failures_keep_the_engines_own_words() {
        let err = describe_failure(&SyncError::new("stalled", "Sync stopped making progress"));

        assert_eq!(err, "Sync stopped making progress");
    }
}
