import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { page } from "vitest/browser";

/**
 * A finger needs 44px. On a phone the shortest word at the foot is 15px wide.
 * They keep the size they are drawn at; what grows is where a tap lands. So this taps around
 * each control, the way a thumb lands a little off, and asks what was hit: that also catches a
 * hit area cut off by a scrolling row, or covered by the next control's.
 */

/** The last whole pixel inside 44px on each side. Hit testing goes by pixel, so a point on a
 * half pixel is rounded onto whichever box starts there. */
const REACH = 21;

const DIRECTIONS = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
];

function element(selector: string): Element {
  const found = document.querySelector(selector);
  if (!found) {
    throw new Error(`expected ${selector} to be mounted`);
  }
  return found;
}

function label(node: Element | null): string {
  return node ? `${node.tagName.toLowerCase()}.${[...node.classList].join(".")}` : "nothing";
}

/** The taps 21.5px off the control's middle that land on something else. */
function missedTaps(control: Element): string[] {
  const box = control.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  return DIRECTIONS.map(([dx = 0, dy = 0]) => ({
    dx,
    dy,
    hit: document.elementFromPoint(x + dx * REACH, y + dy * REACH),
  }))
    .filter(({ hit }) => !control.contains(hit))
    .map(
      ({ dx, dy, hit }) =>
        `${label(control)} "${control.textContent?.trim()}" ${dx},${dy}: ${label(hit)}`,
    );
}

const icon = (px: number): string =>
  `<span class="icon" style="display: inline-flex; width: ${px}px; height: ${px}px"></span>`;
const mark = (more = ""): string => `<button class="foot-mark ${more}">${icon(22)}</button>`;
const SPLIT = `<span class="foot-split"></span>`;

/** The app's frame around one screen, as AppLayout draws it on a phone. */
function shell(screen: string, word: string, slot = ""): string {
  return `
    <div class="app">
      <div class="app-column">
        <main class="app-main">
          ${screen}
          <div class="foot-line foot-row">
            <button class="foot-place foot-word foot-word--first">${word}</button>
            <div class="foot-slot">${slot}</div>
          </div>
        </main>
      </div>
    </div>`;
}

/** The records, and the field they are written in beside the word at the foot. */
const SCRAWL = shell(
  `<div class="scrawl"><div class="scrawl-scroll"><div class="scrawl-column"></div></div></div>`,
  "Scrawl",
  `<div class="capture-bar">
    <button class="foot-word foot-word--first capture-send">記録する</button>
    <textarea class="capture-input" rows="1" placeholder="いま何を記録する？"></textarea>
  </div>`,
);

const BIN = `
  <button class="hold-button long-press foot-mark hold-button--danger">
    <span class="hold-button-label">${icon(22)}</span>
  </button>`;

/** A template's sheet, `tags` under its title. */
const templateSheet = (tags: string): string => `
  <div class="foot-sheet-layer">
    <div class="foot-sheet">
      <div class="foot-sheet-body">
        <div class="sheet-head">
          <h2 class="sheet-title">日報</h2>
          <div class="sheet-words tag-editor">${tags}</div>
        </div>
        <div class="sheet-part"><button class="pick-row">今日つくると</button></div>
      </div>
      <div class="foot-row">${mark("foot-mark--out")}${SPLIT}${mark()}${BIN}</div>
    </div>
  </div>`;

/** A note read on a phone: what can be done with it under its title, and `out` under that. */
const noteAsked = (out: string): string =>
  shell(
    `<div class="workspace"><div class="detail-pane"><div class="detail-panes">
      <div class="detail-body">
        <div class="detail-head">
          <div class="note-title">
            <button class="under-opener"></button>
            <h1 class="note-title-view">短いメモ</h1>
          </div>
          <div class="under">
            <div class="under-row">
              <button class="foot-word">昨日 08:30</button>${mark()}${mark()}${mark()}${BIN}
              <div class="under-words">
                <button class="foot-word">紙だけ</button>
                <button class="hold-button long-press foot-word">
                  <span class="hold-button-label">Codex にする</span>
                </button>
              </div>
            </div>
            ${out}
          </div>
        </div>
        <div class="markdown-preview"><p>本文</p></div>
      </div>
    </div></div></div>`,
    `${icon(18)}Note`,
    SPLIT + mark(),
  );

const TAGS = `
  <span class="sheet-own"><button class="sheet-word">#daily</button></span>
  <button class="sheet-word sheet-word--ask">${icon(20)}</button>`;

/** The tags being changed: a tag, its ×, and the ones in use. */
const TAGS_CHANGED = `
  <span class="sheet-own">
    <button class="sheet-word">#daily</button>
    <button class="sheet-own-remove">${icon(14)}</button>
  </span>
  <span class="sheet-own">
    <button class="sheet-word">#2026-08</button>
    <button class="sheet-own-remove">${icon(14)}</button>
  </span>
  <label class="tag-editor-field"><span>#</span><input class="tag-editor-input" /></label>
  <div class="sheet-words tag-editor-offered">
    <button class="sheet-word">#design</button>
    <button class="sheet-word">#perf</button>
  </div>`;

/** A note's tags where they come out, under its line. */
const noteTags = (tags: string): string =>
  noteAsked(`<div class="sheet-words tag-editor">${tags}</div>`);

/** The records an open note was linked from. */
const RECORDS = noteAsked(`
  <div class="under-part">
    <header class="record-heading"><h2 class="record-heading-label">9月</h2></header>
    <button class="record"><span class="record-words">短いメモ</span></button>
  </div>`);

/** A note being read: what can be done with it after the way back. */
const NOTE = shell(
  `
  <div class="workspace">
    <div class="detail-pane"></div>
  </div>`,
  `${icon(18)}Note`,
  SPLIT + mark(),
);

/** The column at the left before anything is asked: the narrowest words stand side by side. */
const SEARCH = `
  <nav class="side-column" style="width: 318px">
      <div class="side-choices">
        <div class="sheet-words">
          <button class="sheet-word" aria-pressed="true">すべて</button>
          <button class="sheet-word">Scrawl</button>
          <button class="sheet-word">Note</button>
          <button class="sheet-word">Codex</button>
        </div>
        <div class="sheet-words">
          <button class="sheet-word" aria-pressed="true">いつでも</button>
          <button class="sheet-word">今日</button>
          <button class="sheet-word">今週</button>
          <button class="sheet-word">今月</button>
        </div>
        <div class="sheet-words">
          <button class="sheet-word">#ai</button>
          <button class="sheet-word">#fgc</button>
          <button class="sheet-word">#perf</button>
          <button class="sheet-word">#CognitiveBias</button>
          <button class="sheet-word">#sync</button>
          <button class="sheet-word">#design</button>
        </div>
      </div>
      <div class="p-2"><div class="side-foot">${mark()}${mark()}</div></div>
  </nav>`;

/** What a setting is one of, brought out under its row. */
const SETTING_OPEN = shell(
  `<div class="settings"><div class="settings-column">
    <button class="pick-row">テーマ</button>
    <div class="under"><div class="sheet-words">
      <button class="sheet-word" aria-pressed="true">システム</button>
      <button class="sheet-word" aria-pressed="false">ライト</button>
      <button class="sheet-word" aria-pressed="false">ダーク</button>
    </div></div>
    <button class="pick-row">テンプレート</button>
  </div></div>`,
  "設定",
);

describe("the small controls on a phone", () => {
  beforeAll(async () => {
    await import("../index.css");
    await import("./workspace.css");
    await import("./tag-editor.css");
    await import("./settings.css");
    await page.viewport(390, 844);
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it.each([
    ["the word that sends, where the place was", SCRAWL, ".capture-send"],
    ["the records that point at a note", RECORDS, ".record"],
    ["the way back from a note, and its pencil", NOTE, ".foot-word, .foot-mark"],
    ["what can be done with a note", noteAsked(""), ".under .foot-word, .under .foot-mark"],
    ["a note's tag, and what adds one", noteTags(TAGS), ".sheet-word"],
    [
      "a note's tag, its × and the tags in use",
      noteTags(TAGS_CHANGED),
      ".sheet-own-remove, .tag-editor-offered *",
    ],
    ["a template's tag, and what adds one", templateSheet(TAGS), ".sheet-word"],
    [
      "a template's tag, its × and the tags in use",
      templateSheet(TAGS_CHANGED),
      ".sheet-own-remove, .tag-editor-offered *",
    ],
    ["the rows of a template's sheet, and its marks", templateSheet(TAGS), ".pick-row, .foot-mark"],
    ["what a search is narrowed by, and what makes one", SEARCH, ".sheet-word, .foot-mark"],
    ["what a setting is one of, and the rows around it", SETTING_OPEN, ".sheet-word, .pick-row"],
  ])("takes a tap anywhere within 44px of %s", async (_place, html, selector) => {
    document.body.innerHTML = html;
    // A page still rising is a layer of its own, under the foot's line until it lands
    await Promise.all(document.getAnimations().map((animation) => animation.finished));
    const controls = [...document.querySelectorAll(selector)];

    expect(controls.length).toBeGreaterThan(0);
    expect(controls.flatMap((control) => missedTaps(control))).toStrictEqual([]);
  });

  function mountScrubber(track: string): Element {
    document.body.innerHTML = `
      <div style="position: relative; width: 390px; height: 844px">
        <div class="${track}"><button class="scrubber-thumb" style="top: 50%"></button></div>
      </div>`;
    return element(".scrubber-thumb");
  }

  // Unseen at rest, so the whole edge is the lines' there
  it("takes no tap on the scrubber's tab at rest", () => {
    const thumb = mountScrubber("scrubber");
    const box = thumb.getBoundingClientRect();

    expect(thumb.contains(document.elementFromPoint(389, box.top + box.height / 2))).toBe(false);
  });

  // The tab sits on the right edge and reaches in only a little: a tap on the lines' last
  // letters beside it stays the line's
  it("takes a tap within 28px in from the edge on the scrubber's tab while the list moves", () => {
    const thumb = mountScrubber("scrubber scrubber--awake");
    const box = thumb.getBoundingClientRect();
    const y = box.top + box.height / 2;

    expect(box.right).toBe(390);
    for (const x of [389, 376, 363]) {
      expect(thumb.contains(document.elementFromPoint(x, y))).toBe(true);
    }
    expect(thumb.contains(document.elementFromPoint(356, y))).toBe(false);
  });
});
