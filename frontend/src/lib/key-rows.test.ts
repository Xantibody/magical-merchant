import { describe, it, expect, vi } from "vitest";
import { pageRows, placeRows } from "./key-rows";
import type { KeyRow, PageRowDeps, PlaceRowDeps } from "./key-rows";
import { ROUTES } from "./routes";
import { noteState } from "../test/note-state";
import { shortcutLabel } from "./shortcuts";

/** Each group as "label key", the way the board reads. */
const read = (groups: KeyRow[][]): string[][] =>
  groups.map((group) => group.map((one) => `${one.label} ${one.key}`.trim()));

function row(groups: KeyRow[][], id: string): KeyRow {
  const found = groups.flat().find((one) => one.id === id);
  if (!found) {
    throw new Error(`no row ${id}`);
  }
  return found;
}

const nothing = (): void => {
  // Stands in for a press that is not under test
};

function places(overrides: Partial<PlaceRowDeps> = {}): KeyRow[][] {
  return placeRows({
    at: ROUTES.NOTES,
    go: () => nothing,
    search: nothing,
    newNote: nothing,
    state: { words: "保存・同期済み 14:51", failed: false },
    openState: nothing,
    ...overrides,
  });
}

describe("placeRows", () => {
  it("lists the places, the two ways to find, the new Note, and the state last", () => {
    expect(read(places())).toStrictEqual([
      [
        `Scrawl ${shortcutLabel("scrawl")}`,
        `Note ${shortcutLabel("notes")}`,
        `Codex ${shortcutLabel("codex")}`,
      ],
      [`絞る ${shortcutLabel("browse")}`, `探す ${shortcutLabel("search")}`],
      [`新規 Note ${shortcutLabel("newNote")}`],
      ["保存・同期済み 14:51"],
    ]);
  });

  it("marks the place you are on, and only that", () => {
    const here = (at: string): string[] =>
      places({ at })
        .flat()
        .filter((one) => one.here)
        .map((one) => one.label);

    expect(here(ROUTES.NOTES)).toStrictEqual(["Note"]);
    expect(here(ROUTES.BROWSE)).toStrictEqual(["絞る"]);
    // Settings and Templates are not on the board: nothing on it is where you are
    expect(here(ROUTES.SETTINGS)).toStrictEqual([]);
  });

  it("goes to the place pressed", () => {
    const go = vi.fn<(path: string) => void>();
    const groups = places({ go: (path) => () => go(path) });

    row(groups, ROUTES.CODEX).run();

    expect(go).toHaveBeenCalledExactlyOnceWith(ROUTES.CODEX);
  });

  it("tells a state that failed from one that needs nothing", () => {
    expect(row(places(), "state").tone).toBe("quiet");
    expect(
      row(places({ state: { words: "保存できませんでした", failed: true } }), "state").tone,
    ).toBe("failed");
  });
});

function page(note: Parameters<typeof noteState>[0], list: PageRowDeps["list"] = null): KeyRow[][] {
  return pageRows({ note: noteState(note), list });
}

describe("pageRows", () => {
  it("has nothing to say with no note open and no list beside it", () => {
    expect(pageRows({ note: null, list: null })).toStrictEqual([]);
  });

  it("lists what can be done to the note being read, then to the list", () => {
    expect(read(page({}, { tucked: false, toggle: nothing }))).toStrictEqual([
      [
        "書く E",
        `マップ ${shortcutLabel("noteMap")}`,
        `この Note のこと ${shortcutLabel("noteActions")}`,
      ],
      [`一覧をしまう ${shortcutLabel("sidebar")}`],
    ]);
  });

  it("offers to bring back a list that is tucked", () => {
    expect(read(page({}, { tucked: true, toggle: nothing })).at(-1)).toStrictEqual([
      `一覧を出す ${shortcutLabel("sidebar")}`,
    ]);
  });

  // The panel does not open over writing, and there is one way out of it
  it("offers the way out while writing, and no panel", () => {
    expect(read(page({ writing: true }))).toStrictEqual([
      ["完了 Esc", `マップ ${shortcutLabel("noteMap")}`],
    ]);
  });

  it("adds a Codex's history to what it can be asked", () => {
    expect(read(page({ kind: "codex" }))).toStrictEqual([
      [
        "書く E",
        `マップ ${shortcutLabel("noteMap")}`,
        `この Codex のこと ${shortcutLabel("noteActions")}`,
        `履歴 ${shortcutLabel("noteHistory")}`,
      ],
    ]);
  });

  // Comparing, the page is a version's: it is read, not written
  it("offers no writing while a version is compared", () => {
    expect(read(page({ kind: "codex", comparing: "版 1 と比較中" })).flat()).not.toContain(
      "書く E",
    );
  });

  // A row that would do nothing is one more to read past
  it("offers the commit and the way back only when they would do something", () => {
    expect(read(page({ kind: "codex", canCommit: true, canRevert: true })).at(1)).toStrictEqual([
      `版を刻む ${shortcutLabel("codexCommit")}`,
      `編集前に戻す ${shortcutLabel("noteRevert")}`,
    ]);
  });
});
