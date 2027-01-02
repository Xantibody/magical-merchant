# Feature Tour

A walkthrough of every surface in Magical Merchant. Screenshots are taken
from the browser verification harness with fixture data, in the dark theme
and in Japanese.

## Getting around

What is open is the page and one word at its foot, on the left: **‹ Note**, the
name of the place you are in. Everything else the app knows is a press away and
is not drawn until it is asked for.

The word calls **the column at the left**, the one way from anything to anything
else. At its top is the search's field, and under it are the Notes by their
titles, the open one on a ground of its own; on Codex and in the templates it is
those that are listed. Below them stand the three places, Codex, Note and Scrawl,
then a ＋ for what can be made and, apart at the far end, a gear for the settings.
The page stays where it was under it.

![The column at the left, called up over a Note](images/places.png)

On a wide window (768px and up) the pointer calls it too: rested at the window's
left edge the column comes, and once the pointer has left it, it goes. On a phone
it is a stroke to the right, and a strip of the page stays in sight beside it.
`⌘\` is the word at the foot, wherever you are. `↑` and `↓` go through the
column, Enter opens, and a letter typed there searches.

What can be done with a thing comes out right under it when it is pressed, and the
page makes room for it: one line under a record or under the title of a note, or
the themes to choose from. What is read or chosen apart from the page comes up on
a board of its own, beside what was pressed, and on a phone from the foot: what
can be made, the keys, the versions of a Codex. It has words from the left edge
down, each a thing to press, with its key at the right. A press on the page puts
it away, and so does the × a phone's has.

Esc takes one step back, the topmost thing first: the column or what was called up, then the
writing, back to the note that is read.

Every list reads the same way, newest first from the top: Scrawl, the Notes,
Codexes and templates in the column, and what a search found. Where they are
mixed, which place a row is in stands at its right.

### A thing, then what can be done with it

A row opens what it names. What can be done with a record, a Note or a Codex is on
one line under it and nowhere else: when it was made, then marks for what everybody
knows as a picture, a red bin among them, then words for the rest. Pressing the
record brings it out, or the title of the open note, and a stroke to the left on a
row opens that one with its line out. The title of a template is a field, so there
it is `…` at the foot that calls what can be done, and a glyph has the same sheet.

### Making something

＋ lists what can be made: テンプレートから作る, Codex を作る, Note を作る and
Scrawl に 1 行. Holding the word at the foot lists the same from any screen. Slide
onto one and let go, or let go first and tap. Carried onto a Note in the column,
the ＋ writes on a new line at the end of that one.

![What can be made](images/make.png)

## Scrawl — a journal that captures first

Scrawl (formerly Timeline) is a single-column, day-grouped journal that reads
newest first: today at the top, older days below. The input field at the foot
of the page is always ready: type, send, and the entry lands at the top of
today.

What is on the page is the day and your words. Pressing an entry brings out one
line under it: when it was written, the marks that copy it, choose several or
delete it, and Note にする, with the Notes that grew out of it below. Where and
on what it was written (a place name resolved from the coordinate, device,
network, battery) is recorded with it and comes out at a press on the time. A
line just sent can be taken back for a few seconds.

While a `#tag` is being typed, the tags you have used before are listed over
the field. A `/` at the start of the line lists 探す and Note を作る; it answers
to those row names only, in Japanese or English, so `/tmp` stays a record. A
thumb on the right edge, seen while the list moves, travels through every
recorded day.

![Scrawl](images/scrawl.png)
![What can be done with an entry, under it](images/record.png)

Records are read-only: an entry can be copied, deleted, or grown into a Note,
but never rewritten. Notes and Codexes sit among the entries of the day they
were made, by their titles and with which of the two they are — unless a
pressed entry already leads to them.

### Mobile

A phone has the same pages and the same word. While a note is being written in,
the bar over the keyboard has the foot, and the check on it comes back.

Nothing says that all is well. When a save or a sync fails, the word carries a
red mark and the column has the reason over the places. How the last sync went is
in Settings, under 同期.

![Scrawl on a phone](images/mobile-scrawl.png)
![A note on a phone](images/mobile-note.png)

Strokes do what the words and the marks do: one to the right leaves the writing,
and from a page that is read it brings the column; one to the left opens the row it
was made on with what can be done with it, and one up on the foot brings that out on
the open note; Android's back takes the steps Esc does. Every stroke has a visible
control that does the same, so none of them has to be found by accident.

### Promote an entry into a note

When a quick capture grows into something bigger, promote it: press the entry
and choose Note にする under it. A new note opens at once, ready to write,
carrying the entry text and tags, and the record stays in Scrawl as it was. The
note's frontmatter records the origin entry, and pressing that entry shows the
note, with a × to let the two go — derived on every render, so reordering or
deleting entries never breaks the link.

### A line from outside the app

Capture does not need the window. On the desktop, `⌘⇧Space` (Ctrl+Shift+Space
on anything that is not a Mac) floats a small field over whatever app is in
front; the same key sends the line, and Esc hides the field and keeps the
draft. A `magical-merchant://scrawl?text=…` link writes the line with no
window at all, which is what a Shortcut run from Spotlight opens. On Android
the launcher icon held down offers Scrawl に 1 行 and 新しい Note, and Share
hands text from another app to Scrawl; the line and the shared text both go
through the sheet the capture widget opens, without starting the app. The key
and the link are shown, and can be tried, in Settings → アプリの外から.

## Note — a Typora-style Markdown workspace

Note (formerly Notes) holds plain Markdown files. A note opens in the
**viewer**: the title as a heading and the rendered body, and nothing else on
the page. Coming to Note is coming to the one you were last reading. A pencil at the
foot writes it; a wide window shows it when the pointer comes to the foot.

The pencil, Enter, `e` or a double click opens the **writing screen**: the Milkdown
editor under a **title field** that _is_ the body's leading `# heading` — there
is no separate title in the frontmatter, so the file stays readable in any
Markdown tool and the heading can never drift from the title. A long title
wraps in the field where it wraps in the viewer, and Enter goes on to the body.
Esc or the check at the foot comes
back to the viewer, and the URL carries which one you are on (`edit=1`), so
back and forward move between them. Saving is automatic (debounced), and the
first content-changing save of a session keeps the pre-edit body on the device,
so 編集前に戻す (`⌘⇧R`) can undo an accidental edit — press it again to swap
back.

Everything a note keeps, and everything that can be done to it, is on **one line
under its title**: press the title, or `⌘.`. First is when it was made, which opens
詳細; then the marks for its tags, ここを指す記録, the map and the bin; then the
words, 記入例 for a note from a template, 紙だけ, Codex にする and 編集前に戻す.
What takes room of its own comes out under the line, one at a time. Codex にする and
the bin are a held press rather than a click, so neither happens by accident. Each is
there only while pressing it would do something. 紙だけ leaves the page alone on the
screen, without even the word, until 操作を戻す brings it back.

![What can be done with a note, under its title](images/note-line.png)

Nothing on the page says that all is well, on either width. When a save or a
sync fails, the word at the foot carries a red mark, and the column has the reason
over the places, which leads to the details. Being out of reach of the bucket is not
a failure: what you wrote is on the device, and it syncs once the bucket can be
reached.

A tag pressed, under the title, in the body or on a record, looks for everything
else that carries it. The ＋ after the tags changes them: a field
with the tags you have used before offered as you type, and an × on each tag of
your own. A `#tag` written in the body shows there without an ×; it lives in the
body and is removed there.

詳細 (`⌘⇧I`) unfolds where a note's records live: the creation time (editable),
the device context it was captured on, and — once the body has been rewritten
at least once — the **update time**. Creation time is pinned to the filename
order, so the update time is the only place a rewrite shows up. Changing
metadata or the view mode is not a rewrite and leaves it alone.

There is no read-only mode to park a note in: every note opens as a rendered
page and is written only after you ask. A frontmatter `view: preview` left by
an older release stays in the file and now means nothing more than the
default.

![The writing screen](images/editor-links.png)

A `/` at the start of a line lists what the line can become, right where it was
typed: a table, a code block, a diagram, the lists, the headings, a quote, a
rule. Go on typing to narrow it by the name in either language (`/table`, `/表`,
`/hyou`), then take a row with Enter. The English word to type stands at the
right of each row.

![What a `/` lists, narrowed by typing on](images/slash.png)

Select words, and bold, italic, strike-through and code come up at the end of
them you let go.

A phone writes with a **format bar** over the keyboard: lists, a checklist,
indent and outdent, a link to a record, a code block, a table, and before them
the check that ends it. A computer has no bar; the check is at the foot when the
pointer comes there.

With the cursor in a table, the table's mark, on the bar or at the foot, raises
the table's sheet. It adds or deletes rows and columns, aligns a column, leaves
the table or deletes it, with the row and the column it would act on marked in
the text. The header and the last body row are protected; delete the whole
table when it is no longer needed. Tab and Shift-Tab move between cells, and
Tab in the last cell adds a row. Enter moves below the table; Shift-Enter adds
a line break within a cell.

Code blocks are highlighted with Shiki; a ` ```diff ` fence colours its `+`
and `-` lines instead. コピー appears over a code block while the pointer is on
it. ` ```mermaid ` fences render as diagrams, and a leading `%% caption: …`
comment inside the fence becomes the figure's caption — mermaid skips `%%`
lines, so the note still draws anywhere else. Pressing a diagram raises it to
the whole window, to zoom around the cursor with the wheel or a pinch, drag, or
save as SVG or PNG (the file is named after the note and the diagram's
position).

A per-note **map** — its mark under the title (`⌘⇧M`), frontmatter `view: mindmap` —
turns the heading and list structure into cards on a dotted ground. A heading
is a card, and the list under it is what is on that card, a line to each item.
What is indented under an item stands beside it, as in a table of two columns,
or below it where the item is more than a word or two:

```markdown
## Morning

- if
  - I wake up
- then
  - Drink a glass of water
  - Open the curtains
```

A list that goes deeper than that branches into cards of its own, down to its
last two levels.

The map is laid _alongside_ the body rather than in place of it, so the text you
are reading it against stays on screen; only below 1100px, where there is no
room for two, does it take the body's place:

![A document with its map alongside](images/mindmap.png)

A card goes where it is dragged, with everything that hangs on it. Dragging the
ground moves the whole map, and the wheel or a pinch zooms it. Where the cards
were moved to lasts while the map is open and is not saved: opened again, the
map is laid out afresh. A heading called `then` hangs on the heading called
`if` right before it, by a dashed line, so a note of if-then rules reads from
the one to the other.

マップを画像で保存, under the title while the map is up, saves it as a PNG: all of the map the
way the cards lie now, also what is past the edge of the window, at four times its
size. A map of more than about 1,450 × 1,450 gives up some of that for its size.

The map itself is the same on either surface, Note or Codex. Several notes can be
laid on one map by a tag they share: see [Search](#search).

## Note links and backlinks

Type `[[` in the editor and your notes are listed by the line you are writing.
The stored form is `[[YYYYMMDD_HHMMSS]]` — the filename is an immutable ID, so
links survive title changes. The editor and the viewer render links as the
target's current title, and so do Scrawl, the search and ここを指す記録 when a
line carries one. Pressing one while reading does not leave the page:
the record it points to is raised over it, with 開く to go there. Write
`[[YYYYMMDD_HHMMSS|display text]]` when the title does not fit the sentence —
the link still points at the same note. A link whose target is gone stays
visible as its raw stored form rather than pretending to be a note.

![A pressed link shows the record it points to](images/note-links.png)

A note that other records link to — other notes and Scrawl entries alike —
has the mark for ここを指す記録 under its title, which lists them. Backlinks are
derived by scanning at read time; there is no index to corrupt or sync.

![The records that point at a note](images/backlinks.png)

## Codex — a Note that keeps growing

Some notes are never finished: a reading log, a project journal, a page you
keep adding to. Codex is its own surface (`⌘3`, `/codex`) for exactly
those. Any Note becomes a Codex from the line under its title; the file keeps its ID and
every link to it, it just moves from `data/notes/` to `data/codex/`. The move
is one-way — a Codex is defined by the history it accumulates, and that
history has nowhere to go if the document turns back into a plain Note.

A Codex opens the same way as a Note — the same viewer, the same writing
screen on Enter, the same autosave. What it adds is on purpose: the body is a
draft until you commit a version, and the versions travel with the file
through sync, so the history is the same on every device. The line under its title
has two words more, 版を刻む while the draft has moved on since the newest version,
with how far (`+312 B`), and 履歴.

Nothing is committed for you, and committing asks nothing of you. 版を刻む
(`⌘⇧K`) flushes whatever save is still in flight and writes the
version at once — no message prompt, because a version is named by its number
and its day, and being asked for a sentence is what stops people committing at
all. The toast that follows does the summarising (版 5 を刻みました · 版 4 から
+312 B · 7 日ぶり) and carries an Undo that deletes the file just written.

履歴 (`⌘⇧H`) lists the versions. Pressing one compares it: the body stays where
it is, read as it was, and the difference between that version and the draft
appears in its margin — a `+` beside every block that changed, a `−` beside
every block that is gone, struck through and faint, in the place it used to
occupy. The foot says which version it is, 版 1 と比較中, and pressing that
chooses another. 戻す makes the version the draft again, and the draft you are
leaving is committed first as _before restore_, so a restore is itself undoable
from the same list. やめる, or Esc, ends the comparison.

![A Codex's draft compared with its first version](images/codex-history.png)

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
Settings → 特殊文字 and write `:name:` anywhere — a Note or a Scrawl entry —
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

## Search

探す (`⌘K` or `⌘F`) is the one way to look across the three surfaces. It is the
field at the top of the column at the left, so typing there is searching; typing
on Scrawl opens it too, as does `/ 探す` on Scrawl's input line, and pressing a
tag anywhere opens it on that tag. The page you were on stays where it was; Esc
gives the keys back.

Under the field are the three words a search is narrowed by: 種類, 期間 and タグ.
Each brings what it can be set to (the three surfaces, a period, the tags you use
most) on a board under it, and then says what it is set to in its own place. Any of
them lists records on its own, and choosing the same again lets it go. What is found
takes the place of the
titles, a line each with the place it is in at its right and the word underlined;
where the title does not hold the word, the words around it stand under it. The
only thing a result does is open — a note opens that note, a Scrawl line goes to
its day; Enter takes the first. What carries a tag can also be seen on one map (below).

![What a search found, and what it can be narrowed to](images/search.png)

**A date is typed as numbers.** `8/3`, `0803`, `2026/8/3` or `8月3日` brings
that day's records, and `2026/8` a whole month's; without a year it is the
latest such day behind you. Records that hold the number itself are among them,
since a number can also be what was written.

Every `#tag` you type counts as scope rather than text: `#SF6 #ベガ #置き攻め`
lists every note and entry carrying all three tags, and `#sf6 コンボ` looks for
"コンボ" only inside `#sf6`. Case is ignored, so `#SF6` and `#sf6` are the same
tag. A search lists the newest 100 and says so when there are more.

**What a tag gathers, on one map.** While a tag is asked for, マップで見る stands over
what was found. It lays every Note and Codex in the list on one map as wide as the
window: each is a tree of its own under its title, in as many columns as show them
largest. The cards are the ones of a note's own map — they go where they are dragged,
a `then` hangs on its `if` — and pressing the title of a note opens it. マップを画像で保存 at the
foot saves it as a picture named after the tags, as it does a note's own. Esc or the
× puts the map away. Scrawl lines are not on it: they have no headings to lay out.

![The notes that carry one tag, each a tree on one map](images/tag-map.png)

## Keyboard

There is no cheat sheet to look up, because the app shows you the keys when you
reach for one. Hold ⌘ (Ctrl on anything that is not a Mac) for a moment and the
places come up with their keys, and over them what the open page can be asked,
each a name with its key. Let go, or move the pointer, and they are gone. `?`,
pressed anywhere you are not typing, raises the same sheet and leaves it up.

![The keys, called up over a note](images/keys.png)

The ones worth learning first:

| Key                | What it does             |
| ------------------ | ------------------------ |
| `⌘K`               | Search                   |
| `⌘N`               | A new note               |
| `⌘1` / `⌘2` / `⌘3` | Scrawl / Note / Codex    |
| `⌘\`               | The column at the left   |
| `⌘.`               | What a note can be asked |
| `⌘⇧S`              | Sync now                 |

The keys that need a note open are listed only while one is: `E` to write,
`⌘⇧M` for the map, `⌘⇧R` to revert, `⌘⇧K` to commit a Codex version, `⌘⇧H` for
its history. `⌘↑` / `⌘↓` walk the list and are printed nowhere at all; they
answer only while the caret is outside every field you can type in — so they
step through notes once you have clicked away from what you are writing. With
the caret in a field they are left alone, and stay the jump to the top or the
bottom of what you are typing. Where a Mac reads ⌘⇧, every other platform reads
Ctrl+Shift.

The sheet and the key handling itself read one table in
[`frontend/src/lib/shortcuts.ts`](../frontend/src/lib/shortcuts.ts),
so a key that is written in two places cannot come to mean two things.

## Settings

Each setting is one word with what it is set to after it. Pressing 言語 or テーマ
brings its few choices out under it, and what is longer rises from the foot.

The interface speaks Japanese or English. It follows the system language on
first launch and can be pinned either way under 言語; the choice takes effect
immediately, without a restart. Place names follow it too: the OS geocoder is
asked in the chosen language, and the cache remembers which language each answer
came from. Only the interface changes — what you wrote stays exactly as you
wrote it, and so do your tags and the coordinates behind those place names.

テーマ is system, light or dark, and on macOS there is 起動時に全画面: the app
opens in the native fullscreen (its own Space, like the green button) from the
next launch. テンプレート, 特殊文字, アプリの外から and 同期 have the rest.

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
編集前に戻す.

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
