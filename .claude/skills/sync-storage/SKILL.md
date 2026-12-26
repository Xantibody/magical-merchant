---
name: sync-storage
description: Note/Scrawl storage invariants, sync protocol, widgets and deep links. Use when touching file formats, frontmatter, sync, conflict handling, or Android widgets.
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
- **Time strings** (filenames, frontmatter, day files, sync state, IPC, MCP)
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

## Sync protocol (Workers + R2)

The Worker owns sync state: `_sync-state/<user>.json` maps every key to a
content hash + server-issued version stamp. One sync = `GET /sync-state` →
local scan → diff → `POST /sync/bulk`, repeated until nothing is left over.

| Client sees                 | Action                            |
| --------------------------- | --------------------------------- |
| Hash differs                | Upload (new hash, new stamp)      |
| Stamp differs               | Download                          |
| Both differ                 | Conflict — local wins, new stamp  |
| Gone locally, stamp matches | Delete remote                     |
| Gone remotely, hash matches | Delete local                      |
| No state, hashes match      | Nothing to transfer — record only |

- The client **never sends its own state** (would read undownloaded keys as
  deletions and erase notes everywhere)
- **A bulk is capped at 40 R2 operations** (`core/src/domain/sync/rounds.rs`), because
  Workers Free allows 50 subrequests per invocation and the Worker touches R2
  once per file (three times per conflict, once for all remote deletes). The
  engine loops rounds until nothing is deferred; the Worker refuses more than
  45 with 413. A key carried to the next round **keeps its record from before
  the sync** — recording the server's version makes the old copy still on disk
  look like a local edit, and the next round uploads it over the newer remote
  one. `kind: "stalled"` means a round sent nothing while work remained
- Writes use `expected_etag` compare-and-swap; losing races retry
- **One sync per data directory**: `run::run` takes an exclusive lock on
  `<base>/.sync.lock` at its entry (`SyncLock` in `core/src/domain/sync/run.rs`) and fails with
  `kind: "busy"` if another process holds it. The app's `AtomicBool` only
  drives the "syncing" indicator; the file lock is the authority. Both the
  app and `magical-merchant sync` start syncs, so the loser really does get
  `busy` — the CLI says so and exits 1, the app stays quiet
- **Repair runs under that lock**, never outside it: `repair_tree` in
  `run.rs` (the `data/timeline/` → `data/scrawl/` move, malformed notes,
  legacy conflict copies, duplicate IDs) fires right after the lock is taken
  and before the first scan, and the duplicate-ID pass runs again before a
  successful sync returns. A caller cannot take the lock on the engine's
  behalf — it is a flock on the engine's own descriptor, so the engine would
  then answer `busy` to itself
- **`data/timeline/` is the pre-rename name of `data/scrawl/`.**
  `migrate_scrawl_dir` moves it, and every entry that can write a day file
  calls it before reading: the sync lock, app start, the widget's read, core
  `save_scrawl_entry`. The remote sees the move as `UploadNew` on the new keys plus
  `DeleteRemote` on the old ones, so one sync finishes it — but a device still
  on an older build then loses its `data/timeline/` to that delete and shows an
  empty Scrawl until it is updated. Same-named days are left in the old
  directory rather than merged; day files grow by appending
- Conflicts keep the loser as `….sync-conflict-<ts>.md` in R2, and on disk
  as `conflicts/<key minus extension>/<ts>.md` — outside `data/`, same shape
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
  `offline`: a grey dot, no toast, the reason in the details. It covers a wrong
  address and a TLS failure as well, which is why the reason is always shown
- Every return also re-reads the login first (two local calls, no interval).
  `needs-setup` is a device never set up (quiet, "local only"); `signed-out`
  is one that was set up and lost its login: the status dot turns red and a
  toast says so once on the way in (`syncAlertText`); the popover never opens
  itself (ADR 0011). Its "Sign in" goes to
  `settingsPage("sync")` (`/settings?page=sync`), which Settings reads at open
- The login renews itself: past half its lifetime (`exp - iat`, read off the
  token by `renewal_due` in `core/src/domain/sync/token.rs`) the sync entry of
  the app and the CLI trades it at `POST /auth/renew` and stores the fresh one
  (`renew_if_due` in `core/src/domain/sync/login.rs`). Both entries get their
  client from `sync_client` there, after `check_login` has decided
  `notConfigured` / `notAuthenticated` once for both; only the place their words
  send the reader to ("Settings", "the app's Settings") is the entry's. Unreachable server → keep the token in hand;
  401 → `notAuthenticated`. `auth_time` is carried forward and the Worker
  refuses past `JWT_MAX_SESSION_SECONDS` (180 days). Only a device away for
  the whole lifetime (30 days in `wrangler.toml`) signs out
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
- A round with no actions sends no bulk (`sync_once`): it records the fetched
  state and returns. Only a zero budget empties a round that still has work,
  and that keeps falling through to `stalled`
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
- JWT: macOS Keychain; Android falls back to app-private file (mode 600) —
  keyring's in-memory fallback silently loses tokens
- TLS: desktop verifies through the OS trust store (rustls-platform-verifier);
  Android uses `webpki-roots` for the sync client because the platform
  verifier reports OCSP-less certificates as Revoked
  (`android_tls::sync_tls_config`, `android/tls/README.md`)

## Widgets & deep links

- Scrawl capture widget appends via **JNI directly into core** — the app
  never starts. Core changes must stay callable from JNI
- "New note" / recent-notes / templates widgets open
  `magical-merchant://widget/…` deep links; handled in AppLayout (`onOpenUrl`
  and `getCurrent` for cold start); note rows navigate with `?file=<filename>`,
  template rows with `?name=<stem>`
- Widget sources live in `android/widget/`, injected by
  `just android::setup` (`apply-widget.go` registers the five
  receivers in the manifest)
- Template widgets show `todayTitle` from core's
  `templates_today` (same helpers as `create_note_from_template`); Kotlin
  never resolves a variable. A template button remembers only the template's
  name per `appWidgetId`. The app redraws template widgets after writing a
  template or a note made from one (`backend/src/services/widgets.rs`), and can pin a button
  (`pin_template_widget`)
