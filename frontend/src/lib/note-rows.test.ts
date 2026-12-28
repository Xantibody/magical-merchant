import { describe, it, expect, vi } from "vitest";
import { noteRows } from "./note-rows";
import { noteState } from "../test/note-state";
import type { NoteState } from "./shell";

const nothing = (): void => {
  // Stands in for a press that is not under test
};

function rowsOf(note: Partial<NoteState>, backlinks?: () => void) {
  return noteRows({
    note: noteState(note),
    backlinks,
    paper: nothing,
    promote: nothing,
    remove: nothing,
  });
}

const labels = (note: Partial<NoteState>, backlinks?: () => void): string[] =>
  rowsOf(note, backlinks).map((row) => row.label);

describe("noteRows", () => {
  it("asks a plain Note only what it can answer now", () => {
    expect(labels({ examples: undefined })).toStrictEqual([
      "マップ",
      "紙だけ",
      "Codex にする",
      "削除",
    ]);
  });

  // A row that could do nothing would have to say why, so it is not there until it can
  it("adds each of the rest once pressing it would do something", () => {
    expect(labels({ examples: true, canRevert: true }, nothing)).toStrictEqual([
      "ここを指す記録",
      "マップ",
      "記入例",
      "紙だけ",
      "編集前に戻す",
      "Codex にする",
      "削除",
    ]);
  });

  it("gives a Codex its versions, and no way to become one", () => {
    expect(labels({ kind: "codex", examples: undefined, canCommit: true })).toStrictEqual([
      "マップ",
      "紙だけ",
      "版を刻む",
      "履歴",
      "削除",
    ]);
  });

  it("carries how far the draft has moved on the commit itself", () => {
    const rows = rowsOf({ kind: "codex", canCommit: true, commitDelta: "+312 B" });

    expect(rows.find((row) => row.id === "commit")?.aside).toBe("+312 B");
  });

  // 96: neither can be taken back in the same way it was done
  it("asks for a held press only where the press cannot be taken back", () => {
    const held = rowsOf({ canRevert: true }).filter((row) => row.hold !== undefined);

    expect(held.map((row) => row.id)).toStrictEqual(["promote", "delete"]);
  });

  it("hands each row to what it does", () => {
    const toggleMap = vi.fn<() => void>();

    rowsOf({ toggleMap })
      .find((row) => row.id === "map")
      ?.run();

    expect(toggleMap).toHaveBeenCalledTimes(1);
  });
});
