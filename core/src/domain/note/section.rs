//! A note's body cut at its headings, and the way to one of them: `Moving > Costs`.

use pulldown_cmark::{Event, Parser, Tag, TagEnd};

/// Between two headings on the way to a section.
const STEP: &str = " > ";

/// The text from one heading up to the next, whatever its level.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Section<'a> {
    /// The headings that lead here, the outermost first. Empty for what stands before the
    /// first heading.
    pub(crate) path: String,
    /// How many signs the heading has, and 0 where there is none.
    pub(crate) level: usize,
    /// The heading line itself included, so that all of them together are the body.
    pub(crate) text: &'a str,
}

/// Cuts a body at every heading. One inside a quote or a list belongs to that quote or list
/// and cuts nothing.
pub(crate) fn split(body: &str) -> Vec<Section<'_>> {
    let mut sections = Vec::new();
    let mut leading: Vec<(usize, String)> = Vec::new();
    let mut heading: Option<(usize, String)> = None;
    let mut path = String::new();
    let mut level_here = 0;
    let (mut start, mut depth) = (0, 0_usize);

    for (event, range) in Parser::new(body).into_offset_iter() {
        match event {
            Event::Start(tag) => {
                depth += 1;
                let Tag::Heading { level, .. } = tag else {
                    continue;
                };
                if depth > 1 {
                    continue;
                }
                heading = Some((level as usize, String::new()));
                // The parser leaves out the blanks a heading is set in by
                let line = body[..range.start].rfind('\n').map_or(0, |end| end + 1);
                if line > start {
                    sections.push(Section {
                        path: std::mem::take(&mut path),
                        level: level_here,
                        text: &body[start..line],
                    });
                }
                start = line;
            }
            Event::End(tag) => {
                depth = depth.saturating_sub(1);
                if let (TagEnd::Heading(_), Some((level, words))) =
                    (tag, heading.take_if(|_| depth == 0))
                {
                    leading.retain(|(above, _)| *above < level);
                    leading.push((level, words));
                    level_here = level;
                    path = leading
                        .iter()
                        .map(|(_, words)| words.as_str())
                        .collect::<Vec<_>>()
                        .join(STEP);
                }
            }
            Event::Text(words) | Event::Code(words) => {
                if let Some((_, heading)) = &mut heading {
                    heading.push_str(&words);
                }
            }
            _ => {}
        }
    }
    if start < body.len() {
        sections.push(Section {
            path,
            level: level_here,
            text: &body[start..],
        });
    }
    sections
}

/// The section at `path` with everything nested under it. `None` when there is none.
///
/// A note can say one heading twice. The path does not tell the two apart, so both come back.
pub(crate) fn under(body: &str, path: &str) -> Option<String> {
    let mut text = String::new();
    let mut inside: Option<usize> = None;
    for section in split(body) {
        if section.path == path {
            inside = Some(section.level);
        } else if inside.is_some_and(|level| section.level <= level) {
            inside = None;
        }
        if inside.is_some() {
            text.push_str(section.text);
        }
    }
    (!text.is_empty()).then_some(text)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn paths(body: &str) -> Vec<String> {
        split(body).into_iter().map(|s| s.path).collect()
    }

    #[test]
    fn a_body_is_cut_at_every_heading() {
        let cases: [(&str, &str, &[&str]); 11] = [
            ("nothing", "", &[]),
            ("no heading", "ただの本文\n二行目", &[""]),
            ("text before the first", "前書き\n# 題\n本文", &["", "題"]),
            (
                "a path from the outermost",
                "# 引っ越し\n## 費用\n### 敷金\n## 業者\n",
                &[
                    "引っ越し",
                    "引っ越し > 費用",
                    "引っ越し > 費用 > 敷金",
                    "引っ越し > 業者",
                ],
            ),
            (
                "a level left out, and one above the first",
                "### 深い\n# 浅い\n### 中\n",
                &["深い", "浅い", "浅い > 中"],
            ),
            (
                "a tag and seven signs",
                "#tag だけの行\n####### 七つ\n",
                &[""],
            ),
            (
                "a fence, and a shorter one inside it",
                "# 題\n````sh\n# comment\n```\n# comment\n````\n## 次\n",
                &["題", "題 > 次"],
            ),
            (
                "a line set in, and one so far in that it is code",
                "   # 題\n    # comment\n",
                &["題"],
            ),
            (
                "words with marks in them",
                "# **引っ越し** と `mv` の[手引き](https://example.com)\n",
                &["引っ越し と mv の手引き"],
            ),
            (
                "one underlined, one in a quote and one in a list",
                "費用\n---\n> # 引用\n\n- 項目\n  # 項目の中\n",
                &["費用"],
            ),
            ("the line ends of Windows", "# 題\r\n本文\r\n", &["題"]),
        ];

        for (name, body, expected) in cases {
            assert_eq!(paths(body), expected, "{name}");
        }
    }

    /// Nothing between two sections is lost, whatever a note looks like.
    #[test]
    fn the_sections_together_are_the_body() {
        let lines = [
            "# 題\n",
            "## 節\r\n",
            "```\n",
            "~~~~\n",
            "\n",
            "本文 #tag\n",
            "   ### 字下げ\n",
            "末尾に改行がない",
        ];
        // Every body of up to four of these lines
        for picks in 0..lines.len().pow(4) {
            let body: String = (0..4)
                .map(|place| lines[picks / lines.len().pow(place) % lines.len()])
                .collect();

            let joined: String = split(&body).iter().map(|s| s.text).collect();

            assert_eq!(joined, body);
        }
    }

    #[test]
    fn a_section_is_read_with_what_is_nested_under_it() {
        let body = "# 引っ越し\n前置き\n## 費用\n見積り\n### 敷金\n二か月\n## 費用の相談\n未定\n";

        assert_eq!(
            under(body, "引っ越し > 費用").as_deref(),
            Some("## 費用\n見積り\n### 敷金\n二か月\n")
        );
        assert_eq!(under(body, "引っ越し").as_deref(), Some(body));
        assert_eq!(under(body, "費用"), None);
    }

    /// What is nested is told by the depth of the headings, not by how their names read.
    #[test]
    fn a_heading_that_reads_like_a_path_is_not_nested() {
        let body = "# 設定\n一\n## 一般\n二\n# 設定 > 詳細\n三\n";

        assert_eq!(
            under(body, "設定").as_deref(),
            Some("# 設定\n一\n## 一般\n二\n")
        );
        assert_eq!(
            under(body, "設定 > 詳細").as_deref(),
            Some("# 設定 > 詳細\n三\n")
        );
    }

    #[test]
    fn a_heading_said_twice_gives_both() {
        let body = "# 日記\n## メモ\n一\n## 天気\n晴れ\n## メモ\n二\n";

        assert_eq!(
            under(body, "日記 > メモ").as_deref(),
            Some("## メモ\n一\n## メモ\n二\n")
        );
    }
}
