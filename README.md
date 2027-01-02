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

- **What is open, and one word** — the page has the whole window, and the name
  of the place you are in stands at its foot. Pressing it brings a column at the
  left: the search, your Notes by title, the three places, what can be made and
  the settings. Rest the pointer at the window's left edge, or stroke to the
  right on a phone, and it comes too; leave it and it is gone
- **A thing, then what can be done with it** — press a row to open what it
  names; what can be done with a record, a note, a Codex or a template is on
  that thing's own sheet and nowhere else: what it is, then the words, then the
  marks everybody knows along the foot
- **Scrawl** (formerly Timeline) — a day-grouped capture journal that reads
  newest first, with its input field always at the foot. On the page are the
  day and your words; the time, the place and the device are kept with each
  record and said when you press it. A thumb at the edge scrubs through the days
- **Note** (formerly Notes) — Markdown files that open as a rendered page, the
  title and the text alone, and switch to a Typora-style Milkdown editor on
  Enter, `e` or a double click. A title field that is the body's own
  `# heading`, autosave with a local one-step revert, Shiki code highlighting,
  Mermaid diagrams, and a per-note map of movable cards laid alongside the text. The tags,
  the dates and everything that can be done to a Note are on its sheet (`⌘.`)
- **A tag pressed looks for the rest** — wherever a `#tag` is read, pressing it
  searches everything that carries it, and the Notes among it can be laid out on
  one map
- **Scrawl grows into Note** — promote a Scrawl entry into a note; the two
  stay linked through the note's `origin` frontmatter
- **Note grows into Codex** — a document you keep adding to; it has a
  surface of its own (`⌘3`), keeps the versions you commit, and syncs them
  with everything else
- **`[[links]]` and backlinks** — link notes by immutable file ID with
  autocomplete, optionally with `|display text`; every note lists the records
  that point at it, and a link pressed while reading shows the record it
  points to before going there
- **One list makes everything** — a line to Scrawl, a Note, a Codex or one from
  a template; holding the word at the foot calls it from any screen. On a phone
  a stroke also goes back or calls the sheet of the row or the note under it,
  each with a visible control that does the same
- **A line from outside the app** — on the desktop `⌘⇧Space` floats a small
  field over whatever app is in front, and a `magical-merchant://scrawl?text=…`
  link writes a line with no window at all; on Android the launcher icon's
  long-press menu and Share lead to the same sheet the capture widget opens
- **One search (`⌘K`)** — the field at the top of that column; it looks through
  the full text of all three surfaces and lands on the note or the day. Kind, period and tag
  narrow it, for the record whose words you cannot recall, and a date typed as
  numbers (`8/3`, `0803`) brings that day's records
- **Keys you are shown, not told** — hold ⌘, or press `?`, and the sheet names
  what can be done from here, each with its key: the places, and over them what
  the open note can be asked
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

On Android, add this repository to
[Obtainium](docs/install.md#android--signed-apk), which installs the APK and
keeps it up to date.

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
