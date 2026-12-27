//! Finding a record by its words, across Scrawl, Notes and Codexes.

pub(crate) mod field;

pub use field::{HitKind, SearchFilter, SearchHit, search_all, search_records};
