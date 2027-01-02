import type { NoteState } from "../lib/shell";

const nothing = (): void => {
  // Stands in for a press that is not under test
};

/** What Workspace hands the shell for an open note, for a test that opens none. */
export function noteState(overrides: Partial<NoteState> = {}): NoteState {
  return {
    kind: "note",
    writing: false,
    comparing: false,
    map: false,
    examples: false,
    canCommit: false,
    canRevert: false,
    commit: nothing,
    revert: nothing,
    write: nothing,
    done: nothing,
    toggleMap: nothing,
    saveMap: nothing,
    toggleExamples: nothing,
    toggleActions: nothing,
    toggleHistory: nothing,
    ...overrides,
  };
}
