import { describe, it, expect, vi } from "vitest";
import { placeRows } from "./key-rows";
import type { KeyRow, PlaceRowDeps } from "./key-rows";
import { ROUTES } from "./routes";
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
