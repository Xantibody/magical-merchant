//! What is put right in the tree before a sync looks at it, all of it under the lock.

use std::path::Path;
use std::time::Duration;

use super::base::BASE_DIR;
use crate::domain::data;
use crate::services::files;

/// A temp file older than this was left behind by a writer that crashed. A live write holds
/// one only for the instant between `fs::write` and `rename`.
const STALE_TEMP_AGE: Duration = Duration::from_hours(1);

/// Each side that starts a sync used to call this itself; it moved here because a repair
/// moves files, and outside the lock it would rewrite the tree while the other process is
/// scanning it. A moved note looks to the other side like a local disappearance, and is
/// then deleted on every device (#250).
///
/// Sync works even when a repair fails, so failures are swallowed and not even logged.
/// Stopping the sync because a repair did not succeed would cost more.
///
/// AIDEV-NOTE: Taking the lock on the caller's side is not an option. flock is per fd, so
/// the sync's own acquire returns busy
pub(super) fn repair_tree(base_dir: &Path) {
    sweep_temp_files(base_dir);
    // `data/timeline/` from before the rename. Unless it moves before the scan, the sync
    // builds on the old keys
    let _ = crate::migrate_scrawl_dir(base_dir);
    // Garbled metadata that past edits mixed into the head of the body
    let _ = crate::repair_notes(base_dir);
    // Conflict copies an old version put in `data/`. Unless they move out before the
    // scan, the leftovers get handed to every device as new notes
    let _ = crate::relocate_conflict_copies(base_dir);
    // When another device's promotion and our offline edit overlap, the same ID is in
    // both `notes/` and `codex/`. The Codex side is the real one; the `notes/` side becomes a copy
    let _ = crate::relocate_duplicate_ids(base_dir);
}

/// The temp file of `write_atomic` remains when the process dies before the rename. It
/// sits next to its target, and the scan leaves it out, so nobody else ever removes it.
///
/// One that is still young may be about to be renamed, and deleting it would make that save
/// fail.
fn sweep_temp_files(base_dir: &Path) {
    // Only the top of `<base>`: below it, `history/` and `conflicts/` are not the sync's
    files::sweep_temp_files(base_dir, false, STALE_TEMP_AGE);
    files::sweep_temp_files(&data::data_dir(base_dir), true, STALE_TEMP_AGE);
    files::sweep_temp_files(&base_dir.join(BASE_DIR), true, STALE_TEMP_AGE);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::note::conflicts::conflicts_dir;
    use std::fs::{self, File};
    use std::time::SystemTime;
    use tempfile::TempDir;

    fn seed(base_dir: &Path, key: &str, content: &str) {
        let path = base_dir.join(key);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, content).unwrap();
    }

    /// One broken note's worth. Only the remains of an opening fence, a line that reads
    /// as a time, and a closing line of dashes together count as "garbled metadata"
    /// (`core/src/domain/note/repair.rs`). The reproduction of the file that was actually broken is there.
    const MANGLED: &str = concat!(
        "---\n",
        "time: 2026-05-03T15:39:10+09:00\n",
        "tags: []\n",
        "---\n",
        "***\n",
        "\n",
        "time: 2026-05-03T15:47:06+09:00\n",
        "------\n",
        "\n",
        "# Body\n",
    );

    #[test]
    fn a_broken_note_is_mended_and_an_old_conflict_copy_leaves_the_notes() {
        let dir = TempDir::new().unwrap();
        let base = dir.path();
        let leftover = "data/notes/20260320_033440.sync-conflict-20260511-031336.md";
        seed(base, leftover, "leftover");
        seed(base, "data/notes/20260320_033440.md", "the note");
        seed(base, "data/notes/20260503_153910.md", MANGLED);

        repair_tree(base);

        assert!(!base.join(leftover).exists());
        assert!(
            conflicts_dir(base)
                .join("notes/20260320_033440/20260511-031336.md")
                .exists()
        );
        assert!(base.join("data/notes/20260320_033440.md").exists());
        let mended = fs::read_to_string(base.join("data/notes/20260503_153910.md")).unwrap();
        assert!(!mended.contains("***"), "{mended}");
    }

    #[test]
    fn an_id_that_landed_in_both_kinds_stays_a_codex() {
        let dir = TempDir::new().unwrap();
        let base = dir.path();
        seed(base, "data/notes/20260320_033440.md", "the offline edit");
        seed(base, "data/codex/20260320_033440.md", "the codex");

        repair_tree(base);

        assert!(!base.join("data/notes/20260320_033440.md").exists());
        assert!(base.join("data/codex/20260320_033440.md").exists());
        let copies = fs::read_dir(conflicts_dir(base).join("notes/20260320_033440")).unwrap();
        assert_eq!(copies.count(), 1);
    }

    /// A note, a day file and a Codex version are written next to themselves, and so are the
    /// sync's own files.
    #[test]
    fn what_a_crash_left_half_written_is_swept_and_a_write_under_way_is_not() {
        let dir = TempDir::new().unwrap();
        let base = dir.path();
        let places = [
            "",
            "data/notes/",
            "data/codex/20260320_033441/",
            ".sync-base/files/notes/",
        ];
        for place in places {
            seed(base, &format!("{place}.sync-tmp-999-0"), "half written");
            seed(base, &format!("{place}.sync-tmp-1000-0"), "on its way");
            File::options()
                .write(true)
                .open(base.join(format!("{place}.sync-tmp-999-0")))
                .unwrap()
                .set_modified(SystemTime::now() - STALE_TEMP_AGE * 2)
                .unwrap();
        }

        repair_tree(base);

        for place in places {
            let left = |name: &str| base.join(format!("{place}{name}")).exists();
            assert!(!left(".sync-tmp-999-0"), "{place}");
            assert!(left(".sync-tmp-1000-0"), "{place}");
        }
    }
}
