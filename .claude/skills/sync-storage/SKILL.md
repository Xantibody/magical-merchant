---
name: sync-storage
description: Note/Scrawl storage invariants, the sync change log, widgets and deep links. Use when touching file formats, frontmatter, sync, conflict handling, or Android widgets.
---

# Storage & Sync

## Note storage invariants

- **Filename** `YYYYMMDD_HHMMSS.md` is an immutable ID stamped at creation.
  Syncthing, widget deep links (`?file=`) and list-row identity all point at
  it. Never rename to match the title
- **Title** = the body's leading `# heading` (`note-title.ts` splits it out for
  the title field and writes it back on save). Never a frontmatter key — one
  source of truth, and the file stays readable elsewhere. The list still
  derives its row title from the first body line
- **Frontmatter** (`time`/`tags`/`context`) is a record of creation, preserved
  verbatim on every edit. `time` must stay the creation time (list sorts by
  filename = creation order)
- **Time strings** (filenames, frontmatter, day files, IPC, MCP)
  are printed and parsed by `core::utils::clock` only, never by jiff's own
  printers, parsers or serde: their bytes are chrono's and must not drift
- **`updated`** (optional frontmatter): when the body was last rewritten.
  Stamped only by `update_note` — metadata edits and view toggles are not
  rewrites. Absent until the first edit, like `view`
- **`view`** (optional frontmatter): per-note display mode (`mindmap`,
  `preview`). A preference, not a record — omitted unless set so untouched
  notes stay byte-identical. Unknown values resolve to the editor, so a new
  value never breaks an older build
- Any new frontmatter key must be a **typed field on `NoteFrontmatter`** in
  Rust core; unknown keys are dropped on the next save
- **Revision guard**: `read_note` returns `Revision::of(body)`; every body
  write passes it to `update_note`, which refuses with `CoreError::Stale`
  if the body moved. The app parks the typed text in the edit backup and
  reloads; the CLI keeps it in a scratch file; MCP returns the error. The
  revision covers the body only, so metadata edits never make a save stale.
  No writer watches the filesystem — this guard is the only protection
- **Tags** come from the body's `#記法`. Identity is the ASCII-lowercased form
  (`#Rust` = `#rust`; Japanese is left alone) and code — fences and spans — is
  not scanned. The same rule lives twice: `core/src/domain/tags/tag.rs` and
  `lib/tags.ts`; fix both
- **Place names** (`places.json`, outside `data/`): derived geocoder cache,
  display-only. The recorded `location` stays the raw coordinate. Keyed by
  `<locale>:<coordinate>` — the OS answers in whatever language it was asked,
  so the language has to be part of the key

## Sync (a change log in an S3-compatible bucket)

`docs/sync.md` says what a sync does and what each file in the bucket holds;
this is what a change must not break. The code is `core/src/domain/sync/`
(`log.rs` is one sync), the bucket is `core/src/services/s3.rs`.

- **No server.** Every rule runs on the device. The bucket only has to keep
  objects and honour `If-None-Match: *`; `connect.rs` finds out by writing
  `probe` over itself, and refuses a storage that lets it (`conditionIgnored`)
- **The log is only ever added to.** `log/0000000001…` is written with
  `If-None-Match: *` and never overwritten or deleted; the next number being
  free proves that nothing newer was there. 412, and R2's 409 under a bucket
  lock, both mean "taken". `Storage` (`storage.rs`) has `get`, `list` and
  `create`, and no other verb: do not give it one
- **A deletion is said outright** (`Change { content: None }`), never concluded
  from a file missing in a list. A device whose `data/` came up empty stops with
  `unsafeDeletion` instead of sending it
- **`.sync-base/` is what a merge starts from**: the files as last agreed, the
  last number taken in, and the entry on its way out. It is written before the
  entry goes out (`hold`) and moved on only after every file is in place
  (`advance`), so a sync cut short anywhere is finished by the next one. Losing
  the directory costs a full read and deletes nothing. No clock and no mtime
  decides anything; `.scan-cache.json` only saves hashing
- **An entry's shape is a format every device reads.** A change an older build
  would read wrongly, a new `op` included, raises `FORMAT` in `entry.rs`; the
  older build then stops with `tooOld` before it changes anything
- **What one file becomes** is `settle` in `merge.rs`, a rule file: plain values
  in, an `Outcome` out. Scrawl days merge by record, notes, Codex drafts and
  templates by line and frontmatter key, the rest not at all. An edit wins over
  a deletion. In a conflict this device's version stays and the other goes to
  `conflicts/`
- **A new kind of file** under `data/` syncs by itself; one that can be edited in
  place needs its arm in `bring_together`, or two edits of it always conflict
- **Tests go through a real S3 protocol**, `tests/bucket` (the `s3s` crate over
  a temporary directory), not a fake of ours. `Line` in `log.rs`'s tests loses
  answers and writes on purpose
- **One sync per data directory**: `log::run` takes an exclusive lock on
  `<base>/.sync.lock` at its entry (`lock.rs`) and fails with `kind: "busy"` if
  another process holds it. The app's `AtomicBool` only drives the "syncing"
  indicator; the file lock is the authority. Both the app and
  `magical-merchant sync` start syncs, so the loser really does get `busy` — the
  CLI says so and exits 1, the app stays quiet
- **Repair runs under that lock**, never outside it: `repair_tree` in
  `repair.rs` (temp files a crash left, the `data/timeline/` → `data/scrawl/`
  move, legacy conflict copies, duplicate IDs) fires right after the lock is
  taken and before the files are looked at. It moves files and rewrites none. The
  duplicate-ID pass runs again after each read of the log. A caller cannot take
  the lock on the engine's behalf — it is a flock on the engine's own
  descriptor, so the engine would then answer `busy` to itself
- **`data/timeline/` is the pre-rename name of `data/scrawl/`.**
  `migrate_scrawl_dir` moves it, and every entry that can write a day file
  calls it before reading: the sync lock, app start, the widget's read, core
  `save_scrawl_entry`. The log then never carries the old spelling. Same-named
  days are left in the old directory rather than merged; day files grow by
  appending
- A conflict keeps the other device's version on disk only, as
  `conflicts/<key minus extension>/<ts>.md` — outside `data/`, same shape
  as `history/`, so it neither syncs back nor lands in the notes list.
  The name is built and read back in `core/src/domain/sync/conflict_copy.rs` only.
  `<ts>` is precise to the second, so two copies of one key can want the same
  name: a relocation never overwrites, the second takes `<ts>-2.md`
  (`rename_without_clobber` in `core/src/services/files.rs`)
- Auto sync runs a few seconds after any successful write, and at once when the
  user leaves the app with something unsent (`sync.leave()`; the mark is
  `dirtiedAt > carriedAt`, and only a round that succeeds moves `carriedAt`).
  A save a round failed to send is tried again on a leave or a return, no
  sooner than a minute after the failure (`sendDue`), or at once on the
  `online` event. The mark is mirrored in `localStorage` (`sync-unsent`) and
  read back at launch. A `syncNow` during a round is kept as one rerun, not
  dropped
- Sync on start (`sync_on_start`) runs one round at start-up, after the event
  listeners are in place, and on each return to the foreground at most once
  a minute (`resume` in `lib/sync.ts`, called from `AppLayout`'s return hook).
  The minute is waived while something is unsent
- A request that got no answer is `kind: "network"`, and the app shows it as
  `offline`: no mark, no toast, the reason in the details. It covers a wrong
  address and a TLS failure as well, which is why the reason is always shown
- Every return also checks first whether the device can sync (`checkReadiness`:
  two local calls, no interval). `needs-setup` is a device with no bucket
  (quiet, "local only", except that one whose switches are still on from before
  the bucket is told once per launch); `no-key` is one that was connected and
  has no secret, or whose key the bucket refused: the word at the foot gets a
  red mark (`faultWords`) and a toast says so once on the way in
  (`syncAlertText`); no sheet opens itself (ADR 0011). The reason, at the top of
  the places, leads to `CONNECTION_ROUTE` (`/settings?ask=connection`,
  `lib/routes.ts`), which Settings reads at open and raises the bucket's sheet
- **A connection is four values** (`connection.rs`): the bucket's URL, its
  region, the key's ID and its secret. The first three are in
  `sync-config.json`, which Nix may write; the secret never is (`key.rs`: the
  keyring, one item per key ID, or on Android a file of mode 600, since keyring
  falls back there to a store in memory). `connect` tries the bucket before it
  keeps anything, and keeps the secret before the settings name its key.
  A config may name a `connection_file` instead (sops, through Nix): `SyncConfig::load`
  fills the three from it, and `held_secret` takes the secret from the same reading
  (`load_given`), never from a second one and never from the keyring.
  One that cannot be read is `connectionFileUnread`, not "not set up".
  `connect::open` decides `notConfigured` / `notAuthenticated` once for the app
  and the CLI; only the place their words send the reader to is the entry's
- **The connection code** (`mm1-…`) carries all four to another device, the
  secret included and readable. It is made only when asked for; `Connection`'s
  `Debug` leaves the secret out, and nothing else may print it
- **Leaving** is `lib/leave.ts`: `watchLeave` fires once per leave (page hidden,
  `WINDOW_BLUR`, `pagehide`; reset on visible / `WINDOW_FOCUS`), the shell's
  `onLeave` registry runs the screens' pending writes (Workspace registers
  `settleEdit`), then `sync.leave()`. Writes first, sync after
- **Drafts** outlive the process: every save snapshot goes to
  `note-draft:<filename>` (`Draft` in `lib/edit-backup.ts`, body + the revision
  it was typed over) and is cleared when the save lands; `reload` settles it
  on the next open (write if the revision still matches, else park as the
  restore point with a toast). The Scrawl capture bar keeps `scrawl-draft`.
  Neither is the `note-backup:` restore point, which keeps its one meaning
- Finding nothing new is one read, and a save is one write: do not add a request
  to either. `a_save_is_one_request_and_so_is_finding_nothing_new` counts them
- A read of more than one entry reports how far it is (`SyncProgress`, the
  `sync-progress` event). Both numbers only ever go up; the app shows them once
  a sync has lasted a second
- `data/codex/` syncs like everything else under `data/`: the Codex file and
  its `codex/<stem>/*.md` versions are ordinary keys. A build that predates
  Codex simply never lists that directory. The sync engine runs
  `relocate_duplicate_ids` under the lock (the app also runs it once at
  startup, for the note list): promotion on one
  device plus an offline edit on another can land the same ID in both
  `notes/` and `codex/`; the Codex wins and the `notes/` copy goes to
  `conflicts/notes/<stem>/<ts>.md`
- `history/` (local, machine-taken before an overwrite) and `data/codex/<stem>/`
  (synced, committed by a person) are different things; never move one into
  the other. A note's filename never changes, but its directory does move once,
  `notes/` → `codex/`, on promotion
- TLS: desktop verifies through the OS trust store (rustls-platform-verifier);
  Android uses `webpki-roots` for the sync client because the platform
  verifier reports OCSP-less certificates as Revoked
  (`android_tls::sync_tls_config`, `android/tls.md`)

## Widgets & deep links

- Scrawl capture widget appends via **JNI directly into core** — the app
  never starts. Core changes must stay callable from JNI
- "New note" / recent-notes / templates widgets open
  `magical-merchant://widget/…` deep links; handled in AppLayout (`onOpenUrl`
  and `getCurrent` for cold start); note rows navigate with `?file=<filename>`,
  template rows with `?name=<stem>`
- Widget sources live in the tracked Android project,
  `backend/gen/android/app/src/main/` (Kotlin in `…/widget/`, the five
  receivers in `AndroidManifest.xml`); `android/widgets.md` explains them
- Template widgets show `todayTitle` from core's
  `templates_today` (same helpers as `create_note_from_template`); Kotlin
  never resolves a variable. A template button remembers only the template's
  name per `appWidgetId`. The app redraws template widgets after writing a
  template or a note made from one (`backend/src/services/widgets.rs`), and can pin a button
  (`pin_template_widget`)
