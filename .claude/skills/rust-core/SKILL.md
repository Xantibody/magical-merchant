---
name: rust-core
description: Rust core crate conventions, Tauri command plumbing, MCP CLI, and the verification workflow. Use when adding commands, core logic, or tests.
---

# Rust Core & Plumbing

## Layering

- `core/` is framework-independent business logic — no Tauri types. It is
  consumed by the Tauri app, the MCP CLI, **and Android JNI** (widget capture),
  so keep entry points free of app-only assumptions
- `backend/` wraps core functions as Tauri commands
- Frontend calls go through `typedInvoke` (`lib/commands.ts`) — add the
  command's types there, never call `invoke` raw
- Every time string is printed and parsed by `core::utils::clock`, never by
  jiff's own printers, parsers or serde; cli and the app import only `clock`

## Adding a Tauri command — checklist

1. Core logic + unit tests in `core/`
2. Command in `backend/src/commands/<thing>.rs`, the file named after the
   thing in `core/src/domain` it acts on (`note`, `codex`, `scrawl`,
   `templates`, `sync/…`), with a test through `test_app()` beside it
3. Add its path (`commands::note::create_draft`) to the one
   `generate_handler!` list in `backend/src/app.rs`, in that thing's group
4. Refuse with `CommandError` (`commands/error.rs`): a `CoreError` or
   `SyncError` keeps its kind through `?`, plain words become `other`. Never
   `map_err(|e| e.to_string())` a core error: the kind is what the screen
   branches on
5. Types in `lib/commands.ts` (`typedInvoke`)
6. **Handler in `frontend/dev/ipc-mock.js`** — unknown commands throw in the
   browser harness so the gap is visible; a failure path throws
   `commandError(kind, message)`
7. If it reads/writes notes: respect storage invariants (sync-storage skill)

## CLI (`cli/`, binary `magical-merchant`)

One binary, two jobs. `commands.rs` holds `list` / `show` / `edit` / `new` /
`import`; `edit` writes the body (never the frontmatter) to a scratch file,
runs `$VISUAL` / `$EDITOR` (`editor.rs`), and writes back only if the body
changed. `notes.rs` is the shared write path — creation (empty body refused,
path turned back into the note's ID) and overwrites (snapshot, revision
check, core `update_note`) — used by `new` / `import` / `edit` and the MCP
`create_note` / `update_note` tools; never write a note from the CLI or MCP
any other way. Each caller names its own `Source`, and the `Context` it
records comes from core's `domain::device::probe` — the same probe the app
runs, so the terminal and the app say the same things about the machine.
Only the coordinate is missing there; see `notes.rs::context`. `import`
additionally carries the creation time (core `create_note_at`): a note's
filename is its creation time and its permanent ID, so a note written
elsewhere can only keep its date if the creating call takes one (the MCP
`create_note`'s `time` goes the same way). It reads
the body from stdin and prints the filename; quirks of any particular
source format belong in a conversion script, not in the binary. A refused
edit (stale, empty, editor failure) keeps the scratch file and prints its
path.
The editor launch is a closure parameter so the flows are unit-tested
without an editor. `scrawl.rs` holds `scrawl add / show / dates`;
`add` only appends (same core call as the Android widget), so it carries
no revision. Entry editing by index is deliberately absent — an index
shifts under a concurrent append.

`sync.rs` is the `sync` subcommand: core's `connect::open` (the bucket in
`sync-config.json` + the key's secret), then `domain::sync::log::run`. It only ever
**reads** the two — connecting a bucket stays in the app, so there is one place
it can be changed. Its `kind`s (`notConfigured` / `notAuthenticated`) come from
`connect::open`, the same call the app's `do_sync` makes. It is the only CLI
command needing core's `sync-client` feature,
which is why the CLI now pulls in reqwest and keyring. The MCP server's `sync`
tool is the same call (`sync::once`).

The MCP server runs only under the `mcp` subcommand (a bare invocation
prints help). `nix run .#mcp` is a wrapper that adds the subcommand.

`server.rs` exposes core as MCP tools (output shapes in `output.rs`). Sixteen
are always there: `list_notes`, `read_note`, `read_note_section`, `backlinks`, `search`,
`list_scrawl_dates`, `read_scrawl`, `read_scrawl_range`, `list_places`,
`list_tags`, `list_templates`, `read_template`, `list_glyphs`,
`list_codex_versions`, `read_codex_version`, `diff_codex_versions`. Fourteen more
(`WRITE_TOOLS`) appear only with `--allow-write`, by not removing their
routes — a tool that is listed and always refuses gives a model nothing to do
but retry. `McpServer::new` picks the `INSTRUCTIONS` opening from the same
flag and appends `WRITABLE_CLOSING`; the two must not disagree, since a client
reads the instructions before the tool list, so the shared body names no write
tool. A test spells out the read-only tool list by hand: a tool forgotten in
`WRITE_TOOLS` is exactly what it has to catch. `list_notes`, `read_note` and
`search` report `kind` (`note` / `codex` /
`scrawl`), so an agent can tell a Codex from a Note. Scrawl entries go out as
values (`parse_scrawl_entry` in core), never as raw lines — external
consumers join on time and location, so keep those fields structured. Place
names come only from the app's `places.json` cache; no tool but `sync` reaches
the network. New core read APIs should be considered for MCP exposure.

`search` is core's `search_by_score` (`core/src/domain/search/`: the rule in
`score.rs`, the operation in `by_score.rs`, both behind the `search-by-score`
feature that only the CLI turns on), not the search field's `search_records`.
It is BM25 over whole records, with the synonyms an agent joins by `|` counted as one
word; the hit then names the section that fits best
(`note/section.rs`). A wrapper around this server reads the hits, so their
fields are only ever added to.

Write tools (`create_note`, `create_codex`, `promote_to_codex`, `edit_note`, `update_note`,
`update_note_details`, `add_scrawl`, `list_note_history`, `read_note_history`, `restore_note`,
`commit_codex_version`, `restore_codex_version`, `save_glyph`, `sync`) exist only behind
`--allow-write` and are removed from the router otherwise — never
listed-but-refused (`WRITE_TOOLS` in `server.rs`; extend it when adding
one). Every note overwrite goes through `snapshot_note` first
(`core/src/domain/note/history.rs`, `<base>/history/<stem>/<id>.md`, outside the
synced `data/`), and writes always use core's note functions so the
frontmatter stays compliant. No delete tool; do not add one without
discussion. Packaged as `nix run .#cli` (`nix/cli.nix`); `.#mcp` wraps it.

Notes come in two kinds (`core/src/domain/note/kind.rs`, `NoteKind`), decided by
directory alone: `data/notes/` is a Note, `data/codex/` is a Codex. The
list (`domain/note/list.rs`) reads both, `locate_note` (`domain/note/open.rs`)
finds an ID in either (Codex first), and `promote_note_to_codex`
(`domain/codex/promote.rs`) is a bare `rename`. Each operation of `domain/note/` is one file named after what a person
does (`create`, `open`, `list`, `edit`, `details`, `delete`), and the save's
decisions live in `file.rs` as plain functions (`rewrite`, `edit_record`). Do not
encode the kind in frontmatter — a build that does not know the key drops it
on save. `relocate_duplicate_ids` handles the one way an ID can end up in
both directories (promotion on one device, offline edit on another).
`create_draft` takes the kind and returns the new note's `NoteFilename`, the ID
every other note operation takes; the app, the CLI and the MCP server all create
through it.

Codex versions (`core/src/domain/codex/`: the rules in `version.rs`, the
operations in `draft.rs`, `commit.rs`, `compare.rs` and `restore.rs`) are not
`history.rs`: history is
a machine-taken, local-only safety copy before an MCP/CLI overwrite; a version
is committed when a person says so, lives at `data/codex/<stem>/<YYYYMMDD_HHMMSS-<8 hex
of the body's SHA-256>>.md` with `time`/`message` frontmatter and the body
only, and syncs as part of the document. Nothing commits automatically.
`commit_note_version` / `list_note_versions` / `read_note_version` /
`diff_note_versions` (unified diff via `utils/diff.rs`: `similar`, Myers) /
`restore_note_version` (revision-guarded, commits a `before restore` version
first) / `note_version_status` (count, dirty, `bytes_delta`) /
`delete_note_version` (only for the app's undo toast right after a commit)
all refuse a plain Note with `CoreError::NotCodex`. `list_notes` puts
`version_count` / `dirty` on every Codex row without opening a version file:
the newest file name's hash suffix is compared with the draft's. MCP lists, reads
and diffs versions on every launch, and commits and restores them with
`--allow-write`, telling the agent to commit only when asked.
`delete_note_version` is not exposed.

Glyphs (`core/src/domain/glyphs/`: rules in `image.rs`, operations in
`register.rs` and `lookup.rs`): user images under `data/glyphs/<name>.<png|svg>`
that `:name:` renders inline. `GlyphName` (`image.rs`) fixes the
charset — the same regex lives in `lib/glyphs.ts`; fix both. Only registered
names resolve, so the tokenizer never touches `12:30:45`.

Scrawl (`core/src/domain/scrawl/`: rules in `entry.rs` (one line) and `day.rs`
(the day file, its name, `expect_same_entry`), operations in `capture.rs`,
`delete.rs`, `journal.rs` and `migrate.rs`). Search and the tag count read
days through `journal::{list_scrawl_dates, read_raw}`.

## Verification

- `just verify` = fmt → check → test; CI mirrors `just fmt/check/test` with
  path filters
- Rust: `just rust::check` (clippy) / `just rust::test`
- Frontend: `just frontend::check` (oxlint + tsc) / `just frontend::test` (Vitest)
- Browser harness: `just frontend::dev-browser` (Vite + IPC mock,
  `BROWSER_MOCK=1`); fixtures are deterministic — extend them when adding
  commands. The mock never reaches production builds
- CSS conventions have tests (`styles/*.test.ts`) — update them when changing
  layout rules they assert
