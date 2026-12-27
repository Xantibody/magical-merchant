//! Two edits of one text, brought together line by line over the text both started from.

use std::borrow::Cow;

use similar::TextMerge;

/// The text with both edits in it, or `None` when they touch the same line or neighbouring
/// ones.
///
/// Whether the last line ends in a newline is settled apart from the lines. Read as part of
/// the line, adding a paragraph under a text without one would count as an edit of the
/// paragraph above.
#[must_use]
pub fn merge_lines(base: &str, ours: &str, theirs: &str) -> Option<String> {
    let (base_text, our_text, their_text) = (closed(base), closed(ours), closed(theirs));
    let merge = TextMerge::from_lines(&*base_text, &*our_text, &*their_text);
    if merge.is_conflicted() {
        return None;
    }
    let mut merged = merge.to_string();
    let (base, ours, theirs) = (is_closed(base), is_closed(ours), is_closed(theirs));
    if !(if ours == base { theirs } else { ours }) {
        merged.pop();
    }
    Some(merged)
}

fn is_closed(text: &str) -> bool {
    text.is_empty() || text.ends_with('\n')
}

/// The text with a newline after its last line too.
fn closed(text: &str) -> Cow<'_, str> {
    if is_closed(text) {
        Cow::Borrowed(text)
    } else {
        Cow::Owned(format!("{text}\n"))
    }
}

#[cfg(test)]
mod tests {
    use super::merge_lines;

    #[test]
    fn edits_of_separate_lines_meet_in_one_text() {
        let rows = [
            // base, ours, theirs, merged
            ("a\nb\nc\n", "A\nb\nc\n", "a\nb\nC\n", Some("A\nb\nC\n")),
            ("a\nb\nc\n", "b\nc\n", "a\nb\nc\nd\n", Some("b\nc\nd\n")),
            ("a\nb\n", "a\nX\n", "a\nX\n", Some("a\nX\n")),
            ("a\n", "A\n", "Ä\n", None),
            ("a\nb\n", "A\nb\n", "a\nB\n", None),
            ("a\n", "a\nb\n", "a\nc\n", None),
            ("a\nb\nc\n", "a\nB\nc\n", "a\nc\n", None),
        ];

        for (base, ours, theirs, merged) in rows {
            let expected = merged.map(str::to_string);
            assert_eq!(
                merge_lines(base, ours, theirs),
                expected,
                "{base:?} -> {ours:?} | {theirs:?}"
            );
            assert_eq!(
                merge_lines(base, theirs, ours),
                expected,
                "{base:?} -> {theirs:?} | {ours:?}"
            );
        }
    }

    #[test]
    fn the_newline_at_the_end_is_not_part_of_the_last_line() {
        let rows = [
            // Text goes in under a last line that had no newline, while that line stays
            ("a\nb", "a\nb\nc", "A\nb", "A\nb\nc"),
            // Only one side gave the text its final newline, or took it away
            ("a\nb\nc", "a\nb\nc\n", "A\nb\nc", "A\nb\nc\n"),
            ("a\nb\nc\n", "a\nb\nc", "A\nb\nc\n", "A\nb\nc"),
            // One side did only that, right where the other goes on writing
            ("a\nb", "a\nb\n", "a\nb\nc", "a\nb\nc\n"),
        ];

        for (base, ours, theirs, merged) in rows {
            let expected = Some(merged.to_string());
            assert_eq!(merge_lines(base, ours, theirs), expected, "{base:?}");
            assert_eq!(merge_lines(base, theirs, ours), expected, "{base:?}");
        }
    }
}
