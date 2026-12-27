import { describe, it, expect, vi } from "vitest";
import { makeRows } from "./make-rows";

describe("makeRows", () => {
  // The line is what the app is opened for, so it lies nearest the thumb
  it("lists what can be made in one order, the line lowest", () => {
    const none = vi.fn<() => void>();
    const rows = makeRows({ jot: none, note: none, codex: none, template: none });

    expect(rows.map((row) => row.label)).toStrictEqual([
      "テンプレートから作る",
      "Codex を作る",
      "Note を作る",
      "Scrawl に 1 行",
    ]);
  });
});
