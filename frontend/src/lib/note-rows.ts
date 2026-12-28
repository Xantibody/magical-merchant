/**
 * What an open note can be asked, on the sheet its … calls up (`components/NoteSheet.tsx`). A row
 * is there only while pressing it would do something, so nothing on the sheet has to say why it
 * cannot be pressed.
 */

import { t } from "./i18n";
import type { PickRow } from "./pick";
import type { NoteState } from "./shell";

export interface NoteRowDeps {
  note: NoteState;
  /** Calls up the records that point here. Absent while there is none. */
  backlinks?: () => void;
  paper: () => void;
  promote: () => void;
  remove: () => void;
}

export function noteRows({ note, backlinks, paper, promote, remove }: NoteRowDeps): PickRow[] {
  const codex = note.kind === "codex";
  const rows: (PickRow | false)[] = [
    backlinks !== undefined && {
      id: "backlinks",
      label: t().viewer.pointedFrom,
      run: backlinks,
    },
    { id: "map", label: t().notes.map, on: note.map, run: note.toggleMap },
    note.examples !== undefined && {
      id: "examples",
      label: t().notes.examples,
      on: note.examples,
      run: note.toggleExamples,
    },
    { id: "paper", label: t().palm.paper, run: paper },
    note.canRevert && { id: "revert", label: t().notes.revert, run: note.revert },
    note.canCommit && {
      id: "commit",
      label: t().codex.commit,
      aside: note.commitDelta,
      run: note.commit,
    },
    codex && { id: "history", label: t().codex.history, run: note.toggleHistory },
    // The two that cannot be taken back in the same way are held, not confirmed (96): the
    // question and its answer are one press, and nothing opens over the note
    !codex && {
      id: "promote",
      label: t().codex.promote,
      hold: t().palm.holdPromote,
      run: promote,
    },
    {
      id: "delete",
      label: t().common.delete,
      tone: "danger",
      hold: t().palm.holdDelete,
      run: remove,
    },
  ];
  return rows.filter((row) => row !== false);
}
