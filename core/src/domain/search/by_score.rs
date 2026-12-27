//! The records that fit a few words, the best first.
//!
//! The search field asks for one run of text and lists the newest first, as every screen
//! does. This one is for whoever reads the answers from the top and cannot scroll: an agent.

use std::cmp::Reverse;
use std::path::Path;

use crate::domain::note::{list, section};
use crate::domain::scrawl::day::DayLog;
use crate::domain::scrawl::entry::strip_scrawl_prefix;
use crate::domain::scrawl::journal::{list_scrawl_dates, read_raw};
use crate::domain::search::field::{HitKind, SearchFilter, SearchHit, first_line};
use crate::domain::search::score::{Counts, Seen, Words};
use crate::domain::tags::tag::{self, in_scope};
use crate::utils::error::CoreError;
use crate::utils::text::{Excerpt, lowercase, snippet};

/// Enough around the word to tell what the record says of it without opening it.
const EXCERPT_CONTEXT: usize = 120;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum HitOrder {
    #[default]
    Score,
    Newest,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ScoredHit {
    pub hit: SearchHit,
    /// Comes out higher the better the record fits. It compares the hits of one search and
    /// says nothing across two. 0 where no word was asked for.
    pub score: f64,
    /// The words the record has as they were typed. None of them where only parts are there.
    pub matched: Vec<String>,
    /// The headings that lead to the part that fits best, as [`read_note_section`] takes them.
    ///
    /// [`read_note_section`]: crate::domain::note::read_note_section
    pub heading: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ScoredHits {
    pub hits: Vec<ScoredHit>,
    /// How many there are without the limit.
    pub total: usize,
}

/// A record that passed the filter, waiting for the rest: how rare a word is shows only once
/// all of them are read.
struct Candidate {
    hit: SearchHit,
    text: String,
    counts: Counts,
}

/// Looks for records by words, any of which is enough. With no words it lists what the tags
/// and the filter let through, the newest first, and with none of those either it lists
/// nothing.
pub fn search_by_score(
    base_dir: &Path,
    query: &str,
    tags: &[String],
    filter: &SearchFilter,
    order: HitOrder,
    limit: usize,
) -> Result<ScoredHits, CoreError> {
    let words = Words::parse(query);
    let scope: Vec<String> = tags
        .iter()
        .map(|t| tag::normalize(t))
        .filter(|t| !t.is_empty())
        .collect();
    if words.is_empty() && scope.is_empty() && filter.is_empty() {
        return Ok(ScoredHits {
            hits: Vec::new(),
            total: 0,
        });
    }

    let mut seen = Seen::default();
    let mut candidates = Vec::new();
    let mut consider = |hit: SearchHit, text: &str, more: &[&str]| {
        let mut counts = words.count(&lowercase(text));
        for said in more {
            counts.add(&words.count(&lowercase(said)));
        }
        seen.add(&counts);
        if words.is_empty() || counts.any() {
            candidates.push(Candidate {
                hit,
                text: text.to_string(),
                counts,
            });
        }
    };
    scan_scrawl(base_dir, &scope, filter, &mut consider)?;
    scan_notes(base_dir, &scope, filter, &mut consider)?;

    let mut found: Vec<(Candidate, f64, Vec<String>)> = candidates
        .into_iter()
        .filter_map(|candidate| match seen.fit(&words, &candidate.counts) {
            Some(fit) => Some((candidate, fit.score, fit.matched)),
            None => words.is_empty().then(|| (candidate, 0.0, Vec::new())),
        })
        .collect();
    // Dates are `YYYY-MM-DD`. Of one day's entries the last is the newest
    found.sort_by_key(|(c, ..)| Reverse((c.hit.date.clone(), c.hit.index)));
    if order == HitOrder::Score {
        found.sort_by(|a, b| b.1.total_cmp(&a.1));
    }

    let total = found.len();
    let hits = found
        .into_iter()
        .take(limit)
        .map(|(candidate, score, matched)| {
            let (heading, excerpt) = best_part(&candidate, &words, &seen);
            ScoredHit {
                hit: SearchHit {
                    snippet: excerpt.text,
                    match_start: excerpt.match_start,
                    match_len: excerpt.match_len,
                    ..candidate.hit
                },
                score,
                matched,
                heading,
            }
        })
        .collect();
    Ok(ScoredHits { hits, total })
}

fn scan_scrawl<F>(
    base_dir: &Path,
    scope: &[String],
    filter: &SearchFilter,
    consider: &mut F,
) -> Result<(), CoreError>
where
    F: FnMut(SearchHit, &str, &[&str]),
{
    if !filter.takes(HitKind::Scrawl) {
        return Ok(());
    }
    for date in list_scrawl_dates(base_dir)? {
        if !filter.covers(Some(date)) {
            continue;
        }
        let Some(content) = read_raw(base_dir, date)? else {
            continue;
        };
        let entries = DayLog::parse(&content).into_entries();
        for (index, entry) in entries.iter().enumerate() {
            let text = strip_scrawl_prefix(entry);
            let tags = tag::parse(text);
            if !in_scope(scope, &tags) {
                continue;
            }
            let hit = SearchHit {
                kind: HitKind::Scrawl,
                title: first_line(text).to_string(),
                snippet: String::new(),
                date: date.ymd(),
                filename: None,
                index: Some(index),
                tags,
                match_start: None,
                match_len: None,
            };
            consider(hit, text, &[]);
        }
    }
    Ok(())
}

/// The title and the tags count once more: they are what the writer said the note is about.
fn scan_notes<F>(
    base_dir: &Path,
    scope: &[String],
    filter: &SearchFilter,
    consider: &mut F,
) -> Result<(), CoreError>
where
    F: FnMut(SearchHit, &str, &[&str]),
{
    list::scan(base_dir, |note, body| {
        if !filter.takes(note.kind.into())
            || !filter.covers(note.time.map(|time| time.day()))
            || !in_scope(scope, &note.tags)
        {
            return;
        }
        let title = first_line(note.preview.trim_start()).to_string();
        let tags = note.tags.join(" ");
        let hit = SearchHit {
            kind: note.kind.into(),
            title: title.clone(),
            snippet: String::new(),
            date: note.time.map(|t| t.day().ymd()).unwrap_or_default(),
            filename: Some(note.filename),
            index: None,
            tags: note.tags,
            match_start: None,
            match_len: None,
        };
        consider(hit, body, &[&title, &tags]);
    })
}

/// The part of the record that fits best, by its headings, and an excerpt from it. A record
/// found by its tags alone has no such part, and shows its beginning.
fn best_part(candidate: &Candidate, words: &Words, seen: &Seen) -> (Option<String>, Excerpt) {
    let text = candidate.text.as_str();
    let parts = match candidate.hit.kind {
        HitKind::Scrawl => vec![section::Section {
            path: String::new(),
            level: 0,
            text,
        }],
        HitKind::Note | HitKind::Codex => section::split(text),
    };
    let mut best: Option<(f64, String, Excerpt)> = None;
    for part in parts {
        let lowered = lowercase(part.text);
        let counts = words.count(&lowered);
        let Some(fit) = seen.fit(words, &counts) else {
            continue;
        };
        if best.as_ref().is_none_or(|(score, ..)| fit.score > *score) {
            let needle = words.telling(&counts, seen).unwrap_or_default();
            let excerpt = snippet(part.text, &lowered, needle, EXCERPT_CONTEXT);
            best = Some((fit.score, part.path, excerpt));
        }
    }
    best.map_or_else(
        || (None, snippet(text, text, "", EXCERPT_CONTEXT)),
        |(_, path, excerpt)| ((!path.is_empty()).then_some(path), excerpt),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::device::Context;
    use crate::domain::note::{NoteKind, Provenance, create_draft};
    use crate::utils::clock::Day;
    use tempfile::TempDir;

    fn note(tmp: &TempDir, kind: NoteKind, body: &str, tags: &[&str]) {
        let tags: Vec<String> = tags.iter().map(ToString::to_string).collect();
        create_draft(
            tmp.path(),
            kind,
            body,
            &tags,
            &Context::default(),
            Provenance::default(),
        )
        .unwrap();
    }

    /// One day file with these lines, laid out the way the app writes them.
    fn day_file(tmp: &TempDir, date: &str, lines: &str) {
        let dir = tmp.path().join("data/scrawl");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join(format!("{date}.md")), lines).unwrap();
    }

    fn search(tmp: &TempDir, query: &str) -> ScoredHits {
        by(tmp, query, &[], &SearchFilter::default(), HitOrder::Score)
    }

    fn by(
        tmp: &TempDir,
        query: &str,
        tags: &[String],
        filter: &SearchFilter,
        order: HitOrder,
    ) -> ScoredHits {
        search_by_score(tmp.path(), query, tags, filter, order, 20).unwrap()
    }

    fn titles(found: &ScoredHits) -> Vec<&str> {
        found.hits.iter().map(|h| h.hit.title.as_str()).collect()
    }

    /// Asked for `引っ越し`, the words of the record are `転居`: whoever asks sends both.
    #[test]
    fn records_of_every_kind_come_back_best_first() {
        let tmp = TempDir::new().unwrap();
        day_file(&tmp, "2026-11-01", "- [09:00:00] 転居届を出した\n");
        note(&tmp, NoteKind::Note, "# 引っ越し\n転居の段取り\n", &[]);
        note(&tmp, NoteKind::Codex, "# 家計\n転居で増えた分も足す\n", &[]);
        note(&tmp, NoteKind::Note, "# 走る\n朝に走った\n", &[]);

        let found = search(&tmp, "引っ越し 転居");

        assert_eq!(found.total, 3);
        assert_eq!(found.hits[0].hit.title, "引っ越し");
        assert_eq!(found.hits[0].matched, ["引っ越し", "転居"]);
        assert!(found.hits.is_sorted_by(|a, b| a.score >= b.score));
    }

    #[test]
    fn a_hit_says_which_part_of_a_note_it_is_in() {
        let tmp = TempDir::new().unwrap();
        let body = "# 引っ越し\n業者を探す\n## 費用\n見積りは三社から取った\n## 業者\n電話した\n";
        note(&tmp, NoteKind::Note, body, &[]);

        let found = search(&tmp, "見積り");

        assert_eq!(found.hits[0].heading.as_deref(), Some("引っ越し > 費用"));
        let hit = &found.hits[0].hit;
        assert_eq!(hit.snippet, "## 費用 見積りは三社から取った ");
        assert_eq!((hit.match_start, hit.match_len), (Some(6), Some(3)));
    }

    /// What the writer called the note is worth more than a word in passing.
    #[test]
    fn a_title_stands_above_a_mention() {
        let tmp = TempDir::new().unwrap();
        note(&tmp, NoteKind::Note, "# 歯医者\n次は水曜の午後\n", &[]);
        note(&tmp, NoteKind::Note, "# 水曜日\n午後は歯医者へ\n", &[]);
        note(&tmp, NoteKind::Note, "# 走る\n朝に走った\n", &[]);

        assert_eq!(titles(&search(&tmp, "歯医者")), ["歯医者", "水曜日"]);
    }

    #[test]
    fn a_tag_alone_is_found_and_shows_the_beginning() {
        let tmp = TempDir::new().unwrap();
        note(&tmp, NoteKind::Note, "# 朝\n五キロ走った\n", &["running"]);

        let found = search(&tmp, "Running");

        assert_eq!(found.hits[0].matched, ["Running"]);
        assert_eq!(found.hits[0].heading, None);
        assert_eq!(found.hits[0].hit.snippet, "# 朝 五キロ走った ");
        assert_eq!(found.hits[0].hit.match_start, None);
    }

    /// "When was the last time" is asked of the newest, and a word there twice is no newer.
    #[test]
    fn the_newest_can_stand_first() {
        let tmp = TempDir::new().unwrap();
        day_file(
            &tmp,
            "2026-11-01",
            "- [09:00:00] 歯医者、また歯医者\n- [10:00:00] 歯医者の帰り\n",
        );
        day_file(
            &tmp,
            "2026-11-20",
            "- [09:00:00] 歯医者へ行って、それから買い物\n",
        );

        let found = by(
            &tmp,
            "歯医者",
            &[],
            &SearchFilter::default(),
            HitOrder::Newest,
        );

        assert_eq!(
            titles(&found),
            [
                "歯医者へ行って、それから買い物",
                "歯医者の帰り",
                "歯医者、また歯医者"
            ]
        );
    }

    #[test]
    fn the_total_is_told_past_the_limit() {
        let tmp = TempDir::new().unwrap();
        day_file(
            &tmp,
            "2026-11-01",
            "- [09:00:00] 走った\n- [10:00:00] 走った\n- [11:00:00] 走った\n",
        );

        let found = search_by_score(
            tmp.path(),
            "走った",
            &[],
            &SearchFilter::default(),
            HitOrder::Score,
            2,
        )
        .unwrap();

        assert_eq!((found.hits.len(), found.total), (2, 3));
    }

    #[test]
    fn tags_a_kind_and_a_period_narrow_it_and_list_on_their_own() {
        let tmp = TempDir::new().unwrap();
        day_file(&tmp, "2026-11-01", "- [09:00:00] 走った #run\n");
        day_file(
            &tmp,
            "2026-11-02",
            "- [09:00:00] 走った #run\n- [10:00:00] 走った\n",
        );
        note(&tmp, NoteKind::Note, "# 走った\n", &["run"]);
        let run = ["#Run".to_string()];
        let scrawl = SearchFilter {
            kind: Some(HitKind::Scrawl),
            ..SearchFilter::default()
        };
        let second = SearchFilter {
            from: Some(Day::parse_ymd("2026-11-02").unwrap()),
            to: Some(Day::parse_ymd("2026-11-02").unwrap()),
            ..scrawl
        };

        let count = |query: &str, tags: &[String], filter: &SearchFilter| {
            by(&tmp, query, tags, filter, HitOrder::Score).total
        };

        assert_eq!(count("走った", &run, &SearchFilter::default()), 3);
        assert_eq!(count("走った", &run, &scrawl), 2);
        assert_eq!(count("走った", &run, &second), 1);
        assert_eq!(count("", &[], &second), 2);
        assert_eq!(count("", &run, &SearchFilter::default()), 3);
        assert_eq!(count(" ", &[], &SearchFilter::default()), 0);
    }
}
