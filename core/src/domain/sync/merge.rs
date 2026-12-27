//! What one file becomes when this device and another one have both been writing.
//!
//! Three versions decide it: the one both sides last agreed on, ours and theirs. The
//! agreed one is what tells "they added a line" from "we deleted it".

use crate::domain::note::kind::{CODEX_DIR, NOTES_DIR};
use crate::domain::scrawl::day::{SCRAWL_DIR, day_of_filename};
use crate::domain::templates::file::TEMPLATES_DIR;
use crate::domain::{note, scrawl};

/// One file as each side holds it. `None` where the file does not exist.
#[derive(Debug, Clone, Copy)]
pub struct Versions<'a> {
    /// What this device and the others last agreed on.
    pub base: Option<&'a [u8]>,
    pub ours: Option<&'a [u8]>,
    pub theirs: Option<&'a [u8]>,
}

/// What to do with the file on this device.
///
/// Whether anything is left to send is not said here: theirs is the agreed version from
/// now on, and a file that still differs from it is a change like any other.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Outcome {
    Keep,
    Write(Vec<u8>),
    Delete,
    /// Both sides changed the same thing. Ours stays, theirs is set aside as a conflict copy.
    Conflict,
}

#[must_use]
pub fn settle(key: &str, versions: Versions<'_>) -> Outcome {
    let Versions { base, ours, theirs } = versions;
    if theirs == base || theirs == ours {
        return Outcome::Keep;
    }
    if ours == base {
        return theirs.map_or(Outcome::Delete, |text| Outcome::Write(text.to_vec()));
    }
    if let Some(text) = bring_together(key, versions) {
        let merged = (!text.is_empty()).then(|| text.into_bytes());
        return if merged.as_deref() == ours {
            Outcome::Keep
        } else {
            merged.map_or(Outcome::Delete, Outcome::Write)
        };
    }
    match (ours, theirs) {
        (Some(_), Some(_)) => Outcome::Conflict,
        // A deletion can be made again, a lost edit cannot
        (None, Some(text)) => Outcome::Write(text.to_vec()),
        (_, None) => Outcome::Keep,
    }
}

/// What both sides did, in one text; empty when nothing is left of the file. `None` for a
/// kind that has no way to hold both, and for changes that do not fit together.
fn bring_together(key: &str, versions: Versions<'_>) -> Option<String> {
    let Versions { base, ours, theirs } = versions;
    let (dir, name) = key.split_once('/')?;
    match dir {
        // A day whose file is gone is a day with no records: the records deleted with it
        // stay deleted, and one added on the other side meanwhile still arrives
        SCRAWL_DIR if day_of_filename(name).is_some() => scrawl::merge::merge(
            text(base.unwrap_or_default())?,
            text(ours.unwrap_or_default())?,
            text(theirs.unwrap_or_default())?,
        ),
        // One file straight under its directory: below `codex/<stem>/` are the versions,
        // which nobody edits
        NOTES_DIR | CODEX_DIR | TEMPLATES_DIR if !name.contains('/') => {
            note::merge::merge(text(base?)?, text(ours?)?, text(theirs?)?)
        }
        _ => None,
    }
}

fn text(content: &[u8]) -> Option<&str> {
    std::str::from_utf8(content).ok()
}

#[cfg(test)]
mod tests {
    use super::{Outcome, Versions, settle};

    fn settled(key: &str, base: Option<&str>, ours: Option<&str>, theirs: Option<&str>) -> Outcome {
        settle(
            key,
            Versions {
                base: base.map(str::as_bytes),
                ours: ours.map(str::as_bytes),
                theirs: theirs.map(str::as_bytes),
            },
        )
    }

    fn write(text: &str) -> Outcome {
        Outcome::Write(text.as_bytes().to_vec())
    }

    /// Every way a file can stand on the two sides, for a kind that is never opened.
    #[test]
    fn a_file_follows_the_side_that_moved() {
        let (a, b, c) = (Some("a"), Some("b"), Some("c"));
        let rows = [
            ("nobody moved", a, a, a, Outcome::Keep),
            ("only ours changed", a, b, a, Outcome::Keep),
            ("only ours was deleted", a, None, a, Outcome::Keep),
            ("only ours is new", None, a, None, Outcome::Keep),
            ("only theirs changed", a, a, b, write("b")),
            ("only theirs was deleted", a, a, None, Outcome::Delete),
            ("only theirs is new", None, None, a, write("a")),
            ("both made the same change", a, b, b, Outcome::Keep),
            ("both deleted it", a, None, None, Outcome::Keep),
            ("both made the same file", None, a, a, Outcome::Keep),
            ("changed here, deleted there", a, b, None, Outcome::Keep),
            ("deleted here, changed there", a, None, b, write("b")),
            ("changed on both sides", a, b, c, Outcome::Conflict),
            ("made on both sides", None, a, b, Outcome::Conflict),
        ];

        for (name, base, ours, theirs, expected) in rows {
            assert_eq!(
                settled("glyphs/party.svg", base, ours, theirs),
                expected,
                "{name}"
            );
        }
    }

    #[test]
    fn a_day_written_on_both_sides_holds_both() {
        assert_eq!(
            settled(
                "scrawl/2026-04-30.md",
                Some("- [08:00:00] a\n"),
                Some("- [08:00:00] a\n- [10:00:00] c\n"),
                Some("- [08:00:00] a\n- [09:00:00] b\n"),
            ),
            write("- [08:00:00] a\n- [09:00:00] b\n- [10:00:00] c\n")
        );
    }

    /// Beside the days, so the text is not known to be records: taking it apart as such
    /// could drop what is none.
    #[test]
    fn a_file_beside_the_days_is_not_read_as_one() {
        assert_eq!(
            settled(
                "scrawl/ideas.md",
                Some("- [08:00:00] a\n"),
                Some("- [08:00:00] a\n- [10:00:00] c\n"),
                Some("- [08:00:00] a\n- [09:00:00] b\n"),
            ),
            Outcome::Conflict
        );
    }

    /// Deleting a day's last record deletes its file, so "gone" is a set of deletions here
    /// and not the edit-against-deletion of the other kinds.
    #[test]
    fn records_deleted_with_their_day_stay_deleted() {
        let day = "scrawl/2026-04-30.md";
        let (a, b, ab) = (
            Some("- [08:00:00] a\n"),
            Some("- [09:00:00] b\n"),
            Some("- [08:00:00] a\n- [09:00:00] b\n"),
        );

        assert_eq!(settled(day, a, None, ab), write("- [09:00:00] b\n"));
        assert_eq!(settled(day, a, ab, None), write("- [09:00:00] b\n"));
        assert_eq!(settled(day, ab, a, b), Outcome::Delete);
        assert_eq!(settled(day, ab, None, a), Outcome::Keep);
    }

    #[test]
    fn a_page_edited_in_two_places_holds_both_edits() {
        let (base, ours, theirs) = (Some("a\n\nb\n"), Some("A\n\nb\n"), Some("a\n\nB\n"));

        for key in [
            "notes/20260430_080000.md",
            "codex/20260430_080000.md",
            "templates/daily.md",
        ] {
            assert_eq!(settled(key, base, ours, theirs), write("A\n\nB\n"), "{key}");
            // Without the version both started from there is no telling an edit from an
            // old line, so the first sync of two devices keeps both files
            assert_eq!(settled(key, None, ours, theirs), Outcome::Conflict, "{key}");
            assert_eq!(settled(key, base, ours, None), Outcome::Keep, "{key}");
            assert_eq!(settled(key, base, None, theirs), write("a\n\nB\n"), "{key}");
        }
    }

    /// A committed version is what someone chose to keep, word for word.
    #[test]
    fn a_committed_version_is_never_merged() {
        assert_eq!(
            settled(
                "codex/20260430_080000/20260501_090000-0123abcd.md",
                Some("a\n\nb\n"),
                Some("A\n\nb\n"),
                Some("a\n\nB\n"),
            ),
            Outcome::Conflict
        );
    }

    #[test]
    fn a_day_that_cannot_be_read_goes_by_the_table() {
        let day = "scrawl/2026-04-30.md";
        let damaged = Some("- [08:00:00] a {\"d\":9}\n");
        let whole = Some("- [08:00:00] a\n");

        assert_eq!(settled(day, None, whole, damaged), Outcome::Conflict);
        assert_eq!(
            settle(
                day,
                Versions {
                    base: None,
                    ours: Some(b"- [08:00:00] a\n"),
                    theirs: Some(&[0xff, 0xfe]),
                }
            ),
            Outcome::Conflict
        );
    }
}
