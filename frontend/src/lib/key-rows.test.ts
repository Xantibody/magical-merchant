import { describe, it, expect } from "vitest";
import { pageRows } from "./key-rows";
import type { PageRowDeps } from "./key-rows";
import { noteState } from "../test/note-state";
import { shortcutLabel } from "./shortcuts";

const nothing = (): void => {
  // Stands in for a press that is not under test
};

/** Each row as "label key", the way it reads. */
function page(note: Parameters<typeof noteState>[0], list: PageRowDeps["list"] = null): string[] {
  return pageRows({ note: noteState(note), list }).map((row) => `${row.label} ${row.aside}`);
}

describe("pageRows", () => {
  it("has nothing to say with no note open and no list beside it", () => {
    expect(pageRows({ note: null, list: null })).toStrictEqual([]);
  });

  it("lists what can be done to the note being read, then to the list", () => {
    expect(page({}, { tucked: false, toggle: nothing })).toStrictEqual([
      "書く E",
      `マップ ${shortcutLabel("noteMap")}`,
      `この Note のこと ${shortcutLabel("noteActions")}`,
      `一覧をしまう ${shortcutLabel("sidebar")}`,
    ]);
  });

  it("offers to bring back a list that is tucked", () => {
    expect(page({}, { tucked: true, toggle: nothing }).at(-1)).toBe(
      `一覧を出す ${shortcutLabel("sidebar")}`,
    );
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
