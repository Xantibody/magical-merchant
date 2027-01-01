# Magical Merchant

A minimal note-taking app: Rust core + Tauri 2 + SolidJS. Three surfaces —
**Scrawl** (quick capture journal),
**Note** (Markdown workspace; code says `notes`) and **Codex** (a Note that
grows and keeps explicitly committed versions; same `Workspace` view with
`kind="codex"`) — plus Android home-screen widgets and R2 sync.

Everything a record can live in is one of those three. Settings and Templates are
screens, not places, and what looks _across_ the three is the search (`探す`, ⌘K).

Where a file goes and which way imports point: `docs/architecture.md`.

## Design Priorities (in order)

1. **Simple UI** — Minimal chrome, full-screen memo area, hidden actions
2. **Lightweight** — Small bundle, fast startup, no unnecessary dependencies
3. **Stylish** — Clean aesthetics with design tokens (Open Props) and Phosphor Icons

Every UI/dependency decision is evaluated against these, in order.
North star: **minimize friction from capture to writing** — the app must be
ready to record the moment it opens (widgets exist for exactly this).

## Tech Stack

| Layer      | Technology                                                |
| ---------- | --------------------------------------------------------- |
| Core logic | Rust (`core/` crate, framework-independent)               |
| App        | Tauri 2 + SolidJS 2 (`frontend/`)                         |
| Components | Solid UI, copied into `components/ui/` and restyled there |
| Styling    | Open Props via `--app-*` tokens (`styles/base.css`);      |
|            | Tailwind for `components/ui/` alone (`styles/ui.css`)     |
| Icons      | Phosphor Icons (SVG files, `components/Icon.tsx`)         |
| Editor     | Milkdown (headless) + custom plugins                      |
| Markdown   | markdown-it + Shiki; Mermaid / markmap lazy               |
| Sync       | A change log in an S3-compatible bucket (R2), no server   |
| CLI / AI   | `cli/`: `$EDITOR` editing + MCP server (`.#cli`, `.#mcp`) |

## UI Architecture (current)

Two rules decide what a screen looks like, on both widths:

- **What is open is the page and one word at the foot.** Everything the app keeps is a press away
  and nothing of it is drawn unasked. A new action gets a row on the sheet that is about its
  subject, never a mark on the page. Bold means "this one" and nothing else; there is no box and
  no shadow
- **Every word starts at the left edge** (`--gutter`, `styles/polish.test.ts`). What belongs to a
  word (its key, its date, what it is set to) follows it, a step quieter. Two short words that say
  the same thing of every row stand in one column at the right (`.row-side`, 48px): which of Note
  and Codex a row is, where they are mixed, and that a switch is on

What follows from them:

- **A thing, then what can be done with it.** A row (`components/RecordRow.tsx`, one for every
  list) opens what it names. What can be done with a record, a Note, a Codex, a template or a
  glyph is on that thing's own sheet (`components/ThingSheet.tsx`) and nowhere else: called by … on
  its page, by a stroke to the left on its row, and by a press on a record, which has no page. The
  sheet says what the thing is and what is known of it (when, its tags), then what
  can be done, a line between what leaves it alone, what makes another of it and what changes it
  (`PickRow.does`, `byEffect` in `lib/pick.ts`)
- **Words go down, marks go along the foot.** What everybody knows as a picture is one
  (`PickRow.icon`, `components/FootMark.tsx`, names in `lib/icons.ts`): × closes, then search, ＋,
  settings, write, copy, select, the bin, ‹ and …. Marks stand side by side on the row at the foot,
  never in a column and never beside a word; whatever a picture cannot say (履歴, 紙だけ, Codex に
  する) is a word in a row
- **One look per meaning** (`components/one-look.test.ts` names every exception): whatever is
  called up is the one sheet (`FootSheet`) with rows (`PickRows`), words side by side to choose
  from (`Choices`), plain sentences (`.sheet-line`) and fields (`SheetField`) on it. What goes on
  from there stands after the × (`words`). There is no popover, dialog, menu, palette or select,
  and nothing closes itself: AppLayout holds the one open sheet (`shell.openSheet(name)`) and its
  one Escape
- **One way to each thing**: before adding an entry point, find the one that already does the job
- **The foot** (`components/FootLine.tsx`, `styles/foot.css`): one word saying where you are, then
  what this screen is for — Scrawl's field; ＋ on a phone's list; the pencil and … on an open note,
  which a wide window shows only while the pointer or the keyboard is on the row (`.foot-near`).
  Pressed, it calls the places (`lib/foot-places.ts`: Codex · Note · Scrawl, the last nearest the
  thumb), with ＋ · search · settings after the ×. On a phone's level (a note, Settings) a ‹ stands
  there and goes one back instead. Held, it lists what can be made
- **A tag pressed looks for what else carries it**, wherever it is read (`lib/tag-press.ts`,
  `shell.findTag`): a record, a body, a linked note, a sheet. In a row that is pressed whole it is
  only a word
- **Wide window (≥768px)**: the note alone, `--page-w` (640px) wide in the middle. There is no
  list beside it: on Note, Codex and Templates the places have the list
  (`components/NoteList.tsx`) over them, and ⌘\ calls the same sheet. The sheet stands at the
  lower left, `--list-w` wide
- **Phone (<768px)**: the list is the page and a note opens over it (`workspace--detail`)
- **Newest first from the top, everywhere**. Building a list from the foot (newest nearest the
  thumb) was tried and dropped: the order turned over between Scrawl and the other surfaces
- **Making something** (`lib/make-rows.ts`, `components/SheetPress.tsx`): Scrawl に 1 行 · Note を
  作る · Codex を作る · テンプレートから作る, the same rows wherever they are asked for. Slide onto
  one and let go, or let go first and tap; ＋ carried onto a note writes at its end, the pencil
  carried into the body opens there
- **Search** (`components/SearchField.tsx`, `lib/search-condition.ts`, ⌘K or ⌘F, `/ 探す`, typing on
  Scrawl, a tag pressed): the one way to look across the three surfaces. Kind, period and tag are
  words over the field; tags are AND (ADR 0015). A date typed as numbers (`8/3`, `0803`,
  `lib/typed-day.ts`) brings that day's records too, which is what a calendar would be for. The
  only thing a result does is open, and there are no counts, no preview and no commands in it
- **Keys**: one table in `lib/shortcuts.ts`. ⌘ (Ctrl) held for 300ms (`lib/hints.ts`), or `?`,
  calls the places with every key printed after its name, and over them what the open page can be
  asked (`lib/key-rows.ts`)
- **Gestures** (`lib/gesture.ts` decides, `lib/palm-gestures.ts` acts): a stroke to the right
  goes one level back (nothing at the top of a surface), a stroke to the left on a row calls its
  sheet, up on the foot raises the note's sheet. Android's back peels the same layers
  (`lib/system-back.ts`). Every stroke has a visible control that does the same
- **Status** (`lib/state-words.ts`, `components/SyncDetails.tsx`): no state is drawn while all is
  well. A failed save or sync, or a key the bucket refuses, puts a red mark on the word at the
  foot, its reason (`faultWords`) at the top of the places, and a toast (`syncAlertText`); a
  phone's failed save is a line over the text too. Being offline or never set up is not a failure.
  That row, or 同期 in Settings, opens the details
- **Scrawl** (`views/Scrawl.tsx`): one column grouped by day, the day and the words alone
  (`components/ScrawlEntry.tsx`). A press on a record calls its sheet (`components/ScrawlSheet.tsx`;
  from the keyboard by a button that draws only its ring): the time, the place, the device, the
  Notes grown from it, and what can be done, 選択 among them for the bulk delete. Records are
  read-only. The one thing a record becomes is a Note, at once, and the record stays as it was; a
  `[[ID]]` in it reads as the title and raises the note it points to (`components/LinkPeek.tsx`),
  as in a note.
  Notes and Codexes sit among the lines (`lib/scrawl-days.ts`) as their title and which of the two
  they are, unless a record's sheet already leads to them. A thumb on the right edge
  (`components/ScrawlScrubber.tsx`) goes through the days, and is seen only while the list moves.
  A `/` or a `#tag` being typed lists its rows over the field (`components/FieldRows.tsx`); the
  `/` answers to row names only, so `/tmp` stays a record
- **Note** (`views/Workspace.tsx`): opens in the **viewer** (`MarkdownPreview`): the title as a
  heading and the body, and nothing else. Enter, e, a double click or the pencil open the **writing
  screen** (the Milkdown editor under a title field that _is_ the body's leading `# heading` and
  wraps where it does, `components/TitleField.tsx`); Esc
  or 完了 come back. The URL carries it (`edit=1`), and what was just made opens there
  (`writeRoute`). Everything per-note is on the **note's sheet** (`components/NoteSheet.tsx`,
  `lib/note-rows.ts`; … or ⌘., or a push up on the foot): the tags and a ＋ that changes them
  (`components/TagEditor.tsx`; counted in core by `count_tags`, a body `#tag` has no ×), 詳細
  (created time editable, updated, surroundings), ここを指す記録, マップ, 紙だけ, Codex にする,
  編集前に戻す, and at the foot the pencil and the bin (Codex にする and the bin are a held press,
  `HoldButton.tsx`). A row is there only while pressing it would do something.
  Frontmatter `view: mindmap` lays the map alongside; `preview` stays in the file and means
  nothing more than the default
- **Codex** (the same view with `kind="codex"`, route `/codex`): its sheet also has 版を刻む
  (commits **at once**, no message; the toast says what changed and offers undo, which deletes the
  file just written) and 履歴 (⌘⇧H), a sheet of the versions. A version pressed there is
  compared: the body stays, read-only, each changed block with a `+`/`−` and a 10% tint in the
  gutter (`lib/diff-marks.ts` → `lib/line-marks-markdown.ts`), and the foot says 版 N と比較中 ·
  戻す · やめる. Versions are never committed automatically, and there is no way back to a Note
- **Templates** (`views/Templates.tsx`): the same page as a Note's, reached from Settings and from
  テンプレートを管理 under テンプレートから作る
- **Settings** (`views/Settings.tsx`, `views/settings/`): one word to a line and what it is set to
  after it; each raises its sheet
- **Motion**: transform and opacity, 120–350ms, one easing (`--app-ease`), and one keyframe,
  `mm-rise`. `styles/motion.test.ts` reads every stylesheet and names whatever drifts out,
  including the exceptions kept
- **Language**: Japanese and English only, from one table (`lib/i18n.ts`).
  Every user-visible string goes through `t()`; the choice lives in Settings
- There is **no Tasks mode**. Do not add one or reference it.

## Invariants (never break)

- Note **filename is an immutable ID** (`YYYYMMDD_HHMMSS.md`); never rename
- A note's **kind is its directory** (`data/notes/` vs `data/codex/`), never a
  frontmatter key; Note → Codex is a one-way `rename` and the ID stays
- Frontmatter is **preserved verbatim**; any new key must be a typed field on
  `NoteFrontmatter` in Rust core (unknown keys are dropped on save)
- The **editor/preview only ever see the body**, never frontmatter (and never
  the title line — that lives in the title field, `note-title.ts`)
- A device **only ever adds to the log in the bucket**: the next number, written with
  `If-None-Match: *`, holding what differs from `.sync-base/`. An entry is never
  overwritten or deleted
- Every **body write goes through core `update_note` with the revision the
  writer read**; a mismatch is refused (`Stale`), never resolved by overwriting
- Every new Tauri command gets a handler in `frontend/dev/ipc-mock.js`
- **Take a component that is already good before drawing one**: from Solid UI
  (solid-ui.com, MIT), its code and its classes copied into `components/ui/` and
  given the app's tokens (`styles/ui.css`). How to is in the `ui-design` skill
- **What the app loads at startup stays small.** Measure the gzipped
  `assets/index-*.js` and `.css` after `pnpm build` (38 KB and 12 KB on
  2026-12-31) before adding to it. `@ui-sdk/solid`, which Solid UI's own parts
  stand on, is 20 KB for a button and 64 KB for a drawer: copy without it, or
  load it lazily where it does what nothing here does
- **The frontend is Solid 2**: a signal reads as its old value until the flush,
  and `onCleanup` must not write one. The rules that differ from Solid 1 are in
  the `ui-design` skill
- **Scrawl / Note / Codex are proper nouns**, and nothing spells them any other
  way — strings in both languages, `widget_strings.xml`, docs, MCP tools, the
  CLI subcommand, modules, files, types, CSS classes, `data/scrawl/`. Only the
  `/` route still reads as the old name, and a path has no word in it.
  `i18n.test.ts` fails on a translated name
- A tree written before the rename carries `data/timeline/`. **Every entry that
  can write a day file migrates it first** (`migrate_scrawl_dir`, called from
  the sync lock, app start, the widget's read and core `save_scrawl_entry`) — after the
  scan it would be too late, and the sync would carry both spellings. A command
  that only reads never migrates, so a read-only MCP stays read-only
- Keep the DOM small; never re-render whole documents via innerHTML

## Workflow

- `just dev` — Tauri dev; `just verify` = fmt → check → test (run before done)
- `just frontend::dev-browser` — full UI in a plain browser with the IPC mock
  (`BROWSER_MOCK=1`); use it for layout/CLS/e2e-style verification. It passes
  no arguments through, so a fixed port means calling
  `pnpm run dev:browser --port N --strictPort` from `frontend/` instead
- `just sandbox` — the real app over `.sandbox/`, a copy of `fixtures/`. Use it
  for anything that has to be tried on real data without touching your own
  notes; `sandbox-seed` re-copies, `sandbox-seed-mine` adds your own templates,
  `sandbox-reset` throws the box away. The recipes are one line each because
  the work is in `cargo xtask sandbox …` — where this machine's data directory
  and the app identifier already have answers, in Rust. The app honours
  `MAGICAL_MERCHANT_DATA_DIR` in debug builds only (`app_base_dir`), and the box
  carries no sync config, so nothing written there can reach R2
- `fixtures/` is committed, English and immutable — one of every surface, read
  through the core by `core/tests/fixtures.rs` on every run, so a format change
  cannot quietly leave it behind. Never copy personal notes into it
- Formatting is `nix fmt` (treefmt); CI fails on unformatted files
- **Source comments are English.** Their reader is an AI session, and one
  language keeps the terms greppable; Japanese belongs in string tables, never
  in a comment. `just comments` runs Vale (`.vale.ini`: no Japanese, the proper
  nouns, proselint) and typos over the tree, locally in `just check` and the
  same recipe in CI

## Skills (read before touching the area)

| Area                                         | Skill                                  |
| -------------------------------------------- | -------------------------------------- |
| UI components, styling, layout, mobile rules | `.claude/skills/ui-design/SKILL.md`    |
| Milkdown editor, plugins, IME, performance   | `.claude/skills/editor/SKILL.md`       |
| Sync protocol, storage, widgets, deep links  | `.claude/skills/sync-storage/SKILL.md` |
| Rust core, Tauri commands, MCP, testing      | `.claude/skills/rust-core/SKILL.md`    |
