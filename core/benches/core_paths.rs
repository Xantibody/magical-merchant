//! Measures the core paths that run on each UI action. The functions here are called from
//! Tauri commands, directly or (the scan) through the sync engine, so they are the perceived
//! latency as is.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    missing_debug_implementations
)]

mod fixture;

use criterion::{BenchmarkId, Criterion, Throughput, criterion_group, criterion_main};
use std::hint::black_box;

use magical_merchant_core::domain::sync::scan::scan_local_files;
use magical_merchant_core::{
    HitKind, SearchFilter, count_tags, find_backlinks, list_notes, list_scrawl_dates, read_scrawl,
    read_scrawl_days, search_records,
};

fn search(c: &mut Criterion) {
    let tmp = fixture::build();
    let base = tmp.path();

    let anything = SearchFilter::default();
    let mut group = c.benchmark_group("search_records");
    group.throughput(Throughput::Elements(
        u64::try_from(fixture::DAYS).unwrap() * u64::try_from(fixture::ENTRIES_PER_DAY).unwrap(),
    ));
    for (label, needle) in [
        ("miss", fixture::MISS_NEEDLE),
        ("rare", fixture::RARE_NEEDLE),
        ("common", fixture::COMMON_NEEDLE),
    ] {
        group.bench_with_input(BenchmarkId::from_parameter(label), needle, |b, needle| {
            b.iter(|| search_records(black_box(base), black_box(needle), &[], &anything).unwrap());
        });
    }
    group.finish();
}

/// Runs every time a note is opened. It has no index and scans the full text each time, as
/// `search_records` does, so both hit the same ceiling: measure them together.
fn backlinks(c: &mut Criterion) {
    let tmp = fixture::build();
    let base = tmp.path();
    let target = fixture::backlink_target();

    c.bench_function("find_backlinks", |b| {
        b.iter(|| find_backlinks(black_box(base), black_box(&target)).unwrap());
    });
}

/// What is read with no needle to stop early on: the tags in use, which the search field and
/// the tag suggestions ask for as they open, and the records of one kind, asked for when that
/// kind alone is chosen in the field.
fn without_a_needle(c: &mut Criterion) {
    let tmp = fixture::build();
    let base = tmp.path();

    c.bench_function("count_tags", |b| {
        b.iter(|| count_tags(black_box(base)).unwrap());
    });
    // What the Tauri command serializes and the webview parses, printed once because
    // criterion has no column for it
    let tags = count_tags(base).unwrap();
    eprintln!(
        "payload: count_tags {} bytes ({} tags)",
        serde_json::to_string(&tags).unwrap().len(),
        tags.len()
    );

    let notes_only = SearchFilter {
        kind: Some(HitKind::Note),
        ..SearchFilter::default()
    };
    c.bench_function("search_records/kind_note", |b| {
        b.iter(|| search_records(black_box(base), "", &[], black_box(&notes_only)).unwrap());
    });
}

fn listing(c: &mut Criterion) {
    let tmp = fixture::build();
    let base = tmp.path();

    c.bench_function("list_notes", |b| {
        b.iter(|| list_notes(black_box(base)).unwrap());
    });

    c.bench_function("list_scrawl_dates", |b| {
        b.iter(|| list_scrawl_dates(black_box(base)).unwrap());
    });

    // The newest 14 days one at a time, as the Scrawl tab read them before it had one call.
    let dates = fixture::recent_dates();
    c.bench_function("read_scrawl_recent_14", |b| {
        b.iter(|| {
            for date in &dates {
                black_box(read_scrawl(black_box(base), *date).unwrap());
            }
        });
    });

    // What the Scrawl tab reads right after start: the date list and the newest 14 days.
    c.bench_function("read_scrawl_days/14", |b| {
        b.iter(|| read_scrawl_days(black_box(base), 14, &[]).unwrap());
    });
}

fn sync_scan(c: &mut Criterion) {
    let tmp = fixture::build();
    let base = tmp.path();

    c.bench_function("scan_local_files", |b| {
        b.iter(|| scan_local_files(black_box(base)).unwrap());
    });
}

criterion_group!(
    benches,
    search,
    backlinks,
    without_a_needle,
    listing,
    sync_scan
);
criterion_main!(benches);
