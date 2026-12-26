//! Two copies of one note, brought back together over the one both started from.
//!
//! A template goes through here as well: a frontmatter over a Markdown body, with `tags`
//! that mean the same.

use serde_yaml::{Mapping, Value};

use crate::domain::tags::tag::same_tag;
use crate::utils::clock::Stamp;
use crate::utils::frontmatter;
use crate::utils::merge::merge_lines;

/// The note with both sides' changes in it, or `None` when they do not fit together.
pub(crate) fn merge(base: &str, ours: &str, theirs: &str) -> Option<String> {
    let (base_head, base_body) = split(base)?;
    let (our_head, our_body) = split(ours)?;
    let (their_head, their_body) = split(theirs)?;

    let head = merge_heads(&base_head, our_head, &their_head)?;
    let body = merge_lines(base_body, our_body, their_body)?;
    if head.is_empty() {
        return Some(body);
    }
    frontmatter::render(&head, &body).ok()
}

/// `frontmatter::parse` drops the blanks a file without a head starts with. Here they are
/// part of what was written: an indented code block may be all that is up there.
fn split(content: &str) -> Option<(Mapping, &str)> {
    if frontmatter::is_plain_markdown(content) {
        return Some((Mapping::new(), content));
    }
    frontmatter::parse(content).ok()
}

/// Key by key, in the order ours has them.
///
/// Read as a map and not as `NoteFrontmatter`: that type drops the keys it does not know,
/// and here it would drop them from a note this device never even opened.
fn merge_heads(base: &Mapping, ours: Mapping, theirs: &Mapping) -> Option<Mapping> {
    let only_theirs = theirs.keys().filter(|key| !ours.contains_key(*key));
    let keys: Vec<Value> = ours.keys().chain(only_theirs).cloned().collect();
    let mut merged = ours;
    for key in keys {
        let (base, ours, theirs) = (base.get(&key), merged.get(&key), theirs.get(&key));
        let ours_stays = theirs == base || theirs == ours;
        if ours_stays || (ours != base && key.as_str() == Some("view")) {
            continue;
        }
        let value = if ours == base {
            theirs.cloned()
        } else {
            Some(merge_values(&key, base, ours, theirs)?)
        };
        match value {
            Some(value) => merged.insert(key, value),
            None => merged.shift_remove(&key),
        };
    }
    Some(merged)
}

/// The value for a key both sides changed. `None` when neither can stand for the other.
fn merge_values(
    key: &Value,
    base: Option<&Value>,
    ours: Option<&Value>,
    theirs: Option<&Value>,
) -> Option<Value> {
    match key.as_str()? {
        "updated" => newest(ours?, theirs?),
        "tags" => merge_tags(base, ours, theirs),
        _ => None,
    }
}

fn newest(ours: &Value, theirs: &Value) -> Option<Value> {
    let time = |value: &Value| value.as_str()?.parse::<Stamp>().ok();
    let newer = if time(theirs)? > time(ours)? {
        theirs
    } else {
        ours
    };
    Some(newer.clone())
}

/// Ours without what they took off, then what they put on.
fn merge_tags(base: Option<&Value>, ours: Option<&Value>, theirs: Option<&Value>) -> Option<Value> {
    let (base, ours, theirs) = (names(base)?, names(ours)?, names(theirs)?);
    let has = |tags: &[&str], tag: &str| tags.iter().any(|other| same_tag(other, tag));
    let kept = ours
        .iter()
        .filter(|tag| has(&theirs, tag) || !has(&base, tag));
    let added = theirs
        .iter()
        .filter(|tag| !has(&ours, tag) && !has(&base, tag));
    Some(kept.chain(added).copied().collect())
}

fn names(tags: Option<&Value>) -> Option<Vec<&str>> {
    match tags {
        None | Some(Value::Null) => Some(Vec::new()),
        Some(Value::Sequence(tags)) => tags.iter().map(Value::as_str).collect(),
        Some(_) => None,
    }
}

#[cfg(test)]
mod tests {
    use super::merge;
    use crate::domain::device::{Context, Location};
    use crate::domain::note::NoteFrontmatter;
    use crate::utils::clock::Stamp;
    use crate::utils::frontmatter;

    const BODY: &str = "# Title\n\nfirst\n\nsecond\n";

    fn at(hour: u32) -> Stamp {
        Stamp::new(2026, 4, 30, hour, 0, 0, 9 * 3600).unwrap()
    }

    /// A head with everything a real note carries.
    fn head() -> NoteFrontmatter {
        NoteFrontmatter {
            tags: vec!["kept".to_string(), "dropped".to_string()],
            context: Some(Context {
                battery: Some(56),
                os: "macos".to_string(),
                os_version: Some("26.3".to_string()),
                location: Some(Location {
                    latitude: 25.370_319_214_563_814,
                    longitude: 139.5,
                }),
                ..Context::default()
            }),
            updated: Some(at(9)),
            source: Some("app".to_string()),
            ..NoteFrontmatter::new(at(8))
        }
    }

    fn note(head: &NoteFrontmatter, body: &str) -> String {
        frontmatter::render(head, body).unwrap()
    }

    fn tags(names: &[&str]) -> Vec<String> {
        names.iter().map(ToString::to_string).collect()
    }

    /// The merged note is written byte for byte as an edit on one device would have been.
    #[test]
    fn edits_of_separate_paragraphs_are_both_kept_under_the_newest_updated() {
        let base = note(&head(), BODY);
        let edited = |hour, body: &str| {
            let head = NoteFrontmatter {
                updated: Some(at(hour)),
                ..head()
            };
            note(&head, body)
        };
        let ours = edited(10, "# Title\n\nFIRST\n\nsecond\n");
        let theirs = edited(11, "# Title\n\nfirst\n\nSECOND\n");
        let both = edited(11, "# Title\n\nFIRST\n\nSECOND\n");

        assert_eq!(merge(&base, &ours, &theirs).as_ref(), Some(&both));
        assert_eq!(merge(&base, &theirs, &ours).as_ref(), Some(&both));
    }

    #[test]
    fn edits_of_one_line_do_not_fit_together() {
        let base = note(&head(), BODY);
        let ours = note(&head(), "# Title\n\nours\n\nsecond\n");
        let theirs = note(&head(), "# Title\n\ntheirs\n\nsecond\n");

        assert_eq!(merge(&base, &ours, &theirs), None);
    }

    /// The first edit of a note is what gives it an `updated` at all.
    #[test]
    fn the_first_edit_on_both_sides_takes_the_newest_updated() {
        let edited = |updated: Option<Stamp>| {
            let head = NoteFrontmatter { updated, ..head() };
            note(&head, BODY)
        };

        assert_eq!(
            merge(&edited(None), &edited(Some(at(10))), &edited(Some(at(11)))),
            Some(edited(Some(at(11))))
        );
    }

    #[test]
    fn tags_added_and_removed_on_either_side_all_count() {
        let tagged = |names: &[&str]| {
            let head = NoteFrontmatter {
                tags: tags(names),
                ..head()
            };
            note(&head, BODY)
        };
        let base = tagged(&["kept", "dropped"]);

        assert_eq!(
            merge(
                &base,
                &tagged(&["kept", "dropped", "Ours", "both"]),
                &tagged(&["kept", "theirs", "Both"]),
            ),
            Some(tagged(&["kept", "Ours", "both", "theirs"]))
        );
    }

    /// How a note is shown is a preference, not something written in it: not worth a
    /// conflict copy of the whole note.
    #[test]
    fn a_view_chosen_on_both_sides_is_ours() {
        let shown = |view: Option<&str>| {
            let head = NoteFrontmatter {
                view: view.map(str::to_string),
                ..head()
            };
            note(&head, BODY)
        };

        assert_eq!(
            merge(
                &shown(None),
                &shown(Some("mindmap")),
                &shown(Some("preview"))
            ),
            Some(shown(Some("mindmap")))
        );
        assert_eq!(
            merge(
                &shown(Some("mindmap")),
                &shown(None),
                &shown(Some("preview"))
            ),
            Some(shown(None))
        );
    }

    #[test]
    fn a_record_changed_to_two_values_does_not_fit_together() {
        let created = |hour| {
            let head = NoteFrontmatter {
                time: at(hour),
                ..head()
            };
            note(&head, BODY)
        };

        assert_eq!(merge(&created(8), &created(6), &created(7)), None);
        assert_eq!(
            merge(&created(8), &created(6), &created(8)),
            Some(created(6))
        );
    }

    /// An older build must not strip what a newer one wrote.
    #[test]
    fn a_key_this_build_does_not_know_survives() {
        let with = |extra: &str, body: &str| format!("---\ntime: x\n{extra}---\n{body}");

        assert_eq!(
            merge(
                &with("", BODY),
                &with("", "# Title\n\nFIRST\n\nsecond\n"),
                &with("pinned: true\n", BODY),
            ),
            Some(with("pinned: true\n", "# Title\n\nFIRST\n\nsecond\n"))
        );
    }

    #[test]
    fn a_template_merges_by_the_same_rules() {
        assert_eq!(
            merge(
                "---\ntemplate: true\ntags: []\n---\n# {{date}}\n\n## Today\n\n## Notes\n",
                "---\ntemplate: true\ntags:\n- daily\n---\n# {{date}}\n\n## Today\n\n## Notes\n",
                "---\ntemplate: true\ntags: []\n---\n# {{date}}\n\n## Today\n\n## Notes\n\n## Tomorrow\n",
            )
            .unwrap(),
            "---\ntemplate: true\ntags:\n- daily\n---\n# {{date}}\n\n## Today\n\n## Notes\n\n## Tomorrow\n"
        );
    }

    #[test]
    fn a_plain_markdown_file_merges_without_gaining_a_head() {
        assert_eq!(
            merge("a\n\nb\n", "A\n\nb\n", "a\n\nB\n"),
            Some("A\n\nB\n".to_string())
        );
    }

    /// Four spaces at the top make a code block. Without them it is a paragraph.
    #[test]
    fn a_plain_markdown_file_keeps_how_it_starts() {
        assert_eq!(
            merge(
                "    code\n\na\n\nb\n",
                "    code\n\nA\n\nb\n",
                "    code\n\na\n\nB\n"
            ),
            Some("    code\n\nA\n\nB\n".to_string())
        );
        assert_eq!(
            merge("\n\na\n\nb\n", "\n\nA\n\nb\n", "\n\na\n\nB\n"),
            Some("\n\nA\n\nB\n".to_string())
        );
    }

    #[test]
    fn a_head_that_does_not_read_is_not_merged() {
        let whole = note(&head(), BODY);

        for damaged in ["---\ntime: [\n---\nbody\n", "---\ntime: x\nbody\n"] {
            assert_eq!(merge(&whole, &whole, damaged), None, "theirs: {damaged}");
            assert_eq!(merge(&whole, damaged, &whole), None, "ours: {damaged}");
            assert_eq!(merge(damaged, &whole, &whole), None, "base: {damaged}");
        }
    }
}
