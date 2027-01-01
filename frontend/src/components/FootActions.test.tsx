import { describe, it, expect, afterEach, beforeAll } from "vitest";
import { page } from "vitest/browser";
import { render, cleanup, screen } from "@solidjs/testing-library";
import FootSheet from "./FootSheet";
import type { PickRow } from "../lib/pick";

const nothing = (): void => {
  // What a press does is the sheet's own tests' business; here it is where each stands
};
const SEARCH: PickRow = { id: "search", label: "探す", icon: "magnifying-glass", run: nothing };
const SETTINGS: PickRow = {
  id: "settings",
  label: "設定",
  icon: "gear-six",
  apart: true,
  run: nothing,
};

function mount(words: PickRow[]): void {
  render(() => <FootSheet label="場所" words={words} onClose={nothing} />);
}

/** The picture itself, not the finger's box round it. */
const drawn = (name: string): DOMRect =>
  (screen.getByRole("button", { name }).querySelector(".icon") as Element).getBoundingClientRect();

const sheetBox = (): DOMRect =>
  (document.querySelector(".foot-sheet") as Element).getBoundingClientRect();

describe("FootActions", () => {
  beforeAll(async () => {
    await import("../index.css");
  });
  afterEach(async () => {
    cleanup();
    await page.viewport(1280, 800);
  });

  // The complaint: Settings, asked for once in a while, stood among what is asked for all day
  it.each([
    [390, "閉じる"],
    [1280, "探す"],
  ])("sets what is seldom asked for at the far end, on %ipx", async (width, first) => {
    await page.viewport(width, 844);
    mount([SETTINGS, SEARCH]);

    // As far in as the first of them is on the other side
    const gap = sheetBox().right - drawn("設定").right;
    expect(Math.abs(gap - (drawn(first).left - sheetBox().left))).toBeLessThanOrEqual(1);
    expect(drawn("設定").left - drawn("探す").right).toBeGreaterThan(80);
  });

  // A menu has none: the page is all round a board to press. A phone's page is half covered
  it.each([
    [390, 1],
    [1280, 0],
  ])("closes by a mark of its own only on a phone, on %ipx", async (width, marks) => {
    await page.viewport(width, 844);
    mount([SEARCH]);

    expect(screen.queryAllByRole("button", { name: "閉じる" })).toHaveLength(marks);
  });

  it("leaves the others where they stand without it", async () => {
    await page.viewport(390, 844);
    mount([SEARCH]);
    const alone = drawn("探す").left;
    cleanup();

    mount([SEARCH, SETTINGS]);

    expect(drawn("探す").left).toBe(alone);
    // Nothing to part it from but the distance
    expect(document.querySelectorAll(".foot-split")).toHaveLength(1);
  });
});
