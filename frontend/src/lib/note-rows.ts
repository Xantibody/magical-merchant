/**
 * What can be done with an open note, on the line under its title (`components/NoteActions.tsx`).
 * A row is there only while pressing it would do something, so nothing on the line has to say why
 * it cannot be pressed. What has a picture stands with the marks, and the rest are words: what
 * leaves the note alone, what makes another thing of it, then what changes it.
 */

import { t } from "./i18n";
import type { PickRow } from "./pick";
import type { NoteState } from "./shell";

export interface NoteRowDeps {
  note: NoteState;
  paper: () => void;
  promote: () => void;
  remove: () => void;
}

export function noteRows({ note, paper, promote, remove }: NoteRowDeps): PickRow[] {
  const codex = note.kind === "codex";
  const rows: (PickRow | false)[] = [
    { id: "map", label: t().notes.map, icon: "tree-structure", on: note.map, run: note.toggleMap },
    // The two that cannot be taken back in the same way are held, not confirmed (96): the
    // question and its answer are one press, and nothing opens over the note
    {
      id: "delete",
      label: t().common.delete,
      icon: "trash",
      tone: "danger",
      hold: t().palm.holdDelete,
      run: remove,
    },
    codex && { id: "history", label: t().codex.history, run: note.toggleHistory },
    note.examples !== undefined && {
      id: "examples",
      label: t().notes.examples,
      on: note.examples,
      run: note.toggleExamples,
    },
    note.map && { id: "save-map", label: t().notes.saveMap, run: note.saveMap },
    { id: "paper", label: t().palm.paper, run: paper },
    !codex && {
      id: "promote",
      label: t().codex.promote,
      hold: t().palm.holdPromote,
      run: promote,
    },
    note.canRevert && { id: "revert", label: t().notes.revert, run: note.revert },
    note.canCommit && {
      id: "commit",
      label: t().codex.commit,
      aside: note.commitDelta,
      run: note.commit,
    },
  ];
  return rows.filter((row) => row !== false);
}
