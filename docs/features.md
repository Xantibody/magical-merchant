# Feature Tour

A walkthrough of every surface in Magical Merchant. Screenshots are taken
from the browser verification harness with fixture data, in the dark theme
and in Japanese.

## Getting around

The page has the whole window. At its foot, on the left, stands one word: the
name of the place you are in. On a wide window (768px and up) pressing it opens
a board of everything else — Scrawl, Note, Codex, 絞る, 探す, 新規 Note, and how
the save and the sync stand — each with its key; holding ⌘ calls the same board
without a press (see [Keyboard](#keyboard)). One line parts the list from the
page, and it stands at the same place on every screen that has a list. A phone
has no header either; the word at its foot lists its places (see
[Mobile](#mobile)).

Every list reads the same way, newest first from the top: Scrawl, the Note
and Codex lists, Browse's records and the search field's results.

### The ring — one way to make a record

Pressing a list's + or holding the word at the foot
opens a fan of labelled pills out of it: a line to Scrawl
(ここに書く on Scrawl itself, where the field is right there, Scrawl に 1 行
anywhere else), Note を作る, Codex を作る, テンプレートから. Slide onto one and
let go, or let go first and tap. It is the one way to make a record from
anywhere, and the choices keep their order whichever control opened it.

![The ring, opened from a list's +](images/ring.png)

## Scrawl — a journal that captures first

Scrawl (formerly Timeline) is a single-column, day-grouped journal that reads
newest first: today at the top, older days below. The input field at the foot
of the page is always ready: type, send, and the entry lands at the top of
today with a timestamp. Entries record the device context they were written
in (device, network, battery, and a place name resolved from the coordinate).
Tags typed as `#tag` gather as chips in a band just over the field; pressing
one opens the search field with that tag, so the journal itself never filters,
and while a line is being typed it joins the line instead. The calendar at the
band's end jumps to any recorded day, the thumb on the right edge scrubs
through them, and the line's `/` menu (探す · Note を作る · 日付へ)
reaches the same places without leaving the keyboard — it answers to those
row names only, so `/tmp` stays a record.

![Scrawl](images/scrawl.png)

In the same band, a **weekly digest** appears once per week: one line saying
how many entries on how many days and — when that day has entries — a jump to
_one year ago today_. Dismissing it hides it for the rest of the week, per
device.

Records are read-only: an entry can be copied, deleted, or grown into a Note,
but never rewritten. Notes and Codexes sit among the entries of the day they
were made, as a filled dot and a bold title — unless the chip under the entry
they grew from already leads to them.

### Mobile

On a phone the screen holds what you wrote, and a tool is not there until it is
called. Scrawl is the day and the lines under it; pressing a line says when,
where and on what it was written, with コピー, Note にする, 選択 and 削除. A
Note or Codex list is the titles under the month they were made in, and an open
note is its title and its text; the day, the tags, the versions and the map are
in the sheet behind its `…`.

At the foot stands one word, the name of the place. Pressing it lists all the
others — Scrawl, Note, Codex, 絞る, a date to jump to, テンプレート, 設定 —
over the search field. On a level — an open note, a Settings page — it reads ‹
and goes one back instead. On Scrawl the input field stands after it, and the
tags come up over the field while a line is being typed. At the lower right a
list has its +, and a note its `…` and the pencil.

Nothing says that all is well. When a save or a sync fails, the word carries a
red mark and the list it opens starts with the reason. The details of a sync
that went well are in Settings, under 自動同期. The weekly digest and the count
of the day are a wide window's.

![Scrawl on a phone](images/mobile-scrawl.png)
![A note on a phone](images/mobile-note.png)

Strokes do what the buttons do: one to the right goes a level back, one to
the left opens a row's actions, and one up on the bar raises the note's
sheet; Android's back peels the same layers. Every stroke has a visible
control that does the same, so none of them has to be found by accident.

### Promote an entry into a note

When a quick capture grows into something bigger, promote it: hover an entry
(PC), or long-press it or stroke it to the left (touch), and choose
Note にする. The app asks first, and the record stays in Scrawl as it was. A
new note opens ready to write, carrying the entry text and tags. The note's
frontmatter records the origin entry, and Scrawl shows a chip (📄 title →)
under that entry linking to the note — derived on every render, so reordering
or deleting entries never breaks the link.

### A line from outside the app

Capture does not need the window. On the desktop, `⌘⇧Space` (Ctrl+Shift+Space
on anything that is not a Mac) floats a small field over whatever app is in
front; the same key sends the line, and Esc hides the field and keeps the
draft. A `magical-merchant://scrawl?text=…` link writes the line with no
window at all, which is what a Shortcut run from Spotlight opens. On Android
the launcher icon held down offers Scrawl に 1 行 and 新しい Note, and Share
hands text from another app to Scrawl; the line and the shared text both go
through the sheet the capture widget opens, without starting the app. The key
and the link are shown, and can be tried, in Settings → 記録 under
アプリの外から.

## Note — a Typora-style Markdown workspace

Note (formerly Notes) holds plain Markdown files. The **list** stands beside
the page: the titles under the month they were made in, the newest at the top
as on Scrawl, with the open one in bold. The grip on the line between them, or
`⌘\`, tucks it under the page to read wide and brings it back. On a phone the
list is the page, and a note opens over it. A note opens
in the **viewer**: the title as a heading, the rendered body, then the records
pointing here. When it was made and its tags are in the note's panel.

Enter, `e`, a double click or 書く on the board ⌘ calls opens the
**writing screen**: the Milkdown editor under a **title field** that _is_ the
body's leading `# heading` — there is no separate title in the frontmatter,
so the file stays readable in any Markdown tool and the heading can never
drift from the title. Esc or the check comes back to the viewer, and the URL
carries which one you are on (`edit=1`), so back and forward move between
them. Saving is automatic (debounced), and the first content-changing save of
a session keeps the pre-edit body on the device, so 編集前に戻す (`⌘⇧R`) can
undo an accidental edit — press it again to swap back. It sits in the note's
panel, and in a wide window's status details whenever there is something to go
back to.

Note-level settings and actions live in a **panel at the right edge**,
because none of it is used often enough to sit in the way of writing. `⌘.`, or
the `…` in the strip of buttons over the page, docks it so the body makes room;
the writing screen has no way into it. The strip itself is only seen while the
pointer is up there or the panel is open. The panel holds the tags, the view
switches
(マップ, 紙だけ, and 記入例 for a note from a template), the note's details,
and the rare actions: revert, Codex にする and delete — the last two a held
press rather than a click, so neither happens by accident. 紙だけ leaves the
page alone on the screen, without the list, the strip or the word, until
操作を戻す brings them back. On a phone the panel is a sheet that rises from
the foot.

![The note panel docked beside a note](images/note-panel.png)

Nothing on the page says that all is well, on either width. When a save or a
sync fails, the word at the foot carries a red mark. The last row of the board
that word opens says how both stand, and pressing it opens the details: the
save time, every state that is on — press one to open the panel on its switch —
and the sync. Being out of reach of the bucket is not a failure: what you
wrote is on the device, and it syncs once the bucket can be reached.

Tags are edited in the panel: chips, with the tags you have used before
offered as you type. A `#tag` written in the body shows there without an ×; it
lives in the body and is removed there.

The panel's 詳細 (`⌘⇧I`) is where a note's records live: the creation time
(editable), the device context it was captured on, and — once the body has
been rewritten at least once — the **update time**. Creation time is
pinned to the filename order, so the update time is the only place a rewrite
shows up. Changing metadata or the view mode is not a rewrite and leaves it
alone.

There is no read-only mode to park a note in: every note opens as a rendered
page and is written only after you ask. A frontmatter `view: preview` left by
an older release stays in the file and now means nothing more than the
default.

![The writing screen, with its format bar at the foot](images/editor-links.png)

The writing screen's **format bar** floats at the foot of the page, over the
keyboard on a phone: lists, a checklist, indent and outdent, a link to a
record, a code block, a table, and the check that goes back to the viewer.
Its table button inserts a table at the cursor. Inside a table a button
stands beside the selected row; opening its menu highlights the target
row and column, including when inserting in the middle of a table. Inside a
cell, the same menu adds or deletes rows and columns, aligns a column,
exits the table, or deletes it. Undo is available in the menu on phones as
well as through the usual keyboard shortcut. The header and the last body
row are protected; delete the whole table when it is no longer needed.
Tab and Shift-Tab move between cells, and Tab in the last cell adds a row.
Enter moves below the table; Shift-Enter adds a line break within a cell.

Code blocks are highlighted with Shiki; a ` ```diff ` fence colours its `+`
and `-` lines instead. ` ```mermaid ` fences render as diagrams, and a leading
`%% caption: …` comment inside the fence becomes the figure's caption —
mermaid skips `%%` lines, so the note still draws anywhere else. Hovering a
code block or a figure reveals a small toolbar: copy the code, or open the
diagram full screen and save it as SVG or PNG (the file is named after the
note and the diagram's position). The full-screen view zooms around the
cursor with the wheel or a pinch, drags to pan, and closes with Esc. A
per-note **map** — the panel's マップ switch (`⌘⇧M`), frontmatter `view: mindmap` —
turns the heading and list structure into a markmap. It is laid _alongside_
the body rather than in place of it, so the text you are reading it against
stays on screen; only below 1100px, where there is no room for two, does it
take the body's place:

![A document with its markmap alongside](images/mindmap.png)

The map itself is the same on either surface, Note or Codex.

## Note links and backlinks

Type `[[` in the editor and an autocomplete popup offers your notes. The
stored form is `[[YYYYMMDD_HHMMSS]]` — the filename is an immutable ID, so
links survive title changes. The editor and the viewer render links as the
target's current title. Pressing one while reading does not leave the page:
the record it points to is shown beside it — lifted over it on a phone — with
開く to go there. Write
`[[YYYYMMDD_HHMMSS|display text]]` when the title does not fit the sentence —
the link still points at the same note. A link whose target is gone stays
visible as its raw stored form rather than pretending to be a note.

![A pressed link shows the record it points to](images/note-links.png)

Every note shows the records that link to it — other notes and Scrawl
entries alike — under ここを指す記録 at the end of the page. Backlinks are
derived by scanning at read time; there is no index to corrupt or sync.

![The records that point at a note](images/backlinks.png)

## Codex — a Note that keeps growing

Some notes are never finished: a reading log, a project journal, a page you
keep adding to. Codex is its own surface (`⌘3`, `/codex`) for exactly
those. Any Note becomes a Codex from its panel; the file keeps its ID and
every link to it, it just moves from `data/notes/` to `data/codex/`. The move
is one-way — a Codex is defined by the history it accumulates, and that
history has nowhere to go if the document turns back into a plain Note.

A Codex opens the same way as a Note — the same viewer, the same writing
screen on Enter, the same autosave. What it adds is on purpose: the body is a
draft until you commit a version, and the versions travel with the file
through sync, so the history is the same on every device.

A Codex reads like a Note until you ask, and what tells them apart is in the
panel. It gets a second tab, 履歴, topped by how often you commit: 9 か月で 4 回
刻んだ ("4 versions in 9 months"). The version list is in there, and how far the
draft has travelled — 版 4 から +312 B ("+312 B since v4"), 版 4 when it matches
the newest version, 版なし before the first — is in the status details as well.

Nothing is committed for you, and committing asks nothing of you. 版を刻む —
in the panel, and in a wide window's status details whenever the draft has
moved on (`⌘⇧K`) — flushes whatever save is still in flight and writes the
version at once — no message prompt, because a version is named by its number
and its day, and being asked for a sentence is what stops people committing at
all. The toast that follows does the summarising (版 5 を刻みました · 版 4 から
+312 B · 7 日ぶり) and carries an Undo that deletes the file just written.

The panel's second tab, 履歴 (`⌘⇧H`), docks the panel and opens the version
list beside the body rather than replacing it; the panel always opens on its
first tab, so a comparison never appears in passing. The body stays where it
is, read as it was, and the difference between the version you picked and the
draft appears in its margin: a `+` beside every block that changed, a `−`
beside every block that is gone — struck through and faint, in the place it
used to occupy. Walk the versions in the list and the marks move with them;
`Esc` closes the history. On a phone the history is the panel screen's second
tab and a compare bar sits under the body. 版 N に戻す, under the version you
picked, makes that version the draft again, and the draft you are leaving is
committed first as _before restore_, so a restore is itself undoable from the
same list.

![A Codex's history: the draft compared with its first version](images/codex-history.png)

On disk a version is
`data/codex/<id>/<YYYYMMDD_HHMMSS>-<first 8 hex of the body's SHA-256>.md`:
plain Markdown with `time` and `message` frontmatter, so `diff -u` in a
terminal works as well as the app does. The app leaves `message` empty — the
only one it writes is `before restore`, and the history shows that version as
戻す前 instead of a date. Committing the same body twice in the same second
on one device is one version: the file is already there and comes back
untouched. Two devices are not that story. The name carries the committing
device's wall clock cut to the second, so two devices on different offsets
write two names for the same instant and the same body, and the history
shows two rows. Line the offsets up and the names do match — but `time` in
the frontmatter is the full timestamp, nanoseconds and offset included, so
the bytes differ, and sync meets a key it has no record for whose two sides
disagree: that is a conflict. The local copy keeps the key and the other is
set aside under `conflicts/codex/<id>/<version>/<timestamp>.md`, outside
`data/`. Nothing is lost either way; what you get is a version that did
not fold. Versions are not the local `history/` copies the CLI and MCP
take before overwriting — those are a safety net on one device; versions
are part of the document and sync with it.

## Glyphs — your own inline symbols

Some things have no character: fighting-game command notation, a custom
mark, a logo. Register a small PNG or SVG under a short name in
Settings → 記録 → 特殊文字 and write `:name:` anywhere — a Note or a Scrawl entry —
to show it inline, the way an emoji shortcode works. The preview, the
editor and Scrawl all render it; the editor shows the source text
again when the caret touches it, so the stored Markdown stays plain text.

Only registered names render: `12:30:45` and an unknown `:foo:` stay as
written, and a shortcode inside a code span or fence is left alone. The
images live under `data/glyphs/` next to the notes, so sync carries them to
every device; a device that has not received an image yet simply shows the
text. Names are lowercase (`a-z 0-9 _ + -`, up to 32 characters) and images
are capped at 256 KB. To register many at once, pick a whole folder (or
several files) — each PNG/SVG is named after its file stem, an existing name
is overwritten, and anything unusable is counted as skipped; files dropped
straight into `data/glyphs/` are picked up as well.

## Search field

`⌘K` opens the search field. It is hidden until called and floats over
whatever you were on, so an open note stays where it was; Esc gives the keys
back. The field itself lies at the foot, with its kind and period chips just
over it. Before you type anything it lists the places and the newest records
above them, so it can be browsed by hand. Typing on Scrawl or Browse opens
it too, as does `/ 探す` on Scrawl's input line and 探す on the board at the
foot.
Results highlight the matched text in a context snippet, and the only thing a
result does is open — a note opens that note, a Scrawl hit scrolls to that
day; Enter takes the first.

![The search field before anything is typed](images/search.png)

Searches can be scoped to tags, from any screen. Every `#tag` you type counts
as scope rather than text: `#SF6 #ベガ #置き攻め` lists every note and entry
carrying all three tags (AND), and `#sf6 コンボ` looks for "コンボ" only
inside `#sf6`. Tags are matched the way the chips are, so `#SF6` and `#sf6`
are the same tag. Pressing a tag chip on Scrawl opens the field with that
chip already set; a chip is removed by clicking it, or with Backspace in an
empty field (last chip first). A bare word also answers with the app's
commands above the records, and the empty field lists the places — Scrawl ·
Note · Codex · 絞る · 設定 · テンプレート — which is how the other screens are
reached on a phone.

## Browse

絞る (`⌘F`, `/browse`) is one screen that looks _across_ the three surfaces
by kind, tag and period, for the record whose words you cannot recall. The
chips on the left carry counts, taken over the other axes, so a chip's number
is always "how many if I press this"; several kinds or tags can be chosen at
once (OR, where the search field is AND). The matching records list newest
first, and the one selected is shown in full on the right. **It has no text
search** — typing on it opens the search field. Every row leads back to the
surface the record lives on; a phone drops the preview column.

![Browse, narrowed to Notes and Codexes](images/browse.png)

## Command palette

`?`, pressed anywhere you are not typing, opens the palette on the app's
**commands** — new note, the three surfaces, Browse, Templates, the list
beside a note, sync now, settings — each with its key down the right-hand side, with a full-text search below.

![Command palette](images/palette.png)

## Keyboard

There is no cheat sheet to look up, because the app shows you the keys when you
reach for one. Hold ⌘ (Ctrl on anything that is not a Mac) for a moment and two
boards come up: at the foot the places, the search and a new Note, and at the
top right what the open page can be asked — 書く, マップ, この Note のこと, a
Codex's 履歴, 版を刻む and 編集前に戻す when they would do something, and the
list beside it. Every row is a name with its key, and can be pressed as well.
Let go and they are gone. And `?`, pressed anywhere you are not typing, opens
the palette on the command list.

![The two boards while ⌘ is held](images/boards.png)

The ones worth learning first:

| Key                | What it does                    |
| ------------------ | ------------------------------- |
| `⌘K`               | The search field                |
| `⌘F`               | Browse                          |
| `⌘N`               | A new note                      |
| `⌘1` / `⌘2` / `⌘3` | Scrawl / Note / Codex           |
| `⌘\`               | Tuck the list, or bring it back |
| `⌘.`               | Dock or fold the note's panel   |
| `⌘⇧S`              | Sync now                        |

The palette's command section holds the nine global commands and nothing
else — a new note, the three surfaces, Browse, Templates, the list beside a
note, sync now, and `⌘,` for Settings. The keys that need a note open are not in it: they are written
beside the rows of the note's own panel, the one `⌘.` docks — `⌘⇧M` for the
map, `⌘⇧R` to revert, `⌘⇧I` for its details, `⌘⇧K` to commit a Codex version,
`⌘⇧H` for a Codex's history. `⌘↑` / `⌘↓` walk the list and are printed nowhere
at all; they answer only while the caret is outside every field you can type
in — not just the title and the body, but the search field, the tag input in
the panel and the created time in 詳細 as well — so they step through notes
once you have clicked away from what you are writing. With the caret in any
of them they are left alone, and stay the jump to the top or the bottom of
what you are typing. Where a Mac reads ⌘⇧, every other platform reads
Ctrl+Shift.

The boards, the palette's right-hand column, the keys in the note's panel and
the key handling itself all read one table in
[`frontend/src/lib/shortcuts.ts`](../frontend/src/lib/shortcuts.ts),
so a key that is written in two places cannot come to mean two things.

## Language

The interface speaks Japanese or English. It follows the system language on
first launch and can be pinned either way in Settings → 一般 → 言語; the choice
takes effect immediately, without a restart. Place names follow it too: the
OS geocoder is asked in the chosen language, and the cache remembers which
language each answer came from. Only the interface changes — what you wrote
stays exactly as you wrote it, and so do your tags and the coordinates behind
those place names.

The same page holds the theme — system, light or dark — and, on macOS,
起動時に全画面: the app opens in the native fullscreen (its own Space, like
the green button) from the next launch.

## Sync (optional)

Your devices stay the same through a storage bucket of your own, Cloudflare R2
or anything else that speaks S3, with no server in between. The first device is
connected with the bucket's URL and a key, the others by pasting a connection
code made on it.

Two devices that wrote on the same day, or in different places of the same note,
both keep what they wrote. Where both changed the same line, this device's
version stays and the other is kept under `conflicts/`, outside the synced tree.
A sync that takes longer than a second counts along at the top edge, and you can
go on writing. See [sync.md](sync.md) for setting it up and how it works.

## Android widgets

Five home-screen widgets ship with the APK:

| Widget               | Size      | What a tap does                                                                                                              |
| -------------------- | --------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Scrawl に記録        | 4×1       | Opens a sheet over the home screen and appends to today's Scrawl through a JNI call into the core — the app is never started |
| 新しい Note          | 4×1       | `magical-merchant://widget/new-note`                                                                                         |
| 最近の Note          | 4×2       | The four newest notes; a row opens that note, the header plus makes a new one                                                |
| テンプレート         | 4×2       | A grid of four templates; a cell creates a new note from it                                                                  |
| テンプレートのボタン | 2×1 / 1×1 | One template chosen when the widget is placed; a tap creates today's note from it                                            |

All five are deep links into the app except the capture bar, which is the one
that exists so that recording costs nothing — no launch, no wait. The same
sheet answers Scrawl に 1 行 in the launcher icon's long-press menu and Share
from another app (see
[A line from outside the app](#a-line-from-outside-the-app)).

## Terminal (CLI)

`magical-merchant` is a small command-line client over the same core, for
the days you would rather write in your own editor:

```sh
nix run github:Xantibody/magical-merchant#cli -- list
magical-merchant show                  # the newest note
magical-merchant edit 20260320_143045  # opens it in $VISUAL / $EDITOR
magical-merchant edit --last           # the newest note; `edit` never guesses
echo "# Idea" | magical-merchant new   # or: magical-merchant new --title Idea
magical-merchant import --time 2019-05-04T12:00:00+09:00 < old-note.md  # keeps that time as the ID
magical-merchant scrawl add -m "shipped it #work"   # capture; without -m, opens the editor
magical-merchant scrawl show [2026-03-20]           # one day, today if omitted
magical-merchant sync                  # same sync the app runs, without opening it
```

`edit` hands the editor the Markdown body only — the frontmatter is the
app's record and is never shown — and writes it back through the same path
the MCP tools use: a copy of the previous version goes to `history/` first,
and the write is refused if the note changed while the editor was open (in
the app, by a sync, by an agent). Nothing typed is lost: the edited text
stays in a scratch file whose path is printed. Closing the editor without
changes writes nothing. The app, in turn, refuses to overwrite a note the
CLI changed while it was open, reloads it, and keeps the typed text behind
its Revert button.

`import` is the way in for notes written somewhere else. A note's filename
is its creation time and its permanent ID, so anything moved in would
otherwise be stamped with the day it was moved; `--time` keeps the day it
was written, `--tag` and `--template` fill in the frontmatter, and the
filename it lands under is printed so a migration script can keep a map.
The body comes from stdin only — nothing about any particular source
format lives in the app, which is a conversion script's job.

`sync` runs the app's own sync engine from the terminal, reading the bucket
and the key the app saved. It never asks for either, so there is one place
where sync is set up, and without them it stops and sends you to the app's
Settings. A device that was away for long prints how far it has read once a
second. Anything short of a clean sync exits non-zero; a run that reaches the
end also lists the files it could not handle, while one that gives up part way
prints only why it stopped. If the app is syncing at that moment, the CLI says
so and exits 1 rather than waiting.

`scrawl add` appends to today through the same core call the Android
widget uses; it only ever appends, so it needs no revision check. `-m` is
the one-liner, a pipe is read as the entry, and with neither the editor
opens.

Anything written from the terminal records the same device context the app
records — OS and version, machine name, locale, battery, and network type —
so what a record says about the machine does not depend on which surface
wrote it. The coordinate is the exception: measuring one costs a permission
prompt and a wait that a command running once cannot pay, and reusing the
app's last fix would claim you wrote somewhere you were not, so records
written from the terminal carry no location.

The CLI finds the app's data directory on its own; `--data-dir` or
`MAGICAL_MERCHANT_DATA_DIR` overrides it.

## AI access (MCP)

`magical-merchant mcp` exposes the same core as
[Model Context Protocol](https://modelcontextprotocol.io/) tools for AI
assistants; `nix run …#mcp` is that command. It is read-only by default and
says so in the instructions it hands the client. It finds the app's data
directory on its own, so the usual client configuration is just the launch
command:

```json
{
  "mcpServers": {
    "magical-merchant": {
      "type": "stdio",
      "command": "nix",
      "args": ["run", "github:Xantibody/magical-merchant#mcp"]
    }
  }
}
```

Every record comes back with the device state captured when it was
written — local time, GPS coordinates (and the place name the app resolved
for them), battery, network type, and which device wrote it — so an agent
can line the journal up with other time- or location-based data.

| Tool                  | Description                                                                                  |
| --------------------- | -------------------------------------------------------------------------------------------- |
| `list_notes`          | List all notes with their `kind` (`note` / `codex`), tags, a short preview, and their origin |
| `read_note`           | Read a note's metadata (time, tags, context) and Markdown body                               |
| `backlinks`           | List the records that link to a note with `[[…]]`                                            |
| `search`              | Find notes, codex and Scrawl entries by words, best match first; see below                   |
| `read_note_section`   | Read only the part of a note under one heading                                               |
| `list_scrawl_dates`   | List the dates that have Scrawl entries                                                      |
| `read_scrawl`         | Read one day's entries with time, text, tags, location, and device                           |
| `read_scrawl_range`   | Read entries between two days, optionally filtered by tag                                    |
| `list_places`         | Places (~1 km cells) records were written at, with names and counts                          |
| `list_tags`           | Every `#tag` with note and entry counts                                                      |
| `list_templates`      | List note templates                                                                          |
| `read_template`       | Read a template's body and tags                                                              |
| `list_glyphs`         | Registered glyphs with the `:name:` shortcode that renders each one                          |
| `list_codex_versions` | A Codex's committed versions, newest first, and how far the draft has moved                  |
| `read_codex_version`  | Read the body of one committed version                                                       |
| `diff_codex_versions` | Unified diff between two versions, or from a version to the draft                            |

`search` scores every record against the words it is given (BM25) and puts the
best first. Any one of the words is enough. Japanese puts no blank between its
words, so a word is also looked for by the words inside it and by pairs of
characters: `引っ越し費用` finds `引っ越しの費用` and `引越しの費用` below a record with
the very word. It knows no synonyms; the agent does, and is told to send them
joined by a bar, `引っ越し|転居|引越 費用|料金`, which counts as two things asked
for and not five. A hit carries its score, the words it has exactly, an
excerpt and the heading it is under, which `read_note_section` takes. `tags`,
`kind`, `from` and `to` narrow it, `order: newest` answers "when was the last
time", and `total` says how many there are past the limit of 20. The app's own
search field is another thing: it looks for one run of text and lists the
newest first, as every screen does.

Reading a Codex's versions needs no flag because they are part of the
document; the local `history/` copies are the opposite case; their tools sit
behind `--allow-write` because they exist to undo what those tools wrote.

With `--allow-write` the server also offers writing tools, and its
instructions say so instead of claiming to be read-only. Notes are
plain Markdown, so a body can hold anything the app renders — Mermaid
diagrams in a fenced `mermaid` block, `[[YYYYMMDD_HHMMSS]]` links to other
notes, `#tags`, `:name:` glyph shortcodes (ask `list_glyphs` for the
vocabulary). The server writes the frontmatter itself and keeps it intact
on updates; the body is all a client sends. A Codex's draft is written the
same way: `update_note` resolves the ID with `locate_note`, which looks in
`data/codex/` before `data/notes/`, so an agent edits the body of a
document that keeps versions without having to know it is one, and
`list_note_history` / `restore_note` reach it too. `create_note` only ever
writes into `data/notes/`; `create_codex` makes a Codex, and
`promote_to_codex` turns a Note into one, for good. A Codex made this way
starts with no version.

A version is its owner saying "this far", so `commit_codex_version` is there
for when they say it to the agent; the instructions tell it never to commit
as a step after an edit, and a body that has not changed since the latest
version is refused. No tool deletes a version, or anything else.

`sync` is the only tool that reaches the network. It is the same sync the app
and `magical-merchant sync` run, over the bucket the app was connected to; an
agent calls it to see what was written on a phone a minute ago, and to send
what it wrote itself.

Every overwrite first saves a full copy of the previous version under
`<data-dir>/history/` (outside the synced `data/`), so any change an
assistant makes can be brought back. The newest 20 copies of each note are
kept; older ones are dropped as new copies arrive, and a note's copies
outlive the note itself. `read_note` also returns a `revision`
of the body; pass it to `update_note` and the write is refused if the note
changed in between (in the app, from the CLI) instead of overwriting that
edit:

| Tool                    | Description                                                                                                         |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `create_note`           | Create a note from a Markdown body (first line `# Title`), at the `time` it was written if that was not now         |
| `create_codex`          | Create a Codex from a Markdown body                                                                                 |
| `promote_to_codex`      | Turn a note into a Codex, keeping its ID and body; there is no way back                                             |
| `add_scrawl`            | Append an entry to today's Scrawl; it cannot be edited or removed from here                                         |
| `edit_note`             | Change one place in a note's body, named by the text that is there now                                              |
| `update_note`           | Replace a note's whole body, optionally only if its `revision` still holds                                          |
| `update_note_details`   | Correct a note's creation time, add and remove tags; the body and the filename stay                                 |
| `list_note_history`     | List the saved copies of a note, newest first                                                                       |
| `read_note_history`     | Read one saved copy, with the note's current `revision`                                                             |
| `restore_note`          | Bring a note back to a saved copy, optionally only if its `revision` still holds (the current version is saved too) |
| `commit_codex_version`  | Commit a Codex's body as a version, with an optional message                                                        |
| `restore_codex_version` | Make a version the draft again; the draft it replaces is committed first                                            |
| `sync`                  | Bring in what other devices wrote and send what was written here                                                    |
| `save_glyph`            | Register or replace a glyph image (png/svg, base64, up to 256 KiB)                                                  |

| Flag / variable                                  | Description                                                         |
| ------------------------------------------------ | ------------------------------------------------------------------- |
| `--data-dir` / `MAGICAL_MERCHANT_DATA_DIR`       | Override the data directory (default: the app's own data directory) |
| `--locale` / `MAGICAL_MERCHANT_LOCALE`           | Preferred language for place names, `ja` or `en` (default `en`)     |
| `--allow-write` / `MAGICAL_MERCHANT_ALLOW_WRITE` | Offer the writing tools (off by default)                            |

Scrawl times are the recording device's local wall-clock time without a
UTC offset; note times are RFC 3339 with the offset. Place names come from
the app's own geocoding cache, never from a network service.
