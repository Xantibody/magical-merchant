import { describe, it, expect } from "vitest";
import { pageRows } from "./key-rows";
import type { PageRowDeps } from "./key-rows";
import { noteState } from "../test/note-state";
import { shortcutLabel } from "./shortcuts";

const nothing = (): void => {
  // Stands in for a press that is not under test
};

/** The one row that has nothing to do with the page: its key has no other place to be read. */
const SYNC = `今すぐ同期 ${shortcutLabel("syncNow")}`;

/** Each row as "label key", the way it reads. */
function page(note: Parameters<typeof noteState>[0], list: PageRowDeps["list"] = null): string[] {
  return pageRows({ note: noteState(note), list, syncNow: nothing })
    .map((row) => `${row.label} ${row.aside}`)
    .filter((row) => row !== SYNC);
}

describe("pageRows", () => {
  it("says the key of the sync alone with no note open and no list to call", () => {
    const rows = pageRows({ note: null, list: null, syncNow: nothing });

    expect(rows.map((row) => `${row.label} ${row.aside}`)).toStrictEqual([SYNC]);
  });

  it("lists what can be done to the note being read, then to the list", () => {
    expect(page({}, nothing)).toStrictEqual([
      "書く E",
      `マップ ${shortcutLabel("noteMap")}`,
      `この Note のこと ${shortcutLabel("noteActions")}`,
      `一覧をしまう・出す ${shortcutLabel("list")}`,
    ]);
  });

  // The panel does not open over writing, and there is one way out of it
  it("offers the way out while writing, and no panel", () => {
    expect(page({ writing: true })).toStrictEqual([
      "完了 Esc",
      `マップ ${shortcutLabel("noteMap")}`,
    ]);
  });

  it("adds a Codex's history to what it can be asked", () => {
    expect(page({ kind: "codex" })).toStrictEqual([
      "書く E",
      `マップ ${shortcutLabel("noteMap")}`,
      `この Codex のこと ${shortcutLabel("noteActions")}`,
      `履歴 ${shortcutLabel("noteHistory")}`,
    ]);
  });

  // Comparing, the page is a version's: it is read, not written
  it("offers no writing while a version is compared", () => {
    expect(page({ kind: "codex", comparing: "版 1 と比較中" })).not.toContain("書く E");
  });

  // A row that would do nothing is one more to read past
  it("offers the commit and the way back only when they would do something", () => {
    expect(page({ kind: "codex", canCommit: true, canRevert: true }).slice(-2)).toStrictEqual([
      `版を刻む ${shortcutLabel("codexCommit")}`,
      `編集前に戻す ${shortcutLabel("noteRevert")}`,
    ]);
  });
});
