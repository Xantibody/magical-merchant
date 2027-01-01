import { describe, it, expect, afterEach, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import FoundRow from "./FoundRow";
import type { SearchHit } from "../lib/commands";

function hit(change: Partial<SearchHit>): SearchHit {
  return {
    kind: "note",
    title: "",
    snippet: "",
    date: "2026-09-03",
    filename: "20260903_130000.md",
    index: null,
    tags: [],
    match_start: null,
    match_len: null,
    ...change,
  };
}

const TITLES = new Map([["20260810_090000", "計測の記録"]]);

function renderRow(found: SearchHit, word = "", first = false) {
  const onOpen = vi.fn<() => void>();
  render(() => (
    <ul>
      <FoundRow hit={found} word={word} noteTitles={TITLES} first={first} onOpen={onOpen} />
    </ul>
  ));
  return { onOpen, row: screen.getByRole("button") };
}

const text = (selector: string): string | undefined =>
  document.querySelector(selector)?.textContent;

describe("FoundRow", () => {
  afterEach(cleanup);

  it.each([
    ["scrawl", "Scrawl"],
    ["note", "Note"],
    ["codex", "Codex"],
  ] as const)("says which surface a %s is on", (kind, word) => {
    const { row } = renderRow(hit({ kind, title: "一行", index: 0 }));

    expect(row.textContent).toBe(`一行 ${word}`);
  });

  it("underlines the word it was found by where the title has it", () => {
    renderRow(
      hit({ title: "カレーの日", snippet: "カレーの日", match_start: 0, match_len: 3 }),
      "カレー",
    );

    expect([text(".side-name mark"), text(".side-below")]).toStrictEqual(["カレー", undefined]);
  });

  // Found further down in it, the row would otherwise not say why it is there
  it("quotes the words around it where the title does not", () => {
    renderRow(
      hit({ title: "献立", snippet: "金曜はカレー", match_start: 3, match_len: 3 }),
      "カレー",
    );

    expect([text(".side-name"), text(".side-below"), text(".side-below mark")]).toStrictEqual([
      "献立",
      "金曜はカレー",
      "カレー",
    ]);
  });

  // What was found is the stored text, and what is read is the title: the line goes under the
  // words on screen. Cut at the word, a link read as `[[20260810_090000|heavy one]]`
  it.each([
    ["重い方", "見よ [[20260810_090000|重い方のノート]] を", ["…重い方のノート を", "重い方"]],
    ["計測", "見よ [[20260810_090000]] を計測", ["…計測の記録 を計測", "計測"]],
    // The words written for it do not have the ID, so the whole of it is what was found
    ["0810", "見よ [[20260810_090000]] を", ["…計測の記録 を", "計測の記録"]],
    ["見よ", "見よ [[20260810_090000]] を", ["見よ 計測の記録 を", "見よ"]],
    // A Note that is not there is not made to look like it is
    ["重い", "見よ [[20200101_000000|重い]] を", ["…[[20200101_000000|重い]] を", "重い"]],
  ])("keeps a link whole when %s was looked for in or beside it", (word, snippet, drawn) => {
    renderRow(
      hit({
        title: "献立",
        snippet,
        match_start: snippet.lastIndexOf(word),
        match_len: word.length,
      }),
      word,
    );

    expect([text(".side-below"), text(".side-below mark")]).toStrictEqual(drawn);
  });

  // One line of a narrow column ends long before the end of an excerpt, and what was looked for
  // stood past the "…"
  it("starts the quote just before the word", () => {
    const snippet = "…Scrawl - 入力バー - 日付ジャンプ コア - 保存と同期 - 検索";
    renderRow(
      hit({ title: "設計の見取り図", snippet, match_start: snippet.indexOf("同期"), match_len: 2 }),
      "同期",
    );

    expect(text(".side-below")).toBe("…コア - 保存と同期 - 検索");
  });

  it("quotes a word that stands too far into a long name to be seen there", () => {
    const line = "差分の見せ方と競合の直し方と同期の話";
    renderRow(
      hit({
        kind: "scrawl",
        title: line,
        snippet: line,
        match_start: line.indexOf("同期"),
        match_len: 2,
      }),
      "同期",
    );

    expect([text(".side-name"), text(".side-below")]).toStrictEqual([
      line,
      "…と競合の直し方と同期の話",
    ]);
  });

  // The ground is what Enter opens. It is no page you are on, so a reader is not told that it is
  it("stands on a ground only as the first", () => {
    const { row } = renderRow(hit({ title: "一行" }), "", true);

    expect(row.dataset.active).toBe("true");
    expect(row.hasAttribute("aria-current")).toBe(false);
  });

  it("opens when it is pressed", () => {
    const { row, onOpen } = renderRow(hit({ title: "一行" }));

    fireEvent.click(row);

    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});
