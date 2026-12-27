use serde::Serialize;

/// The breakdown of what happened in one sync.
#[derive(Debug, Clone, Default, Serialize)]
pub struct SyncResult {
    pub uploaded: usize,
    pub downloaded: usize,
    pub deleted_remote: usize,
    pub deleted_local: usize,
    pub conflicts: usize,
    pub errors: Vec<SyncIssue>,
}

/// How far a device is in reading what it missed. Neither number ever goes back within one
/// sync; `total` grows when others write while this device reads.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct SyncProgress {
    pub done: usize,
    pub total: usize,
}

/// A file that was passed over while the sync itself went on. Anything that goes wrong with
/// a file for another reason (it cannot be read, written or deleted) stops the sync instead.
///
/// core composes no sentences: the callers are split across the app (a UI that can be
/// Japanese) and the CLI, and core is not the place for a translation table. It returns
/// only the parts; the side that displays them builds the sentence (the app in
/// `sync.result.issue` of `lib/i18n.ts`). `Display` serves the CLI, where English is fine.
///
/// The `kind` strings are identifiers the TypeScript side names, so do not change them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum SyncIssue {
    /// A key that contains `..` or a leading `/`. What the log holds under it is not written
    /// to disk
    UnsafeKey { key: String },
}

impl std::fmt::Display for SyncIssue {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::UnsafeKey { key } => write!(f, "unsafe key rejected: {key}"),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::SyncIssue;

    /// The TypeScript side reads these names. If this shape changes, the types still pass
    /// and only the wording on screen disappears
    #[test]
    fn an_issue_goes_over_the_wire_as_a_kind_and_its_parts() {
        let json = serde_json::to_value(SyncIssue::UnsafeKey {
            key: "../a.md".to_string(),
        })
        .unwrap();

        assert_eq!(json["kind"], "unsafe_key");
        assert_eq!(json["key"], "../a.md");
    }

    /// The CLI stays English. Only the app translates
    #[test]
    fn an_issue_still_prints_the_english_sentence() {
        let issue = SyncIssue::UnsafeKey {
            key: "../a.md".to_string(),
        };

        assert_eq!(issue.to_string(), "unsafe key rejected: ../a.md");
    }
}
