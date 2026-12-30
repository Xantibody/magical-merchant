import { describe, it, expect } from "vitest";
import { byEffect } from "./pick";
import type { PickRow } from "./pick";

function row(id: string, does?: PickRow["does"]): PickRow {
  return {
    id,
    label: id,
    does,
    run: () => {
      // What a press does is not under test
    },
  };
}

const ids = (groups: PickRow[][]): string[][] => groups.map((group) => group.map(({ id }) => id));

describe("byEffect", () => {
  it("parts what leaves a thing as it is, what makes another of it and what changes it", () => {
    const rows = [
      row("delete", "changes"),
      row("copy", "keeps"),
      row("grow", "turns"),
      row("details", "keeps"),
      row("select", "changes"),
    ];

    expect(ids(byEffect(rows))).toStrictEqual([
      ["copy", "details"],
      ["grow"],
      ["delete", "select"],
    ]);
  });

  it("keeps rows that are about no one thing together", () => {
    expect(ids(byEffect([row("make"), row("search")]))).toStrictEqual([["make", "search"]]);
    expect(byEffect([])).toStrictEqual([]);
  });
});
