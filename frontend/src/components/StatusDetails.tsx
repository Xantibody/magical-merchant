import { createMemo, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import PickRows from "./PickRows";
import { t } from "../lib/i18n";
import { runAs } from "../lib/pick";
import type { PickRow } from "../lib/pick";
import { useShell } from "../lib/shell";
import type { NoteState } from "../lib/shell";
import { saveLine } from "../lib/state-words";

/**
 * What the open note has on, and the two things to do about its versions while they would do
 * something. A state leads to its switch in the panel. The writing screen keeps the panel shut,
 * so this is the only home the version and the commit have there (ADR 0012).
 */
function noteRows(note: NoteState): PickRow[] {
  const rows: (PickRow | false)[] = [
    note.comparing !== undefined && {
      id: "comparing",
      label: note.comparing,
      run: note.openHistory,
    },
    note.map && { id: "map", label: t().notes.map, on: true, run: note.openSettings },
    note.examples && {
      id: "examples",
      label: t().notes.examples,
      on: true,
      run: note.openSettings,
    },
    note.canCommit && { id: "commit", label: t().codex.commit, run: note.commit },
    note.canRevert && { id: "revert", label: t().notes.revert, run: note.revert },
  ];
  return rows.filter((row) => row !== false);
}

/** What is kept and what is on, above the sync's own details. */
export default function StatusDetails(props: { onClose: () => void }): JSX.Element {
  const shell = useShell();
  const save = (): string => saveLine(shell.saveState().status, shell.saveState().at);
  const rows = createMemo(() => {
    const note = shell.noteState();
    return (note ? noteRows(note) : []).map((row) =>
      runAs(row, () => {
        props.onClose();
        row.run();
      }),
    );
  });

  return (
    <>
      <Show when={save()}>
        {(line) => (
          <p
            class="sheet-line"
            data-tone={shell.saveState().status === "failed" ? "danger" : undefined}
          >
            {line()}
          </p>
        )}
      </Show>
      <Show when={shell.noteState()?.version}>
        {(version) => <p class="sheet-line">{version()}</p>}
      </Show>
      <PickRows rows={rows()} />
    </>
  );
}
