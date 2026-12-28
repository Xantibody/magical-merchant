import { describe, expect, it } from "vitest";
import { typedDays } from "./typed-day";

const TODAY = new Date(2026, 11, 28);
const day = (iso: string): { from: string; to: string } => ({ from: iso, to: iso });

describe("typedDays", () => {
  it.each(["8/3", "08/03", "8-3", "8.3", "803", "0803", "8月3日", "8月3", " 8/3 "])(
    "reads %s as the latest 3 August",
    (typed) => {
      expect(typedDays(typed, TODAY)).toStrictEqual(day("2026-08-03"));
    },
  );

  // What a Japanese keyboard gives while the IME is on
  it.each(["８／３", "０８０３", "８月３日"])("reads the full-width %s the same", (typed) => {
    expect(typedDays(typed, TODAY)).toStrictEqual(day("2026-08-03"));
  });

  it.each(["2024/8/3", "2024-08-03", "20240803", "2024年8月3日"])(
    "keeps the year %s names",
    (typed) => {
      expect(typedDays(typed, TODAY)).toStrictEqual(day("2024-08-03"));
    },
  );

  it("reads a day not reached yet this year as last year's", () => {
    expect(typedDays("1231", TODAY)).toStrictEqual(day("2025-12-31"));
    expect(typedDays("12/28", TODAY)).toStrictEqual(day("2026-12-28"));
  });

  it("finds the last leap day", () => {
    expect(typedDays("2/29", TODAY)).toStrictEqual(day("2024-02-29"));
  });

  it.each(["2026/8", "2026-08", "202608", "2026年8月", "8月"])(
    "reads %s as the whole month",
    (typed) => {
      expect(typedDays(typed, TODAY)).toStrictEqual({ from: "2026-08-01", to: "2026-08-31" });
    },
  );

  it("reads a month not reached yet as last year's", () => {
    expect(typedDays("3月", new Date(2026, 0, 5))).toStrictEqual({
      from: "2025-03-01",
      to: "2025-03-31",
    });
  });

  it.each([
    "",
    "8",
    "83",
    "2026",
    "13/40",
    "2/30",
    "2023-02-29",
    "1/2/3",
    "8/3 会議",
    "12345",
    "v1.2.3",
  ])("leaves %s a word", (typed) => {
    expect(typedDays(typed, TODAY)).toBeNull();
  });
});
