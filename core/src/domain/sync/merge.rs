//! What one file becomes when this device and another one have both been writing.
//!
//! Three versions decide it: the one both sides last agreed on, ours and theirs. The
//! agreed one is what tells "they added a line" from "we deleted it".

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
pub fn settle(versions: Versions<'_>) -> Outcome {
    let Versions { base, ours, theirs } = versions;
    if theirs == base || theirs == ours {
        return Outcome::Keep;
    }
    if ours == base {
        return theirs.map_or(Outcome::Delete, |text| Outcome::Write(text.to_vec()));
    }
    match (ours, theirs) {
        (Some(_), Some(_)) => Outcome::Conflict,
        // A deletion can be made again, a lost edit cannot
        (None, Some(text)) => Outcome::Write(text.to_vec()),
        (_, None) => Outcome::Keep,
    }
}

#[cfg(test)]
mod tests {
    use super::{Outcome, Versions, settle};

    fn settled(base: Option<&str>, ours: Option<&str>, theirs: Option<&str>) -> Outcome {
        settle(Versions {
            base: base.map(str::as_bytes),
            ours: ours.map(str::as_bytes),
            theirs: theirs.map(str::as_bytes),
        })
    }

    fn write(text: &str) -> Outcome {
        Outcome::Write(text.as_bytes().to_vec())
    }

    /// Every way a file can stand on the two sides.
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
            assert_eq!(settled(base, ours, theirs), expected, "{name}");
        }
    }
}
