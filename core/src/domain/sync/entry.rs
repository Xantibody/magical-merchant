//! One entry of the change log: what one device changed, sent in one piece.

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use serde::{Deserialize, Serialize};

/// The shape this build reads and writes. It goes up with any change an older build would
/// read wrongly, a new `op` included; a field older builds may ignore does not need it.
const FORMAT: u32 = 1;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Entry {
    /// Made up by the sender for each entry. It is how a device knows its own entry again
    /// when the answer to its write got lost on the way.
    pub id: String,
    pub changes: Vec<Change>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Change {
    pub key: String,
    /// The whole file. `None` when it was deleted: said outright, never concluded from a
    /// file missing in a list.
    pub content: Option<Vec<u8>>,
}

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum EntryError {
    /// Written by a newer build. Nothing after it may be applied, and nothing sent.
    #[error("log format {0} is newer than this build reads ({FORMAT})")]
    TooNew(u32),
    #[error("not a log entry: {0}")]
    Malformed(String),
}

impl Entry {
    pub fn render(&self) -> Result<Vec<u8>, EntryError> {
        let written = Written {
            format: FORMAT,
            id: self.id.clone(),
            changes: self.changes.iter().map(WrittenChange::from).collect(),
        };
        serde_json::to_vec(&written).map_err(|e| EntryError::Malformed(e.to_string()))
    }

    /// The format is read on its own first: what follows a newer one may not even have the
    /// shape this build knows, and "update the app" must not come out as "damaged".
    pub fn parse(content: &[u8]) -> Result<Self, EntryError> {
        let malformed = |e: serde_json::Error| EntryError::Malformed(e.to_string());
        let WrittenFormat { format } = serde_json::from_slice(content).map_err(malformed)?;
        if format > FORMAT {
            return Err(EntryError::TooNew(format));
        }
        let written: Written = serde_json::from_slice(content).map_err(malformed)?;
        Ok(Self {
            id: written.id,
            changes: written
                .changes
                .into_iter()
                .map(Change::try_from)
                .collect::<Result<_, _>>()?,
        })
    }
}

#[derive(Deserialize)]
struct WrittenFormat {
    format: u32,
}

#[derive(Serialize, Deserialize)]
struct Written {
    format: u32,
    id: String,
    changes: Vec<WrittenChange>,
}

#[derive(Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "lowercase")]
enum WrittenChange {
    Put {
        key: String,
        #[serde(flatten)]
        content: WrittenContent,
    },
    Delete {
        key: String,
    },
}

/// Text goes in as text, so an entry can be read in the bucket as it is and stays about as
/// big as the note. Base64 is for what is not UTF-8, the glyphs.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum WrittenContent {
    Text(String),
    Base64(String),
}

impl From<&Change> for WrittenChange {
    fn from(change: &Change) -> Self {
        let key = change.key.clone();
        let Some(content) = &change.content else {
            return Self::Delete { key };
        };
        let content = std::str::from_utf8(content).map_or_else(
            |_| WrittenContent::Base64(STANDARD.encode(content)),
            |text| WrittenContent::Text(text.to_string()),
        );
        Self::Put { key, content }
    }
}

impl TryFrom<WrittenChange> for Change {
    type Error = EntryError;

    fn try_from(written: WrittenChange) -> Result<Self, EntryError> {
        let (key, content) = match written {
            WrittenChange::Delete { key } => (key, None),
            WrittenChange::Put { key, content } => {
                let content = match content {
                    WrittenContent::Text(text) => text.into_bytes(),
                    WrittenContent::Base64(encoded) => STANDARD
                        .decode(encoded)
                        .map_err(|e| EntryError::Malformed(format!("{key}: {e}")))?,
                };
                (key, Some(content))
            }
        };
        Ok(Self { key, content })
    }
}

#[cfg(test)]
mod tests {
    use super::{Change, Entry, EntryError};

    fn change(key: &str, content: Option<&[u8]>) -> Change {
        Change {
            key: key.to_string(),
            content: content.map(<[u8]>::to_vec),
        }
    }

    /// Every device reads what every other wrote, for as long as the log is kept, and the
    /// log is never rewritten. A change of this text needs a new `FORMAT`.
    #[test]
    fn an_entry_is_written_in_this_exact_form() {
        let entry = Entry {
            id: "b1946ac9".to_string(),
            changes: vec![
                change(
                    "notes/20261226_101500.md",
                    Some("# 買い物\n牛乳\n".as_bytes()),
                ),
                change("glyphs/party.png", Some(&[0x89, b'P', b'N', b'G', 0xff])),
                change("notes/20260101_000000.md", None),
            ],
        };
        let written = concat!(
            r#"{"format":1,"id":"b1946ac9","changes":["#,
            r##"{"op":"put","key":"notes/20261226_101500.md","text":"# 買い物\n牛乳\n"},"##,
            r#"{"op":"put","key":"glyphs/party.png","base64":"iVBOR/8="},"#,
            r#"{"op":"delete","key":"notes/20260101_000000.md"}]}"#,
        );

        assert_eq!(String::from_utf8(entry.render().unwrap()).unwrap(), written);
        assert_eq!(Entry::parse(written.as_bytes()), Ok(entry));
    }

    /// An empty file is a file. Read as "nothing there", it would be deleted everywhere.
    #[test]
    fn an_empty_file_is_not_a_deleted_one() {
        let entry = Entry {
            id: "a".to_string(),
            changes: vec![change("scrawl/2026-12-26.md", Some(b""))],
        };

        assert_eq!(Entry::parse(&entry.render().unwrap()), Ok(entry));
    }

    #[test]
    fn a_newer_format_is_told_apart_from_damage() {
        let newer = br#"{"format":2,"id":"a","changes":[{"op":"append","key":"x","at":3}]}"#;

        assert_eq!(Entry::parse(newer), Err(EntryError::TooNew(2)));
    }

    #[test]
    fn what_is_not_a_whole_entry_is_refused() {
        let rows: [(&str, &[u8]); 6] = [
            ("nothing", b""),
            (
                "cut short",
                br#"{"format":1,"id":"a","changes":[{"op":"put""#,
            ),
            ("no format", br#"{"id":"a","changes":[]}"#),
            (
                "an op nobody defined",
                br#"{"format":1,"id":"a","changes":[{"op":"move","key":"x"}]}"#,
            ),
            (
                "a put with no content",
                br#"{"format":1,"id":"a","changes":[{"op":"put","key":"x"}]}"#,
            ),
            (
                "bytes that do not decode",
                br#"{"format":1,"id":"a","changes":[{"op":"put","key":"x","base64":"!"}]}"#,
            ),
        ];

        for (name, content) in rows {
            assert!(
                matches!(Entry::parse(content), Err(EntryError::Malformed(_))),
                "{name}"
            );
        }
    }

    #[test]
    fn a_field_added_later_is_passed_over() {
        let entry = br#"{"format":1,"id":"a","device":"mac","changes":[]}"#;

        assert_eq!(
            Entry::parse(entry),
            Ok(Entry {
                id: "a".to_string(),
                changes: Vec::new()
            })
        );
    }
}
