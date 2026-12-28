import { describe, it, expect } from "vitest";
import { dayArgs, hasCondition, searchArgs, searchWord } from "./search-condition";
import type { SearchCondition } from "./search-condition";

// A Monday would hide a week counted from the wrong day, so this is a Wednesday
const TODAY = new Date(2026, 10, 4);

const NO_CONDITION: SearchCondition = { text: "", tags: [], kind: "all", period: "any" };

const asked = (change: Partial<SearchCondition>): ReturnType<typeof searchArgs> =>
  searchArgs({ ...NO_CONDITION, ...change }, TODAY);

describe("hasCondition", () => {
  it("does not count an empty field or stray spaces", () => {
    expect(hasCondition(NO_CONDITION)).toBe(false);
    expect(hasCondition({ ...NO_CONDITION, text: "   " })).toBe(false);
  });

  it.each([
    { text: "retry" },
    { tags: ["sync"] },
    { kind: "codex" as const },
    { period: "today" as const },
  ])("counts %o", (change) => {
    expect(hasCondition({ ...NO_CONDITION, ...change })).toBe(true);
  });
});

describe("searchArgs", () => {
  it("asks nothing without a condition", () => {
    expect(searchArgs(NO_CONDITION, TODAY)).toBeNull();
  });

  it("does not hand core the words all and any", () => {
    expect(asked({ text: "retry" })).toStrictEqual({
      query: "retry",
      tags: [],
      filter: { kind: null, from: null, to: null },
    });
  });

  // The week starts on Monday
  it.each([
    ["today", "2026-11-04"],
    ["week", "2026-11-02"],
    ["month", "2026-11-01"],
  ] as const)("lists %s from %s to today, with no word typed", (period, from) => {
    expect(asked({ kind: "note", period })).toStrictEqual({
      query: "",
      tags: [],
      filter: { kind: "note", from, to: "2026-11-04" },
    });
  });

  // Tags are AND: adding a condition has to narrow
  it("takes the typed tags together with the pressed ones, in the spelling they were written", () => {
    expect(asked({ text: "#SF6 ベガ", tags: ["fgc"] })).toMatchObject({
      query: "ベガ",
      tags: ["fgc", "SF6"],
    });
  });

  it("does not repeat a tag that is both typed and pressed", () => {
    expect(asked({ text: "#Sync #sync", tags: ["sync"] })?.tags).toStrictEqual(["sync"]);
  });
});

describe("searchWord", () => {
  it("is what is left once the tags are taken out", () => {
    expect(searchWord("#SF6 #ベガ #置き攻め")).toBe("");
    expect(searchWord("中 #sf6  段")).toBe("中 段");
  });

  // `C#` and a URL's `#frag` are not tags: the body's rule (`tags.ts`) is used as it is
  it("leaves a hash that is not a tag in the word", () => {
    expect(searchWord("C# 入門")).toBe("C# 入門");
  });
});

describe("dayArgs", () => {
  it("asks for the day a number names, with the other conditions kept", () => {
    expect(dayArgs({ ...NO_CONDITION, text: "0803 #sf6", kind: "scrawl" }, TODAY)).toStrictEqual({
      query: "",
      tags: ["sf6"],
      filter: { kind: "scrawl", from: "2026-08-03", to: "2026-08-03" },
    });
  });

  it("asks nothing for a word, or once a period is chosen", () => {
    expect(dayArgs({ ...NO_CONDITION, text: "retry" }, TODAY)).toBeNull();
    expect(dayArgs({ ...NO_CONDITION, text: "8/3", period: "week" }, TODAY)).toBeNull();
    expect(dayArgs(NO_CONDITION, TODAY)).toBeNull();
  });
});
