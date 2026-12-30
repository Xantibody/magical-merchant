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
    codex && {
      id: "history",
      label: t().codex.history,
      does: "keeps",
      run: note.toggleHistory,
    },
    backlinks !== undefined && {
      id: "backlinks",
      label: t().viewer.pointedFrom,
      does: "keeps",
      run: backlinks,
    },
    { id: "map", label: t().notes.map, on: note.map, does: "keeps", run: note.toggleMap },
    note.examples !== undefined && {
      id: "examples",
      label: t().notes.examples,
      on: note.examples,
      does: "keeps",
      run: note.toggleExamples,
    },
    { id: "paper", label: t().palm.paper, does: "keeps", run: paper },
    // The two that cannot be taken back in the same way are held, not confirmed (96): the
    // question and its answer are one press, and nothing opens over the note
    !codex && {
      id: "promote",
      label: t().codex.promote,
      does: "turns",
      hold: t().palm.holdPromote,
      run: promote,
    },
    note.canRevert && {
      id: "revert",
      label: t().notes.revert,
      does: "changes",
      run: note.revert,
    },
    note.canCommit && {
      id: "commit",
      label: t().codex.commit,
      aside: note.commitDelta,
      does: "changes",
      run: note.commit,
    },
    {
      id: "write",
      label: t().viewer.write,
      icon: "pencil-simple",
      does: "changes",
      run: note.write,
    },
    {
      id: "delete",
      label: t().common.delete,
      icon: "trash",
      does: "changes",
      tone: "danger",
      hold: t().palm.holdDelete,
      run: remove,
    },
  ];
  return rows.filter((row) => row !== false);
}
