# Architecture

Magical Merchant is a local-first note-taking app. Every save is a plain
Markdown file written to the device; the network is only involved when the
optional background sync runs. This page maps the moving parts and the
decisions behind them.

Other guides: [Feature tour](features.md) ·
[Development](development.md) · [Install](install.md) ·
[Sync](sync.md)

## System overview

```mermaid
flowchart LR
    subgraph Device["Device (macOS / Android)"]
        UI["SolidJS WebView<br/>frontend/src"]
        Shell["Tauri shell (Rust)<br/>backend"]
        Core["magical-merchant-core<br/>core/"]
        Files[("Markdown files<br/>app data dir")]
        UI <-- "IPC (typedInvoke)" --> Shell
        Shell --> Core
        Core --> Files
    end

    CLI["cli/<br/>terminal client + MCP server"] --> Core

    Bucket[("Your own bucket<br/>(R2 or any S3, optional)")]
    Core -- "HTTPS: the change log" --> Bucket
    Other["Your other devices"] -- "the same" --> Bucket
```

Three consumers share the same core crate: the desktop/mobile app, the
`cli/` binary (a terminal client that opens notes in `$EDITOR`, and the MCP
server behind `magical-merchant mcp`), and the benchmarks. The core knows
nothing about Tauri or the UI — it takes a base directory and works on files.
Only sync reaches the network, over an HTTP client the caller hands in.

Because three writers can touch the same note, every body write goes
through one core function that takes the revision the writer read. A write
whose revision no longer matches is refused; the app then reloads and keeps
the typed text behind Revert, the CLI keeps it in a scratch file.

## Key design decisions

- **Local-first saves.** A capture or an edit never waits on the network.
  Sync is a separate, debounced background step; if it never runs, the app
  is still fully functional.
- **Plain Markdown on disk.** The store is human-readable files, one per
  note and one per Scrawl day. There is no database to migrate or corrupt;
  sync and search operate on the same files the user could read themselves.
- **Framework-independent core.** All business logic (scrawl, notes,
  search, sync diffing) lives in `core/` so the Tauri shell stays a thin
  command layer and the same logic serves the MCP server.
- **Sync without a server.** Devices share a numbered change log in a storage
  bucket. A number is written once, by whichever device is first, so the
  devices need nobody to decide between them. What each file becomes is
  worked out on the device, from its own version, theirs and the last one both
  agreed on. Where the two do not fit together this device's version stays and
  the other goes to `conflicts/`.

## On-disk layout

```
<app data dir>/
├── data/                      # everything under here syncs
│   ├── scrawl/
│   │   └── 2026-08-09.md      # one file per day, entries appended
│   ├── notes/
│   │   └── 20260809_143000.md # one file per note, frontmatter + body
│   └── codex/                 # notes that grow; the directory is what makes them a Codex
│       ├── 20260810_090000.md # same ID format — promotion is a rename
│       └── 20260810_090000/   # explicitly committed versions of that Codex
│           └── 20260811_120000-3f9a1c2e.md
├── history/                   # copies taken before CLI / MCP overwrites (newest 20 per note)
├── conflicts/                 # the losing side of a sync conflict
│   └── notes/
│       └── 20260809_143000/
│           └── 20260511-031336.md
├── .sync-base/                # every file as this device and the bucket last agreed on it
├── .sync.lock                 # held for one sync; app and CLI share it
└── sync-config.json           # bucket, key ID, when to sync (shared with the CLI)
```

A Scrawl day file lists the devices used that day once in its
frontmatter; each entry line carries a time prefix and a trailing JSON
context (battery, network, location) that references the device list by
index. Reading expands entries back to self-contained lines, so callers
never see the on-disk compression.

## Frontend structure

```mermaid
flowchart TD
    App["App.tsx (Router)"]
    Layout["AppLayout<br/>rail (wide) / place pill (phone), search field, status, ring, palette, sync state"]
    Scrawl["Scrawl (eager — launch view)"]
    Workspace["Workspace (lazy)<br/>serves /notes and /codex"]
    Browse["Browse (lazy)"]
    Settings["Settings / Templates (lazy)"]
    Editor["MilkdownEditor + MarkdownToolbar (lazy)<br/>Milkdown / ProseMirror / Shiki"]
    Preview["MarkdownPreview<br/>markdown-it + Shiki + Mermaid"]

    App --> Layout
    Layout --> Scrawl
    Layout --> Workspace
    Layout --> Browse
    Layout --> Settings
    Workspace --> Preview
    Workspace -. "the writing screen<br/>(edit=1)" .-> Editor
```

One view serves both Markdown surfaces: `/codex` is `Workspace` with
`kind="codex"`, reading a different directory. A note opens in the
**viewer** (`MarkdownPreview`), and the editor mounts only on the **writing
screen**, which Enter, `e`, a double click or the pencil opens and Esc leaves;
the URL carries which one is showing (`edit=1`). A Codex whose history is
open stays in the viewer, with diff marks in the gutter.

Scrawl is the launch view, so everything the editor drags in
(Milkdown, ProseMirror, Shiki) is split out of the startup bundle and
prefetched during idle time. All Tauri commands go through `typedInvoke`
(`lib/commands.ts`), which types every command and notifies listeners on
each successful mutation — that single hook drives auto-sync scheduling.

## Quick capture flow

```mermaid
sequenceDiagram
    actor User
    participant UI as CaptureBar
    participant Ctx as location tracker
    participant Rust as Tauri command
    participant Core as core crate
    participant Sync as sync client

    User->>UI: Enter
    UI->>Ctx: getClientContext()
    Note over Ctx: last known fix returned immediately —<br/>cold GPS waits at most 1.5s
    UI->>Rust: save_quick_capture(text, context)
    Rust->>Core: save_scrawl_entry
    Core->>Core: append to data/scrawl/YYYY-MM-DD.md
    Rust-->>UI: ok — entry visible, input cleared
    UI--)Sync: local mutation event
    Note over Sync: 5s debounce, only if auto-sync is on
    Sync->>Rust: sync_start
    Rust->>Core: domain::sync::log::run
    Core->>Core: compare data/ with .sync-base/
    Core->>Core: write the next entry of the log in the bucket
    Note over Core: if another device was first:<br/>read what it wrote, merge, try the next number
```

The save path never blocks on the network or on a GPS fix: coordinates come
from a warm cache that refreshes in the background, and sync happens after
the entry is already on disk.

## Module index

| Path                                                                        | Responsibility                                                                                                                                                                   |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`core/src/domain/`](../core/src/domain)                                    | The app's rules and the operations that apply them, one directory or file per thing; the rows below, and [Code layout](architecture.md#coresrc) for the whole tree               |
| [`core/src/domain/data.rs`](../core/src/domain/data.rs)                     | Where `data/` is; each kind's directory hangs off it                                                                                                                             |
| [`core/src/domain/scrawl/`](../core/src/domain/scrawl)                      | Day-file parsing, appends, deletes; device-list frontmatter compression; the `data/timeline/` move                                                                               |
| [`core/src/domain/note/`](../core/src/domain/note)                          | Note create, open, list, edit, details and delete, the history copies, and list summaries (frontmatter + preview + tags); see the files below                                    |
| [`core/src/domain/note/kind.rs`](../core/src/domain/note/kind.rs)           | `Note` vs `Codex` — decided by the directory, never by a frontmatter key                                                                                                         |
| [`core/src/domain/note/file.rs`](../core/src/domain/note/file.rs)           | The frontmatter record and the body rewrite: what a save keeps, stamps and refuses                                                                                               |
| [`core/src/domain/note/revision.rs`](../core/src/domain/note/revision.rs)   | The body fingerprint every writer must present, and the one place a stale write is refused                                                                                       |
| [`core/src/domain/note/conflicts.rs`](../core/src/domain/note/conflicts.rs) | Legacy conflict copies, and an ID that ended up in both `notes/` and `codex/`, set aside under `conflicts/`                                                                      |
| [`core/src/domain/note/repair.rs`](../core/src/domain/note/repair.rs)       | The repair pass for notes saved while the editor still saw frontmatter                                                                                                           |
| [`core/src/domain/codex/`](../core/src/domain/codex)                        | Codex versions: the rules in `version.rs` (version IDs, their order, the list row's mark, the `before restore` marker), then commit and its undo, compare, restore and promotion |
| [`core/src/domain/search.rs`](../core/src/domain/search.rs)                 | Substring search across Scrawl, notes and codex, for the search field                                                                                                            |
| [`core/src/domain/browse.rs`](../core/src/domain/browse.rs)                 | Every record newest first, for Browse and the search field's first rows                                                                                                          |
| [`core/src/domain/backlinks.rs`](../core/src/domain/backlinks.rs)           | The records that link a note by `[[ID]]`                                                                                                                                         |
| [`core/src/domain/tags/`](../core/src/domain/tags)                          | The `#tag` rules (`tag.rs`, the pair of `frontend/src/lib/tags.ts`) and the count of records per tag (`usage.rs`)                                                                |
| [`core/src/domain/sync/`](../core/src/domain/sync)                          | One sync over the change log (`log.rs`), catching up, merging, the connection and its key, local scan + hashing, conflict naming and the settings; see [sync.md](sync.md)        |
| [`core/src/domain/templates/`](../core/src/domain/templates)                | Template files and their variables, drafts, and making a Note from one                                                                                                           |
| [`core/src/domain/glyphs/`](../core/src/domain/glyphs)                      | Glyph images: the format and size check, registering, and looking one up by `:name:`                                                                                             |
| [`core/src/domain/device/`](../core/src/domain/device)                      | Where and with what a record was written: the device block, place keys and the cached place names                                                                                |
| [`core/src/services/`](../core/src/services)                                | One outside party each: the file system (`files.rs`), the bucket (`s3.rs`), the OS keyring (`keyring.rs`), the device probe (`os.rs`)                                            |
| [`core/src/utils/`](../core/src/utils)                                      | Code that knows nothing of this app: `clock/`, line `diff.rs`, `error.rs`, generic `frontmatter.rs`, `text.rs`                                                                   |
| [`backend/`](../backend/src)                                                | Tauri commands, deep links, device context, the Android HTTP client for sync                                                                                                     |
| [`frontend/src/`](../frontend/src)                                          | SolidJS views, Milkdown editor integration, client-side device signals                                                                                                           |
| [`worker/`](../worker/src)                                                  | The server earlier versions synced through. Nothing here calls it any more                                                                                                       |
| [`cli/`](../cli/src)                                                        | Terminal client (`list` / `show` / `edit` / `new` / `import` / `scrawl` / `sync`) and the MCP server (`mcp`)                                                                     |

> [!NOTE]
> UI priorities (simple → lightweight → stylish), the Milkdown plugin
> policy, and editor performance constraints are defined in
> [`CLAUDE.md`](../CLAUDE.md) and apply to every UI change.
