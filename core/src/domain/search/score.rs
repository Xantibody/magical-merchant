//! How well a record fits the words it is looked for by (BM25).
//!
//! A rare word says more than a common one, the second time a word is there says less than
//! the first, and a long text has to say it more often than a short one.
//!
//! Japanese puts no blank between its words, so what was typed as one may be several, and
//! may be spelled another way in the record. Each is looked for three times over: as it was
//! typed, by the words in it, and by pairs of characters. `引っ越し費用` finds `引っ越しの費用`
//! by the second and `引越しの費用` by the third, each with less to its score.
//!
//! What a text means and says in other words is for whoever asks to know. Synonyms joined by a
//! bar (`引っ越し|転居`) are one thing asked for, however many of them the text has.
// AIDEV-NOTE: tantivy over pairs of characters was measured against this, on several hundred
// records. It is a little ahead on a word of the title and far behind on a whole sentence (the
// record in the first five 52 % of the time, 88 % here), for an index and a hundred crates.
// AIDEV-NOTE: two embedding models that run on the device were measured beside this as well.
// At best they found the record 10 % of the time for a synonym in place of the word (3 %
// here) and 90 % for a sentence said another way (80 %), at 130 MB. The synonyms given
// together, which an agent can do, find it 84 %.

use std::collections::BTreeSet;

use icu_segmenter::WordSegmenter;
use icu_segmenter::options::WordBreakInvariantOptions;

use crate::utils::text::lowercase;

/// How soon one more occurrence of a word stops counting.
const SATURATION: f64 = 1.2;
/// How much the length of a text counts, from not at all (0) to in full (1).
const LENGTH: f64 = 0.75;

/// One thing a query asks for, in the words that say it: `引っ越し|転居`.
#[derive(Debug)]
struct Meaning {
    words: Vec<Word>,
}

/// One word of a query as it was typed.
#[derive(Debug)]
struct Word {
    /// To say it back.
    typed: String,
    /// Which of the terms it is.
    whole: usize,
    parts: Vec<Part>,
}

/// One of the words inside a word: `引っ越し` in `引っ越し費用`.
#[derive(Debug)]
struct Part {
    whole: usize,
    pairs: Vec<usize>,
}

/// The words of a query, in the order they were typed.
#[derive(Debug, Default)]
pub(crate) struct Words {
    meanings: Vec<Meaning>,
    /// Every text to look for, once each. The rest of this names them by their place here.
    terms: Vec<String>,
}

/// How often every term of a query is in one text.
#[derive(Debug, Clone)]
pub(crate) struct Counts {
    terms: Vec<usize>,
    /// How often each meaning is said, in whichever of its words.
    meanings: Vec<usize>,
    /// In characters.
    length: usize,
}

/// What all the records together say about the terms: which are rare, and how long a text is.
#[derive(Debug, Default)]
pub(crate) struct Seen {
    records: usize,
    /// How many records have each term.
    with: Vec<usize>,
    /// How many records say each meaning.
    saying: Vec<usize>,
    length: usize,
}

/// How well one text fits.
#[derive(Debug, PartialEq)]
pub(crate) struct Fit {
    pub(crate) score: f64,
    /// The words the text has as they were typed.
    pub(crate) matched: Vec<String>,
}

impl Words {
    pub(crate) fn parse(query: &str) -> Self {
        let mut words = Self::default();
        let mut seen = BTreeSet::new();
        for joined in query.split_whitespace() {
            let meaning: Vec<Word> = joined
                .split(['|', '｜'])
                .filter(|typed| !typed.is_empty() && seen.insert(lowercase(typed)))
                .map(|typed| words.word(typed))
                .collect();
            if !meaning.is_empty() {
                words.meanings.push(Meaning { words: meaning });
            }
        }
        words
    }

    fn word(&mut self, typed: &str) -> Word {
        let lowered = lowercase(typed);
        Word {
            typed: typed.to_string(),
            whole: self.term(&lowered),
            parts: match parts(&lowered).as_slice() {
                [alone] => vec![self.part(alone, with_ending(&lowered, alone))],
                several => several.iter().map(|part| self.part(part, part)).collect(),
            },
        }
    }

    /// Every word, whichever meaning it is for.
    fn all(&self) -> impl Iterator<Item = &Word> {
        self.meanings.iter().flat_map(|meaning| &meaning.words)
    }

    fn part(&mut self, whole: &str, spelled: &str) -> Part {
        Part {
            whole: self.term(whole),
            pairs: pairs(spelled).iter().map(|pair| self.term(pair)).collect(),
        }
    }

    fn term(&mut self, text: &str) -> usize {
        self.terms
            .iter()
            .position(|known| known == text)
            .unwrap_or_else(|| {
                self.terms.push(text.to_string());
                self.terms.len() - 1
            })
    }

    pub(crate) const fn is_empty(&self) -> bool {
        self.meanings.is_empty()
    }

    /// `lowered` is a text through [`lowercase`].
    pub(crate) fn count(&self, lowered: &str) -> Counts {
        let terms: Vec<usize> = self
            .terms
            .iter()
            .map(|term| lowered.matches(term.as_str()).count())
            .collect();
        Counts {
            meanings: self
                .meanings
                .iter()
                .map(|meaning| meaning.words.iter().map(|word| terms[word.whole]).sum())
                .collect(),
            terms,
            length: lowered.chars().count(),
        }
    }

    /// Where to look in a text to see why it fits: the rarest word it has as it was typed, or
    /// else the rarest part, or else the rarest pair.
    pub(crate) fn telling(&self, counts: &Counts, seen: &Seen) -> Option<&str> {
        let parts = || self.all().flat_map(|word| &word.parts);
        let rarest = |terms: &mut dyn Iterator<Item = usize>| {
            terms
                .filter(|term| counts.terms[*term] > 0)
                .max_by(|a, b| seen.of_term(*a).total_cmp(&seen.of_term(*b)))
        };
        rarest(&mut self.all().map(|word| word.whole))
            .or_else(|| rarest(&mut parts().map(|part| part.whole)))
            .or_else(|| rarest(&mut parts().flat_map(|part| part.pairs.iter().copied())))
            .map(|term| self.terms[term].as_str())
    }
}

impl Counts {
    pub(crate) fn any(&self) -> bool {
        self.terms.iter().any(|count| *count > 0)
    }

    /// Says the same words once more without making the text longer: a title, a tag.
    pub(crate) fn add(&mut self, other: &Self) {
        add(&mut self.terms, other.terms.iter().copied());
        add(&mut self.meanings, other.meanings.iter().copied());
    }
}

impl Seen {
    pub(crate) fn add(&mut self, counts: &Counts) {
        self.records += 1;
        self.length += counts.length;
        self.with.resize(counts.terms.len(), 0);
        self.saying.resize(counts.meanings.len(), 0);
        let there = |count: &usize| usize::from(*count > 0);
        add(&mut self.with, counts.terms.iter().map(there));
        add(&mut self.saying, counts.meanings.iter().map(there));
    }

    fn of_term(&self, term: usize) -> f64 {
        self.rarity(self.with.get(term).copied().unwrap_or(0))
    }

    /// Never negative, so a word every record has still counts for a little.
    fn rarity(&self, with: usize) -> f64 {
        let without = self.records.saturating_sub(with);
        ((float(without) + 0.5) / (float(with) + 0.5)).ln_1p()
    }

    /// `None` where the text has none of the words, nor enough of any.
    pub(crate) fn fit(&self, words: &Words, counts: &Counts) -> Option<Fit> {
        let average = float(self.length) / float(self.records.max(1));
        let long = 1.0 - LENGTH + LENGTH * float(counts.length) / average.max(1.0);
        let weigh = |count: usize, rarity: f64| {
            let count = float(count);
            rarity * count * (SATURATION + 1.0) / SATURATION.mul_add(long, count)
        };
        let term = |term: usize| weigh(counts.terms[term], self.of_term(term));
        let part = |part: &Part| {
            let there = part.pairs.iter().filter(|p| counts.terms[**p] > 0).count();
            // One pair alone is in half of all texts
            let spelled_nearly_so = there > 0 && there * 2 >= part.pairs.len();
            let pairs = if spelled_nearly_so {
                mean(part.pairs.iter().map(|pair| term(*pair)))
            } else {
                0.0
            };
            term(part.whole) + pairs
        };

        let score = words
            .meanings
            .iter()
            .zip(counts.meanings.iter().zip(&self.saying))
            .map(|(meaning, (count, saying))| {
                if *count > 0 {
                    // Once as it was typed and once for its parts, which are there with it
                    return 2.0 * weigh(*count, self.rarity(*saying));
                }
                meaning
                    .words
                    .iter()
                    .map(|word| mean(word.parts.iter().map(part)))
                    .fold(0.0, f64::max)
            })
            .sum();
        let matched = words
            .all()
            .filter(|word| counts.terms[word.whole] > 0)
            .map(|word| word.typed.clone())
            .collect();
        (score > 0.0).then_some(Fit { score, matched })
    }
}

/// The words in what was typed as one. Those in hiragana alone are mostly grammar (`の`,
/// `について`) and are in every text.
fn parts(word: &str) -> Vec<&str> {
    let segmenter = WordSegmenter::new_auto(WordBreakInvariantOptions::default());
    let mut start = 0;
    segmenter
        .segment_str(word)
        .iter_with_word_type()
        .filter_map(|(end, kind)| {
            let part = &word[start..end];
            start = end;
            let grammar = part.chars().all(hiragana);
            (kind.is_word_like() && !grammar).then_some(part)
        })
        .collect()
}

/// The only word in what was typed, with the kana it ends in. The segmenter takes that for a
/// word of its own: `申込み` is `申込` and `み` to it.
// AIDEV-NOTE: tried on every word of a longer text too. There the kana is grammar (`確認し`),
// and whole sentences were found first 61 % of the time, not 71 %.
fn with_ending<'a>(typed: &'a str, part: &'a str) -> &'a str {
    typed
        .find(part)
        .and_then(|start| {
            let after = start + part.len();
            let ending = typed[after..].chars().next().filter(|c| hiragana(*c))?;
            Some(&typed[start..after + ending.len_utf8()])
        })
        .unwrap_or(part)
}

const fn hiragana(c: char) -> bool {
    matches!(c, '\u{3041}'..='\u{309F}')
}

/// A Latin word has other words inside it (`nix` in `phoenix`), so it is not cut any smaller.
fn pairs(part: &str) -> Vec<String> {
    if part.is_ascii() {
        return Vec::new();
    }
    let chars: Vec<char> = part.chars().collect();
    chars.windows(2).map(|pair| pair.iter().collect()).collect()
}

fn add<I: Iterator<Item = usize>>(to: &mut [usize], counts: I) {
    for (sum, count) in to.iter_mut().zip(counts) {
        *sum += count;
    }
}

fn mean<I: ExactSizeIterator<Item = f64>>(values: I) -> f64 {
    let count = values.len().max(1);
    values.sum::<f64>() / float(count)
}

/// Counts of characters and records, all far below what an `f64` holds exactly.
#[allow(clippy::cast_precision_loss, reason = "see above")]
const fn float(count: usize) -> f64 {
    count as f64
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The texts that fit, the best first, each with the words it has whole.
    fn ranked<'a>(query: &str, texts: &[&'a str]) -> Vec<(&'a str, Vec<String>)> {
        let words = Words::parse(query);
        let mut seen = Seen::default();
        let counts: Vec<Counts> = texts.iter().map(|t| words.count(&lowercase(t))).collect();
        for counts in &counts {
            seen.add(counts);
        }
        let mut fits: Vec<(&str, Fit)> = texts
            .iter()
            .zip(&counts)
            .filter_map(|(text, counts)| Some((*text, seen.fit(&words, counts)?)))
            .collect();
        fits.sort_by(|a, b| b.1.score.total_cmp(&a.1.score));
        fits.into_iter()
            .map(|(text, fit)| (text, fit.matched))
            .collect()
    }

    fn order<'a>(query: &str, texts: &[&'a str]) -> Vec<&'a str> {
        ranked(query, texts).into_iter().map(|(t, _)| t).collect()
    }

    #[test]
    fn nothing_asked_and_nothing_there_fit_nothing() {
        assert!(Words::parse(" \u{3000} ").is_empty());
        assert!(order("歯医者", &["走った", ""]).is_empty());
        assert!(order("歯医者", &[]).is_empty());
    }

    /// Whoever asks does not know which of them the record says, so one is enough.
    #[test]
    fn any_of_several_words_is_enough_and_more_of_them_stand_above() {
        let texts = ["転居の届け", "引っ越しと転居の届け", "走った記録です"];

        assert_eq!(
            ranked("引っ越し 転居\u{3000}引越", &texts),
            vec![
                (
                    "引っ越しと転居の届け",
                    vec!["引っ越し".to_string(), "転居".to_string()]
                ),
                ("転居の届け", vec!["転居".to_string()]),
            ]
        );
    }

    /// Three ways to say one thing are not three things.
    #[test]
    fn synonyms_joined_by_a_bar_count_as_one_word() {
        let texts = [
            "転居、引っ越し、引越",
            "転居の費用",
            "走った記録です",
            "昼はカレー",
        ];

        assert_eq!(order("引っ越し 転居 引越 費用", &texts)[0], texts[0]);
        assert_eq!(
            ranked("引っ越し|転居|引越 費用｜料金", &texts),
            vec![
                ("転居の費用", vec!["転居".to_string(), "費用".to_string()]),
                (
                    "転居、引っ越し、引越",
                    vec![
                        "引っ越し".to_string(),
                        "転居".to_string(),
                        "引越".to_string()
                    ]
                ),
            ]
        );
    }

    #[test]
    fn a_bar_with_nothing_beside_it_is_nothing() {
        let texts = ["歯医者 | 内科", "走った"];

        assert!(Words::parse("| || ｜").is_empty());
        assert_eq!(order("|歯医者||", &texts), ["歯医者 | 内科"]);
    }

    #[test]
    fn a_rare_word_says_more_than_a_common_one() {
        let texts = ["会議 予算", "会議 監査", "会議 日程", "会議 人事"];

        assert_eq!(order("会議 監査", &texts)[0], "会議 監査");
    }

    #[test]
    fn a_long_text_has_to_say_it_more_often() {
        let long = format!("歯医者{}", "あいうえお".repeat(40));

        assert_eq!(order("歯医者", &[&long, "歯医者へ行く"])[0], "歯医者へ行く");
    }

    /// No blank between Japanese words, so the way it was typed is not the way it was written.
    #[test]
    fn a_word_put_together_finds_its_parts() {
        let texts = ["引っ越しの費用", "引っ越し費用", "引っ張る", "走った"];

        assert_eq!(
            ranked("引っ越し費用", &texts),
            vec![
                ("引っ越し費用", vec!["引っ越し費用".to_string()]),
                // Nothing in it is the word as it was typed, and it says so
                ("引っ越しの費用", vec![]),
            ]
        );
    }

    #[test]
    fn latin_letters_match_in_any_case_and_never_in_pieces() {
        let texts = ["Nix の flake", "nikon のレンズ"];

        assert_eq!(
            ranked("NIX", &texts),
            vec![("Nix の flake", vec!["NIX".to_string()])]
        );
        assert!(order("nixos", &texts).is_empty());
    }

    /// Its marks are in every list and every date, and say nothing.
    #[test]
    fn an_identifier_is_not_found_by_its_marks() {
        let texts = ["inc-2023-q4-011 の件", "2023-04-01 - 会議", "- 一 - 二"];

        assert_eq!(
            order("INC-2023-Q4-011", &texts),
            ["inc-2023-q4-011 の件", "2023-04-01 - 会議"]
        );
    }

    #[test]
    fn a_word_is_cut_into_the_words_in_it() {
        let cases: [(&str, &[&str]); 7] = [
            ("歯医者", &["歯医者"]),
            ("引っ越し費用", &["引っ越し", "費用"]),
            ("予算と監査について", &["予算", "監査"]),
            ("rust製", &["rust", "製"]),
            ("inc-2023-q4-011", &["inc", "2023", "q4", "011"]),
            ("について", &[]),
            ("・・・", &[]),
        ];

        for (word, expected) in cases {
            assert_eq!(parts(word), expected, "{word}");
        }
    }

    /// What people write with fewer kana one day and more the next.
    #[test]
    fn a_word_spelled_nearly_so_is_found_below_the_same_spelling() {
        let texts = ["引っ越しの日", "引越しの日取り", "引っ張る", "走った"];

        assert_eq!(
            ranked("引越し", &texts),
            vec![
                ("引越しの日取り", vec!["引越し".to_string()]),
                ("引っ越しの日", vec![]),
            ]
        );
    }

    /// Two kanji that are not next to each other in the other spelling leave the kana to find it.
    #[test]
    fn a_word_alone_is_looked_for_with_the_kana_it_ends_in() {
        let cases = [
            ("申込み", "申込", "申込み"),
            ("申込", "申込", "申込"),
            ("rustで", "rust", "rustで"),
            ("rust・", "rust", "rust"),
        ];

        for (typed, part, expected) in cases {
            assert_eq!(parts(typed), [part], "{typed}");
            assert_eq!(with_ending(typed, part), expected, "{typed}");
        }
        assert_eq!(
            order("申込み", &["申し込みの日", "走った"]),
            ["申し込みの日"]
        );
    }

    /// Asked as one would ask a person. The grammar of it is in every text.
    #[test]
    fn a_whole_sentence_finds_what_it_is_about() {
        let texts = [
            "それについては、どこかに書いた",
            "キーボードの設定。親指のキー",
            "昼はカレー",
        ];

        assert_eq!(
            order("キーボードの設定について書いたのはどこ", &texts)[0],
            "キーボードの設定。親指のキー"
        );
    }

    /// The excerpt is cut there. `会議` is in all of them and shows nothing.
    #[test]
    fn the_telling_word_is_the_rarest_one_that_is_there_whole() {
        let words = Words::parse("会議 監査役");
        let mut seen = Seen::default();
        for text in ["会議 監査役", "会議 日程", "監査の日"] {
            seen.add(&words.count(text));
        }

        let telling = |text: &str| words.telling(&words.count(text), &seen);

        assert_eq!(telling("会議 監査役"), Some("監査役"));
        assert_eq!(telling("会議 日程"), Some("会議"));
        assert_eq!(telling("監査の日"), Some("監査"));
        assert_eq!(telling("走った"), None);
    }

    /// The figure goes out as it is, and is compared.
    #[test]
    fn a_score_is_a_finite_number_above_nothing() {
        for query in ["あ", "あ い う", "ああああ", "a1あ"] {
            for text in ["", "あ", "ああああああああ", "a1", "い"] {
                let words = Words::parse(query);
                let counts = words.count(text);
                let mut seen = Seen::default();
                seen.add(&counts);
                if let Some(fit) = seen.fit(&words, &counts) {
                    assert!(fit.score.is_finite() && fit.score > 0.0, "{query} {text}");
                }
            }
        }
    }
}
