import { describe, it, expect, afterEach, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import RecordDays from "./RecordDays";
import type { SearchHit } from "../lib/commands";
import { formatDayLine } from "../lib/day-labels";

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

/** How a day is written today: once its year is over, it says the year too. */
const dayLine = (iso: string): string => formatDayLine(iso, new Date());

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

  // Scrawl draws a record as it was typed, and so does its row here
  it("reads the marks in a Note's title, and leaves a record as it was typed", () => {
    render(() => (
      <RecordDays
        hits={[
          hit({ kind: "note", title: "**同期** の `log`", filename: "20260903_130000.md" }),
          hit({ title: "**同期**", index: 1 }),
        ]}
        noteTitles={NO_TITLES}
        onOpen={vi.fn<(hit: SearchHit) => void>()}
      />
    ));

    expect(
      [...document.querySelectorAll(".record")].map((record) => record.textContent),
    ).toStrictEqual(["同期 の log Note", "**同期**"]);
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
      [dayLine("2026-09-03"), "買い物メモ Note", "昼に書いた一行"],
      [dayLine("2026-09-01"), "朝に書いた一行"],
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

  // What was found is the stored text, and what is read is the title: the line goes under the
  // words on screen. Cut at the word, a link read as `[[20260810_090000|heavy one]]`
  it.each([
    ["重い方", "見よ [[20260810_090000|重い方のノート]] を", ["見よ 重い方のノート を", "重い方"]],
    ["計測", "見よ [[20260810_090000]] を計測", ["見よ 計測の記録 を計測", "計測"]],
    // The words written for it do not have the ID, so the whole of it is what was found
    ["0810", "見よ [[20260810_090000]] を", ["見よ 計測の記録 を", "計測の記録"]],
    ["見よ", "見よ [[20260810_090000]] を", ["見よ 計測の記録 を", "見よ"]],
    // A Note that is not there is not made to look like it is
    ["重い", "見よ [[20200101_000000|重い]] を", ["見よ [[20200101_000000|重い]] を", "重い"]],
  ])("keeps a link whole when %s was looked for in or beside it", (word, snippet, drawn) => {
    render(() => (
      <RecordDays
        hits={[
          hit({
            title: "献立",
            snippet,
            match_start: snippet.lastIndexOf(word),
            match_len: word.length,
          }),
        ]}
        noteTitles={new Map([["20260810_090000", "計測の記録"]])}
        word={word}
        onOpen={vi.fn<(hit: SearchHit) => void>()}
      />
    ));

    const below = document.querySelector(".record-below");
    expect([below?.textContent, below?.querySelector("mark")?.textContent]).toStrictEqual(drawn);
  });

  it("opens the record that is pressed", () => {
    const onOpen = vi.fn<(hit: SearchHit) => void>();
    render(() => <RecordDays hits={HITS} onOpen={onOpen} />);

    fireEvent.click(screen.getByRole("button", { name: "朝に書いた一行" }));

    expect(onOpen).toHaveBeenCalledWith(HITS[2]);
  });
});
