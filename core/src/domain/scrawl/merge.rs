//! Two copies of one day, brought back together over the one both started from.

use std::collections::{HashMap, HashSet};

use super::day::DayLog;
use super::entry::scrawl_entry_time;

/// One record with its device spelled out, and how many records alike in every character
/// came before it that day.
type Record = (String, usize);

/// The day that holds what both sides did to it. Empty when nothing is left of it, `None`
/// when one of the three cannot be read exactly.
///
/// A record is never edited, only added and deleted, so there is no conflict to report:
/// a record stays unless one side deleted it. Lines of ours keep their bytes, and those
/// of theirs go in among them by time.
pub(crate) fn merge(base: &str, ours: &str, theirs: &str) -> Option<String> {
    let base: HashSet<Record> = records(&DayLog::parse_exact(base)?).into_iter().collect();
    let mut day = DayLog::parse_exact(ours)?;
    let their_day = DayLog::parse_exact(theirs)?;
    let our_records = records(&day);
    let their_records = records(&their_day);
    let on_ours: HashSet<&Record> = our_records.iter().collect();
    let on_theirs: HashSet<&Record> = their_records.iter().collect();

    let kept = std::mem::take(day.entries_mut())
        .into_iter()
        .zip(&our_records)
        .filter(|(_, record)| on_theirs.contains(record) || !base.contains(*record));
    let mut arriving = their_day
        .entries()
        .iter()
        .zip(&their_records)
        .filter(|(_, record)| !on_ours.contains(record) && !base.contains(*record))
        .map(|(entry, _)| entry)
        .peekable();

    for (entry, _) in kept {
        let time = scrawl_entry_time(&entry);
        while let Some(earlier) = arriving.next_if(|other| scrawl_entry_time(other) < time) {
            day.adopt(earlier, &their_day);
        }
        day.entries_mut().push(entry);
    }
    for entry in arriving {
        day.adopt(entry, &their_day);
    }

    if day.is_empty() {
        return Some(String::new());
    }
    day.render().ok()
}

fn records(day: &DayLog) -> Vec<Record> {
    let mut seen: HashMap<String, usize> = HashMap::new();
    day.signed()
        .into_iter()
        .map(|line| {
            let count = seen.entry(line.clone()).or_default();
            *count += 1;
            (line, *count)
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::merge;
    use crate::domain::device::{Context, Location, Source};
    use crate::domain::scrawl::day::DayLog;
    use crate::utils::clock::WallClock;

    fn at(hour: u32) -> WallClock {
        WallClock::new(2026, 4, 30, hour, 0, 0).unwrap()
    }

    fn mac() -> Context {
        Context {
            battery: Some(56),
            os: "macos".to_string(),
            arch: "aarch64".to_string(),
            hostname: Some("MacBook".to_string()),
            ..Context::default()
        }
    }

    fn phone() -> Context {
        Context {
            battery: Some(30),
            os: "android".to_string(),
            arch: "aarch64".to_string(),
            // serde_json reads this latitude back as 25.370319214563818
            location: Some(Location {
                latitude: 25.370_319_214_563_814,
                longitude: 139.5,
            }),
            ..Context::default()
        }
    }

    fn day(records: &[(u32, &str, &Context)]) -> String {
        added("", records)
    }

    /// `day` with more records, the way capture adds them.
    fn added(day: &str, records: &[(u32, &str, &Context)]) -> String {
        let mut log = DayLog::parse(day);
        for (hour, text, context) in records {
            log.push(text, at(*hour), context, Some(Source::App));
        }
        log.render().unwrap()
    }

    /// `day` without the record at `index`, the way deleting one leaves it.
    fn without(day: &str, index: usize) -> String {
        let mut log = DayLog::parse(day);
        log.entries_mut().remove(index);
        log.render().unwrap()
    }

    fn records(day: &str) -> Vec<String> {
        DayLog::parse(day).expanded()
    }

    #[test]
    fn records_added_on_both_sides_are_all_kept_in_time_order() {
        let base = day(&[(8, "shared", &mac())]);
        let ours = added(&base, &[(9, "desk", &mac()), (21, "night", &mac())]);
        let theirs = added(&base, &[(12, "train", &mac())]);

        let merged = merge(&base, &ours, &theirs).unwrap();

        assert_eq!(
            merged,
            day(&[
                (8, "shared", &mac()),
                (9, "desk", &mac()),
                (12, "train", &mac()),
                (21, "night", &mac()),
            ])
        );
    }

    /// Each device numbers the devices of the day in the order it met them, so the same
    /// number means another device in the other copy.
    #[test]
    fn a_record_keeps_the_device_that_wrote_it() {
        let ours = day(&[(9, "desk", &mac())]);
        let theirs = day(&[(8, "train", &phone())]);

        let merged = merge("", &ours, &theirs).unwrap();

        assert_eq!(
            records(&merged),
            [records(&theirs), records(&ours)].concat()
        );
    }

    /// The end of a line is a record of its moment. Only the device's number may change.
    #[test]
    fn a_line_from_the_other_side_changes_in_nothing_but_the_device_number() {
        let ours = day(&[(9, "desk", &mac())]);
        let theirs = day(&[(8, "train", &phone())]);
        let line = theirs.lines().last().unwrap();
        assert!(line.contains("25.370319214563814"), "{line}");
        assert!(line.contains("\"d\":1"), "{line}");

        let merged = merge("", &ours, &theirs).unwrap();

        assert!(
            merged.contains(&line.replace("\"d\":1", "\"d\":2")),
            "{merged}"
        );
    }

    /// What someone writes can look like the end of a line. The number is the one in the
    /// JSON, however that JSON is spaced and whatever else it holds.
    #[test]
    fn a_body_that_reads_like_a_device_number_is_not_touched() {
        let ours = day(&[(9, "desk", &mac())]);
        let theirs = "---\ndevices:\n- os: android\n---\n\n\
            - [08:00:00] remember \"d\":1 {\"in\":{\"d\":1}, \"d\": 1, \"on\":{\"d\":1}}\n";

        let merged = merge("", &ours, theirs).unwrap();

        assert!(
            merged.contains(
                "- [08:00:00] remember \"d\":1 {\"in\":{\"d\":1}, \"d\": 2, \"on\":{\"d\":1}}\n"
            ),
            "{merged}"
        );
        assert!(merged.contains("- os: android\n"), "{merged}");
    }

    /// A newer build may write a key this one does not know. Two lines that differ only
    /// there are two records, though they read the same here.
    #[test]
    fn records_that_differ_in_an_unknown_key_are_both_kept() {
        let line = |mood: &str| format!("- [08:00:00] same {{\"mood\":\"{mood}\",\"d\":1}}\n");
        let day = |lines: &str| format!("---\ndevices:\n- os: macos\n---\n\n{lines}");
        let (calm, tired) = (day(&line("calm")), day(&line("tired")));

        assert_eq!(
            merge("", &calm, &tired).unwrap(),
            day(&(line("calm") + &line("tired")))
        );
        assert_eq!(merge(&calm, &calm, &tired).unwrap(), tired);
    }

    #[test]
    fn a_record_deleted_on_either_side_does_not_come_back() {
        let base = day(&[
            (8, "first", &mac()),
            (9, "second", &mac()),
            (10, "third", &mac()),
        ]);
        let ours = added(&without(&base, 0), &[(11, "ours", &mac())]);
        let theirs = without(&base, 1);

        let merged = merge(&base, &ours, &theirs).unwrap();

        assert_eq!(merged, day(&[(10, "third", &mac()), (11, "ours", &mac())]));
    }

    #[test]
    fn a_day_with_every_record_deleted_is_empty() {
        let base = day(&[(8, "first", &mac()), (9, "second", &mac())]);

        assert_eq!(
            merge(&base, &without(&base, 0), &without(&base, 1)),
            Some(String::new())
        );
    }

    /// The first sync of two devices has no version both agreed on.
    #[test]
    fn a_record_both_sides_already_hold_is_kept_once() {
        let shared = day(&[(8, "shared", &mac())]);
        let ours = added(&shared, &[(9, "ours", &mac())]);
        let theirs = added(&shared, &[(10, "theirs", &mac())]);

        assert_eq!(
            merge("", &ours, &theirs).unwrap(),
            added(&ours, &[(10, "theirs", &mac())])
        );
    }

    #[test]
    fn two_records_alike_in_every_character_are_two_records() {
        let base = day(&[(8, "+1", &mac()), (8, "+1", &mac())]);
        let ours = added(&base, &[(9, "ours", &mac())]);
        let theirs = without(&base, 0);

        assert_eq!(
            merge(&base, &ours, &theirs).unwrap(),
            day(&[(8, "+1", &mac()), (9, "ours", &mac())])
        );
    }

    #[test]
    fn a_body_of_several_lines_moves_as_one_record() {
        let ours = day(&[(8, "ours", &mac()), (10, "later", &mac())]);
        let theirs = day(&[(9, "one\ntwo\n\nthree", &mac())]);

        assert_eq!(
            merge("", &ours, &theirs).unwrap(),
            day(&[
                (8, "ours", &mac()),
                (9, "one\ntwo\n\nthree", &mac()),
                (10, "later", &mac()),
            ])
        );
    }

    /// Lines from before the time prefix hold their place instead of moving to an end.
    #[test]
    fn a_line_without_a_time_stays_where_its_own_side_had_it() {
        let ours = "- [old] ours\n- [09:00:00] desk\n";
        let theirs = "- [08:00:00] train\n- [old] theirs\n- [10:00:00] home\n";

        assert_eq!(
            merge("", ours, theirs).unwrap(),
            "- [old] ours\n- [08:00:00] train\n- [old] theirs\n- [09:00:00] desk\n- [10:00:00] home\n"
        );
    }

    /// A number is only as good as the list it counts in. Without that list a merge would
    /// hand the line to whichever device comes to hold the number.
    #[test]
    fn a_day_whose_devices_cannot_be_read_is_not_merged() {
        let whole = day(&[(8, "desk", &mac())]);
        let unlisted = "- [09:00:00] whose? {\"battery\":80,\"d\":1}\n";
        let broken = "---\ndevices: [\n---\n\n- [09:00:00] whose?\n";

        for damaged in [unlisted, broken] {
            assert_eq!(merge("", &whole, damaged), None, "theirs: {damaged}");
            assert_eq!(merge("", damaged, &whole), None, "ours: {damaged}");
            assert_eq!(merge(damaged, &whole, &whole), None, "base: {damaged}");
        }
    }
}
