import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { page } from "vitest/browser";

/**
 * A finger needs 44px. On a phone the chips are 34px and the shortest word at the foot 15px wide.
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

const ICON = `<span class="icon" style="display: inline-flex; width: 18px; height: 18px"></span>`;

/** The app's frame around one screen, as AppLayout draws it on a phone. */
function shell(screen: string, word: string, slot = ""): string {
  return `
    <div class="app">
      <div class="app-column">
        <main class="app-main">
          ${screen}
          <div class="foot-line foot-row">
            <button class="foot-word foot-word--first foot-place">${word}</button>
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

/** An open note's sheet, its tags being edited: a tag, its ×, and the ones in use. */
const NOTE_SHEET = `
  <div class="foot-sheet-layer">
    <div class="foot-sheet">
      <div class="foot-sheet-body">
        <div class="sheet-words tag-editor">
          <span class="tag-editor-own">
            <button class="sheet-word">#daily</button>
            <button class="tag-editor-remove">${ICON}</button>
          </span>
          <span class="tag-editor-own">
            <button class="sheet-word">#2026-08</button>
            <button class="tag-editor-remove">${ICON}</button>
          </span>
          <input class="tag-editor-input" />
          <div class="sheet-words tag-editor-offered">
            <button class="sheet-word">#design</button>
            <button class="sheet-word">#perf</button>
          </div>
        </div>
        <button class="pick-row">マップ</button>
        <button class="hold-button long-press pick-row hold-button--danger">
          <span class="hold-button-label">削除</span>
        </button>
      </div>
      <div class="foot-row"><button class="foot-word foot-word--first">閉じる</button></div>
    </div>
  </div>`;

const NOTE_LIST = shell(
  `
  <div class="workspace">
    <div class="list-pane">
      <div class="list-scroll">
        <div class="list-group-label">9月</div>
        <button class="list-row"><span class="list-row-title">短いメモ</span></button>
      </div>
    </div>
  </div>`,
  "Note",
  `<button class="foot-word">作る</button>`,
);

/** A note being read: what can be done with it after the way back. */
const NOTE = shell(
  `
  <div class="workspace workspace--detail">
    <div class="detail-pane"></div>
  </div>`,
  "‹ Note",
  `<button class="foot-word">書く</button><button class="foot-word" aria-label="この Note">…</button>`,
);

const BROWSE = shell(
  `
  <div class="browse">
    <aside class="browse-facets">
      <div class="browse-group">
        <span class="browse-group-label">種類</span>
        <button class="browse-chip">Codex<span class="browse-chip-count">2</span></button>
        <button class="browse-chip">Note<span class="browse-chip-count">5</span></button>
        <button class="browse-chip">Scrawl<span class="browse-chip-count">122</span></button>
      </div>
      <div class="browse-group browse-group--tags">
        <span class="browse-group-label">タグ</span>
        <button class="browse-chip">#design<span class="browse-chip-count">15</span></button>
        <button class="browse-chip">#perf<span class="browse-chip-count">15</span></button>
        <button class="browse-chip">#fgc<span class="browse-chip-count">14</span></button>
        <button class="browse-chip">#CognitiveBias<span class="browse-chip-count">13</span></button>
        <button class="browse-chip">#sync<span class="browse-chip-count">13</span></button>
      </div>
      <div class="browse-group">
        <span class="browse-group-label">期間</span>
        <button class="browse-chip" aria-pressed="true">すべて</button>
        <button class="browse-chip">今月</button>
        <button class="browse-chip">今週</button>
      </div>
      <button class="browse-clear">クリア</button>
    </aside>
  </div>`,
  "絞る",
);

describe("the small controls on a phone", () => {
  beforeAll(async () => {
    await import("../index.css");
    await import("./workspace.css");
    await import("./browse.css");
    await import("./tag-editor.css");
    await page.viewport(390, 844);
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it.each([
    ["the word that sends, where the place was", SCRAWL, ".capture-send"],
    ["the word at the foot, and what makes one", NOTE_LIST, ".foot-word"],
    ["the rows of the note list", NOTE_LIST, ".list-row"],
    ["the way back and what can be done with a note", NOTE, ".foot-word"],
    ["a tag's × and the tags in use", NOTE_SHEET, ".tag-editor-remove, .tag-editor-offered *"],
    ["the rows of an open note's sheet", NOTE_SHEET, ".pick-row"],
    ["Browse's chips", BROWSE, ".browse-chip, .browse-clear"],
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

  // The rule is about where a finger lands, not about drawing bigger chrome
  it("keeps Browse's chips drawn at their own size", () => {
    document.body.innerHTML = BROWSE;

    expect(element(".browse-chip").getBoundingClientRect().height).toBeLessThan(44);
  });
});
