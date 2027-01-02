/**
 * What the open page can be asked, each with the key that does it: the rows over the places on the
 * sheet that ? raises. A key is learned where the thing it does is named, and nothing of it stays
 * on the page.
 *
 * AIDEV-NOTE: the same sheet came up by itself while ⌘ was held, and was dropped: ⌘ rests under a
 * thumb on its way to a shortcut, and the sheet lay over what the shortcut was for.
 */

import { t } from "./i18n";
import type { PickRow } from "./pick";
import type { NoteState } from "./shell";
import { shortcutLabel } from "./shortcuts";

export interface PageRowDeps {
  /** The open note, or null while there is none. */
  note: NoteState | null;
  /** Calls the column at the left. */
  list: () => void;
  syncNow: () => void;
}

function noteRows(note: NoteState): (PickRow | false)[] {
  const codex = note.kind === "codex";
  return [
    note.writing && { id: "done", label: t().viewer.done, aside: "Esc", run: note.done },
    // Comparing, the page is a version's: it is read, not written
    !note.writing &&
      !note.comparing && { id: "write", label: t().viewer.write, aside: "E", run: note.write },
    { id: "map", label: t().notes.map, aside: shortcutLabel("noteMap"), run: note.toggleMap },
    // Nothing comes out over writing
    !note.writing && {
      id: "about",
      label: codex ? t().codex.about : t().notes.about,
      aside: shortcutLabel("noteActions"),
      run: note.toggleActions,
    },
    codex && {
      id: "history",
      label: t().codex.history,
      aside: shortcutLabel("noteHistory"),
      run: note.toggleHistory,
    },
    note.canCommit && {
      id: "commit",
      label: t().codex.commit,
      aside: shortcutLabel("codexCommit"),
      run: note.commit,
    },
    note.canRevert && {
      id: "revert",
      label: t().notes.revert,
      aside: shortcutLabel("noteRevert"),
      run: note.revert,
    },
  ];
}

export function pageRows({ note, list, syncNow }: PageRowDeps): PickRow[] {
  const rows: (PickRow | false)[] = [
    ...(note ? noteRows(note) : []),
    { id: "list", label: t().library.list, aside: shortcutLabel("list"), run: list },
    { id: "sync", label: t().sync.now, aside: shortcutLabel("syncNow"), run: syncNow },
  ];
  return rows.filter((row) => row !== false);
}
