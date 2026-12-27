# Sync Backend (Cloudflare Workers + R2)

The `worker/` directory contains a Cloudflare Workers backend that syncs
data via R2. Authentication uses Google OAuth with self-issued JWTs.

## How sync decides what to do

The Worker owns the sync state. `_sync-state/<user>.json` maps every key to a
content hash and a **server-issued version stamp**; both the Worker and each
client store exactly those values, so change detection never depends on the
filesystem mtime or on a device's clock.

Everything under `data/` takes part — Scrawl days, notes, the Codex
documents and their committed versions under `data/codex/`, templates, and
the glyph images under `data/glyphs/` — with no filter on the extension;
file contents travel base64-encoded, which is why a single glyph is capped
at 256 KiB. A version is an ordinary key like any other, which is what makes
a Codex's history the same on every device. No directory is on an allow-list:
`scan_local_files` walks `data/` from the root and the only names it skips
are the sync state and `write_atomic`'s temporary files, so a build that
predates Codex carries `codex/` up and down with everything else. It just
has nowhere to show it — its notes list reads `data/notes/` alone, so the
document and its versions sit on disk unlisted until that device is
updated. Nothing is dropped and nothing is deleted in the meantime.

A Codex is a Note that was renamed from `notes/` to `codex/`, and a rename is
two keys to the protocol, not one. If one device promotes a note while
another edits it offline, the same ID can arrive in both directories; the app
runs `relocate_duplicate_ids` after every successful sync, and once per
process in the repair pass below, which keeps the Codex and moves the
`notes/` copy to `conflicts/notes/<stem>/<timestamp>.md` — the same place a
sync conflict goes.

One sync is a loop of rounds. One attempt at a round is `GET /sync-state` →
local scan → diff → one `POST /sync/bulk`, and losing the compare-and-swap
race repeats the attempt rather than starting a new round, up to three times:

| Client sees                        | Action        | Effect on state       |
| ---------------------------------- | ------------- | --------------------- |
| Hash differs from the record       | Upload        | New hash, new stamp   |
| Stamp differs from the record      | Download      | Unchanged             |
| Both differ                        | Conflict      | Local wins, new stamp |
| Gone locally, stamp still matching | Delete remote | Key removed           |
| Gone remotely, hash still matching | Delete local  | (already removed)     |

> [!IMPORTANT]
> The client never sends a state of its own: doing so drops keys it has not
> downloaded yet, and the next sync would read that as "deleted everywhere"
> and erase the notes on every device. Writes use `expected_etag` for
> compare-and-swap, and the client retries a losing race automatically.

A bulk call carries at most **40 R2 operations** (`BULK_OPERATION_BUDGET` in
[`core/src/domain/sync/rounds.rs`](../core/src/domain/sync/rounds.rs)); what does not fit is
left for the next round, and rounds repeat until one leaves nothing over, at
most **200** of them (`MAX_ROUNDS` in
[`core/src/domain/sync/run.rs`](../core/src/domain/sync/run.rs)). The budget counts
operations, not files: an upload or a download costs one, a conflict three
(read the remote copy, keep it aside, store the winner), any number of remote
deletions costs one together, and a local deletion costs nothing.

Three numbers guard the same limit. The Free plan allows 50 subrequests per
invocation and the Worker spends two of them on the state, so 48 is all R2 can
be asked for. The Worker refuses anything above 45 itself, with
`413 Too many operations for one request` (`MAX_BULK_OPERATIONS` in
[`worker/src/index.ts`](../worker/src/index.ts)) — that is what a client too
old to split gets, in place of Cloudflare's unexplained
`Too many subrequests`. The client stops at 40, five short of the Worker's
guard and eight short of the platform's. That margin is per request, not per
file: it absorbs one or two more fixed calls per bulk, and a Worker that
started spending one extra operation _per file_ would blow through it at the
first full round.

When the budget cannot hold everything, actions are considered in the order
deletions, conflicts, downloads, uploads, which tends to bring other devices'
edits in before yours go out. It is a packing preference and nothing stronger:
the scan keeps going past an action that does not fit, so a one-operation
upload can still ride along in a round where a three-operation conflict was
deferred. Inside one bulk the Worker runs everything at once, so there is no
execution order either.
The state file is written at the end of every round, so an interrupted sync
does not start from nothing: the rounds that finished stay recorded. A file
that reached the client but could not be written is deliberately kept out of
that record, so the next run still sees it as work to do. An interruption
between the bulk response and the state write loses that round the same way.

A round that settles nothing while work is still deferred stops the sync with
`stalled` rather than spinning; earlier rounds are kept and the answer is to
run it again. A round that leaves nothing over ends the sync even if files in
it failed — those come back as per-file errors in the result, not as
`stalled`. The CLI prints a line per round; the app keeps its spinner turning.

Only one sync at a time may touch a data directory. The engine takes an
exclusive lock on `<base>/.sync.lock` before it reads or writes anything and
holds it to the end; anyone who finds it taken gives up with `busy` rather
than waiting. Two
runs would otherwise overwrite each other's `.sync-state.json`, and the keys
lost that way come back as conflicts on the next sync. The lock lives on the
open file descriptor, so a crash releases it — there is never a stale lock to
clear by hand. Two processes start syncs today — the app and the CLI's
`magical-merchant sync` — and they share that one lock. The app treats `busy`
as nothing worth showing and, with Auto sync on, tries again a few seconds
later; the CLI says the app is syncing right now and exits non-zero, because
a command that printed nothing and returned 0 would read as a sync that
happened.

The repair pass runs inside that lock. As soon as the lock is taken, and
before the first scan, the engine rewrites malformed notes, moves legacy
conflict copies out of `data/`, and relocates an ID that ended up in both
`notes/` and `codex/`; the last of those runs once more before a successful
sync returns, because a download is what lands the same ID in both. All three
are best-effort — a repair that could not be done is no reason to refuse to
sync. Neither entry point repairs on its own way in: that would write to a
tree the other process may be scanning, and a caller cannot hold the lock for
the engine because the lock lives on the file descriptor the engine itself
opens. The app still repairs once per process before its first note list,
which is about what the list shows rather than about syncing.

Turning on **Auto sync** (the status dot's details, or `autoSync` in the nix-darwin
module) runs a sync a few seconds after any successful write, so a note taken
on the phone reaches the Mac without asking for a sync. Leaving the
app (the page hidden, the window blurred, the page unloading) is the end of
the keystrokes: the screens first write what they still hold, the body save
waiting on its one-second debounce, and then a round starts at once if a
save landed since the last round began. A leave with nothing unsent does
nothing, which is what makes every window switch on desktop free. A sync
asked for while a round is running is not dropped: one more round runs when
the current one ends.

Before the save reaches disk the keystrokes already sit in `localStorage`
(`note-draft:<filename>`, with the revision they were typed over), because on
Android the process can be gone before the debounce or the IPC completes.
The next open of the note writes them if the disk is still what they were
typed over, and sets them aside as the restore point, with a toast, if it
moved on. The half-typed Scrawl capture is kept the same way
(`scrawl-draft`) and comes back into the bar; it is never sent on its own.

Turning on **Sync when the app opens** (the status dot's details, or `syncOnStart`) runs one
when the app starts and again when it comes back to the foreground, so the
other device's writes are there before you start typing. Coming back counts
at most once a minute: desktop reports every change of window focus. The
minute is waived when something is still unsent, since the leave sync can be
cut short by the OS and the return is its second chance.

A save stays unsent until a round that started after it succeeds. When a
round fails, the save is tried again on the next leave or return, with Auto
sync on and whether or not **Sync when the app opens** is, but not within a
minute of the failure: a server that is down would otherwise be asked at every
window switch. The network coming back is the exception, and tries it at once.
The mark is kept in `localStorage` (`sync-unsent`), so a save made out of reach
goes out at the next launch even if Android ended the app in between.

A round that finds nothing to transfer sends no bulk: it records what the
server said and returns, one Worker call and one R2 read instead of two
calls, two reads and a write. Most returns to the app are such rounds.

### What this costs on the free tiers

Cloudflare's free tiers, as of October 2026: R2 allows 1 million Class A
operations (writes, lists) and 10 million Class B operations (reads) a
month, and Workers Free allows 100,000 requests a day. One sync with one
upload is 2 Worker calls, 2 reads and 2 writes; one with nothing to do is 1
call and 1 read. Two devices that each sync a hundred times a day use about
1 % of the Class A allowance and under 1 % of the daily Worker requests.
What the design guards against is not the quota but a loop: a sync must
never trigger a write that triggers a sync, and a conflict must not bounce
between devices.

The login does not run out on a device that syncs. The session JWT carries
`iat` and `exp`, and once half of that lifetime is behind it, the next sync
(app or CLI) first trades it for a fresh one at `POST /auth/renew` and stores
that; a server that cannot be reached leaves the token in hand, since it
still works, and the next sync asks again. Every renewal carries `auth_time`
forward, the moment of the one Google sign-in it descends from, and the
Worker refuses to renew past `JWT_MAX_SESSION_SECONDS` from it, so a stolen
token cannot be kept alive forever. Only a device that was away for the whole
lifetime signs out. Coming back to the app looks at the login before anything
else; a device that is set up and finds itself signed out turns the status dot
red and says so once in a toast, and the dot's details carry "Sign in", leading
to the sync page of Settings. A device that was never set up keeps its quiet "local only"
face: it did not ask for sync.

The session JWT lives in the macOS Keychain on desktop. Android has no
Keychain equivalent that `keyring` supports — it silently falls back to an
in-memory store, which loses the token immediately — so on Android the token
is written to the app-private data directory (mode `600`) instead. Only the
app can put a token there: the OAuth round trip needs a browser, so
`magical-merchant sync` reads the entry the app wrote and, when it has
expired, stops before the first request and asks you to log in from the app's
Settings.

On a conflict the local copy wins the key, and the overwritten remote copy is
kept both in R2 under `….sync-conflict-<timestamp>.md` and on disk under
`conflicts/<key without its extension>/<timestamp>.md`. That directory sits
outside `data/`, so a copy neither syncs back nor appears in the notes list.
The timestamp is only precise to the second, so two copies of the same key can
ask for the same name — the repair pass runs twice per sync, and a download
between the two passes is enough. The second copy is filed as
`<timestamp>-2.md`; a copy is never overwritten, because a copy that can be
replaced is no better than not keeping one.

## Deployment

### 1. Deploy the Worker

```sh
cd worker
pnpm install
wrangler login
pnpm run deploy:worker
```

> [!NOTE]
> The script is not called `deploy` because `pnpm deploy` resolves to pnpm's
> own workspace command and never runs the script.

### 2. Custom domain (optional)

If you want to use a custom domain instead of the default `*.workers.dev`
URL:

1. Go to **Cloudflare Dashboard** → **Workers & Pages** → **magical-merchant-sync**
2. **Settings** → **Domains & Routes** → **Add** → **Custom Domain**

### 3. Google OAuth setup

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create or select a project
3. **Google Auth Platform** → **Overview** → Create branding (External, testing mode)
4. **Clients** → **Create OAuth client ID**
   - Application type: **Web application**
   - Authorized redirect URIs: `https://<your-worker-url>/auth/callback`
5. Copy the Client ID and Client Secret

### 4. Set secrets

```sh
cd worker

# Google OAuth credentials
wrangler secret put GOOGLE_CLIENT_ID
wrangler secret put GOOGLE_CLIENT_SECRET

# Random signing key for JWTs (generate with: openssl rand -base64 32)
wrangler secret put JWT_SECRET

# Your own Google `sub` — see "One bucket holds one person" below
wrangler secret put ALLOWED_SUBS
```

### 5. Configuration

| Variable                  | Location           | Description                                                           | Default                                         |
| ------------------------- | ------------------ | --------------------------------------------------------------------- | ----------------------------------------------- |
| `GOOGLE_CLIENT_ID`        | Secret             | Google OAuth Client ID                                                | —                                               |
| `GOOGLE_CLIENT_SECRET`    | Secret             | Google OAuth Client Secret                                            | —                                               |
| `JWT_SECRET`              | Secret             | HMAC-SHA256 signing key for JWTs                                      | —                                               |
| `JWT_EXPIRY_SECONDS`      | Secret or `[vars]` | Token lifetime in seconds; a device that syncs renews at half of it   | `259200` (3 days); `wrangler.toml` sets 30 days |
| `JWT_MAX_SESSION_SECONDS` | Secret or `[vars]` | How long renewals may stretch one Google sign-in; `0` lifts the bound | `15552000` (180 days)                           |
| `ALLOWED_SUBS`            | Secret or `[vars]` | Google `sub`s allowed to sync                                         | unset: everyone                                 |

> [!IMPORTANT]
> **One bucket holds one person.** Keys are stored as they arrive —
> `notes/<id>.md` — and the only thing kept per user is the sync state,
> `_sync-state/<sub>.json`. A second Google account signing in to the same
> Worker gets a state of its own but the same files, and the two states push
> the same keys back and forth forever. Keeping the OAuth consent screen in
> testing mode hides that door rather than closing it, so list your own `sub`
> in `ALLOWED_SUBS` (comma-separated): every other `sub` is then answered with
> `403`. Read it from the payload of the JWT the sign-in hands back, or from
> the Google Cloud Console user list.
>
> Put it in a secret (`wrangler secret put ALLOWED_SUBS`) rather than in
> `[vars]`. A `sub` is not a credential — holding it does not get anyone past
> Google — but `wrangler.toml` is committed, and this repository is public, so
> `[vars]` publishes the account ID for good. `[vars]` is the simpler place
> only in a fork nobody else can read. Either way the Worker reads the same
> `env.ALLOWED_SUBS`; `secret put` takes effect on its own, a `[vars]` edit
> needs a redeploy. Do not set both — one name cannot be a secret and a var.
>
> Leave the variable out entirely and anyone who passes the consent screen
> still gets in; set it to an empty value and nobody does — a misconfigured
> allowlist stops your own sync with `403` rather than reopening the bucket.

### 6. App configuration

1. Open the app → Settings
2. Enter the Workers URL (e.g., `https://magical-merchant-sync.example.workers.dev`)
3. Click **Login with Google**
4. After authentication, sync is available
