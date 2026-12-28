/**
 * A Codex's history: the open note's versions, the one the draft is compared with, and
 * committing the next one. A version chosen is what comparing is, so there is no state in which
 * one is on without the other.
 *
 * Kept apart from the view because all of it hangs off one question, "which version is the draft
 * held against", and none of it decides how the body is drawn. The view keeps restoring, which
 * replaces the body on screen and so belongs with the other paths that do. It also keeps the edit
 * session: a version is cut from the body on disk, and only the view knows when that has caught up
 * with the screen, so `compare` and `commit` are called once the in-flight save has landed.
 */

import { createMemo, createSignal, refresh as reread } from "solid-js";
import type { Accessor } from "solid-js";
import { createAside } from "./aside";
import { typedInvoke } from "./commands";
import type { NoteKind, VersionStatus } from "./commands";
import { markedBody } from "./diff-marks";
import type { MarkedBody } from "./diff-marks";
import { t } from "./i18n";
import { daysSince, numberVersions } from "./versions";
import type { VersionRow } from "./versions";

/** What the history reads of a note. Versions are filed under its filename. */
interface HistoryTarget {
  filename: string;
}

export interface CodexHistoryDeps {
  kind: () => NoteKind;
  selected: () => HistoryTarget | undefined;
  /** Whether the body on screen is the selected note's. A commit is not offered before it is. */
  loaded: () => boolean;
  /** The body on screen, title joined in. The gutter marks are laid over it. */
  body: () => string;
  /** Rereads the list: core counts a Codex's versions with it. */
  refreshList: () => unknown;
  showToast: (text: string, undo?: () => void, detail?: string) => void;
}

export interface CodexHistory {
  /** The versions, newest first, numbered. */
  rows: Accessor<VersionRow[]>;
  /**
   * The version the draft is held against, or undefined while nothing is compared. The body turns
   * read-only and what differs from it becomes gutter marks; the body never disappears. A version
   * that is gone (its commit was undone, another device deleted it) ends the comparing.
   */
  compared: Accessor<VersionRow | undefined>;
  /** The version count and how far the draft has moved from the newest version. */
  status: Accessor<VersionStatus | undefined>;
  /** The body with the gutter marks applied. Only while something differs from what is compared. */
  marked: Accessor<MarkedBody | undefined>;
  /** Whether the version compared and the draft hold the same words: no mark will say so. */
  same: () => boolean;
  /** Whether "commit a version" is worth offering: the draft has moved on. */
  canCommit: () => boolean;
  /** Rereads the count alone. Every write moves how far the draft is from its version. */
  refetchStatus: () => unknown;
  /** When versions are added or removed, reread the count and the versions together. */
  refresh: () => void;
  compare: (id: string) => void;
  /** Ends the comparing. */
  leave: () => void;
  /** Commits the body on disk as a version. */
  commit: (item: HistoryTarget) => Promise<void>;
}

export function createCodexHistory(deps: CodexHistoryDeps): CodexHistory {
  const [chosenId, setChosenId] = createSignal<string | null>(null);

  // The version count and "how far it has moved from the newest version". It compares the body
  // against a version, so it reads only the one note that is open
  const codexFile = createMemo(() =>
    deps.kind() === "codex" ? deps.selected()?.filename : undefined,
  );
  const status = createAside(() => {
    const filename = codexFile();
    return filename ? typedInvoke("note_version_status", { filename }) : undefined;
  });
  const refetchStatus = (): unknown => reread(status);
  const versions = createAside(() => {
    const filename = codexFile();
    return filename ? typedInvoke("list_note_versions", { filename }) : undefined;
  });
  const rows = createMemo<VersionRow[]>(() => numberVersions(versions() ?? []));

  const refresh = (): void => {
    void refetchStatus();
    void reread(versions);
  };

  const compared = createMemo<VersionRow | undefined>(() => {
    const id = chosenId();
    return id === null ? undefined : rows().find((row) => row.version.id === id);
  });

  // The diff from the chosen version to the draft. It follows the row itself, not only its id: a
  // reread list may bring a draft that has moved, and the marks have to move with it
  const diff = createAside(() => {
    const from = compared()?.version.id;
    const filename = deps.selected()?.filename;
    return from !== undefined && filename
      ? typedInvoke("diff_note_versions", { filename, from })
      : undefined;
  });

  /**
   * An empty diff (same content) means no marks and the body as it is. Saves are flushed before
   * comparing, so the body on screen equals disk.
   */
  const marked = createMemo(() => {
    const text = diff();
    return text ? markedBody(deps.body(), text) : undefined;
  });

  const canCommit = (): boolean => {
    const current = status();
    return (
      deps.kind() === "codex" &&
      deps.loaded() &&
      current !== undefined &&
      (current.dirty || current.count === 0)
    );
  };

  /**
   * This is the only entry, and nothing commits automatically. It hangs on neither save, leave
   * nor promotion: a version is the mark a person puts at "this far".
   *
   * It commits the moment it is pressed. No message is asked for: "version N, date" is enough for
   * a version's name, and asking makes committing itself feel like a chore. Instead a toast says
   * the summary, and during the grace period it can be undone (which only deletes the version's
   * file).
   */
  const commit = async (item: HistoryTarget): Promise<void> => {
    const before = versions() ?? [];
    let version;
    try {
      version = await typedInvoke("commit_note_version", {
        filename: item.filename,
        message: null,
      });
    } catch {
      deps.showToast(t().codex.commitFailed);
      return;
    }
    // Committing the same body in the same second makes core return the previous version as it is.
    // What did not grow cannot be undone: deleting it would delete a version that already existed
    const existed = before.some((v) => v.id === version.id);
    const [latest] = before;
    const count = existed ? before.length : before.length + 1;
    const summary = [
      latest
        ? t().codex.deltaFromLatest(before.length, version.bytes - latest.bytes)
        : t().codex.sizeOf(version.bytes),
      latest && daysSince(latest.time, new Date()) > 0
        ? t().codex.sinceDays(daysSince(latest.time, new Date()))
        : undefined,
    ]
      .filter(Boolean)
      .join(" · ");
    refresh();
    void deps.refreshList();
    const undo = existed
      ? undefined
      : (): void => {
          void (async () => {
            try {
              await typedInvoke("delete_note_version", {
                filename: item.filename,
                id: version.id,
              });
            } catch {
              return;
            }
            refresh();
            void deps.refreshList();
          })();
        };
    deps.showToast(t().codex.committed(count), undo, summary);
  };

  return {
    rows,
    compared,
    status,
    marked,
    same: () => compared() !== undefined && diff() === "",
    canCommit,
    refetchStatus,
    refresh,
    compare: setChosenId,
    leave: () => {
      setChosenId(null);
    },
    commit,
  };
}
