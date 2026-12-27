/**
 * What the open page can be asked, each with the key that does it: the rows that come up while ⌘
 * is held (`lib/hints.ts`), over the places. A key is learned where the thing it does is named,
 * and nothing of it stays on the page.
 */

import { t } from "./i18n";
import type { PickRow } from "./pick";
import type { NoteState } from "./shell";
import { shortcutLabel } from "./shortcuts";

export interface PageRowDeps {
  /** The open note, or null while there is none. */
  note: NoteState | null;
  /** The list beside the page, or null where none stands. */
  list: { tucked: boolean; toggle: () => void } | null;
}

function noteRows(note: NoteState): (PickRow | false)[] {
  const codex = note.kind === "codex";
  return [
    note.writing && { id: "done", label: t().viewer.done, aside: "Esc", run: note.done },
    // Comparing, the page is a version's: it is read, not written
    !note.writing &&
      note.comparing === undefined && {
        id: "write",
        label: t().viewer.write,
        aside: "E",
        run: note.write,
      },
    { id: "map", label: t().notes.map, aside: shortcutLabel("noteMap"), run: note.toggleMap },
    // The panel does not open over writing
    !note.writing && {
      id: "about",
      label: codex ? t().codex.about : t().notes.about,
      aside: shortcutLabel("noteActions"),
      run: note.togglePanel,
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

export function pageRows({ note, list }: PageRowDeps): PickRow[] {
  const rows: (PickRow | false)[] = [
    ...(note ? noteRows(note) : []),
    list !== null && {
      id: "list",
      label: list.tucked ? t().palm.listOut : t().palm.listTuck,
      aside: shortcutLabel("sidebar"),
      run: list.toggle,
    },
  ];
  return rows.filter((row) => row !== false);
}
