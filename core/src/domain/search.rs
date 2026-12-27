//! Finding a record by its words, across Scrawl, Notes and Codexes.

#[cfg(feature = "search-by-score")]
mod by_score;
pub(crate) mod field;
#[cfg(feature = "search-by-score")]
mod score;

#[cfg(feature = "search-by-score")]
pub use by_score::{HitOrder, ScoredHit, ScoredHits, search_by_score};
pub use field::{HitKind, SearchFilter, SearchHit, search_all, search_records};
