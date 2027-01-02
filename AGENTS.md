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
| Markdown   | markdown-it + Shiki; Mermaid lazy                         |
| Map        | Cards drawn here over `@xyflow/system` (lazy)             |
| Sync       | A change log in an S3-compatible bucket (R2), no server   |
| CLI / AI   | `cli/`: `$EDITOR` editing + MCP server (`.#cli`, `.#mcp`) |

## UI Architecture (current)

Three rules decide what a screen looks like, on both widths:

- **What is open is the page and one word at the foot.** Everything the app keeps is a press away
  and nothing of it is drawn unasked. A new action gets a place among what its subject can be asked
  (`lib/note-rows.ts`), never a mark on the page at rest. "This one" is bold, and in the column at
  the left a ground of its own. The page and the column are flat: only what is called up over them
  is lifted
- **What it is for decides where it comes out.** What leads from one thing to another (the files of
  a surface, what a search finds, the surfaces) is the one column at the left
  (`components/SideColumn.tsx`). What is done with the thing that is open comes out as one line
  right under what was pressed, and the page makes room for it (`components/Under.tsx`: a record,
  the title of a note, the themes). What has to be read or chosen apart from the page comes up where
  the hand is (`FootSheet`: a board beside what was pressed, and on a phone a sheet from the foot).
  Three screens for the first (a page of its own for each list, a sheet of the surfaces, another for
  the search), and a board called by a … at the foot for what a note can be asked, were tried and
  dropped
- **Every word starts at the left edge** (`--gutter`, `styles/polish.test.ts`). What belongs to a
  word (its key, its date, what it is set to) follows it, a step quieter; on a board, which is no
  wider than its rows, it stands in a column at the right. A short word that says the same thing of
  every row stands at the right too (`.row-side`, 48px): which surface a row is on, where they are
  mixed, and that a switch is on

What follows from them:

- **A thing, then what can be done with it.** A row (`components/SideButton.tsx` in the column,
  `components/RecordRow.tsx` elsewhere) opens what it names. What can be done with a record, a Note
  or a Codex comes out under it, by a press on the record or on the title, and nowhere else: when it
  was made, marks, then words. A template and a glyph have a sheet of their own instead
  (`components/ThingSheet.tsx`: what the thing is, then what can be done, a line between what leaves
  it alone, what makes another of it and what changes it; `PickRow.does`, `byEffect` in
  `lib/pick.ts`), since the title of a template is a field that a press writes in. A stroke to the
  left on a row opens the thing with that out
- **Words go down, marks go along the foot.** What everybody knows as a picture is one
  (`PickRow.icon`, `components/FootMark.tsx`, names in `lib/icons.ts`): × closes a phone's sheet (a
  board has none, the page is all round it to press), then ＋, search, settings, write, the
  check that ends the writing, copy, select, a tag, what points here, the map, the bin, ‹ and ….
  Marks stand side by side on the row at the foot or on the line under what was pressed, never in a
  column; the ones that stand beside a word are the ‹ of the foot, the glass in the search's field
  and the caret after a word that brings a board. Whatever a picture cannot say (履歴, 紙だけ, Codex
  にする) is a word. What is not one of the rest stands apart at the far end (`PickRow.apart`:
  settings)
- **One look per meaning** (`components/one-look.test.ts` names every exception): what is called
  up is the column at the left, or the one sheet (`FootSheet`) with rows (`PickRows`), words side
  by side to choose from (`Choices`), plain sentences (`.sheet-line`) and fields (`SheetField`) on
  it. What goes on from there stands on its last line (`words`). AppLayout holds the one that is up,
  on a sheet or under what was pressed (`shell.openSheet(name)`), and the one Escape
- **The board** (`.board` in `styles/foot-sheet.css`) is the Dropdown Menu of Solid UI in this
  app's tokens: 10px corners, `--app-board`, `--shadow-pop`, rows of 32px lit under the pointer
  (`--app-board-here`). Everything called up is on it, and so are what a word being typed could be,
  what a search can be narrowed to (`FieldRows`) and what selected words can be made (`TextMarks`).
  It stands at the hand: a wide
  window's `FootSheet` under what was pressed, or on it where the window ends below
  (`lib/called-from.ts`, `lib/line-room.ts`), and at the lower left only for a key that belongs to
  nothing on the page; the rows at the word being typed; the marks at the end of the selection that
  was let go. A phone's `FootSheet` rises from the foot, as wide as the phone. Square, on the page's
  ground, and always at the lower left was tried and dropped
- **One way to each thing**: before adding an entry point, find the one that already does the job
- **The column at the left** (`components/SideColumn.tsx`, `styles/side-column.css`): the search's
  field, the screen's own files by name with the open one on a ground of its own (the screen hands
  them over, `shell.setList`, `lib/side-list.ts`; Scrawl and Settings have none, so there it is the
  Notes), then Codex · Note · Scrawl (`lib/foot-places.ts`), ＋ and the settings. It stands over the
  page, which does not move for it: 240px of a wide window, 318px of a phone, no line and no
  shadow, a darker ground alone. The word at the foot calls it, ⌘\, a stroke to the right on a
  phone, and a pointer that rests at the window's left edge (`lib/side-peek.ts`; that one goes when
  the pointer does). A press on a surface that lists something else leaves it up to choose from
- **The foot** (`components/FootLine.tsx`, `styles/foot.css`): "‹ Note", the word saying where you
  are, then what this screen is for — Scrawl's field; the pencil on an open note (a template has a …
  as well), which a wide window shows only while the pointer or the keyboard is on the row
  (`.foot-near`). Pressed, it calls the column. With a line in Scrawl's field the word becomes
  記録する, and a wide window keeps the ‹ before it, which calls the column still. A screen's own bar
  takes its place (choosing records, `shell.setPlacesAway`)
- **Nothing comes up unasked**: not for a key or a press that is held, nor for a pointer that rests.
  A sheet of the keys under a held ⌘, a list of what can be made under the held word and "make it a
  Note" under the held 記録する were tried and dropped
- **One step back** (`lib/top-layer.ts`): Esc and Android's back take the topmost thing away, one at
  a press: what is called up, the one line, the page alone, then what the screen is in the middle of
  (`shell.setLevel(back)`: the comparison, the writing, choosing records). What takes an Escape for
  itself marks it (`preventDefault`), and inside the editor stops it (`isPageEscape` in
  `lib/shortcuts.ts`)
- **A tag pressed looks for what else carries it**, wherever it is read (`lib/tag-press.ts`,
  `shell.findTag`): a record, a body, a linked note, a sheet. In a row that is pressed whole it is
  only a word
- **The page is always one of them**: Note, Codex and Templates come as the one they were left on
  (`shell.kept`), or the newest. What is deleted gives way to its neighbour, a Note made a Codex
  stays on the page over there, and with none left the page says how the first is made
  (`components/EmptyPage.tsx`). A page is `--page-w` (640px) in the middle of a wide window
  (≥768px) and all of a phone
- **Newest first from the top, everywhere**. Building a list from the foot (newest nearest the
  thumb) was tried and dropped: the order turned over between Scrawl and the other surfaces
- **Making something** (`lib/make-rows.ts`, `components/SheetPress.tsx`): Scrawl に 1 行 · Note を
  作る · Codex を作る · テンプレートから作る, the same rows wherever they are asked for. Slide onto
  one and let go, or let go first and tap; ＋ carried onto a note writes at its end, the pencil
  carried into the body opens there
- **Search** (the field of the column, `lib/record-search.ts`, `lib/search-condition.ts`; ⌘K or ⌘F,
  `/ 探す`, typing on Scrawl or in the column, a tag pressed): the one way to look across the
  three surfaces. What is found stands in the place of the files, a line each with the surface it
  is on, the word underlined where it stands (`components/FoundRow.tsx`). Kind, period and tag are
  three words on one line under the field (`components/SearchNarrow.tsx`, `lib/narrow-board.ts`):
  each brings what it can be set to on the board a `/` brings, and then says what it is set to. Every
  choice drawn as a word of its own, four lines of them, was tried and dropped. Tags are AND
  (ADR 0015). A date typed as numbers (`8/3`, `0803`,
  `lib/typed-day.ts`) brings that day's records too, which is what a calendar would be for. The
  only thing a result does is open, and there are no counts, no preview and no commands in it. What a
  tag gathers can be seen together as well: マップで見る, over the rows, lays the Notes and the Codexes
  found on one map as wide as the window, a tree each (`components/TagMap.tsx`); a press on the first
  card of one opens it, and マップを画像で保存 at its foot saves all of it as a picture
- **Keys**: one table in `lib/shortcuts.ts`. `?` raises a sheet of the surfaces with every key
  printed after its name, and over them what the open page can be asked (`lib/key-rows.ts`). ⌘\ is
  the word at the foot, pressed. In the column ↑ and ↓ go through the rows, Enter opens, and a
  letter searches
- **Gestures** (`lib/gesture.ts` decides, `lib/palm-gestures.ts` acts): a stroke to the right
  leaves what the screen is in the middle of, and where that is nothing it brings the column; a
  stroke to the left on a row opens it with what can be done with it, up on the foot brings that out
  on an open note. Every stroke has a visible control that does the same
- **Status** (`lib/state-words.ts`, `components/SyncDetails.tsx`): no state is drawn while all is
  well. A failed save or sync, or a key the bucket refuses, puts a red mark on the word at the
  foot, its reason (`faultWords`) over the surfaces in the column, and a toast (`syncAlertText`); a
  phone's failed save is a line over the text too. Being offline or never set up is not a failure.
  That row, or 同期 in Settings, opens the details
- **Scrawl** (`views/Scrawl.tsx`): one column grouped by day, the day and the words alone
  (`components/ScrawlEntry.tsx`). A press on a record brings out one line under it
  (`components/ScrawlActions.tsx`; from the keyboard by a button that draws only its ring): the
  time, a press on which says the place and the device, copy, select (for the bulk delete), the bin
  and Note にする, and the Notes grown from it below. The next record pressed takes it over. Records
  are read-only. The one thing a record becomes is a Note, at once, and the record stays as it was; a
  `[[ID]]` in it reads as the title and raises the note it points to (`components/LinkPeek.tsx`),
  as in a note.
  Notes and Codexes sit among the lines (`lib/scrawl-days.ts`) as their title and which of the two
  they are, unless a record already leads to them. A thumb on the right edge
  (`components/ScrawlScrubber.tsx`) goes through the days, and is seen only while the list moves.
  A `/` or a `#tag` being typed lists its rows over the field (`components/FieldRows.tsx`); the
  `/` answers to row names only, so `/tmp` stays a record
- **What a `/` lists** (`lib/slash.ts`, the same on Scrawl and in a body) is narrowed by typing on:
  by its name in Japanese or English, whichever the app is set to, and by how it is typed on the
  way to kanji. The English word stands at the right of each row. Numbers before the rows, as an IME
  numbers its candidates, were tried and dropped
- **Note** (`views/Workspace.tsx`): opens in the **viewer** (`MarkdownPreview`): the title as a
  heading and the body, and nothing else. Enter, e, a double click or the pencil open the **writing
  screen** (the Milkdown editor under a title field that _is_ the body's leading `# heading` and
  wraps where it does, `components/TitleField.tsx`); Esc
  or the check at the foot come back. There a `/` at the start of a line lists what the line can become
  (`lib/slash-rows.ts`), and selected words can be made bold, italic, struck through or code
  (`components/TextMarks.tsx`): at the end of them that was let go, or on a phone first on the bar
  over the keyboard.
  That bar (`components/MarkdownToolbar.tsx`) is for a finger alone: with a pointer the foot has
  the check, and a mark for the table the cursor is in (`components/TableMark.tsx`).
  The URL carries it (`edit=1`), and what was just made opens there
  (`writeRoute`). Everything per-note is on the **line under its title** (`components/NoteTitle.tsx`,
  `components/NoteActions.tsx`, `lib/note-rows.ts`; a press on the title, ⌘., or a push up on the
  foot), built as the line under a record is: the time, which brings out 詳細 (created time
  editable, updated, surroundings); the marks for its tags (`components/TagEditor.tsx`; counted in
  core by `count_tags`, a body `#tag` has no ×), for ここを指す記録, the map and the bin; then the
  words 紙だけ, Codex にする, 編集前に戻す. What takes room of its own comes out under that line, one
  at a time. Codex にする and the bin are a held press (`HoldButton.tsx`). Each is there only while
  pressing it would do something.
  Frontmatter `view: mindmap` lays the map alongside (`components/MindmapView.tsx`,
  `lib/map-cards.ts`: cards a hand can move, and where they were moved to is not kept; what keeps
  it is マップを画像で保存, a word on the line while the map is up, `lib/map-picture.ts`). A heading is
  a card and the last two levels of a list are on one, as a table: the indent is the structure,
  never a colon. `preview` stays in the file and means nothing more than the default
- **Codex** (the same view with `kind="codex"`, route `/codex`): its line also has 版を刻む
  (commits **at once**, no message; the toast says what changed and offers undo, which deletes the
  file just written) and 履歴 (⌘⇧H), a sheet of the versions. A version pressed there is
  compared: the body stays, read-only, each changed block with a `+`/`−` and a 10% tint in the
  gutter (`lib/diff-marks.ts` → `lib/line-marks-markdown.ts`), and the foot says 版 N と比較中 ·
  戻す · やめる. Versions are never committed automatically, and there is no way back to a Note
- **Templates** (`views/Templates.tsx`): the same page as a Note's, reached from Settings and from
  テンプレートを管理 under テンプレートから作る. What is written but not saved is kept on the device,
  as 無題 while it has no name
- **Settings** (`views/Settings.tsx`, `views/settings/`): one word to a line and what it is set to
  after it. The language and the theme bring their words out under them (`PickRow.choices`), the
  rest raise a sheet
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
