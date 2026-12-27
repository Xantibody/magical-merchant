//! How often a sync that reads for long is worth a word.

use std::time::{Duration, Instant};

use super::SyncProgress;

/// Lets a report through when enough time has gone by since the last one. Entries are read
/// faster than a screen or a terminal is worth redrawing.
#[derive(Debug)]
pub struct Pace {
    every: Duration,
    last: Option<Instant>,
}

impl Pace {
    #[must_use]
    pub const fn new(every: Duration) -> Self {
        Self { every, last: None }
    }

    /// Whether to tell this one. The first always goes, and so does the one that says all is
    /// read: the count must not stop short of its end.
    pub fn lets_through(&mut self, progress: SyncProgress, now: Instant) -> bool {
        let through = progress.done == progress.total
            || self
                .last
                .is_none_or(|last| now.duration_since(last) >= self.every);
        if through {
            self.last = Some(now);
        }
        through
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_first_and_the_last_are_told_and_the_ones_between_at_a_pace() {
        let start = Instant::now();
        let mut pace = Pace::new(Duration::from_millis(100));

        let told: Vec<usize> = (0..=50)
            .filter(|&done| {
                let now = start + Duration::from_millis(30) * u32::try_from(done).unwrap();
                pace.lets_through(SyncProgress { done, total: 50 }, now)
            })
            .collect();

        assert_eq!(told, [0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40, 44, 48, 50]);
    }
}
