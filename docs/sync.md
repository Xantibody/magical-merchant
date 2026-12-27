# Sync

[Architecture](introduction.md) · [Install](install.md) · [Code layout](architecture.md)

Sync is optional. It keeps the files under `data/` the same on all your
devices through a storage bucket of your own, and nothing runs between the
devices and the bucket: each device reads and writes it directly and works
out by itself what to do. Any storage that speaks the S3 API and honours
`If-None-Match: *` on a write will do. The steps below are for
[Cloudflare R2](https://developers.cloudflare.com/r2/), whose free tier is far
more than notes need.

- [Setting up](#setting-up)
- [Moving from the Workers server](#moving-from-the-workers-server)
- [How it works](#how-it-works)
- [When a sync runs](#when-a-sync-runs)
- [When it does not work](#when-it-does-not-work)
- [What it costs](#what-it-costs)

## Setting up

### 1. Make a bucket

In the Cloudflare dashboard, open R2 and create a bucket. Give it to this app
alone, and leave it private. Its **Settings** show the **S3 API** URL, which
ends with the bucket's name:

```
https://<account id>.r2.cloudflarestorage.com/<bucket>
```

### 2. Lock what is written there (recommended)

In the same **Settings**, under **Bucket lock rules**, add two rules that keep
objects indefinitely, one for the prefix `log/` and one for `snapshot/`. The
app never overwrites or deletes anything there, so it does not notice them. A
lost device, or a mistake made with its key, then cannot destroy the history
the other devices sync from.

### 3. Make a key for each device

Back on the R2 overview, choose **Manage** beside **API Tokens** and create a
token with the permission **Object Read & Write**, limited to this bucket.
Copy the **Access Key ID** and the **Secret Access Key**; the secret is shown
only once.

One key for all devices works too. With one each, a lost phone is shut out by
deleting its token, and the others go on as before.

### 4. Connect the first device

In the app, open Settings → Sync and fill in the bucket's URL, the region
(`auto` on R2), the access key ID and the secret. **Connect** first tries the
bucket and saves nothing until it has worked. The first sync starts at once and
sends every file the device has.

### 5. Connect the others

On a connected device, Settings → Sync makes a **connection code**: one line
with all four values. Paste it on the next device.

> [!WARNING]
> The code holds the key. Whoever has it can read and write the bucket, so send
> it only to yourself. To give a device a key of its own, type the four values
> in on it instead.

### 6. Choose when to sync

A connected device syncs when you ask it to. Two switches, **Sync automatically
on save** and **Sync when the app opens**, make it do so on its own; both are
off until you turn them on, on each device. They are in the details of the
sync: on a wide window, press the word at the foot and then the last row of the
board; on a phone, press **Open** beside **Auto-sync** on the sync page of
Settings.

### With Nix

The modules in [install.md](install.md) take the two switches, and the
connection in one of two ways:

- `connectionFile` names a file with a connection code in it. Keep the code in
  [sops-nix](https://github.com/Mic92/sops-nix) or agenix and give the path they
  decrypt it to. Nothing is entered in the app.
- `bucketUrl`, `region` and `accessKeyId` say where to sync, and the secret is
  entered once in the app. It has no option of its own, because everything a
  module is given ends up in the Nix store, where every user of the machine can
  read it.

For the code, connect one device by hand and make it there (step 5).

What a module decides, the app shows and does not let you press: the two
switches, and with `connectionFile` the connection as well.

The CLI has nothing to set up. `magical-merchant sync` reads the settings and
the secret the app saved, or the file.

## Moving from the Workers server

Earlier versions synced through a Cloudflare Worker with a Google login. This
version does not talk to it, and the two kinds of sync never see each other.

1. With the version you have, sync every device, and then every one a second
   time. The first round leaves the early ones without what the later ones sent.
   Do not write anything until step 4 is done.
2. Make a **new** bucket as above. Leave the old one as it is: its files are
   laid out differently, and it is your backup.
3. Update one device and connect it. The log is empty, so everything it has
   becomes the first entry.
4. Update and connect the others. A file that is the same on both sides is left
   alone. Where one differs there is no common version to compare with: a Scrawl
   day keeps the records of both sides, and any other file is treated as
   [a conflict](#when-two-devices-changed-the-same-file). After step 1 there
   should be none. A device that reports some was left behind: its older texts
   have replaced the newer ones, which are now in `conflicts/` on that device,
   and notes deleted elsewhere have come back.
5. After a few days without surprises, delete the Worker and the old bucket.
   What they left on a device is of no use without them and can go too: the
   login in the keyring (`com.magical-merchant.app`, account `auth-jwt`) and
   `.sync-state.json` in the app's data directory.

A device that synced on its own says each time it starts that sync is not set
up. Until it is connected, everything stays on the device.

## How it works

### What is in the bucket

```
log/0000000001        what one sync sent: files written, files deleted
log/0000000002
snapshot/0000000200   every file as it stood after entry 200
probe                 empty; written when a device connects
```

The log is numbered from 1 without gaps, and an entry is never changed or
removed. An entry is JSON:

```json
{
  "format": 1,
  "changes": [
    { "op": "put", "key": "notes/20261226_101500.md", "text": "…" },
    { "op": "put", "key": "glyphs/party.png", "base64": "…" },
    { "op": "delete", "key": "notes/20260101_000000.md" }
  ]
}
```

Everything under `data/` takes part: Scrawl days, notes, Codexes and their
versions, templates and glyph images. There is no list of allowed directories.

> [!IMPORTANT]
> A deleted note leaves every device, but its text stays in the log. That is
> what the log is for, and with the lock in place not even you can remove it by
> accident. To be rid of a text for good, disconnect all devices, connect them to
> a new bucket and delete the old one.

The files are not encrypted by the app. The storage provider could read them.

### What a device keeps

`.sync-base/`, beside `data/`, holds a copy of every file as the device and the
bucket last agreed on it, the number of the last entry it has taken in, and the
entry it is sending. A file that differs from its copy was changed here, so
neither a clock nor a modification time is ever consulted. A device that loses
the directory reads the log again and compares; nothing is deleted for want of
a copy.

### One sync

```mermaid
flowchart TD
    look["Compare data/ with .sync-base/"]
    write["Write the next number,<br/>only if it is free"]
    read["Read the entries that were missed<br/>and merge them into data/"]
    done(["Done"])

    look -- "something changed here" --> write
    look -- "nothing changed" --> read
    write -- "it was free" --> done
    write -- "taken: another device was first" --> read
    read -- "there were some" --> look
    read -- "there were none" --> done
```

Every write carries `If-None-Match: *`, so a number belongs to whichever device
writes it first. Getting the next number also proves that nothing newer was
there. That is why sending a note takes a single request, with no need to look
first.

- **An answer that never came.** The entry is kept in `.sync-base/` before it is
  sent. The next sync sends the same one under the same number; if the number is
  taken by exactly that entry, it had arrived.
- **A sync cut short.** The number moves on only after every file of the entries
  is in place. The next sync reads the same entries again, and applying them
  twice changes nothing.
- **An empty device.** If `data/` has no files left though three or more were
  agreed on, the sync stops with `unsafeDeletion` instead of deleting them
  everywhere.
- **One at a time.** A sync holds `.sync.lock` from start to end. The app and the
  CLI share it; the second one gives up with `busy`. The lock ends with the
  process that holds it, so there is never a stale one to remove.

Inside the lock, before anything is compared, the repair pass moves old conflict
copies out of `data/` and settles an ID that ended up in both `notes/` and
`codex/`. It moves files whole and rewrites none.

### A device that was away

On finding one entry it missed, a device asks the bucket how many there are.
Every 200 entries, whoever wrote the last one also leaves a snapshot. A device
more than 200 behind starts from the newest snapshot and reads only the entries
after it, eight at a time. A new device does the same.

If that takes longer than a second, a thin line at the top of the app counts
along ("Syncing 120 / 300"), and so do the status details. You can go on
writing meanwhile. The CLI prints the count to stderr once a second.

### When two devices changed the same file

The copy in `.sync-base/` is what both sides started from, so what each one did
to it can be told apart:

| Changed here | Changed there | Result                                                 |
| ------------ | ------------- | ------------------------------------------------------ |
| no           | yes           | Theirs                                                 |
| yes          | no            | Ours, and it is sent                                   |
| edited       | deleted       | The edit stays: a deletion can be made again           |
| yes          | yes           | Merged if the kind allows it, otherwise a **conflict** |

- **Scrawl days** merge record by record. Records written on either side stay,
  and one deleted on either side stays deleted.
- **Notes, Codex drafts and templates** merge line by line, and their
  frontmatter key by key. Where both sides changed the same key, the later
  `updated` wins, tags follow what either side added or removed, and `view`
  stays as it is here. The same line or any other key changed on both sides is a
  conflict.
- **Codex versions and glyphs** do not merge.

In a conflict, this device's version stays and is sent. The other one is kept
here as `conflicts/<path without extension>/<timestamp>.md`, outside `data/`, so
it neither syncs nor shows up in a list. The app has no screen for that
directory yet; open it in a file manager. The device that wrote the other
version receives ours and keeps no copy of its own.

Before a merge rewrites a note or a Codex, the text it had goes to `history/`.

A note promoted to a Codex on one device and edited on another arrives in both
directories. The Codex is kept, and the note moves to `conflicts/`.

### Where the secret is

The secret is in the macOS Keychain, or behind the Secret Service on Linux. On
Android it is in the app's private directory, in a file only the app can read.
Everything else is in `sync-config.json`:

```json
{
  "bucket_url": "https://<account id>.r2.cloudflarestorage.com/<bucket>",
  "region": "auto",
  "key_id": "<access key id>",
  "auto_sync": true,
  "sync_on_start": true
}
```

In place of the first three there can be a `connection_file`, the path of a file
with a connection code. The secret is then in that file and not in the keyring,
and the app never writes it.

Requests are signed on the device and the secret is never sent. **Disconnect**
forgets the bucket, the key and both switches. The records stay, on the device
and in the bucket.

## When a sync runs

**Sync automatically on save** starts one a few seconds after a save. Leaving
the app (the page hidden, the window blurred, the page unloading) does not wait
for that: the screens write what they still hold, and a sync starts at once if a
save has not been sent. Leaving with nothing unsent does nothing. A sync asked
for while one is running is not dropped; one more runs after it.

**Sync when the app opens** starts one when the app starts and when it comes
back to the foreground, at most once a minute, since a desktop reports every
change of window focus. The minute is waived while something is unsent.

A save counts as unsent until a sync that started after it has succeeded. After
a failure it is tried again on the next leave or return, but not within a minute;
when the network comes back, at once. The mark is kept in `localStorage`
(`sync-unsent`), so a save made out of reach goes out at the next launch even if
Android ended the app in between.

Keystrokes that are not saved yet are in `localStorage` as well
(`note-draft:<filename>` with the revision they were typed over, and
`scrawl-draft`). When the note is next opened they are written if the file is
still what they were typed over. If it has moved on, they are offered as the
restore point.

## When it does not work

While the bucket cannot be reached nothing is marked: what you wrote is on the
device and goes out later. When something needs you, the word at the foot gets
a red mark, and the list it opens says in words what it is. In the code these
are the kinds of a `SyncError`:

| Kind                    | What it means                                                                                                              |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `notConfigured`         | No bucket is connected                                                                                                     |
| `notAuthenticated`      | The bucket refused the key, or this device has no secret for it. Check the ID, the secret and the token's permission       |
| `noBucket`              | There is no bucket with that name                                                                                          |
| `badBucketUrl`          | The URL is not `https://…/<bucket>`                                                                                        |
| `clockSkew`             | The device's clock is off. Requests are signed with the time, and the storage refuses old ones                             |
| `conditionIgnored`      | The storage ignores `If-None-Match`, so two devices could overwrite each other. It cannot be used                          |
| `tooOld`                | A newer version of the app wrote to the bucket. Update this one; nothing was changed                                       |
| `settingsFixed`         | `sync-config.json` is read-only, as Nix leaves it. Change it where it is written; the secret alone can be added in the app |
| `connectionFileUnread`  | The file that `connectionFile` names is not there, or holds no whole connection code                                       |
| `connectionFileChanged` | That file gives another connection than the one the settings page shows. Open the page again                               |
| `unsafeDeletion`        | All files are gone from this device. To get them back, delete `.sync-base/` and sync again                                 |
| `stalled`               | Other devices kept writing at the same moment. Sync again                                                                  |
| `network`               | The bucket could not be reached. It is tried again by itself if sync is automatic                                          |

The CLI prints the reason and exits non-zero. It does so for `busy` too, because
a command that printed nothing and returned 0 would read as a sync that happened.

## What it costs

R2's free tier, as of December 2026, is 10 GB, 1 million Class A operations
(writes, lists) and 10 million Class B operations (reads) a month. Sending a
change takes one write. Finding nothing new takes one read. Two devices that
each sync a hundred times a day stay under 1 % of either allowance.

The log only grows. At twenty syncs of 2 KB a day, that is about 15 MB a year,
and one more copy of all your files for every 200 entries.
