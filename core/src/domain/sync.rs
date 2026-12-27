//! Sync over an S3-compatible bucket: the tree under `data/` against the change log there.
//!
//! No server takes part: each device reads what the others wrote, brings both sides
//! together itself and adds its own changes to the end of the log. The app and the CLI's
//! `sync` run the same code (`log.rs`), and only one of them at a time.

pub mod conflict_copy;
pub mod merge;
pub mod progress;
mod result;
pub mod scan;

// Only the parts that speak HTTP sit behind the feature. The Android JNI build and the
// MCP-only CLI need neither reqwest nor keyring, so the default does not pull them in.
#[cfg(feature = "sync-client")]
pub mod base;
#[cfg(feature = "sync-client")]
pub mod catch_up;
#[cfg(feature = "sync-client")]
pub mod connect;
#[cfg(feature = "sync-client")]
pub mod connection;
#[cfg(feature = "sync-client")]
pub mod entry;
#[cfg(feature = "sync-client")]
pub mod key;
#[cfg(feature = "sync-client")]
mod lock;
#[cfg(feature = "sync-client")]
pub mod log;
#[cfg(feature = "sync-client")]
mod repair;
#[cfg(feature = "sync-client")]
pub mod settings;
#[cfg(feature = "sync-client")]
pub mod storage;

pub use result::{SyncIssue, SyncProgress, SyncResult};
