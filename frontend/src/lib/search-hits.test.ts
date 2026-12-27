import { describe, expect, it } from "vitest";
import type { SearchHit } from "./commands";
import { newestFirst } from "./search-hits";

function line(date: string, index: number, change: Partial<SearchHit> = {}): SearchHit {
  return {
    kind: "scrawl",
    title: `${date} ${String(index)}`,
    snippet: "",
    date,
    filename: null,
    index,
    tags: [],
    ...change,
  };
}

const note = (filename: string, date: string): SearchHit =>
  line(date, 0, { kind: "note", title: filename, filename, index: null });

const titles = (hits: SearchHit[]): string[] => newestFirst(hits).map((hit) => hit.title);

describe("newestFirst", () => {
  // Core reads a day file from its head, where the oldest line is
  it("reads a day from its last line, as Scrawl does", () => {
    expect(
      titles([line("2026-09-03", 0), line("2026-09-03", 1), line("2026-09-04", 0)]),
    ).toStrictEqual(["2026-09-04 0", "2026-09-03 1", "2026-09-03 0"]);
  });

  it("puts a day's Notes over its lines, the later one first", () => {
    expect(
      titles([
        line("2026-09-03", 0),
        note("20260903_090000.md", "2026-09-03"),
        note("20260903_130000.md", "2026-09-03"),
      ]),
    ).toStrictEqual(["20260903_130000.md", "20260903_090000.md", "2026-09-03 0"]);
  });

  // A day and a word can both find a record; the word's answer says where the match is
  it("keeps the first of a record found twice", () => {
    const marked = line("2026-09-03", 0, { match_start: 2, match_len: 1 });

    expect(newestFirst([marked, line("2026-09-03", 0)])).toStrictEqual([marked]);
  });
});
