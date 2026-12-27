import { describe, it, expect } from "vitest";
import { daysSince, numberVersions, versionAside } from "./versions";
import type { Version } from "./commands";

const TODAY = new Date("2026-09-24T14:02:00+09:00");

const version = (id: string, message: string | null = null): Version => ({
  id,
  time: "2026-09-17T14:03:00+09:00",
  message,
  bytes: 100,
});

describe("numberVersions", () => {
  // The list is newest first, and a version's number never changes as more are added
  it("numbers versions from the oldest", () => {
    const rows = numberVersions([version("c"), version("b"), version("a")]);

    expect(rows.map((row) => [row.version.id, row.number])).toStrictEqual([
      ["c", 3],
      ["b", 2],
      ["a", 1],
    ]);
  });

  it("is empty for a codex with no versions", () => {
    expect(numberVersions([])).toStrictEqual([]);
  });
});

describe("versionAside", () => {
  // The time is the local time where it was written. It is not converted to the device's zone
  it("says the day and the clock off the recorded time", () => {
    expect(versionAside(version("a"), TODAY)).toBe("9/17 木 14:03");
  });

  it("says the author's own words after them", () => {
    expect(versionAside(version("a", "第 3 章を足した"), TODAY)).toBe(
      "9/17 木 14:03 第 3 章を足した",
    );
  });

  // "before restore" is the fixed spelling core writes into the file
  it("translates the message core writes before a restore", () => {
    expect(versionAside(version("a", "before restore"), TODAY)).toBe("9/17 木 14:03 戻す前");
  });
});

describe("daysSince", () => {
  const { time } = version("a");

  it("counts whole days up to now, never negative", () => {
    expect(daysSince(time, TODAY)).toBe(6);
    expect(daysSince(time, new Date("2026-09-17T15:00:00+09:00"))).toBe(0);
    expect(daysSince(time, new Date("2026-09-10T15:00:00+09:00"))).toBe(0);
    expect(daysSince("garbage", TODAY)).toBe(0);
  });
});
