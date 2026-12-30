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

const NO_TITLES = new Map<string, string>();

describe("RecordDays", () => {
  afterEach(cleanup);

  it("reads a link in a record as the title it points at", () => {
    render(() => (
      <RecordDays
        hits={[hit({ snippet: "続きは [[20260903_130000]] に" })]}
        noteTitles={new Map([["20260903_130000", "買い物メモ"]])}
        onOpen={vi.fn<(hit: SearchHit) => void>()}
      />
    ));

    expect(document.querySelector(".record")?.textContent).toBe("続きは 買い物メモ に");
  });

  it("puts records under the day they were written on, in the order they came", () => {
    render(() => (
      <RecordDays hits={HITS} noteTitles={NO_TITLES} onOpen={vi.fn<(hit: SearchHit) => void>()} />
    ));

    expect(
      [...document.querySelectorAll(".record-day")].map((day) =>
        [...day.querySelectorAll(".record-heading-label, .record")].map((one) => one.textContent),
      ),
    ).toStrictEqual([
      ["9/3 木", "買い物メモ Note", "昼に書いた一行"],
      ["9/1 火", "朝に書いた一行"],
    ]);
  });

  // Found further down in it, the row would otherwise not say why it is there
  it("underlines the word a record was found by, and quotes it where the title has none", () => {
    render(() => (
      <RecordDays
        hits={[
          hit({ title: "カレーの日", snippet: "カレーの日", match_start: 0, match_len: 3 }),
          hit({ title: "献立", snippet: "金曜はカレー", match_start: 3, match_len: 3, index: 1 }),
          hit({ title: "旅行", snippet: "荷物は前の日に", index: 2 }),
        ]}
        noteTitles={NO_TITLES}
        word="カレー"
        onOpen={vi.fn<(hit: SearchHit) => void>()}
      />
    ));

    expect(
      [...document.querySelectorAll(".record")].map((row) => [
        row.querySelector("mark")?.textContent,
        row.querySelector(".record-below")?.textContent,
      ]),
    ).toStrictEqual([
      ["カレー", undefined],
      ["カレー", "金曜はカレー"],
      [undefined, undefined],
    ]);
  });

  it("opens the record that is pressed", () => {
    const onOpen = vi.fn<(hit: SearchHit) => void>();
    render(() => <RecordDays hits={HITS} onOpen={onOpen} />);

    fireEvent.click(screen.getByRole("button", { name: "朝に書いた一行" }));

    expect(onOpen).toHaveBeenCalledWith(HITS[2]);
  });
});
