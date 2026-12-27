import type { NoteState } from "../lib/shell";

const nothing = (): void => {
  // Stands in for a press that is not under test
};

/** What Workspace hands the shell for an open note, for a test that opens none. */
export function noteState(overrides: Partial<NoteState> = {}): NoteState {
  return {
    title: "",
    kind: "note",
    writing: false,
    map: false,
    examples: false,
    canCommit: false,
    canRevert: false,
    commit: nothing,
    revert: nothing,
    openSettings: nothing,
    openHistory: nothing,
    write: nothing,
    done: nothing,
    toggleMap: nothing,
    togglePanel: nothing,
    toggleHistory: nothing,
    ...overrides,
  };
}
