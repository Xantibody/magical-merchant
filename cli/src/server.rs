use std::path::{Path, PathBuf};

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as B64;
use magical_merchant_core::domain::device::{PlaceCache, place_key, place_names, visited_places};
use magical_merchant_core::domain::note::read_note_section;
use magical_merchant_core::domain::search::{HitKind, HitOrder, SearchFilter, search_by_score};
use magical_merchant_core::utils::clock::{Day, Stamp};
use magical_merchant_core::utils::frontmatter;
use magical_merchant_core::{
    DRAFT, GlyphFormat, GlyphName, NoteFilename, NoteKind, OpenedNote, Provenance, Revision,
    ScrawlEntry, Source, parse_scrawl_entry,
};
use rmcp::handler::server::tool::ToolRouter;
use rmcp::handler::server::wrapper::{Json, Parameters};
use rmcp::model::{
    CallToolRequestParams, CallToolResponse, ListToolsResult, PaginatedRequestParams,
    ServerCapabilities, ServerConfig,
};
use rmcp::service::RequestContext;
use rmcp::{ErrorData, RoleServer, ServerHandler, schemars, tool, tool_router};
use serde::Deserialize;

use crate::output::{
    AddedScrawlOutput, CodexDiffOutput, CodexVersionInfo, CodexVersionOutput, CodexVersionsOutput,
    ContextInfo, CreatedNoteOutput, EntryInfo, GlyphListOutput, HistoryOutput,
    HistoryVersionOutput, NoteDetailsOutput, NoteListOutput, NoteOutput, NoteSectionOutput,
    PlaceInfo, PlacesOutput, PromotedOutput, RestoredVersionOutput, SavedGlyphOutput,
    ScoredSearchOutput, ScrawlDatesOutput, ScrawlOutput, SearchOutput, SyncOutput, TagInfo,
    TagsOutput, TemplateListOutput, TemplateOutput, UpdatedNoteOutput,
};
use crate::{notes, scrawl, sync};

/// Cap on how many entries one range read returns.
///
/// A journal piles up over years, so an unbounded read lets a single call use up the
/// model's context.
const DEFAULT_LIMIT: usize = 500;

/// How many hits a search returns unless asked for more. The best ones come first, so what
/// is past these is rarely worth the context it takes.
const DEFAULT_HITS: usize = 20;
const MAX_HITS: usize = 100;

/// The opening of the instructions. Only this part differs between the two launches.
///
/// A writable launch that calls itself "Read-only" makes the client not write even though
/// the tools are listed: the instructions are read before the tool list, and that is where
/// it is decided.
const READ_ONLY_OPENING: &str = "Read-only access to";
const WRITABLE_OPENING: &str = "Read and write access to";

const INSTRUCTIONS_BODY: &str = " a Magical Merchant journal: \
a Scrawl of timestamped entries (one file per day), Notes (Markdown \
files) and Codexes (Notes that grow and keep the versions committed on \
them). Every record carries the device state at the moment it was written: \
local time, GPS coordinates when available, battery, network, and which \
device wrote it. Use `read_scrawl_range` to pull entries for a period, \
`list_places` to see where records were written, and `search` to find records \
by words, the best match first: it knows no synonyms, so join every way the \
thing may have been written by `|`. Where a hit names a `heading`, \
`read_note_section` reads that part alone. \
Scrawl times are the device's local wall-clock time without a UTC offset; \
note times are RFC 3339 with the offset. Bodies may contain `:name:` \
shortcodes that the app renders as user-registered images (glyphs); \
`list_glyphs` gives the vocabulary, and an unregistered `:name:` stays \
literal text. A Codex is read with `read_note` like a Note; \
`list_codex_versions`, `read_codex_version` and `diff_codex_versions` show \
its committed versions.";

/// The closing of a writable launch. It names write tools, so a read-only launch must not
/// send it: the instructions are read first, and a client would go looking for them.
const WRITABLE_CLOSING: &str = " Every overwrite first saves a copy that `restore_note` \
can bring back; the newest 20 copies of each note are kept. A version of a Codex is \
its owner's mark of 'this far': commit one only when asked to, never as a step after \
an edit. What was written on another device is here only after a `sync`.";

/// Write tools are listed only when they are asked for.
///
/// If the public app's MCP could write by default, a setup meant to be read-only would
/// rewrite the journal.
// AIDEV-NOTE: the two history tools only read, and stay here on purpose. Those copies are a
// local undo for writes made through this server, so they mean nothing without it. Codex
// versions are part of the document, so reading them needs no flag. No tool deletes one.
const WRITE_TOOLS: [&str; 14] = [
    "create_note",
    "create_codex",
    "promote_to_codex",
    "edit_note",
    "update_note",
    "update_note_details",
    "add_scrawl",
    "list_note_history",
    "read_note_history",
    "restore_note",
    "commit_codex_version",
    "restore_codex_version",
    "save_glyph",
    "sync",
];

pub(crate) struct McpServer {
    data_dir: PathBuf,
    locale: String,
    /// The instructions sent to the client. Chosen at startup so they cannot disagree
    /// with the tools that are listed.
    instructions: String,
    tool_router: ToolRouter<Self>,
}

impl McpServer {
    pub(crate) fn new(data_dir: PathBuf, locale: String, allow_write: bool) -> Self {
        let mut tool_router = Self::tool_router();
        if !allow_write {
            // Hide them rather than refuse. A tool that is listed but refused every time
            // gives the model no use other than trying again
            for name in WRITE_TOOLS {
                tool_router.remove_route(name);
            }
        }
        let (opening, closing) = if allow_write {
            (WRITABLE_OPENING, WRITABLE_CLOSING)
        } else {
            (READ_ONLY_OPENING, "")
        };
        Self {
            data_dir,
            locale,
            instructions: format!("{opening}{INSTRUCTIONS_BODY}{closing}"),
            tool_router,
        }
    }

    fn places(&self) -> PlaceCache {
        place_names::load(&self.data_dir)
    }

    fn place_name(&self, cache: &PlaceCache, latitude: f64, longitude: f64) -> Option<String> {
        cache
            .lookup(&self.locale, &place_key(latitude, longitude))
            .map(str::to_string)
    }

    /// One entry as an agent reads it, its place named from the cache.
    fn entry_info(
        &self,
        cache: &PlaceCache,
        date: &str,
        index: usize,
        entry: ScrawlEntry,
    ) -> EntryInfo {
        let place = entry
            .context
            .location
            .as_ref()
            .and_then(|l| self.place_name(cache, l.latitude, l.longitude));
        EntryInfo::new(date, index, entry, place)
    }

    fn day_entries(&self, cache: &PlaceCache, date: Day) -> Result<Vec<EntryInfo>, String> {
        let formatted = date.ymd();
        let lines =
            magical_merchant_core::read_scrawl(&self.data_dir, date).map_err(|e| e.to_string())?;
        Ok(lines
            .iter()
            .enumerate()
            .map(|(index, line)| {
                self.entry_info(cache, &formatted, index, parse_scrawl_entry(line))
            })
            .collect())
    }
}

/// The CLI creates through the same functions, so without naming the source a note written
/// by an agent cannot be told from one written by hand.
fn by_agent() -> Provenance<'static> {
    Provenance {
        source: Some(Source::Mcp),
        ..Provenance::default()
    }
}

fn created(note: Option<NoteFilename>) -> Result<Json<CreatedNoteOutput>, String> {
    let filename = note.ok_or_else(|| "body is empty".to_string())?;
    Ok(Json(CreatedNoteOutput {
        filename: filename.as_str().to_string(),
    }))
}

// --- Parameter types ---

#[derive(Deserialize, schemars::JsonSchema)]
pub(crate) struct FilenameParam {
    /// The note filename, e.g. `20260320_143045.md`
    filename: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
pub(crate) struct SectionParam {
    /// The note filename, e.g. `20260320_143045.md`
    filename: String,
    /// The way to the heading, outermost first, as `search` returned it: `Moving > Costs`
    heading: String,
}

#[derive(Clone, Copy, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "lowercase")]
pub(crate) enum KindParam {
    Scrawl,
    Note,
    Codex,
}

impl From<KindParam> for HitKind {
    fn from(kind: KindParam) -> Self {
        match kind {
            KindParam::Scrawl => Self::Scrawl,
            KindParam::Note => Self::Note,
            KindParam::Codex => Self::Codex,
        }
    }
}

#[derive(Clone, Copy, Default, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "lowercase")]
pub(crate) enum OrderParam {
    #[default]
    Score,
    Newest,
}

impl From<OrderParam> for HitOrder {
    fn from(order: OrderParam) -> Self {
        match order {
            OrderParam::Score => Self::Score,
            OrderParam::Newest => Self::Newest,
        }
    }
}

#[derive(Default, Deserialize, schemars::JsonSchema)]
pub(crate) struct QueryParam {
    /// Words separated by blanks. A record needs only one of them, and more of them rank it
    /// higher. It is a match of words, not of meaning, so join synonyms and other spellings of
    /// one thing by `|`, which counts them as one word: `引っ越し|転居|引越 費用|料金`. Case is
    /// ignored. May be empty when any of `tags`, `kind`, `from` or `to` is given
    query: String,
    /// Only records carrying every one of these `#tags` (with or without the `#`,
    /// case-insensitive). With an empty `query`, lists every record carrying them
    #[serde(default)]
    tags: Vec<String>,
    /// Only records of this kind
    kind: Option<KindParam>,
    /// First day, inclusive, YYYY-MM-DD
    from: Option<String>,
    /// Last day, inclusive, YYYY-MM-DD
    to: Option<String>,
    /// `score` (the default) puts the best match first; `newest` the latest record, for
    /// "when was the last time"
    #[serde(default)]
    order: OrderParam,
    /// Maximum number of hits (default 20, at most 100)
    limit: Option<usize>,
}

#[derive(Deserialize, schemars::JsonSchema)]
pub(crate) struct DateParam {
    /// The day to read, in YYYY-MM-DD format
    date: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
pub(crate) struct RangeParam {
    /// First day to read, inclusive, YYYY-MM-DD
    from: String,
    /// Last day to read, inclusive, YYYY-MM-DD
    to: String,
    /// Only entries whose text carries this `#tag` (without the `#`)
    tag: Option<String>,
    /// Maximum number of entries to return (default 500)
    limit: Option<usize>,
}

#[derive(Default, Deserialize, schemars::JsonSchema)]
pub(crate) struct CreateNoteParam {
    /// Markdown body. The first line should be a `# Title` heading — that is
    /// the note's title. Fenced `mermaid` code blocks render as diagrams;
    /// `[[YYYYMMDD_HHMMSS]]` links another note by filename stem; `:name:`
    /// renders a registered glyph image (see `list_glyphs` for the names).
    body: String,
    /// Tags to record in the frontmatter (without the `#`). Tags written as
    /// `#tag` in the body are picked up automatically.
    tags: Option<Vec<String>>,
    /// When it was written, for a record from somewhere else: RFC 3339 with the
    /// offset it was written in, e.g. `2019-05-04T12:00:00+09:00`. It becomes the
    /// filename, which never changes. Leave it out for something new.
    time: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
pub(crate) struct CreateCodexParam {
    /// Markdown body, written as for `create_note`. The first line should be a
    /// `# Title` heading.
    body: String,
    /// Tags to record in the frontmatter (without the `#`). Tags written as
    /// `#tag` in the body are picked up automatically.
    tags: Option<Vec<String>>,
}

#[derive(Deserialize, schemars::JsonSchema)]
pub(crate) struct AddScrawlParam {
    /// The entry; it is appended to today with the current time. `#tag` and
    /// `:name:` work as in a note. Entries cannot be edited or removed from
    /// here, so write it once.
    text: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
pub(crate) struct UpdateNoteParam {
    /// The note filename, e.g. `20260320_143045.md`
    filename: String,
    /// The complete new Markdown body; replaces the old one. The frontmatter
    /// (creation time, tags, device context) is preserved by the server.
    /// `:name:` renders a registered glyph image (see `list_glyphs`).
    body: String,
    /// The `revision` that `read_note` returned. When given, the write is
    /// refused if the note changed since that read, so an edit made in the
    /// app or elsewhere in the meantime is not silently overwritten.
    revision: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
pub(crate) struct EditNoteParam {
    /// The note filename, e.g. `20260320_143045.md`
    filename: String,
    /// The text to replace, exactly as `read_note` returned it, line breaks
    /// included. It must be in the body once; when it is there more often, pass
    /// more of what is around it.
    old_text: String,
    /// What to put in its place. Empty takes the text out. To add a line, pass
    /// the line next to it as `old_text` and both here.
    new_text: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
pub(crate) struct UpdateDetailsParam {
    /// The note filename, e.g. `20260320_143045.md`
    filename: String,
    /// The time it was really written, RFC 3339 with the offset, e.g.
    /// `2019-05-04T12:00:00+09:00`. Leave it out to keep the one it has.
    time: Option<String>,
    /// Tags to add to the frontmatter (with or without the `#`)
    #[serde(default)]
    add_tags: Vec<String>,
    /// Tags to take out of the frontmatter, ignoring case. One written as
    /// `#tag` in the body stays until the body is edited.
    #[serde(default)]
    remove_tags: Vec<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
pub(crate) struct SaveGlyphParam {
    /// The glyph name: lowercase letters, digits, `_`, `+`, `-`; starts with
    /// a letter or digit; at most 32 characters. Bodies refer to it as
    /// `:name:`. Saving an existing name replaces its image.
    name: String,
    /// `png` or `svg`
    format: String,
    /// The image bytes, standard base64. At most 256 KiB decoded.
    data_base64: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
pub(crate) struct HistoryParam {
    /// The note filename, e.g. `20260320_143045.md`
    filename: String,
    /// A snapshot id from `list_note_history`, or from the tool that made the change
    id: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
pub(crate) struct RestoreNoteParam {
    /// The note filename, e.g. `20260320_143045.md`
    filename: String,
    /// A snapshot id from `list_note_history`, or from the tool that made the change
    id: String,
    /// The `revision` that `read_note` or `read_note_history` returned for the
    /// note as it stands now. When given, the restore is refused if the note
    /// changed since that read, so an edit made in the app in the meantime is
    /// not silently thrown away.
    revision: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
pub(crate) struct VersionParam {
    /// The Codex filename, e.g. `20260320_143045.md`
    filename: String,
    /// A version id from `list_codex_versions`
    id: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
pub(crate) struct CommitVersionParam {
    /// The Codex filename, e.g. `20260320_143045.md`
    filename: String,
    /// One line on what this version is, shown beside it in the history. May be
    /// left out.
    message: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
pub(crate) struct RestoreVersionParam {
    /// The Codex filename, e.g. `20260320_143045.md`
    filename: String,
    /// A version id from `list_codex_versions`
    id: String,
    /// The `revision` that `read_note` returned. When given, the restore is
    /// refused if the draft changed since that read.
    revision: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
pub(crate) struct DiffParam {
    /// The Codex filename, e.g. `20260320_143045.md`
    filename: String,
    /// The version id on the old side
    from: String,
    /// The version id on the new side. Leave it out (or pass `draft`) to compare
    /// with the current body
    to: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
pub(crate) struct TemplateParam {
    /// The template filename, e.g. `daily.md`
    filename: String,
}

fn parse_date(text: &str) -> Result<Day, String> {
    Day::parse_ymd(text).map_err(|e| format!("Invalid date '{text}': {e}"))
}

/// Both ends of a period, either of which may be open.
fn parse_period(
    from: Option<&str>,
    to: Option<&str>,
) -> Result<(Option<Day>, Option<Day>), String> {
    let from = from.map(parse_date).transpose()?;
    let to = to.map(parse_date).transpose()?;
    match (from, to) {
        (Some(from), Some(to)) if from > to => Err(format!("'from' ({from}) is after 'to' ({to})")),
        period => Ok(period),
    }
}

/// A time with no offset is refused rather than read in this machine's: the server may run
/// in another time zone than the one the record was written in.
fn parse_time(text: &str) -> Result<Stamp, String> {
    Stamp::parse_strict(text).map_err(|e| {
        format!(
            "Invalid time '{text}': {e}. Pass RFC 3339 with the offset it was written in, e.g. 2019-05-04T12:00:00+09:00"
        )
    })
}

fn parse_filename(text: &str) -> Result<NoteFilename, String> {
    NoteFilename::parse(text).map_err(|e| e.to_string())
}

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

#[tool_router]
impl McpServer {
    #[tool(
        name = "list_notes",
        description = "List all notes, newest first, with their tags, a short preview, and where they came from. `kind` is `codex` for a document that grows and keeps versions"
    )]
    fn list_notes(&self) -> Result<Json<NoteListOutput>, String> {
        let notes = magical_merchant_core::list_notes(&self.data_dir).map_err(err)?;
        Ok(Json(NoteListOutput {
            notes: notes.into_iter().map(Into::into).collect(),
        }))
    }

    #[tool(
        name = "read_note",
        description = "Read a note by filename: its metadata (time, tags, device context) and the Markdown body"
    )]
    fn read_note(
        &self,
        Parameters(param): Parameters<FilenameParam>,
    ) -> Result<Json<NoteOutput>, String> {
        let filename = parse_filename(&param.filename)?;
        // Broken frontmatter still returns the body, with `meta` empty. The list does the
        // same: metadata that cannot be read is no reason to hide the body as well.
        let OpenedNote {
            kind,
            body,
            revision,
            meta,
        } = magical_merchant_core::open_note(&self.data_dir, &filename).map_err(err)?;
        let cache = self.places();
        let context = meta.as_ref().and_then(|m| m.context.as_ref()).map(|ctx| {
            let place = ctx
                .location
                .as_ref()
                .and_then(|l| self.place_name(&cache, l.latitude, l.longitude));
            ContextInfo::from_context(ctx, place)
        });
        let (time, updated, tags, origin, template, view, source) = meta.map_or_else(
            || (None, None, Vec::new(), None, None, None, None),
            |m| {
                (
                    Some(m.time.rfc3339()),
                    m.updated.map(|t| t.rfc3339()),
                    m.tags,
                    m.origin,
                    m.template,
                    m.view,
                    m.source,
                )
            },
        );
        Ok(Json(NoteOutput {
            filename: filename.as_str().to_string(),
            kind: kind.as_str().to_string(),
            time,
            updated,
            // Merge by the same rule as the list. Showing only the frontmatter tags or only
            // the body tags makes one note claim different tags in the list and on its own.
            tags: magical_merchant_core::domain::tags::tag::merge(tags, &body),
            origin,
            template,
            view,
            source,
            context,
            revision: revision.to_string(),
            body,
        }))
    }

    #[tool(
        name = "backlinks",
        description = "List the notes and scrawl entries that link to a note with [[filename-stem]]"
    )]
    fn backlinks(
        &self,
        Parameters(param): Parameters<FilenameParam>,
    ) -> Result<Json<SearchOutput>, String> {
        let filename = parse_filename(&param.filename)?;
        let hits = magical_merchant_core::find_backlinks(&self.data_dir, &filename).map_err(err)?;
        Ok(Json(SearchOutput {
            hits: hits.into_iter().map(Into::into).collect(),
        }))
    }

    #[tool(
        name = "search",
        description = "Find notes, codexes and scrawl entries by words, best match first, each with an excerpt and the heading it is under. Any one of the words is enough. It matches words, not meaning, so give every word its synonyms and other spellings, joined by `|` (`引っ越し|転居|引越 費用|料金`). Narrow by `tags`, `kind` and a period; with an empty query those alone list the records, newest first"
    )]
    fn search(
        &self,
        Parameters(param): Parameters<QueryParam>,
    ) -> Result<Json<ScoredSearchOutput>, String> {
        let (from, to) = parse_period(param.from.as_deref(), param.to.as_deref())?;
        let filter = SearchFilter {
            kind: param.kind.map(Into::into),
            from,
            to,
        };
        let found = search_by_score(
            &self.data_dir,
            &param.query,
            &param.tags,
            &filter,
            param.order.into(),
            param.limit.unwrap_or(DEFAULT_HITS).min(MAX_HITS),
        )
        .map_err(err)?;
        Ok(Json(found.into()))
    }

    #[tool(
        name = "read_note_section",
        description = "Read only the part of a note under one heading, with everything nested below it; the heading is the one `search` returned. Use it instead of `read_note` when a long note has the answer in one place"
    )]
    fn read_note_section(
        &self,
        Parameters(param): Parameters<SectionParam>,
    ) -> Result<Json<NoteSectionOutput>, String> {
        let filename = parse_filename(&param.filename)?;
        let text = read_note_section(&self.data_dir, &filename, &param.heading).map_err(err)?;
        Ok(Json(NoteSectionOutput {
            filename: filename.as_str().to_string(),
            heading: param.heading,
            text,
        }))
    }

    #[tool(
        name = "list_scrawl_dates",
        description = "List the dates (YYYY-MM-DD) that have scrawl entries, newest first"
    )]
    fn list_scrawl_dates(&self) -> Result<Json<ScrawlDatesOutput>, String> {
        let dates = magical_merchant_core::list_scrawl_dates(&self.data_dir).map_err(err)?;
        Ok(Json(ScrawlDatesOutput {
            dates: dates.iter().map(Day::ymd).collect(),
        }))
    }

    #[tool(
        name = "read_scrawl",
        description = "Read every scrawl entry of one day (YYYY-MM-DD) with its time, text, tags, location, and device context"
    )]
    fn read_scrawl(
        &self,
        Parameters(param): Parameters<DateParam>,
    ) -> Result<Json<ScrawlOutput>, String> {
        let date = parse_date(&param.date)?;
        let entries = self.day_entries(&self.places(), date)?;
        Ok(Json(ScrawlOutput {
            entries,
            truncated: false,
        }))
    }

    #[tool(
        name = "read_scrawl_range",
        description = "Read scrawl entries between two days (inclusive), oldest first, optionally filtered by tag; use this to line records up with other time-based data"
    )]
    fn read_scrawl_range(
        &self,
        Parameters(param): Parameters<RangeParam>,
    ) -> Result<Json<ScrawlOutput>, String> {
        let from = parse_date(&param.from)?;
        let to = parse_date(&param.to)?;
        if from > to {
            return Err(format!("'from' ({from}) is after 'to' ({to})"));
        }
        // Callers do not type the exact spelling they saw in the list; core ignores the `#`
        // and the case
        let read = magical_merchant_core::entries_between(
            &self.data_dir,
            from,
            to,
            param.tag.as_deref(),
            param.limit.unwrap_or(DEFAULT_LIMIT),
        )
        .map_err(err)?;
        let cache = self.places();
        let entries = read
            .entries
            .into_iter()
            .map(|dated| self.entry_info(&cache, &dated.day.ymd(), dated.index, dated.entry))
            .collect();
        Ok(Json(ScrawlOutput {
            entries,
            truncated: read.truncated,
        }))
    }

    #[tool(
        name = "list_places",
        description = "List the places (~1 km grid cells) records were written at, with names when known, most-visited first"
    )]
    fn list_places(&self) -> Result<Json<PlacesOutput>, String> {
        let cache = self.places();
        let places = visited_places(&self.data_dir)
            .map_err(err)?
            .into_iter()
            .map(|visit| PlaceInfo {
                place: cache
                    .lookup(&self.locale, &visit.place_key)
                    .map(str::to_string),
                place_key: visit.place_key,
                latitude: visit.latitude,
                longitude: visit.longitude,
                entries: visit.entries,
                notes: visit.notes,
                first: visit.first.ymd(),
                last: visit.last.ymd(),
            })
            .collect();
        Ok(Json(PlacesOutput { places }))
    }

    #[tool(
        name = "list_tags",
        description = "List every #tag used across notes and scrawl entries with usage counts, most-used first"
    )]
    fn list_tags(&self) -> Result<Json<TagsOutput>, String> {
        // The same count as the app's tag suggestions: spellings that differ only in case
        // are one row, named by the newest record carrying it
        let tags = magical_merchant_core::count_tags(&self.data_dir)
            .map_err(err)?
            .into_iter()
            .map(|usage| TagInfo {
                tag: usage.tag,
                notes: usage.notes,
                entries: usage.entries,
            })
            .collect();
        Ok(Json(TagsOutput { tags }))
    }

    #[tool(
        name = "create_note",
        description = "Create a new note from a Markdown body (first line `# Title`); returns its filename. For a record written earlier, somewhere else, pass its `time`"
    )]
    fn create_note(
        &self,
        Parameters(param): Parameters<CreateNoteParam>,
    ) -> Result<Json<CreatedNoteOutput>, String> {
        let time = param.time.as_deref().map(parse_time).transpose()?;
        let tags = param.tags.unwrap_or_default();
        let note = match time {
            Some(time) => notes::create_at(&self.data_dir, time, &param.body, &tags, by_agent()),
            None => notes::create(
                &self.data_dir,
                NoteKind::Note,
                &param.body,
                &tags,
                by_agent(),
            ),
        };
        created(note.map_err(err)?)
    }

    #[tool(
        name = "create_codex",
        description = "Create a new Codex, a document that grows and keeps versions, from a Markdown body (first line `# Title`); returns its filename. It starts with no version. For a document written earlier, use create_note with its `time`, then promote_to_codex"
    )]
    fn create_codex(
        &self,
        Parameters(param): Parameters<CreateCodexParam>,
    ) -> Result<Json<CreatedNoteOutput>, String> {
        let tags = param.tags.unwrap_or_default();
        let codex = notes::create(
            &self.data_dir,
            NoteKind::Codex,
            &param.body,
            &tags,
            by_agent(),
        );
        created(codex.map_err(err)?)
    }

    #[tool(
        name = "promote_to_codex",
        description = "Turn a note into a Codex. The filename and body stay as they are. There is no way back to a plain note, so do this only when asked to"
    )]
    fn promote_to_codex(
        &self,
        Parameters(param): Parameters<FilenameParam>,
    ) -> Result<Json<PromotedOutput>, String> {
        let filename = parse_filename(&param.filename)?;
        magical_merchant_core::promote_note_to_codex(&self.data_dir, &filename).map_err(err)?;
        Ok(Json(PromotedOutput {
            filename: filename.as_str().to_string(),
        }))
    }

    #[tool(
        name = "add_scrawl",
        description = "Append an entry to today's Scrawl; returns the date it landed on"
    )]
    fn add_scrawl(
        &self,
        Parameters(param): Parameters<AddScrawlParam>,
    ) -> Result<Json<AddedScrawlOutput>, String> {
        if !scrawl::add(&self.data_dir, &param.text, Source::Mcp).map_err(err)? {
            return Err("text is empty".to_string());
        }
        Ok(Json(AddedScrawlOutput {
            date: Day::today_local().ymd(),
        }))
    }

    #[tool(
        name = "edit_note",
        description = "Change one place in a note's Markdown body: `old_text` becomes `new_text` and the rest stays. Prefer it to update_note unless most of the body changes. A copy of the previous version is saved first and can be brought back with restore_note"
    )]
    fn edit_note(
        &self,
        Parameters(param): Parameters<EditNoteParam>,
    ) -> Result<Json<UpdatedNoteOutput>, String> {
        let filename = parse_filename(&param.filename)?;
        let written =
            notes::replace_passage(&self.data_dir, &filename, &param.old_text, &param.new_text)
                .map_err(err)?;
        Ok(Json(UpdatedNoteOutput {
            filename: filename.as_str().to_string(),
            snapshot: Some(written.snapshot.into()),
            revision: Some(written.revision.to_string()),
        }))
    }

    #[tool(
        name = "update_note",
        description = "Replace a note's Markdown body, keeping its frontmatter; a copy of the previous version is saved first and can be brought back with restore_note (the newest 20 copies per note are kept)"
    )]
    fn update_note(
        &self,
        Parameters(param): Parameters<UpdateNoteParam>,
    ) -> Result<Json<UpdatedNoteOutput>, String> {
        let filename = parse_filename(&param.filename)?;
        let expected = param.revision.map(Revision::from);
        let written = notes::overwrite(&self.data_dir, &filename, &param.body, expected.as_ref())
            .map_err(err)?;
        Ok(Json(UpdatedNoteOutput {
            filename: filename.as_str().to_string(),
            snapshot: Some(written.snapshot.into()),
            revision: Some(written.revision.to_string()),
        }))
    }

    #[tool(
        name = "update_note_details",
        description = "Correct a note's creation time, or add and remove its tags, leaving the body as it is. The filename, which other notes link to, stays too, and lists go on sorting by it. A copy of the note is saved first"
    )]
    fn update_note_details(
        &self,
        Parameters(param): Parameters<UpdateDetailsParam>,
    ) -> Result<Json<NoteDetailsOutput>, String> {
        let filename = parse_filename(&param.filename)?;
        let time = param.time.as_deref().map(parse_time).transpose()?;
        if time.is_none() && param.add_tags.is_empty() && param.remove_tags.is_empty() {
            return Err("nothing to change: pass time, add_tags or remove_tags".to_string());
        }
        let details = notes::edit_details(
            &self.data_dir,
            &filename,
            time,
            &param.add_tags,
            &param.remove_tags,
        )
        .map_err(err)?;
        Ok(Json(NoteDetailsOutput {
            filename: filename.as_str().to_string(),
            time: details.time.rfc3339(),
            tags: details.tags,
            snapshot: details.snapshot.into(),
        }))
    }

    #[tool(
        name = "list_note_history",
        description = "List the saved copies of a note taken before each write, newest first"
    )]
    fn list_note_history(
        &self,
        Parameters(param): Parameters<FilenameParam>,
    ) -> Result<Json<HistoryOutput>, String> {
        let filename = parse_filename(&param.filename)?;
        let snapshots =
            magical_merchant_core::list_note_history(&self.data_dir, &filename).map_err(err)?;
        Ok(Json(HistoryOutput {
            snapshots: snapshots.into_iter().map(Into::into).collect(),
        }))
    }

    #[tool(
        name = "read_note_history",
        description = "Read the body of one saved copy of a note"
    )]
    fn read_note_history(
        &self,
        Parameters(param): Parameters<HistoryParam>,
    ) -> Result<Json<HistoryVersionOutput>, String> {
        let filename = parse_filename(&param.filename)?;
        let content =
            magical_merchant_core::read_note_history(&self.data_dir, &filename, &param.id)
                .map_err(err)?;
        Ok(Json(HistoryVersionOutput {
            id: param.id,
            body: frontmatter::strip(&content).to_string(),
            // The revision to pass back when restoring. It is of the note's body as it
            // stands now, not of the saved copy's body
            revision: magical_merchant_core::open_note(&self.data_dir, &filename)
                .ok()
                .map(|opened| opened.revision.to_string()),
        }))
    }

    #[tool(
        name = "restore_note",
        description = "Bring a note back to a saved copy; the current version is saved first so the restore itself can be undone (the newest 20 copies per note are kept). Pass the revision you last read so an edit made in the meantime is not thrown away"
    )]
    fn restore_note(
        &self,
        Parameters(param): Parameters<RestoreNoteParam>,
    ) -> Result<Json<UpdatedNoteOutput>, String> {
        let filename = parse_filename(&param.filename)?;
        let expected = param.revision.map(Revision::from);
        let restored = magical_merchant_core::restore_note(
            &self.data_dir,
            &filename,
            &param.id,
            expected.as_ref(),
        )
        .map_err(err)?;
        Ok(Json(UpdatedNoteOutput {
            filename: filename.as_str().to_string(),
            snapshot: restored.snapshot.map(Into::into),
            revision: Some(restored.revision.to_string()),
        }))
    }

    #[tool(
        name = "list_codex_versions",
        description = "List the versions a person committed on a Codex, newest first, and how far the draft has moved from the latest one. Refused for a plain note"
    )]
    fn list_codex_versions(
        &self,
        Parameters(param): Parameters<FilenameParam>,
    ) -> Result<Json<CodexVersionsOutput>, String> {
        let filename = parse_filename(&param.filename)?;
        let versions =
            magical_merchant_core::list_note_versions(&self.data_dir, &filename).map_err(err)?;
        let status =
            magical_merchant_core::note_version_status(&self.data_dir, &filename).map_err(err)?;
        Ok(Json(CodexVersionsOutput {
            versions: versions.into_iter().map(CodexVersionInfo::from).collect(),
            dirty: status.dirty,
            bytes_delta: status.bytes_delta,
        }))
    }

    #[tool(
        name = "read_codex_version",
        description = "Read the body of one committed version of a Codex"
    )]
    fn read_codex_version(
        &self,
        Parameters(param): Parameters<VersionParam>,
    ) -> Result<Json<CodexVersionOutput>, String> {
        let filename = parse_filename(&param.filename)?;
        let body = magical_merchant_core::read_note_version(&self.data_dir, &filename, &param.id)
            .map_err(err)?;
        Ok(Json(CodexVersionOutput { id: param.id, body }))
    }

    #[tool(
        name = "diff_codex_versions",
        description = "Unified diff between two committed versions of a Codex, or from a version to the current draft"
    )]
    fn diff_codex_versions(
        &self,
        Parameters(param): Parameters<DiffParam>,
    ) -> Result<Json<CodexDiffOutput>, String> {
        let filename = parse_filename(&param.filename)?;
        // The output names the draft, so an agent may well pass that name back
        let to = param.to.filter(|id| id != DRAFT);
        let diff = magical_merchant_core::diff_note_versions(
            &self.data_dir,
            &filename,
            &param.from,
            to.as_deref(),
        )
        .map_err(err)?;
        Ok(Json(CodexDiffOutput {
            from: param.from,
            to: to.unwrap_or_else(|| DRAFT.to_string()),
            diff,
        }))
    }

    #[tool(
        name = "commit_codex_version",
        description = "Commit the current body of a Codex as a version. A version is the person's mark of 'this far', so do it only when they ask, never as a step after editing. Refused for a plain note, and when nothing changed since the latest version"
    )]
    fn commit_codex_version(
        &self,
        Parameters(param): Parameters<CommitVersionParam>,
    ) -> Result<Json<CodexVersionInfo>, String> {
        let filename = parse_filename(&param.filename)?;
        let versions =
            magical_merchant_core::list_note_versions(&self.data_dir, &filename).map_err(err)?;
        let status =
            magical_merchant_core::note_version_status(&self.data_dir, &filename).map_err(err)?;
        if let Some(latest) = versions.first().filter(|_| !status.dirty) {
            return Err(format!("nothing changed since the version {}", latest.id));
        }
        let message = param.message.as_deref().map(str::trim);
        let version = magical_merchant_core::commit_note_version(
            &self.data_dir,
            &filename,
            message.filter(|text| !text.is_empty()),
        )
        .map_err(err)?;
        Ok(Json(version.into()))
    }

    #[tool(
        name = "restore_codex_version",
        description = "Make a committed version of a Codex its draft again. The draft as it stands is committed first as a version of its own, so this can be undone the same way. Pass the revision you last read so an edit made in the meantime is not thrown away"
    )]
    fn restore_codex_version(
        &self,
        Parameters(param): Parameters<RestoreVersionParam>,
    ) -> Result<Json<RestoredVersionOutput>, String> {
        let filename = parse_filename(&param.filename)?;
        let expected = param.revision.map(Revision::from);
        let revision = magical_merchant_core::restore_note_version(
            &self.data_dir,
            &filename,
            &param.id,
            notes::context,
            expected.as_ref(),
        )
        .map_err(err)?;
        Ok(Json(RestoredVersionOutput {
            filename: filename.as_str().to_string(),
            revision: revision.to_string(),
        }))
    }

    #[tool(
        name = "sync",
        description = "Bring in what was written on other devices and send what was written here, through the bucket the app was connected to. Call it before looking for something recent, and after writing when it should reach the other devices"
    )]
    async fn sync(&self) -> Result<Json<SyncOutput>, String> {
        let result = sync::once(&self.data_dir, |_| {}).await?;
        Ok(Json(result.into()))
    }

    #[tool(
        name = "list_templates",
        description = "List the note templates with their tags and first line"
    )]
    fn list_templates(&self) -> Result<Json<TemplateListOutput>, String> {
        let templates = magical_merchant_core::list_templates(&self.data_dir).map_err(err)?;
        Ok(Json(TemplateListOutput {
            templates: templates.into_iter().map(Into::into).collect(),
        }))
    }

    #[tool(
        name = "read_template",
        description = "Read a note template's body and tags, with {{variables}} left unresolved"
    )]
    fn read_template(
        &self,
        Parameters(param): Parameters<TemplateParam>,
    ) -> Result<Json<TemplateOutput>, String> {
        let filename = parse_filename(&param.filename)?;
        let detail =
            magical_merchant_core::read_template(&self.data_dir, &filename).map_err(err)?;
        Ok(Json(TemplateOutput {
            body: detail.body,
            tags: detail.tags,
        }))
    }

    #[tool(
        name = "list_glyphs",
        description = "List the user-registered glyph images and the `:name:` shortcode that renders each one inline in a note or scrawl entry"
    )]
    fn list_glyphs(&self) -> Result<Json<GlyphListOutput>, String> {
        let glyphs = magical_merchant_core::list_glyphs(&self.data_dir).map_err(err)?;
        Ok(Json(GlyphListOutput {
            glyphs: glyphs.into_iter().map(Into::into).collect(),
        }))
    }

    #[tool(
        name = "save_glyph",
        description = "Register (or replace) a glyph image under a short name so that `:name:` renders it inline; png or svg, base64, at most 256 KiB"
    )]
    fn save_glyph(
        &self,
        Parameters(param): Parameters<SaveGlyphParam>,
    ) -> Result<Json<SavedGlyphOutput>, String> {
        let name = GlyphName::parse(&param.name).map_err(err)?;
        let format = GlyphFormat::parse(&param.format).map_err(err)?;
        let bytes = B64.decode(param.data_base64).map_err(err)?;
        magical_merchant_core::save_glyph(&self.data_dir, &name, format, &bytes).map_err(err)?;
        Ok(Json(SavedGlyphOutput {
            shortcode: format!(":{name}:"),
            name: name.as_str().to_string(),
        }))
    }
}

impl ServerHandler for McpServer {
    fn get_info(&self) -> ServerConfig {
        let mut info = ServerConfig::new(ServerCapabilities::builder().enable_tools().build());
        info.server_info.name = "magical-merchant".into();
        info.server_info.version = env!("CARGO_PKG_VERSION").into();
        info.instructions = Some(self.instructions.clone());
        info
    }

    fn list_tools(
        &self,
        _request: Option<PaginatedRequestParams>,
        _context: RequestContext<RoleServer>,
    ) -> impl std::future::Future<Output = Result<ListToolsResult, ErrorData>> + Send + '_ {
        let items = self.tool_router.list_all();
        std::future::ready(Ok(ListToolsResult::with_all_items(items)))
    }

    async fn call_tool(
        &self,
        request: CallToolRequestParams,
        context: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, ErrorData> {
        let tcc = rmcp::handler::server::tool::ToolCallContext::new(self, request, context);
        self.tool_router.call(tcc).await
    }
}

/// Lives here so that the tests and `main` see the same default.
pub(crate) fn exists_or_hint(data_dir: &Path) -> Result<(), String> {
    if data_dir.is_dir() {
        return Ok(());
    }
    Err(format!(
        "data directory not found: {}\nRun the app once, or pass --data-dir / MAGICAL_MERCHANT_DATA_DIR",
        data_dir.display()
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use magical_merchant_core::domain::device::cache_key;
    use magical_merchant_core::domain::device::{Context, Location};
    use magical_merchant_core::domain::scrawl::entry::format_scrawl_line;
    use magical_merchant_core::domain::sync::connection::Connection;
    use magical_merchant_core::domain::sync::settings::SyncConfig;
    use magical_merchant_core::utils::clock::WallClock;
    use magical_merchant_test_bucket::{KEY_ID, REGION, SECRET, TestBucket};
    use std::collections::BTreeMap;
    use std::fs;
    use tempfile::TempDir;

    fn shibuya() -> Location {
        Location {
            latitude: 35.6762,
            longitude: 139.6503,
        }
    }

    fn mac_at_shibuya() -> Context {
        Context {
            battery: Some(56),
            location: Some(shibuya()),
            os: "macos".to_string(),
            arch: "aarch64".to_string(),
            hostname: Some("MacBook".to_string()),
            ..Context::default()
        }
    }

    /// Writes at a fixed date. `save_scrawl_entry` can only write today.
    fn write_day(base: &Path, date: &str, entries: &[(u32, &str, &Context)]) {
        let dir = base.join("data/scrawl");
        fs::create_dir_all(&dir).unwrap();
        let day = Day::parse_ymd(date).unwrap();
        let lines: Vec<String> = entries
            .iter()
            .map(|(hour, text, ctx)| {
                let at = WallClock::new(day.year(), day.month(), day.day(), *hour, 0, 0).unwrap();
                format_scrawl_line(text, at, ctx)
            })
            .collect();
        fs::write(dir.join(format!("{date}.md")), lines.join("\n") + "\n").unwrap();
    }

    fn name_shibuya(base: &Path, locale: &str) {
        let mut cache = PlaceCache::default();
        cache.insert(
            cache_key(locale, &place_key(35.6762, 139.6503)),
            "渋谷区".to_string(),
        );
        place_names::save(base, &cache).unwrap();
    }

    fn server(base: &Path) -> McpServer {
        McpServer::new(base.to_path_buf(), "ja".to_string(), false)
    }

    fn writable(base: &Path) -> McpServer {
        McpServer::new(base.to_path_buf(), "ja".to_string(), true)
    }

    fn tool_names(server: &McpServer) -> Vec<String> {
        server
            .tool_router
            .list_all()
            .into_iter()
            .map(|t| t.name.to_string())
            .collect()
    }

    fn range(server: &McpServer, from: &str, to: &str, tag: Option<&str>) -> ScrawlOutput {
        server
            .read_scrawl_range(Parameters(RangeParam {
                from: from.to_string(),
                to: to.to_string(),
                tag: tag.map(str::to_string),
                limit: None,
            }))
            .unwrap()
            .0
    }

    #[test]
    fn an_entry_comes_back_as_values_not_a_line() {
        let tmp = TempDir::new().unwrap();
        write_day(
            tmp.path(),
            "2026-04-30",
            &[(9, "朝 #run", &mac_at_shibuya())],
        );
        name_shibuya(tmp.path(), "ja");

        let out = server(tmp.path())
            .read_scrawl(Parameters(DateParam {
                date: "2026-04-30".to_string(),
            }))
            .unwrap()
            .0;

        let entry = &out.entries[0];
        assert_eq!(entry.datetime.as_deref(), Some("2026-04-30T09:00:00"));
        assert_eq!(entry.text, "朝 #run");
        assert_eq!(entry.tags, vec!["run"]);
        assert_eq!(entry.context.battery, Some(56));
        let location = entry.context.location.as_ref().unwrap();
        assert_eq!(location.place.as_deref(), Some("渋谷区"));
        assert_eq!(location.place_key, "35.68,139.65");
        assert_eq!(
            entry.context.device.as_ref().unwrap().hostname.as_deref(),
            Some("MacBook")
        );
    }

    /// An old line carries neither device nor coordinates. What is absent is not shown as
    /// an empty box.
    #[test]
    fn a_bare_entry_has_no_device_or_location() {
        let tmp = TempDir::new().unwrap();
        write_day(
            tmp.path(),
            "2026-04-30",
            &[(9, "bare", &Context::default())],
        );

        let out = server(tmp.path())
            .read_scrawl(Parameters(DateParam {
                date: "2026-04-30".to_string(),
            }))
            .unwrap()
            .0;

        assert!(out.entries[0].context.device.is_none());
        assert!(out.entries[0].context.location.is_none());
    }

    /// Not every system tells all five, and one of them is a device already.
    #[test]
    fn anything_known_of_the_device_is_shown() {
        let known: [fn(&mut Context); 5] = [
            |c| c.os = "linux".to_string(),
            |c| c.arch = "x86_64".to_string(),
            |c| c.os_version = Some("15".to_string()),
            |c| c.hostname = Some("desk".to_string()),
            |c| c.locale = Some("ja_JP".to_string()),
        ];

        for know in known {
            let mut context = Context::default();
            know(&mut context);

            let shown = ContextInfo::from_context(&context, None);

            assert!(shown.device.is_some(), "{context:?}");
        }
    }

    #[test]
    fn a_range_spans_days_oldest_first_and_skips_days_outside() {
        let tmp = TempDir::new().unwrap();
        let ctx = Context::default();
        write_day(tmp.path(), "2026-01-15", &[(9, "jan", &ctx)]);
        write_day(tmp.path(), "2026-02-10", &[(9, "feb", &ctx)]);
        write_day(tmp.path(), "2026-03-01", &[(9, "mar", &ctx)]);

        let out = range(&server(tmp.path()), "2026-01-15", "2026-02-28", None);

        let texts: Vec<&str> = out.entries.iter().map(|e| e.text.as_str()).collect();
        assert_eq!(texts, vec!["jan", "feb"]);
        assert!(!out.truncated);
    }

    #[test]
    fn a_range_filters_by_tag_with_or_without_the_hash() {
        let tmp = TempDir::new().unwrap();
        let ctx = Context::default();
        write_day(
            tmp.path(),
            "2026-01-15",
            &[(9, "走った #run", &ctx), (10, "休憩", &ctx)],
        );

        let server = server(tmp.path());
        assert_eq!(
            range(&server, "2026-01-01", "2026-12-31", Some("run"))
                .entries
                .len(),
            1
        );
        assert_eq!(
            range(&server, "2026-01-01", "2026-12-31", Some("#run"))
                .entries
                .len(),
            1
        );
    }

    /// An agent does not always pass the spelling it saw in the list.
    /// Either side, the record or the argument, may be uppercase and still hit the entry.
    #[test]
    fn a_range_filters_by_tag_ignoring_case() {
        let tmp = TempDir::new().unwrap();
        let ctx = Context::default();
        write_day(
            tmp.path(),
            "2026-01-15",
            &[(9, "歪みを疑う #CognitiveBias", &ctx), (10, "休憩", &ctx)],
        );

        let server = server(tmp.path());
        let hit = range(&server, "2026-01-01", "2026-12-31", Some("cognitivebias"));
        assert_eq!(hit.entries.len(), 1);
        // The recorded spelling comes back unchanged
        assert_eq!(hit.entries[0].tags, vec!["CognitiveBias"]);
        assert_eq!(
            range(&server, "2026-01-01", "2026-12-31", Some("#COGNITIVEBIAS"))
                .entries
                .len(),
            1
        );
    }

    #[test]
    fn a_range_stops_at_the_limit_and_says_so() {
        let tmp = TempDir::new().unwrap();
        let ctx = Context::default();
        write_day(
            tmp.path(),
            "2026-01-15",
            &[(9, "a", &ctx), (10, "b", &ctx), (11, "c", &ctx)],
        );

        let out = server(tmp.path())
            .read_scrawl_range(Parameters(RangeParam {
                from: "2026-01-01".to_string(),
                to: "2026-12-31".to_string(),
                tag: None,
                limit: Some(2),
            }))
            .unwrap()
            .0;

        assert_eq!(out.entries.len(), 2);
        assert!(out.truncated);
    }

    #[test]
    fn a_backwards_range_is_refused() {
        let tmp = TempDir::new().unwrap();

        let result = server(tmp.path()).read_scrawl_range(Parameters(RangeParam {
            from: "2026-02-01".to_string(),
            to: "2026-01-01".to_string(),
            tag: None,
            limit: None,
        }));

        assert_eq!(
            result.err(),
            Some("'from' (2026-02-01) is after 'to' (2026-01-01)".to_string())
        );
    }

    /// Both ends are inclusive. `from == to` is a range of one day, not a backwards range.
    #[test]
    fn a_range_of_a_single_day_is_inclusive_on_both_ends() {
        let tmp = TempDir::new().unwrap();
        let ctx = Context::default();
        write_day(tmp.path(), "2026-01-14", &[(9, "eve", &ctx)]);
        write_day(tmp.path(), "2026-01-15", &[(9, "day", &ctx)]);
        write_day(tmp.path(), "2026-01-16", &[(9, "next", &ctx)]);

        let out = range(&server(tmp.path()), "2026-01-15", "2026-01-15", None);

        let texts: Vec<&str> = out.entries.iter().map(|e| e.text.as_str()).collect();
        assert_eq!(texts, vec!["day"]);
    }

    #[test]
    fn places_are_counted_per_grid_cell_across_entries_and_notes() {
        let tmp = TempDir::new().unwrap();
        let here = mac_at_shibuya();
        let nearby = Context {
            location: Some(Location {
                latitude: 35.6769,
                longitude: 139.6509,
            }),
            ..Context::default()
        };
        let far = Context {
            location: Some(Location {
                latitude: 43.06,
                longitude: 141.35,
            }),
            ..Context::default()
        };
        write_day(
            tmp.path(),
            "2026-01-15",
            &[(9, "a", &here), (10, "b", &nearby)],
        );
        write_day(tmp.path(), "2026-03-01", &[(9, "c", &far)]);
        magical_merchant_core::create_draft(
            tmp.path(),
            NoteKind::Note,
            "note",
            &[],
            &here,
            Provenance::default(),
        )
        .unwrap();
        name_shibuya(tmp.path(), "en");

        let out = server(tmp.path()).list_places().unwrap().0;

        assert_eq!(out.places.len(), 2);
        let shibuya = &out.places[0];
        assert_eq!(shibuya.place_key, "35.68,139.65");
        assert_eq!(shibuya.entries, 2);
        assert_eq!(shibuya.notes, 1);
        assert_eq!(shibuya.first, "2026-01-15");
        // The cache entry was written under en, but asking in ja still gives the name
        assert_eq!(shibuya.place.as_deref(), Some("渋谷区"));
        assert_eq!(out.places[1].place, None);
        assert_eq!(out.places[1].entries, 1);
    }

    #[test]
    fn tags_are_counted_across_notes_and_entries() {
        let tmp = TempDir::new().unwrap();
        let ctx = Context::default();
        write_day(
            tmp.path(),
            "2026-01-15",
            &[(9, "#run 朝", &ctx), (10, "#run 夜 #rest", &ctx)],
        );
        magical_merchant_core::create_draft(
            tmp.path(),
            NoteKind::Note,
            "設計 #rust",
            &[],
            &ctx,
            Provenance::default(),
        )
        .unwrap();

        let out = server(tmp.path()).list_tags().unwrap().0;

        let run = out.tags.iter().find(|t| t.tag == "run").unwrap();
        assert_eq!((run.notes, run.entries), (0, 2));
        let rust = out.tags.iter().find(|t| t.tag == "rust").unwrap();
        assert_eq!((rust.notes, rust.entries), (1, 0));
        assert_eq!(out.tags[0].tag, "run");
    }

    /// `#CognitiveBias` and `#cognitivebias` differ only in spelling and are one tag.
    /// Listed twice, there is no telling which one to type.
    #[test]
    fn tags_that_differ_only_in_case_are_counted_as_one() {
        let tmp = TempDir::new().unwrap();
        let ctx = Context::default();
        write_day(
            tmp.path(),
            "2026-01-15",
            &[(9, "また #cognitivebias", &ctx)],
        );
        magical_merchant_core::create_draft(
            tmp.path(),
            NoteKind::Note,
            "歪みを疑う #CognitiveBias",
            &[],
            &ctx,
            Provenance::default(),
        )
        .unwrap();

        let out = server(tmp.path()).list_tags().unwrap().0;

        assert_eq!(out.tags.len(), 1);
        // Named by the newest record carrying it
        assert_eq!(out.tags[0].tag, "CognitiveBias");
        assert_eq!((out.tags[0].notes, out.tags[0].entries), (1, 1));
    }

    /// A tag spelled two ways is named as the app's tag suggestions name it: by the newest
    /// record, an entry as much as a note. An agent typing the name it was given then writes
    /// what the writer writes now.
    #[test]
    fn a_tag_is_named_by_the_newest_record_even_when_it_is_an_entry() {
        let tmp = TempDir::new().unwrap();
        let dir = tmp.path().join("data/notes");
        fs::create_dir_all(&dir).unwrap();
        fs::write(
            dir.join("20260115_090000.md"),
            "---\ntime: 2026-01-15T09:00:00+09:00\n---\n\n歪みを疑う #CognitiveBias\n",
        )
        .unwrap();
        write_day(
            tmp.path(),
            "2026-02-01",
            &[(9, "また #cognitivebias", &Context::default())],
        );

        let out = server(tmp.path()).list_tags().unwrap().0;

        assert_eq!(out.tags.len(), 1);
        assert_eq!(out.tags[0].tag, "cognitivebias");
    }

    /// `notes` is how many notes carry the tag.
    ///
    /// frontmatter arrives as written, so one note can claim both `Memo` and `memo`.
    /// Without folded counting that one note looks like two, which moves the order too.
    #[test]
    fn one_note_naming_a_tag_in_two_cases_counts_once() {
        let tmp = TempDir::new().unwrap();
        let dir = tmp.path().join("data/notes");
        fs::create_dir_all(&dir).unwrap();
        fs::write(
            dir.join("20260115_090000.md"),
            "---\ntime: 2026-01-15T09:00:00+09:00\ntags:\n  - Memo\n  - memo\n---\n\n# 走り書き\n",
        )
        .unwrap();

        let out = server(tmp.path()).list_tags().unwrap().0;

        assert_eq!(out.tags.len(), 1);
        assert_eq!(out.tags[0].tag, "Memo");
        assert_eq!((out.tags[0].notes, out.tags[0].entries), (1, 0));
    }

    #[test]
    fn a_note_comes_back_as_metadata_plus_body() {
        let tmp = TempDir::new().unwrap();
        let filename = magical_merchant_core::create_draft(
            tmp.path(),
            NoteKind::Note,
            "# 題\n本文 #rust",
            &["Memo".to_string()],
            &mac_at_shibuya(),
            Provenance::default(),
        )
        .unwrap();
        name_shibuya(tmp.path(), "ja");
        let filename = filename.as_str().to_string();

        let out = server(tmp.path())
            .read_note(Parameters(FilenameParam { filename }))
            .unwrap()
            .0;

        assert_eq!(out.body, "# 題\n本文 #rust");
        assert!(!out.body.contains("---"));
        // Comes out with the spelling as written in the frontmatter
        assert_eq!(out.tags, vec!["Memo", "rust"]);
        assert!(out.time.is_some());
        assert_eq!(out.updated, None);
        let context = out.context.unwrap();
        assert_eq!(context.battery, Some(56));
        assert_eq!(context.location.unwrap().place.as_deref(), Some("渋谷区"));
    }

    #[test]
    fn a_missing_data_dir_names_the_path_and_the_flag() {
        let message = exists_or_hint(Path::new("/nonexistent/magical-merchant")).unwrap_err();

        assert!(message.contains("/nonexistent/magical-merchant"));
        assert!(message.contains("--data-dir"));
    }

    /// A read-only launch lists no write tools. A tool that refuses is not listed.
    #[test]
    fn write_tools_are_absent_unless_asked_for() {
        let tmp = TempDir::new().unwrap();

        let read_only = tool_names(&server(tmp.path()));
        let with_writes = tool_names(&writable(tmp.path()));

        for name in WRITE_TOOLS {
            assert!(!read_only.contains(&name.to_string()), "{name} leaked");
            assert!(with_writes.contains(&name.to_string()), "{name} missing");
        }
    }

    /// The instructions match the tools listed. A writable launch that calls itself
    /// read-only ends up with the same result as removing the tools.
    #[test]
    fn the_instructions_say_which_of_the_two_servers_this_is() {
        let tmp = TempDir::new().unwrap();

        let read_only = server(tmp.path()).get_info().instructions.unwrap();
        let with_writes = writable(tmp.path()).get_info().instructions.unwrap();

        assert!(read_only.starts_with("Read-only access to"));
        assert!(!with_writes.contains("Read-only"));
        assert!(with_writes.starts_with("Read and write access to"));
    }

    /// The instructions are read before the tool list, so a tool named there and missing
    /// from the list is a tool the client goes looking for.
    #[test]
    fn the_read_only_instructions_name_no_write_tool() {
        let tmp = TempDir::new().unwrap();

        let read_only = server(tmp.path()).get_info().instructions.unwrap();
        let with_writes = writable(tmp.path()).get_info().instructions.unwrap();

        for name in WRITE_TOOLS {
            assert!(!read_only.contains(name), "{name} leaked");
        }
        assert!(with_writes.contains("restore_note"));
    }

    /// An agent must not take "keeps versions" as a job it should do after editing.
    #[test]
    fn the_writable_instructions_say_to_commit_a_version_only_when_asked() {
        let tmp = TempDir::new().unwrap();

        let instructions = writable(tmp.path()).get_info().instructions.unwrap();

        assert!(instructions.contains("only when asked"), "{instructions}");
    }

    #[test]
    fn a_version_is_committed_with_its_message() {
        let tmp = TempDir::new().unwrap();
        let filename = a_codex(tmp.path(), "# 題\n一");
        let commit = |message: &str| {
            writable(tmp.path()).commit_codex_version(Parameters(CommitVersionParam {
                filename: filename.clone(),
                message: Some(message.to_string()),
            }))
        };

        let first = commit(" 最初の形\n").unwrap().0;

        assert_eq!(first.message.as_deref(), Some("最初の形"));
        let listed = server(tmp.path())
            .list_codex_versions(Parameters(FilenameParam {
                filename: filename.clone(),
            }))
            .unwrap()
            .0;
        assert_eq!(listed.versions.len(), 1);
        assert_eq!(listed.versions[0].id, first.id);
        assert!(!listed.dirty);

        // The same body again marks nothing
        let refused = commit("もう一度").err().unwrap();
        assert!(refused.contains(&first.id), "{refused}");

        writable(tmp.path())
            .edit_note(Parameters(EditNoteParam {
                filename: filename.clone(),
                old_text: "一".to_string(),
                new_text: "二".to_string(),
            }))
            .unwrap();
        assert_eq!(commit("  ").unwrap().0.message, None);
    }

    #[test]
    fn a_plain_note_has_no_version_to_commit() {
        let tmp = TempDir::new().unwrap();
        note_at(
            tmp.path(),
            "20260101_090000.md",
            "2026-01-01T09:00:00+09:00",
            "本文",
        );

        let refused = writable(tmp.path()).commit_codex_version(Parameters(CommitVersionParam {
            filename: "20260101_090000.md".to_string(),
            message: None,
        }));

        assert!(refused.is_err());
    }

    /// The draft it replaces becomes a version, so nothing that was written is lost.
    #[test]
    fn a_restored_version_becomes_the_draft_and_the_draft_a_version() {
        let tmp = TempDir::new().unwrap();
        let filename = a_codex(tmp.path(), "# 題\n一");
        let first = commit(tmp.path(), &filename, "first");
        let edited = writable(tmp.path())
            .edit_note(Parameters(EditNoteParam {
                filename: filename.clone(),
                old_text: "一".to_string(),
                new_text: "二".to_string(),
            }))
            .unwrap()
            .0;
        let restore = |revision: Option<String>| {
            writable(tmp.path()).restore_codex_version(Parameters(RestoreVersionParam {
                filename: filename.clone(),
                id: first.clone(),
                revision,
            }))
        };

        assert!(restore(Some("stale".to_string())).is_err());
        let restored = restore(edited.revision).unwrap().0;

        let read = server(tmp.path())
            .read_note(Parameters(FilenameParam {
                filename: filename.clone(),
            }))
            .unwrap()
            .0;
        assert_eq!(read.body, "# 題\n一");
        assert_eq!(read.revision, restored.revision);
        let versions = server(tmp.path())
            .list_codex_versions(Parameters(FilenameParam {
                filename: filename.clone(),
            }))
            .unwrap()
            .0
            .versions;
        assert_eq!(versions.len(), 2);
        let kept = server(tmp.path())
            .read_codex_version(Parameters(VersionParam {
                filename,
                id: versions[0].id.clone(),
            }))
            .unwrap()
            .0;
        assert_eq!(kept.body, "# 題\n二");
    }

    /// A device connected by a file, as Nix sets one up.
    fn a_device(bucket: &TestBucket) -> TempDir {
        let tmp = TempDir::new().unwrap();
        let file = tmp.path().join("connection");
        let connection = Connection {
            bucket_url: bucket.url.clone(),
            region: REGION.to_string(),
            key_id: KEY_ID.to_string(),
            secret: SECRET.to_string(),
        };
        fs::write(&file, connection.code()).unwrap();
        SyncConfig {
            connection_file: file.to_str().unwrap().to_string(),
            ..SyncConfig::default()
        }
        .save(tmp.path())
        .unwrap();
        tmp
    }

    #[tokio::test]
    async fn a_sync_brings_in_what_another_device_wrote() {
        let bucket = TestBucket::start().await;
        let (phone, computer) = (a_device(&bucket), a_device(&bucket));
        note_at(
            phone.path(),
            "20260101_090000.md",
            "2026-01-01T09:00:00+09:00",
            "電話で書いた",
        );
        let sent = writable(phone.path()).sync().await.unwrap().0;
        assert_eq!((sent.uploaded, sent.downloaded), (1, 0));

        let received = writable(computer.path()).sync().await.unwrap().0;

        assert_eq!((received.uploaded, received.downloaded), (0, 1));
        assert!(received.errors.is_empty());
        let read = server(computer.path())
            .read_note(Parameters(FilenameParam {
                filename: "20260101_090000.md".to_string(),
            }))
            .unwrap()
            .0;
        assert!(read.body.contains("電話で書いた"));
    }

    /// Connecting is the app's job, so the answer says where to go.
    #[tokio::test]
    async fn a_device_never_connected_says_where_to_connect_it() {
        let tmp = TempDir::new().unwrap();

        let refused = writable(tmp.path()).sync().await.err().unwrap();

        assert!(refused.contains("the app's Settings"), "{refused}");
    }

    #[test]
    fn a_created_note_has_compliant_frontmatter_and_the_given_body() {
        let tmp = TempDir::new().unwrap();

        let out = writable(tmp.path())
            .create_note(Parameters(CreateNoteParam {
                body: "# 図\n```mermaid\ngraph TD; A-->B;\n```".to_string(),
                tags: Some(vec!["Diagram".to_string()]),
                time: None,
            }))
            .unwrap()
            .0;

        let filename = NoteFilename::parse(&out.filename).unwrap();
        let meta = magical_merchant_core::read_note_meta(tmp.path(), &filename).unwrap();
        assert_eq!(meta.tags, vec!["Diagram"]);
        assert_eq!(meta.context.unwrap().os, std::env::consts::OS);
        let body = magical_merchant_core::read_note_by_filename(tmp.path(), &filename).unwrap();
        assert!(body.starts_with("# 図\n```mermaid"));
    }

    /// A record written on paper, or in another app, belongs on its own day. The filename is
    /// the creation time and never changes, so this is the only moment to say it.
    #[test]
    fn a_note_written_elsewhere_keeps_the_time_it_was_written() {
        let tmp = TempDir::new().unwrap();

        let out = writable(tmp.path())
            .create_note(Parameters(CreateNoteParam {
                body: "# 昔のメモ".to_string(),
                time: Some("2019-05-04T12:00:00+09:00".to_string()),
                ..CreateNoteParam::default()
            }))
            .unwrap()
            .0;

        assert_eq!(out.filename, "20190504_120000.md");
        let filename = NoteFilename::parse(&out.filename).unwrap();
        let meta = magical_merchant_core::read_note_meta(tmp.path(), &filename).unwrap();
        assert_eq!(meta.time.rfc3339(), "2019-05-04T12:00:00+09:00");
        assert_eq!(meta.source, Some("mcp".to_string()));
    }

    /// Read as UTC, or as this machine's clock, it would name the note wrong for good.
    #[test]
    fn a_time_without_its_offset_is_refused_and_nothing_is_written() {
        let tmp = TempDir::new().unwrap();

        for time in ["2019-05-04T12:00:00", "2019-05-04", "yesterday"] {
            let refused = writable(tmp.path())
                .create_note(Parameters(CreateNoteParam {
                    body: "# 昔のメモ".to_string(),
                    time: Some(time.to_string()),
                    ..CreateNoteParam::default()
                }))
                .err()
                .unwrap();
            assert!(refused.contains("offset"), "{refused}");
        }

        assert!(!tmp.path().join("data/notes").exists());
    }

    #[test]
    fn an_empty_body_is_not_a_note() {
        let tmp = TempDir::new().unwrap();

        let result = writable(tmp.path()).create_note(Parameters(CreateNoteParam {
            body: "  \n".to_string(),
            ..CreateNoteParam::default()
        }));

        assert_eq!(result.err(), Some("body is empty".to_string()));
        // A refusal writes nothing. An empty file left behind puts an "(empty note)" row
        // in the list
        assert!(
            magical_merchant_core::list_notes(tmp.path())
                .unwrap()
                .is_empty()
        );
        assert!(!tmp.path().join("data/notes").exists());
    }

    #[test]
    fn updating_keeps_the_frontmatter_and_leaves_a_way_back() {
        let tmp = TempDir::new().unwrap();
        let server = writable(tmp.path());
        let created = server
            .create_note(Parameters(CreateNoteParam {
                body: "before".to_string(),
                tags: Some(vec!["keep".to_string()]),
                time: None,
            }))
            .unwrap()
            .0;
        let filename = NoteFilename::parse(&created.filename).unwrap();
        let time_before = magical_merchant_core::read_note_meta(tmp.path(), &filename)
            .unwrap()
            .time;

        let updated = server
            .update_note(Parameters(UpdateNoteParam {
                filename: created.filename.clone(),
                body: "after".to_string(),
                revision: None,
            }))
            .unwrap()
            .0;

        let meta = magical_merchant_core::read_note_meta(tmp.path(), &filename).unwrap();
        assert_eq!(meta.time, time_before);
        assert_eq!(meta.tags, vec!["keep"]);
        assert!(meta.updated.is_some());
        assert_eq!(
            magical_merchant_core::read_note_by_filename(tmp.path(), &filename).unwrap(),
            "after"
        );

        let snapshot = updated.snapshot.unwrap();
        let old = server
            .read_note_history(Parameters(HistoryParam {
                filename: created.filename.clone(),
                id: snapshot.id.clone(),
            }))
            .unwrap()
            .0;
        assert_eq!(old.body, "before");

        server
            .restore_note(Parameters(RestoreNoteParam {
                filename: created.filename.clone(),
                id: snapshot.id,
                revision: None,
            }))
            .unwrap();
        assert_eq!(
            magical_merchant_core::read_note_by_filename(tmp.path(), &filename).unwrap(),
            "before"
        );
        let history = server
            .list_note_history(Parameters(FilenameParam {
                filename: created.filename,
            }))
            .unwrap()
            .0;
        assert_eq!(history.snapshots.len(), 2, "the restore also left a copy");
    }

    /// A restore is also a write that replaces the whole body. Text typed in the app
    /// between reading the history and restoring is protected as `update_note` protects it.
    #[test]
    fn restoring_with_a_stale_revision_is_refused() {
        let tmp = TempDir::new().unwrap();
        let server = writable(tmp.path());
        let created = server
            .create_note(Parameters(CreateNoteParam {
                body: "before".to_string(),
                ..CreateNoteParam::default()
            }))
            .unwrap()
            .0;
        let filename = NoteFilename::parse(&created.filename).unwrap();
        let updated = server
            .update_note(Parameters(UpdateNoteParam {
                filename: created.filename.clone(),
                body: "after".to_string(),
                revision: None,
            }))
            .unwrap()
            .0;
        let snapshot = updated.snapshot.unwrap();
        // The revision as of reading the saved copy. The intent is to restore from here
        let old = server
            .read_note_history(Parameters(HistoryParam {
                filename: created.filename.clone(),
                id: snapshot.id.clone(),
            }))
            .unwrap()
            .0;
        // The app typed after the read
        magical_merchant_core::update_note(
            tmp.path(),
            &filename,
            "from the app",
            Context::default,
            None,
        )
        .unwrap();

        let result = server.restore_note(Parameters(RestoreNoteParam {
            filename: created.filename.clone(),
            id: snapshot.id.clone(),
            revision: old.revision,
        }));

        let Err(message) = result else {
            panic!("a stale revision must be refused");
        };
        assert!(message.contains("changed since it was read"));
        assert_eq!(
            magical_merchant_core::read_note_by_filename(tmp.path(), &filename).unwrap(),
            "from the app"
        );

        // A revision read again goes through
        let fresh = server
            .read_note_history(Parameters(HistoryParam {
                filename: created.filename.clone(),
                id: snapshot.id.clone(),
            }))
            .unwrap()
            .0;
        server
            .restore_note(Parameters(RestoreNoteParam {
                filename: created.filename,
                id: snapshot.id,
                revision: fresh.revision,
            }))
            .unwrap();
        assert_eq!(
            magical_merchant_core::read_note_by_filename(tmp.path(), &filename).unwrap(),
            "before"
        );
    }

    const SVG: &str = "<svg xmlns=\"http://www.w3.org/2000/svg\"><circle r=\"4\"/></svg>";

    #[test]
    fn a_saved_glyph_is_listed_with_its_shortcode() {
        let tmp = TempDir::new().unwrap();
        let server = writable(tmp.path());

        let saved = server
            .save_glyph(Parameters(SaveGlyphParam {
                name: "236p".to_string(),
                format: "svg".to_string(),
                data_base64: B64.encode(SVG),
            }))
            .unwrap()
            .0;

        assert_eq!(saved.shortcode, ":236p:");
        let listed = server.list_glyphs().unwrap().0;
        assert_eq!(listed.glyphs.len(), 1);
        assert_eq!(listed.glyphs[0].name, "236p");
        assert_eq!(listed.glyphs[0].shortcode, ":236p:");
        assert_eq!(listed.glyphs[0].format, "svg");
        assert_eq!(listed.glyphs[0].bytes, SVG.len() as u64);
        assert!(tmp.path().join("data/glyphs/236p.svg").exists());
    }

    /// No file is born when the name, the format, or the content is broken.
    #[test]
    fn a_bad_glyph_is_refused_before_anything_is_written() {
        let tmp = TempDir::new().unwrap();
        let server = writable(tmp.path());
        let attempt = |name: &str, format: &str, data: &str| {
            server.save_glyph(Parameters(SaveGlyphParam {
                name: name.to_string(),
                format: format.to_string(),
                data_base64: data.to_string(),
            }))
        };

        assert!(attempt("Bad Name", "svg", &B64.encode(SVG)).is_err());
        assert!(attempt("ok", "gif", &B64.encode(SVG)).is_err());
        assert!(attempt("ok", "png", &B64.encode(SVG)).is_err());
        assert!(attempt("ok", "svg", "not base64!").is_err());
        assert!(server.list_glyphs().unwrap().0.glyphs.is_empty());
    }

    #[test]
    fn a_passage_of_a_note_is_edited_without_sending_the_rest() {
        let tmp = TempDir::new().unwrap();
        note_at(
            tmp.path(),
            "20260101_090000.md",
            "2026-01-01T09:00:00+09:00",
            "# 買い物\n- 牛乳\n- 卵\n",
        );
        let server = writable(tmp.path());
        let edit = |old: &str, new: &str| {
            server.edit_note(Parameters(EditNoteParam {
                filename: "20260101_090000.md".to_string(),
                old_text: old.to_string(),
                new_text: new.to_string(),
            }))
        };

        let out = edit("- 牛乳", "- 豆乳").unwrap().0;

        let read = server
            .read_note(Parameters(FilenameParam {
                filename: "20260101_090000.md".to_string(),
            }))
            .unwrap()
            .0;
        assert_eq!(read.body.trim(), "# 買い物\n- 豆乳\n- 卵");
        assert_eq!(out.revision, Some(read.revision));
        assert!(out.snapshot.is_some());
        assert!(edit("- 牛乳", "- 豆乳").err().unwrap().contains("not in"));
        assert!(edit("- ", "* ").err().unwrap().contains("more than once"));
    }

    /// What moving notes in from elsewhere got wrong is put right without making them again:
    /// the ID other notes link to stays, and so does the body.
    #[test]
    fn the_time_and_the_tags_of_a_note_can_be_put_right() {
        let tmp = TempDir::new().unwrap();
        note_at(
            tmp.path(),
            "20260101_090000.md",
            "2026-01-01T09:00:00+09:00\ntags: [Memo, draft]",
            "# 題\n#body の話",
        );
        let server = writable(tmp.path());

        let out = server
            .update_note_details(Parameters(UpdateDetailsParam {
                filename: "20260101_090000.md".to_string(),
                time: Some("2026-01-02T01:30:00+09:00".to_string()),
                add_tags: vec!["#移行".to_string(), "memo".to_string(), " # ".to_string()],
                remove_tags: vec!["DRAFT".to_string(), "body".to_string()],
            }))
            .unwrap()
            .0;

        assert_eq!(out.time, "2026-01-02T01:30:00+09:00");
        // A tag in the body is taken off by editing the body, and the answer says it is there
        assert_eq!(out.tags, ["Memo", "移行", "body"]);
        let filename = NoteFilename::parse("20260101_090000.md").unwrap();
        let meta = magical_merchant_core::read_note_meta(tmp.path(), &filename).unwrap();
        assert_eq!(meta.time.rfc3339(), "2026-01-02T01:30:00+09:00");
        assert_eq!(meta.tags, ["Memo", "移行"]);
        assert_eq!(meta.updated, None);
        assert_eq!(
            magical_merchant_core::read_note_by_filename(tmp.path(), &filename).unwrap(),
            "\n# 題\n#body の話"
        );

        // The copy holds the old time and tags too
        server
            .restore_note(Parameters(RestoreNoteParam {
                filename: "20260101_090000.md".to_string(),
                id: out.snapshot.id,
                revision: None,
            }))
            .unwrap();
        let meta = magical_merchant_core::read_note_meta(tmp.path(), &filename).unwrap();
        assert_eq!(meta.time.rfc3339(), "2026-01-01T09:00:00+09:00");
        assert_eq!(meta.tags, ["Memo", "draft"]);
    }

    #[test]
    fn details_that_say_nothing_or_nonsense_leave_the_note_and_take_no_copy() {
        let tmp = TempDir::new().unwrap();
        note_at(
            tmp.path(),
            "20260101_090000.md",
            "2026-01-01T09:00:00+09:00",
            "本文",
        );
        let before = tree(tmp.path());
        let update = |filename: &str, time: Option<&str>| {
            writable(tmp.path())
                .update_note_details(Parameters(UpdateDetailsParam {
                    filename: filename.to_string(),
                    time: time.map(str::to_string),
                    add_tags: Vec::new(),
                    remove_tags: Vec::new(),
                }))
                .err()
                .unwrap()
        };

        assert!(update("20260101_090000.md", None).contains("add_tags"));
        assert!(update("20260101_090000.md", Some("2026-01-02")).contains("offset"));
        assert!(update("20260105_090000.md", Some("2026-01-02T00:00:00Z")).contains("20260105"));
        assert_eq!(tree(tmp.path()), before);
    }

    /// `update` must not create a missing note. It would invent frontmatter from the
    /// current time and the file would be born under a name other than the one requested.
    #[test]
    fn updating_a_missing_note_is_refused() {
        let tmp = TempDir::new().unwrap();

        let result = writable(tmp.path()).update_note(Parameters(UpdateNoteParam {
            filename: "20260101_000000.md".to_string(),
            body: "ghost".to_string(),
            revision: None,
        }));

        assert!(result.is_err());
        assert!(!tmp.path().join("data/notes/20260101_000000.md").exists());
    }

    /// Writing with the revision `read_note` returned is refused if the app or the CLI
    /// changed the body in the meantime. Another writer's edit is never silently overwritten.
    #[test]
    fn updating_with_a_stale_revision_is_refused() {
        let tmp = TempDir::new().unwrap();
        let server = writable(tmp.path());
        let created = server
            .create_note(Parameters(CreateNoteParam {
                body: "before".to_string(),
                ..CreateNoteParam::default()
            }))
            .unwrap()
            .0;
        let read = server
            .read_note(Parameters(FilenameParam {
                filename: created.filename.clone(),
            }))
            .unwrap()
            .0;
        let filename = NoteFilename::parse(&created.filename).unwrap();
        magical_merchant_core::update_note(
            tmp.path(),
            &filename,
            "from the app",
            Context::default,
            None,
        )
        .unwrap();

        let result = server.update_note(Parameters(UpdateNoteParam {
            filename: created.filename.clone(),
            body: "from the agent".to_string(),
            revision: Some(read.revision),
        }));

        let Err(message) = result else {
            panic!("a stale revision must be refused");
        };
        assert!(message.contains("changed since it was read"));
        assert_eq!(
            magical_merchant_core::read_note_by_filename(tmp.path(), &filename).unwrap(),
            "from the app"
        );

        // A revision read again goes through
        let fresh = server
            .read_note(Parameters(FilenameParam {
                filename: created.filename.clone(),
            }))
            .unwrap()
            .0;
        let updated = server
            .update_note(Parameters(UpdateNoteParam {
                filename: created.filename,
                body: "from the agent".to_string(),
                revision: Some(fresh.revision),
            }))
            .unwrap()
            .0;
        assert!(updated.revision.is_some());
    }

    fn create(base: &Path, kind: NoteKind, body: &str) -> String {
        magical_merchant_core::create_draft(
            base,
            kind,
            body,
            &[],
            &mac_at_shibuya(),
            Provenance::default(),
        )
        .unwrap()
        .as_str()
        .to_string()
    }

    fn a_codex(base: &Path, body: &str) -> String {
        create(base, NoteKind::Codex, body)
    }

    fn a_note(base: &Path, body: &str) -> String {
        create(base, NoteKind::Note, body)
    }

    fn commit(base: &Path, filename: &str, message: &str) -> String {
        let name = NoteFilename::parse(filename).unwrap();
        magical_merchant_core::commit_note_version(base, &name, Some(message))
            .unwrap()
            .id
    }

    /// A row says how far a Codex has come, so an agent need not open the versions of
    /// every document to find the one whose draft moved. A plain Note has no such thing.
    #[test]
    fn a_codex_row_carries_its_versions_and_a_note_row_does_not() {
        let tmp = TempDir::new().unwrap();
        let codex = a_codex(tmp.path(), "# 版のある文書\n一");
        commit(tmp.path(), &codex, "first");
        writable(tmp.path())
            .update_note(Parameters(UpdateNoteParam {
                filename: codex.clone(),
                body: "# 版のある文書\n二".to_string(),
                revision: None,
            }))
            .unwrap();
        a_note(tmp.path(), "# ただのノート");

        let rows = server(tmp.path()).list_notes().unwrap().0.notes;

        let codex_row = rows.iter().find(|r| r.filename == codex).unwrap();
        assert_eq!(codex_row.version_count, Some(1));
        assert_eq!(codex_row.dirty, Some(true));
        let note_row = rows.iter().find(|r| r.filename != codex).unwrap();
        assert_eq!(note_row.version_count, None);
        assert_eq!(note_row.dirty, None);
    }

    #[test]
    fn reading_a_record_says_which_kind_it_is() {
        let tmp = TempDir::new().unwrap();
        let codex = a_codex(tmp.path(), "# 版のある文書");
        let note = a_note(tmp.path(), "# ただのノート");
        let read = |filename: String| {
            server(tmp.path())
                .read_note(Parameters(FilenameParam { filename }))
                .unwrap()
                .0
                .kind
        };

        assert_eq!(read(codex), "codex");
        assert_eq!(read(note), "note");
    }

    /// Every file under the data directory with its bytes, to compare before and after.
    fn tree(dir: &Path) -> BTreeMap<PathBuf, Vec<u8>> {
        let mut files = BTreeMap::new();
        for entry in fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                files.extend(tree(&path));
            } else {
                files.insert(path.clone(), fs::read(&path).unwrap());
            }
        }
        files
    }

    /// The server meant to be read-only lists exactly these. Spelled out rather than
    /// derived from `WRITE_TOOLS`: a new write tool someone forgot to add there is
    /// the mistake this has to catch.
    #[test]
    fn the_read_only_server_lists_exactly_the_tools_that_only_read() {
        let tmp = TempDir::new().unwrap();

        let mut names = tool_names(&server(tmp.path()));
        names.sort();

        assert_eq!(
            names,
            [
                "backlinks",
                "diff_codex_versions",
                "list_codex_versions",
                "list_glyphs",
                "list_notes",
                "list_places",
                "list_scrawl_dates",
                "list_tags",
                "list_templates",
                "read_codex_version",
                "read_note",
                "read_note_section",
                "read_scrawl",
                "read_scrawl_range",
                "read_template",
                "search",
            ]
        );
    }

    #[test]
    fn a_codexs_versions_come_back_newest_first_with_where_the_draft_stands() {
        let tmp = TempDir::new().unwrap();
        let filename = a_codex(tmp.path(), "# 題\n一");
        let first = commit(tmp.path(), &filename, "first");
        writable(tmp.path())
            .update_note(Parameters(UpdateNoteParam {
                filename: filename.clone(),
                body: "# 題\n一二".to_string(),
                revision: None,
            }))
            .unwrap();

        let out = server(tmp.path())
            .list_codex_versions(Parameters(FilenameParam { filename }))
            .unwrap()
            .0;

        assert_eq!(out.versions.len(), 1);
        assert_eq!(out.versions[0].id, first);
        assert_eq!(out.versions[0].message.as_deref(), Some("first"));
        assert!(out.dirty);
        assert_eq!(out.bytes_delta, 3, "the draft grew by one kanji");
    }

    #[test]
    fn a_version_reads_as_the_body_it_was_committed_with() {
        let tmp = TempDir::new().unwrap();
        let filename = a_codex(tmp.path(), "# 題\n当時");
        let id = commit(tmp.path(), &filename, "first");
        writable(tmp.path())
            .update_note(Parameters(UpdateNoteParam {
                filename: filename.clone(),
                body: "# 題\n今".to_string(),
                revision: None,
            }))
            .unwrap();

        let out = server(tmp.path())
            .read_codex_version(Parameters(VersionParam { filename, id }))
            .unwrap()
            .0;

        assert_eq!(out.body, "# 題\n当時");
    }

    /// With no `to`, and with the `draft` the output itself reports, the other side
    /// is the current body. An agent copying the name back must not get a refusal.
    #[test]
    fn a_diff_runs_against_the_draft_unless_told_otherwise() {
        let tmp = TempDir::new().unwrap();
        let filename = a_codex(tmp.path(), "# 題\n前");
        let from = commit(tmp.path(), &filename, "first");
        writable(tmp.path())
            .update_note(Parameters(UpdateNoteParam {
                filename: filename.clone(),
                body: "# 題\n後".to_string(),
                revision: None,
            }))
            .unwrap();
        let diff = |to: Option<&str>| {
            server(tmp.path())
                .diff_codex_versions(Parameters(DiffParam {
                    filename: filename.clone(),
                    from: from.clone(),
                    to: to.map(str::to_string),
                }))
                .unwrap()
                .0
        };

        let by_default = diff(None);

        assert!(by_default.diff.contains("-前"));
        assert!(by_default.diff.contains("+後"));
        assert_eq!(by_default.to, "draft");
        assert_eq!(diff(Some("draft")).diff, by_default.diff);
    }

    #[test]
    fn the_version_tools_refuse_a_plain_note() {
        let tmp = TempDir::new().unwrap();
        let filename = a_note(tmp.path(), "# ただのノート");

        let result = server(tmp.path()).list_codex_versions(Parameters(FilenameParam { filename }));

        assert!(result.is_err());
    }

    #[test]
    fn a_version_id_cannot_climb_out_of_the_versions_directory() {
        let tmp = TempDir::new().unwrap();
        let filename = a_codex(tmp.path(), "# 題");

        let result = server(tmp.path()).read_codex_version(Parameters(VersionParam {
            filename,
            id: "../../notes/secret".to_string(),
        }));

        assert!(result.is_err());
    }

    /// "Read-only" is a claim about the disk, not about the list of names. The read tools
    /// are the ones that run on a launch without `--allow-write`.
    #[test]
    fn reading_every_way_a_codex_can_be_read_changes_no_file() {
        let tmp = TempDir::new().unwrap();
        let filename = a_codex(tmp.path(), "# 題\n本文");
        let id = commit(tmp.path(), &filename, "first");
        let before = tree(tmp.path());
        let reader = server(tmp.path());

        reader.list_notes().unwrap();
        reader
            .read_note(Parameters(FilenameParam {
                filename: filename.clone(),
            }))
            .unwrap();
        reader
            .list_codex_versions(Parameters(FilenameParam {
                filename: filename.clone(),
            }))
            .unwrap();
        reader
            .read_codex_version(Parameters(VersionParam {
                filename: filename.clone(),
                id: id.clone(),
            }))
            .unwrap();
        reader
            .diff_codex_versions(Parameters(DiffParam {
                filename,
                from: id,
                to: None,
            }))
            .unwrap();

        assert_eq!(tree(tmp.path()), before);
    }

    /// Deleting a version only exists for the app's undo toast, and a note's deletion is a
    /// person's. Neither is one more write tool waiting for a flag.
    #[test]
    fn no_launch_can_delete_anything() {
        let tmp = TempDir::new().unwrap();

        let names = tool_names(&writable(tmp.path()));

        assert!(names.iter().all(|n| !n.contains("delete")), "{names:?}");
    }

    /// An entry an agent wrote is told from one written by hand by the same field as a
    /// note: without it the journal cannot say who said what.
    #[test]
    fn an_added_entry_lands_on_today_and_says_it_came_through_mcp() {
        let tmp = TempDir::new().unwrap();

        let out = writable(tmp.path())
            .add_scrawl(Parameters(AddScrawlParam {
                text: "  追記 #memo \n".to_string(),
            }))
            .unwrap()
            .0;

        let day = server(tmp.path())
            .read_scrawl(Parameters(DateParam { date: out.date }))
            .unwrap()
            .0;
        assert_eq!(day.entries.len(), 1);
        assert_eq!(day.entries[0].text, "追記 #memo");
        assert_eq!(day.entries[0].source.as_deref(), Some("mcp"));
    }

    #[test]
    fn a_blank_entry_is_refused_and_makes_no_day_file() {
        let tmp = TempDir::new().unwrap();

        let result = writable(tmp.path()).add_scrawl(Parameters(AddScrawlParam {
            text: " \n\t".to_string(),
        }));

        assert!(result.is_err());
        assert!(tree(tmp.path()).is_empty());
    }

    #[test]
    fn a_created_codex_is_a_codex_marked_as_written_through_mcp() {
        let tmp = TempDir::new().unwrap();

        let filename = writable(tmp.path())
            .create_codex(Parameters(CreateCodexParam {
                body: "# 育つ文書".to_string(),
                tags: None,
            }))
            .unwrap()
            .0
            .filename;

        let out = server(tmp.path())
            .read_note(Parameters(FilenameParam { filename }))
            .unwrap()
            .0;
        assert_eq!(out.kind, "codex");
        assert_eq!(out.source.as_deref(), Some("mcp"));
    }

    #[test]
    fn an_empty_body_is_not_a_codex() {
        let tmp = TempDir::new().unwrap();

        let result = writable(tmp.path()).create_codex(Parameters(CreateCodexParam {
            body: "  \n".to_string(),
            tags: None,
        }));

        assert!(result.is_err());
        assert!(tree(tmp.path()).is_empty());
    }

    /// The ID and the body survive, and nothing commits a version on the way: a promoted
    /// note starts with an empty history until a person says otherwise.
    #[test]
    fn promoting_keeps_the_id_and_body_and_commits_nothing() {
        let tmp = TempDir::new().unwrap();
        let filename = a_note(tmp.path(), "# 育てる");

        let out = writable(tmp.path())
            .promote_to_codex(Parameters(FilenameParam {
                filename: filename.clone(),
            }))
            .unwrap()
            .0;

        assert_eq!(out.filename, filename);
        let reader = server(tmp.path());
        let read = reader
            .read_note(Parameters(FilenameParam {
                filename: filename.clone(),
            }))
            .unwrap()
            .0;
        assert_eq!(read.kind, "codex");
        assert_eq!(read.body, "# 育てる");
        let versions = reader
            .list_codex_versions(Parameters(FilenameParam { filename }))
            .unwrap()
            .0;
        assert!(versions.versions.is_empty());
    }

    #[test]
    fn promoting_a_missing_note_is_refused() {
        let tmp = TempDir::new().unwrap();

        let result = writable(tmp.path()).promote_to_codex(Parameters(FilenameParam {
            filename: "20260101_000000.md".to_string(),
        }));

        assert!(result.is_err());
    }

    /// Frontmatter `time` as written on disk, and what MCP hands an agent for it.
    /// MCP spells a zero offset `+00:00` where the frontmatter says `Z`, and keeps the
    /// fraction at 3, 6 or 9 digits, never trimmed. Frozen from chrono's `to_rfc3339`.
    const MCP_TIMES: &[(&str, &str)] = &[
        ("2026-03-20T05:30:45Z", "2026-03-20T05:30:45+00:00"),
        ("2026-03-20T05:30:45+00:00", "2026-03-20T05:30:45+00:00"),
        ("2026-03-20T05:30:45-00:00", "2026-03-20T05:30:45+00:00"),
        ("2026-03-20T14:30:45+09:00", "2026-03-20T14:30:45+09:00"),
        (
            "2026-03-20T14:30:45.544569369+09:00",
            "2026-03-20T14:30:45.544569369+09:00",
        ),
        (
            "2026-03-20T14:30:45.123400+09:00",
            "2026-03-20T14:30:45.123400+09:00",
        ),
        (
            "2026-03-20T14:30:45.120+09:00",
            "2026-03-20T14:30:45.120+09:00",
        ),
        (
            "2026-03-20T14:30:45.1+09:00",
            "2026-03-20T14:30:45.100+09:00",
        ),
        (
            "2026-03-20T00:00:45.000000001-05:30",
            "2026-03-20T00:00:45.000000001-05:30",
        ),
    ];

    fn a_note_written_at(base: &Path, time: &str) -> String {
        let dir = base.join("data/notes");
        fs::create_dir_all(&dir).unwrap();
        let filename = "20260320_143045.md".to_string();
        fs::write(
            dir.join(&filename),
            format!("---\ntime: {time}\nupdated: {time}\n---\n\n# 時刻\n"),
        )
        .unwrap();
        filename
    }

    #[test]
    fn mcp_times_are_rfc3339_with_a_numeric_zero_offset_and_untrimmed_fractions() {
        for (written, expected) in MCP_TIMES {
            let tmp = TempDir::new().unwrap();
            let filename = a_note_written_at(tmp.path(), written);
            let reader = server(tmp.path());

            let listed = reader.list_notes().unwrap().0;
            let read = reader
                .read_note(Parameters(FilenameParam { filename }))
                .unwrap()
                .0;

            assert_eq!(
                listed.notes[0].time.as_deref(),
                Some(*expected),
                "{written}"
            );
            assert_eq!(read.time.as_deref(), Some(*expected), "{written}");
            assert_eq!(read.updated.as_deref(), Some(*expected), "{written}");
        }
    }

    /// A version's `time` is read from its own frontmatter and handed out the way a note's is.
    #[test]
    fn a_codex_version_time_keeps_its_offset_and_its_milliseconds() {
        for (written, expected) in [
            (
                "2026-09-17T14:03:00.250+09:00",
                "2026-09-17T14:03:00.250+09:00",
            ),
            ("2026-09-17T05:03:00.250Z", "2026-09-17T05:03:00.250+00:00"),
        ] {
            let tmp = TempDir::new().unwrap();
            let codex = tmp.path().join("data/codex");
            fs::create_dir_all(codex.join("20260917_140000")).unwrap();
            fs::write(
                codex.join("20260917_140000.md"),
                "---\ntime: 2026-09-17T14:00:00+09:00\n---\n\nbody",
            )
            .unwrap();
            fs::write(
                codex.join("20260917_140000/20260917_140300-0123abcd.md"),
                format!("---\ntime: {written}\nmessage: m\n---\nbody"),
            )
            .unwrap();

            let out = server(tmp.path())
                .list_codex_versions(Parameters(FilenameParam {
                    filename: "20260917_140000.md".to_string(),
                }))
                .unwrap()
                .0;

            assert_eq!(out.versions[0].time, expected, "{written}");
        }
    }

    /// A snapshot's time is its file's mtime in this machine's zone, so only the shape is
    /// fixed here: the milliseconds padded to three digits and a numeric offset, never `Z`.
    #[test]
    fn a_snapshot_time_is_rfc3339_with_milliseconds_and_a_numeric_offset() {
        let tmp = TempDir::new().unwrap();
        let dir = tmp.path().join("history/20260320_143045");
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("20260320_143046.md");
        fs::write(&path, "---\ntime: 2026-03-20T14:30:45+09:00\n---\n\nbody").unwrap();
        let mtime = std::time::UNIX_EPOCH + std::time::Duration::new(1_774_000_000, 250_000_000);
        fs::File::options()
            .write(true)
            .open(&path)
            .unwrap()
            .set_modified(mtime)
            .unwrap();

        let out = writable(tmp.path())
            .list_note_history(Parameters(FilenameParam {
                filename: "20260320_143045.md".to_string(),
            }))
            .unwrap()
            .0;

        let time = &out.snapshots[0].time;
        let (wall, offset) = time.split_at(time.len() - 6);
        assert!(wall.ends_with(":40.250"), "{time}");
        assert_eq!(wall.len(), "2026-03-20T00:00:40.250".len(), "{time}");
        assert!(offset.starts_with(['+', '-']), "{time}");
        assert_eq!(&offset[3..4], ":", "{time}");
    }

    /// What a `date` / `from` / `to` argument accepts, and the words an agent gets back
    /// when it does not. Frozen from chrono's `%Y-%m-%d`.
    #[test]
    fn a_date_argument_is_read_or_refused_in_words() {
        for (text, expected) in [
            ("2026-03-01", Ok("2026-03-01")),
            ("2026-3-1", Ok("2026-03-01")),
            (" 2026-03-01", Ok("2026-03-01")),
            (
                "2026-03-01 ",
                Err("Invalid date '2026-03-01 ': trailing input"),
            ),
            (
                "2026-03-01x",
                Err("Invalid date '2026-03-01x': trailing input"),
            ),
            (
                "2026-13-01",
                Err("Invalid date '2026-13-01': input is out of range"),
            ),
            (
                "2026-02-30",
                Err("Invalid date '2026-02-30': input is out of range"),
            ),
            (
                "abc",
                Err("Invalid date 'abc': input contains invalid characters"),
            ),
            (
                "2026-03",
                Err("Invalid date '2026-03': premature end of input"),
            ),
            ("", Err("Invalid date '': premature end of input")),
        ] {
            let got = parse_date(text).map(|d| d.to_string());

            assert_eq!(got.as_deref().map_err(String::as_str), expected, "{text:?}");
        }
    }

    /// What an agent gets, as the JSON it reads.
    fn json<T: serde::Serialize>(out: &T) -> serde_json::Value {
        serde_json::to_value(out).unwrap()
    }

    fn stem(filename: &str) -> &str {
        filename.trim_end_matches(".md")
    }

    /// A note links here by its stem; the note itself, linking to its own stem, is not
    /// a backlink of itself.
    #[test]
    fn backlinks_list_the_notes_and_entries_that_link_here_but_not_the_note_itself() {
        let tmp = TempDir::new().unwrap();
        let target = a_note(tmp.path(), "# Target");
        magical_merchant_core::update_note(
            tmp.path(),
            &NoteFilename::parse(&target).unwrap(),
            &format!("# Target\nme [[{}]]", stem(&target)),
            Context::default,
            None,
        )
        .unwrap();
        let linking = a_note(tmp.path(), &format!("# Linking\nsee [[{}]]", stem(&target)));
        a_note(tmp.path(), "# Unrelated");
        write_day(
            tmp.path(),
            "2026-01-15",
            &[
                (
                    9,
                    &format!("ref [[{}]]", stem(&target)),
                    &Context::default(),
                ),
                (10, "nothing", &Context::default()),
            ],
        );

        let out = server(tmp.path())
            .backlinks(Parameters(FilenameParam { filename: target }))
            .unwrap()
            .0;

        let hits: Vec<(String, Option<String>, Option<usize>)> = out
            .hits
            .iter()
            .map(|h| (h.kind.clone(), h.filename.clone(), h.index))
            .collect();
        assert_eq!(
            hits,
            [
                ("note".to_string(), Some(linking), None),
                ("scrawl".to_string(), None, Some(0)),
            ]
        );
    }

    fn note_at(base: &Path, filename: &str, time: &str, body: &str) {
        let dir = base.join("data/notes");
        fs::create_dir_all(&dir).unwrap();
        fs::write(
            dir.join(filename),
            format!("---\ntime: {time}\n---\n\n{body}"),
        )
        .unwrap();
    }

    #[test]
    fn search_ignores_case_and_can_list_the_newest_first() {
        let tmp = TempDir::new().unwrap();
        note_at(
            tmp.path(),
            "20260101_090000.md",
            "2026-01-01T09:00:00+09:00",
            "old Rust note",
        );
        note_at(
            tmp.path(),
            "20260301_090000.md",
            "2026-03-01T09:00:00+09:00",
            "new RUST note",
        );
        write_day(
            tmp.path(),
            "2026-02-01",
            &[(9, "rust in between", &Context::default())],
        );
        note_at(
            tmp.path(),
            "20260401_090000.md",
            "2026-04-01T09:00:00+09:00",
            "nothing here",
        );

        let out = server(tmp.path())
            .search(Parameters(QueryParam {
                query: "rust".to_string(),
                order: OrderParam::Newest,
                ..QueryParam::default()
            }))
            .unwrap()
            .0;

        let dates: Vec<&str> = out.hits.iter().map(|h| h.hit.date.as_str()).collect();
        assert_eq!(dates, ["2026-03-01", "2026-02-01", "2026-01-01"]);
    }

    /// What an agent does with a long note: find the part, then read that part alone.
    #[test]
    fn a_hit_leads_to_the_section_it_is_in() {
        let tmp = TempDir::new().unwrap();
        note_at(
            tmp.path(),
            "20260101_090000.md",
            "2026-01-01T09:00:00+09:00",
            "# 引っ越し\n業者を探す\n## 費用\n見積りは三社\n### 敷金\n二か月\n## 業者\n電話した\n",
        );
        note_at(
            tmp.path(),
            "20260201_090000.md",
            "2026-02-01T09:00:00+09:00",
            "# 走る\n朝に走った\n",
        );
        let server = server(tmp.path());

        let found = server
            .search(Parameters(QueryParam {
                query: "見積り 相見積".to_string(),
                ..QueryParam::default()
            }))
            .unwrap()
            .0;

        assert_eq!(found.total, 1);
        // The names a client reads. Those of before are where they were
        let hit = &json(&found)["hits"][0];
        assert_eq!(hit["kind"], "note");
        assert_eq!(hit["title"], "引っ越し");
        assert_eq!(hit["snippet"], "## 費用 見積りは三社 ");
        assert_eq!(hit["heading"], "引っ越し > 費用");
        assert_eq!(hit["matched"], serde_json::json!(["見積り"]));
        let exact = search_by_score(
            tmp.path(),
            "見積り 相見積",
            &[],
            &SearchFilter::default(),
            HitOrder::Score,
            1,
        );
        let exact = exact.unwrap().hits[0].score;
        assert_eq!(hit["score"], (exact * 100.0).round() / 100.0);

        let section = |heading: &str| {
            server.read_note_section(Parameters(SectionParam {
                filename: "20260101_090000.md".to_string(),
                heading: heading.to_string(),
            }))
        };
        assert_eq!(
            section("引っ越し > 費用").unwrap().0.text,
            "## 費用\n見積りは三社\n### 敷金\n二か月\n"
        );
        let Err(refused) = section("費用") else {
            panic!("there is no such way to it");
        };
        assert!(refused.contains("引っ越し > 費用 > 敷金"), "{refused}");
    }

    #[test]
    fn a_search_is_narrowed_by_kind_and_period_and_cut_at_the_limit() {
        let tmp = TempDir::new().unwrap();
        let ctx = Context::default();
        for date in ["2026-02-01", "2026-02-02", "2026-02-03"] {
            write_day(
                tmp.path(),
                date,
                &[(9, "走った", &ctx), (10, "また走った", &ctx)],
            );
        }
        note_at(
            tmp.path(),
            "20260202_090000.md",
            "2026-02-02T09:00:00+09:00",
            "走った",
        );
        let server = server(tmp.path());
        let search = |from: &str, to: &str, limit: Option<usize>| {
            server.search(Parameters(QueryParam {
                query: "走った".to_string(),
                kind: Some(KindParam::Scrawl),
                from: Some(from.to_string()),
                to: Some(to.to_string()),
                limit,
                ..QueryParam::default()
            }))
        };

        let two_days = search("2026-02-02", "2026-02-03", None).unwrap().0;
        assert_eq!((two_days.hits.len(), two_days.total), (4, 4));
        let cut = search("2026-02-01", "2026-02-03", Some(1)).unwrap().0;
        assert_eq!((cut.hits.len(), cut.total), (1, 6));
        let one_day = search("2026-02-02", "2026-02-02", None).unwrap().0;
        assert_eq!(one_day.total, 2);
        assert!(search("2026-02-03", "2026-02-01", None).is_err());
        assert!(search("yesterday", "2026-02-01", None).is_err());
    }

    /// A client written before there was more to ask sends these two and nothing else.
    #[test]
    fn a_query_and_tags_are_still_enough_to_ask() {
        let param: QueryParam =
            serde_json::from_value(serde_json::json!({"query": "走った", "tags": ["run"]}))
                .unwrap();
        assert_eq!(param.query, "走った");

        let param: QueryParam = serde_json::from_value(
            serde_json::json!({"query": "", "kind": "codex", "order": "newest"}),
        )
        .unwrap();
        assert!(matches!(param.kind, Some(KindParam::Codex)));
        assert!(matches!(param.order, OrderParam::Newest));
    }

    #[test]
    fn search_with_only_tags_lists_every_record_carrying_them() {
        let tmp = TempDir::new().unwrap();
        note_at(
            tmp.path(),
            "20260101_090000.md",
            "2026-01-01T09:00:00+09:00",
            "a note #memo",
        );
        note_at(
            tmp.path(),
            "20260102_090000.md",
            "2026-01-02T09:00:00+09:00",
            "a note without",
        );
        write_day(
            tmp.path(),
            "2026-02-01",
            &[
                (9, "an entry #Memo", &Context::default()),
                (10, "an entry without", &Context::default()),
            ],
        );

        let out = server(tmp.path())
            .search(Parameters(QueryParam {
                tags: vec!["memo".to_string()],
                ..QueryParam::default()
            }))
            .unwrap()
            .0;

        let hits: Vec<(&str, &str)> = out
            .hits
            .iter()
            .map(|h| (h.hit.kind.as_str(), h.hit.date.as_str()))
            .collect();
        assert_eq!(hits, [("scrawl", "2026-02-01"), ("note", "2026-01-01")]);
    }

    #[test]
    fn scrawl_dates_come_newest_first_as_days() {
        let tmp = TempDir::new().unwrap();
        let ctx = Context::default();
        write_day(tmp.path(), "2026-01-15", &[(9, "a", &ctx)]);
        write_day(tmp.path(), "2026-03-01", &[(9, "b", &ctx)]);
        write_day(tmp.path(), "2025-12-31", &[(9, "c", &ctx)]);

        let out = server(tmp.path()).list_scrawl_dates().unwrap().0;

        assert_eq!(
            json(&out),
            serde_json::json!({"dates": ["2026-03-01", "2026-01-15", "2025-12-31"]})
        );
    }

    /// An agent sees a template as written. Resolving `{{date}}` here would hand it one
    /// day's note instead of the template.
    #[test]
    fn templates_are_listed_and_read_with_their_variables_unresolved() {
        let tmp = TempDir::new().unwrap();
        magical_merchant_core::save_template(
            tmp.path(),
            &NoteFilename::parse("daily.md").unwrap(),
            "# {{date}}\n- ",
            &["daily".to_string()],
        )
        .unwrap();
        let reader = server(tmp.path());

        let listed = reader.list_templates().unwrap().0;
        let read = reader
            .read_template(Parameters(TemplateParam {
                filename: "daily.md".to_string(),
            }))
            .unwrap()
            .0;

        assert_eq!(
            json(&listed),
            serde_json::json!({"templates": [{
                "filename": "daily.md",
                "name": "daily",
                "tags": ["daily"],
                "preview": "{{date}}",
            }]})
        );
        assert_eq!(
            json(&read),
            serde_json::json!({"body": "# {{date}}\n- ", "tags": ["daily"]})
        );
    }

    /// Broken frontmatter is no reason to hide the body: it comes back, and the metadata
    /// that could not be read is left empty.
    #[test]
    fn a_note_with_broken_frontmatter_still_reads_with_empty_metadata() {
        let tmp = TempDir::new().unwrap();
        let dir = tmp.path().join("data/notes");
        fs::create_dir_all(&dir).unwrap();
        fs::write(
            dir.join("20260101_120000.md"),
            "---\ntime: [broken\n---\nthe body #kept",
        )
        .unwrap();

        let out = server(tmp.path())
            .read_note(Parameters(FilenameParam {
                filename: "20260101_120000.md".to_string(),
            }))
            .unwrap()
            .0;

        assert_eq!(
            json(&out),
            serde_json::json!({
                "filename": "20260101_120000.md",
                "kind": "note",
                "time": null,
                "updated": null,
                "tags": ["kept"],
                "origin": null,
                "template": null,
                "view": null,
                "source": null,
                "context": null,
                "revision": Revision::of("the body #kept").to_string(),
                "body": "the body #kept",
            })
        );
    }

    /// The revision a history read hands back is the note's as it stands now, the one a
    /// restore is checked against, not the saved copy's.
    #[test]
    fn a_history_read_carries_the_revision_of_the_current_body() {
        let tmp = TempDir::new().unwrap();
        let server = writable(tmp.path());
        let created = server
            .create_note(Parameters(CreateNoteParam {
                body: "before".to_string(),
                ..CreateNoteParam::default()
            }))
            .unwrap()
            .0;
        let updated = server
            .update_note(Parameters(UpdateNoteParam {
                filename: created.filename.clone(),
                body: "after".to_string(),
                revision: None,
            }))
            .unwrap()
            .0;

        let out = server
            .read_note_history(Parameters(HistoryParam {
                filename: created.filename,
                id: updated.snapshot.unwrap().id,
            }))
            .unwrap()
            .0;

        assert_eq!(out.body, "before");
        assert_eq!(out.revision, Some(Revision::of("after").to_string()));
    }

    #[test]
    fn a_restore_answers_the_revision_of_the_body_it_brought_back() {
        let tmp = TempDir::new().unwrap();
        let server = writable(tmp.path());
        let created = server
            .create_note(Parameters(CreateNoteParam {
                body: "before".to_string(),
                ..CreateNoteParam::default()
            }))
            .unwrap()
            .0;
        let updated = server
            .update_note(Parameters(UpdateNoteParam {
                filename: created.filename.clone(),
                body: "after".to_string(),
                revision: None,
            }))
            .unwrap()
            .0;

        let out = server
            .restore_note(Parameters(RestoreNoteParam {
                filename: created.filename,
                id: updated.snapshot.unwrap().id,
                revision: None,
            }))
            .unwrap()
            .0;

        assert_eq!(out.revision, Some(Revision::of("before").to_string()));
    }

    fn at(latitude: f64, longitude: f64) -> Context {
        Context {
            location: Some(Location {
                latitude,
                longitude,
            }),
            ..Context::default()
        }
    }

    /// A Codex counts as a note written there. A note whose metadata cannot be read only
    /// misses the map; the listing goes on. Places written at as often come in key order.
    #[test]
    fn places_count_codexes_skip_unreadable_notes_and_break_ties_by_key() {
        let tmp = TempDir::new().unwrap();
        write_day(
            tmp.path(),
            "2026-01-15",
            &[
                (9, "north", &at(43.06, 141.35)),
                (10, "west", &at(-33.86, -70.66)),
            ],
        );
        magical_merchant_core::create_draft(
            tmp.path(),
            NoteKind::Codex,
            "# Codex",
            &[],
            &at(35.6762, 139.6503),
            Provenance::default(),
        )
        .unwrap();
        let dir = tmp.path().join("data/notes");
        fs::create_dir_all(&dir).unwrap();
        fs::write(
            dir.join("20260101_120000.md"),
            "---\ntime: [broken\n---\n\nbody",
        )
        .unwrap();

        let out = server(tmp.path()).list_places().unwrap().0;

        let today = Day::today_local().ymd();
        assert_eq!(
            json(&out),
            serde_json::json!({"places": [
                {
                    "place_key": "-33.86,-70.66",
                    "latitude": -33.86,
                    "longitude": -70.66,
                    "place": null,
                    "entries": 1,
                    "notes": 0,
                    "first": "2026-01-15",
                    "last": "2026-01-15",
                },
                {
                    "place_key": "35.68,139.65",
                    "latitude": 35.68,
                    "longitude": 139.65,
                    "place": null,
                    "entries": 0,
                    "notes": 1,
                    "first": today,
                    "last": today,
                },
                {
                    "place_key": "43.06,141.35",
                    "latitude": 43.06,
                    "longitude": 141.35,
                    "place": null,
                    "entries": 1,
                    "notes": 0,
                    "first": "2026-01-15",
                    "last": "2026-01-15",
                },
            ]})
        );
    }
}
