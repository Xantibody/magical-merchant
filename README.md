<div align="center">
  <img src="backend/icons/icon.svg" width="128" height="128" alt="Magical Merchant">
  <h1>Magical Merchant</h1>
  <p>A local-first journal and Markdown workspace — quick capture in Scrawl, Notes that grow out of it. Rust core, Tauri 2 + SolidJS, minimal UI.</p>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT License"></a>
</div>

![Scrawl](docs/images/scrawl.png)

<p align="center">
  <img src="docs/images/mobile-scrawl.png" width="260" alt="Scrawl on a phone">
  <img src="docs/images/mobile-note.png" width="260" alt="A note on a phone">
</p>

## Features

- **Scrawl** (formerly Timeline) — a day-grouped capture journal that reads
  newest first, with its input field always at the foot: tags, device/place
  context, a calendar jump, a thumb that scrubs through the days, and a
  weekly digest (including _one year ago today_)
- **Note** (formerly Notes) — Markdown files that open as a rendered page
  and switch to a Typora-style Milkdown editor on Enter, `e` or a double
  click. A title field that is the body's own `# heading`, autosave with a
  local one-step revert, Shiki code highlighting, Mermaid diagrams, and a
  per-note markmap laid alongside the text
- **Scrawl grows into Note** — promote a Scrawl entry into a note; the two
  stay linked through the note's `origin` frontmatter
- **Note grows into Codex** — a document you keep adding to; it has a
  surface of its own (`⌘3`), keeps the versions you commit, and syncs them
  with everything else
- **`[[links]]` and backlinks** — link notes by immutable file ID with
  autocomplete, optionally with `|display text`; every note lists the records
  that point at it, and a link pressed while reading shows the record it
  points to before going there
- **Everything pressed is where the hand is** — a wide window has a 64px
  rail of icons at its left edge: the status at its top, and at its foot the
  four places (Scrawl · Note · Codex · 絞る), the search and a +. A phone has
  no header at all, only one word at its foot that says where you are:
  pressing it lists every other place and the search, and a stroke goes back,
  opens a row's actions or raises the note's sheet — each with a visible
  control that does the same
- **A phone shows what you wrote** — a record is its words, a Note's list is
  its titles, an open Note is its title and its text. The time, the place, the
  tags and the versions are all kept, and said when you press for them
- **One + makes every record** — pressing a + (or holding the phone's word)
  opens a fan of labelled pills: a line to Scrawl, a Note, a Codex, or one
  from a template
- **A line from outside the app** — on the desktop `⌘⇧Space` floats a small
  field over whatever app is in front, and a `magical-merchant://scrawl?text=…`
  link writes a line with no window at all; on Android the launcher icon's
  long-press menu and Share lead to the same sheet the capture widget opens
- **`⌘K` search field** — hidden until called; it opens on the places, the
  kind and period chips and the newest records, then searches the full text
  with highlighted matches and lands exactly on the note or the day.
  **Browse** (`⌘F`) narrows across the three surfaces by kind, tag and
  period, for the record whose words you cannot recall
- **Keys you are shown, not told** — hold ⌘ and a badge floats on every
  visible control whose key works right now: the rail's places and its
  search, the status, the list's grip, 新規, the note panel's `…` and its 履歴
  tab. `?` opens the palette on its command list — the nine global commands,
  and only those. The note-scoped keys the panel has a row for are printed
  beside those rows; `⌘↑` / `⌘↓`, which step through the list, are printed
  nowhere
- **Optional sync** — through a storage bucket of your own (Cloudflare R2 or
  anything else that speaks S3), with no server to run. Edits made on two
  devices are merged, and where they cannot be, both versions are kept
- **Widgets and MCP** — Android home-screen widgets, and an MCP server for AI
  assistants — read-only unless you start it with `--allow-write`
- **Your own editor** — a CLI lists notes and opens one in `$EDITOR`; edits
  go back through the same guarded path as the app, so nothing gets
  overwritten silently. `import` takes in notes written elsewhere, each
  keeping the day it was written, and `sync` runs the same sync as the app
- **Japanese and English** — the interface follows your system language and
  can be pinned either way in Settings

Everything is a plain Markdown file on disk. See the
**[feature tour](docs/features.md)** for screenshots of each surface.

## Quick Start

```sh
# Install on macOS or Linux (Nix)
nix profile install github:Xantibody/magical-merchant
```

```sh
# Develop
git clone https://github.com/Xantibody/magical-merchant.git
cd magical-merchant
direnv allow                       # or: nix develop
cd frontend && pnpm install && cd ..
just dev
```

More options (nix-darwin module, manual build, Android APK) are in
[docs/install.md](docs/install.md).

## Documentation

| Page                                 | Contents                                                                                    |
| ------------------------------------ | ------------------------------------------------------------------------------------------- |
| [Feature tour](docs/features.md)     | Every surface, with screenshots                                                             |
| [Architecture](docs/introduction.md) | System overview, design decisions, data flow                                                |
| [Development](docs/development.md)   | DevShell, task runner, browser harness, formatting                                          |
| [Install](docs/install.md)           | macOS (Nix / nix-darwin / manual), Linux (Nix / NixOS / home-manager), Android APK, widgets |
| [Sync](docs/sync.md)                 | Setting up a bucket, and how devices stay the same                                          |

## Tech Stack

Rust core (`core/`) shared by the Tauri 2 app, a CLI + MCP server (`cli/`),
and benchmarks · SolidJS + Milkdown frontend · Open Props design tokens ·
sync through an S3-compatible bucket · Nix flake for dev/CI/packaging.

```
magical-merchant/
├── core/           # Rust core library (framework-independent business logic)
├── cli/            # Terminal client ($EDITOR editing) + MCP server
├── frontend/       # SolidJS frontend (TypeScript)
├── backend/        # Tauri 2 backend (Rust)
├── android/        # Patchers for the generated Android project (widgets, TLS, signing)
├── fixtures/       # Sample data: one of every surface, read by the core's tests
├── xtask/          # `cargo xtask sandbox …`, the app over a copy of fixtures/
├── docs/           # Documentation
├── rust/           # Shared Rust just recipes
└── nix/            # Nix configuration helpers
```

Where a file goes and which way imports point: [docs/architecture.md](docs/architecture.md).
