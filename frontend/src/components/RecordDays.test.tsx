import { describe, it, expect, afterEach, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import RecordDays from "./RecordDays";
import type { SearchHit } from "../lib/commands";

function hit(change: Partial<SearchHit>): SearchHit {
  return {
    kind: "scrawl",
    title: "",
    snippet: "",
    date: "2026-09-03",
    filename: null,
    index: 0,
    tags: [],
    ...change,
  };
}

const HITS: SearchHit[] = [
  hit({ kind: "note", title: "買い物メモ", snippet: "牛乳", filename: "20260903_130000.md" }),
  hit({ snippet: "昼に書いた一行", index: 1 }),
  hit({ snippet: "朝に書いた一行", date: "2026-09-01" }),
];

describe("RecordDays", () => {
  afterEach(cleanup);

  it("puts records under the day they were written on, in the order they came", () => {
    render(() => <RecordDays hits={HITS} onOpen={vi.fn<(hit: SearchHit) => void>()} />);

    expect(
      [...document.querySelectorAll(".record-day")].map((day) =>
        [...day.querySelectorAll(".day-heading-label, .record")].map((one) => one.textContent),
      ),
    ).toStrictEqual([
      ["9/3 木", "買い物メモ Note", "昼に書いた一行"],
      ["9/1 火", "朝に書いた一行"],
    ]);
  });

  it("opens the record that is pressed", () => {
    const onOpen = vi.fn<(hit: SearchHit) => void>();
    render(() => <RecordDays hits={HITS} onOpen={onOpen} />);

    fireEvent.click(screen.getByRole("button", { name: "朝に書いた一行" }));

    expect(onOpen).toHaveBeenCalledWith(HITS[2]);
  });
});
