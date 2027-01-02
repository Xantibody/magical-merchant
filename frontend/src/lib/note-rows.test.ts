import { describe, it, expect, vi } from "vitest";
import { noteRows } from "./note-rows";
import { noteState } from "../test/note-state";
import type { NoteState } from "./shell";

const nothing = (): void => {
  // Stands in for a press that is not under test
};

function rowsOf(note: Partial<NoteState>) {
  return noteRows({
    note: noteState(note),
    paper: nothing,
    promote: nothing,
    remove: nothing,
  });
}

/** As the line draws them: the pictures, then the words. */
const line = (note: Partial<NoteState>): string[][] => [
  rowsOf(note).flatMap((row) => (row.icon ? [row.label] : [])),
  rowsOf(note).flatMap((row) => (row.icon ? [] : [row.label])),
];

describe("noteRows", () => {
  it("asks a plain Note only what it can answer now", () => {
    expect(line({ examples: undefined })).toStrictEqual([
      ["マップ", "削除"],
      ["紙だけ", "Codex にする"],
    ]);
  });

  // A word that could do nothing would have to say why, so it is not there until it can
  it("adds each of the rest once pressing it would do something", () => {
    expect(line({ examples: true, canRevert: true })).toStrictEqual([
      ["マップ", "削除"],
      ["記入例", "紙だけ", "Codex にする", "編集前に戻す"],
    ]);
  });

  // The diagram alone stays where it is, and only what is up can be saved as it was arranged
  it("saves the map as a picture while it is up", () => {
    expect(line({ examples: undefined, map: true })).toStrictEqual([
      ["マップ", "削除"],
      ["マップを画像で保存", "紙だけ", "Codex にする"],
    ]);
  });

  it("gives a Codex its versions, and no way to become one", () => {
    expect(line({ kind: "codex", examples: undefined, canCommit: true })).toStrictEqual([
      ["マップ", "削除"],
      ["履歴", "紙だけ", "版を刻む"],
    ]);
  });

  it("carries how far the draft has moved on the commit itself", () => {
    const rows = rowsOf({ kind: "codex", canCommit: true, commitDelta: "+312 B" });

    expect(rows.find((row) => row.id === "commit")?.aside).toBe("+312 B");
  });

  // 96: neither can be taken back in the same way it was done
  it("asks for a held press only where the press cannot be taken back", () => {
    const held = rowsOf({ canRevert: true }).filter((row) => row.hold !== undefined);

    expect(held.map((row) => row.id)).toStrictEqual(["delete", "promote"]);
  });

  it("hands each row to what it does", () => {
    const toggleMap = vi.fn<() => void>();

    rowsOf({ toggleMap })
      .find((row) => row.id === "map")
      ?.run();

    expect(toggleMap).toHaveBeenCalledTimes(1);
  });
});
