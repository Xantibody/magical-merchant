import { describe, it, expect, afterAll, beforeAll, afterEach } from "vitest";
import { page } from "vitest/browser";

/**
 * The overlap with the Android system bars was not visible until a real device was used.
 * The real sizes are collected into `--safe-top` / `--safe-bottom`, so values can be
 * injected here to check that the layout fits inside the screen.
 */
const ANDROID_SAFE_TOP = "42px";
const ANDROID_SAFE_BOTTOM = "24px";

function setInsets(top: string, bottom: string): void {
  document.documentElement.style.setProperty("--safe-top", top);
  document.documentElement.style.setProperty("--safe-bottom", bottom);
}

function element(selector: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(selector);
  if (!found) {
    throw new Error(`expected ${selector} to be mounted`);
  }
  return found;
}

/** An open note, as Workspace builds it. */
const NOTE_PAGE = `<div class="workspace"><div class="detail-pane"></div></div>`;

/** The shell as AppLayout builds it, on either width: the page, and the row at its foot. */
function mountShell(route = `<div class="view"></div>`, words = ""): HTMLElement {
  document.body.innerHTML = `
    <div class="app">
      <div class="app-column">
        <main class="app-main">
          <div class="app-route">
            ${route}
            <div class="foot-line foot-row">
              <button class="foot-word foot-word--first foot-place">Note</button>
              <div class="foot-slot">${words}</div>
            </div>
          </div>
        </main>
      </div>
    </div>`;
  return element(".app");
}

describe("app shell inside the system bars", () => {
  beforeAll(async () => {
    await import("../index.css");
  });

  afterEach(() => {
    document.documentElement.style.removeProperty("--safe-top");
    document.documentElement.style.removeProperty("--safe-bottom");
    document.body.innerHTML = "";
  });

  // html carries the safe-area padding, so leaving .app at 100dvh pushes its bottom edge
  // off screen and sends the input bar behind the navigation bar
  it("does not overflow the viewport when the system bars take space", () => {
    setInsets(ANDROID_SAFE_TOP, ANDROID_SAFE_BOTTOM);
    const app = mountShell();

    const { bottom } = app.getBoundingClientRect();

    expect(bottom).toBeLessThanOrEqual(globalThis.innerHeight + 0.5);
  });

  it("uses the whole viewport when there are no system bars", () => {
    setInsets("0px", "0px");
    const app = mountShell();

    expect(app.getBoundingClientRect().height).toBeCloseTo(globalThis.innerHeight, 0);
  });
});

/** What a colour token computes to, for comparing with a drawn colour. */
function token(name: string): string {
  const probe = document.createElement("i");
  probe.style.color = `var(${name})`;
  document.body.append(probe);
  const { color } = getComputedStyle(probe);
  probe.remove();
  return color;
}

const WIDTHS = [
  ["a phone", 390, 20],
  ["a wide window", 1280, 28],
] as const;

// The same row on both widths: where you are, then the few words this screen is for
describe("the row at the foot", () => {
  beforeAll(async () => {
    await import("../index.css");
  });

  afterEach(async () => {
    document.body.innerHTML = "";
    await page.viewport(1280, 800);
  });

  // No bar to reach up for and no margin round it: the page has all that is over the row
  it.each(WIDTHS)("ends the page and nothing else on %s", async (_name, width) => {
    await page.viewport(width, 800);
    mountShell();
    const view = element(".view").getBoundingClientRect();
    const line = element(".foot-line").getBoundingClientRect();

    expect([view.left, view.top, view.right]).toStrictEqual([0, 0, width]);
    expect(view.bottom).toBe(line.top);
    expect([line.left, line.right, line.bottom]).toStrictEqual([0, width, 800]);
  });

  // Everything starts at the left edge. A word set at the far end would be a second place to look
  it.each(WIDTHS)(
    "sets its words after each other from the left on %s",
    async (_n, width, left) => {
      await page.viewport(width, 800);
      mountShell(
        undefined,
        `<button class="foot-word">書く</button><button class="foot-word">…</button>`,
      );
      const words = [...document.querySelectorAll(".foot-word")].map((word) =>
        word.getBoundingClientRect(),
      );

      expect(words).toHaveLength(3);
      expect(words[0].left).toBe(left);
      expect(words.slice(1).map((word, at) => word.left - words[at].right)).toStrictEqual([22, 22]);
      expect(new Set(words.map((word) => word.top)).size).toBe(1);
    },
  );

  // The words are told from the writing by their tone alone. A line across the window was one more
  // thing on a page that is only its note: what runs on under the row fades instead of being cut
  it("draws no line over it, and no box, shadow or ground behind its words", () => {
    mountShell();
    const line = getComputedStyle(element(".foot-line"));
    const fade = getComputedStyle(element(".foot-line"), "::before");
    const word = getComputedStyle(element(".foot-word"));

    expect([line.borderTopWidth, line.boxShadow, fade.height]).toStrictEqual([
      "0px",
      "none",
      "14px",
    ]);
    expect([word.borderTopWidth, word.boxShadow, word.backgroundColor]).toStrictEqual([
      "0px",
      "none",
      "rgba(0, 0, 0, 0)",
    ]);
  });
});

/** Where the words of `el` start. A row's own ground stands out past them, so its box does not say. */
function wordsLeft(el: Element): number {
  const words = document.createRange();
  words.selectNodeContents(el);
  return Math.round(words.getBoundingClientRect().left);
}

/** The sheet a word raises, over the page it was raised from. */
function mountSheet(rows: string, route?: string): void {
  mountShell(route);
  document.body.insertAdjacentHTML(
    "beforeend",
    `<div class="foot-sheet-layer">
      <div class="foot-sheet-veil"></div>
      <section class="foot-sheet board">
        <div class="foot-sheet-body"><div class="pick-rows">${rows}</div></div>
        <div class="foot-row"><button class="foot-word foot-word--first" id="close">閉じる</button></div>
      </section>
    </div>`,
  );
  for (const rising of document.getAnimations()) {
    rising.finish();
  }
}

const PLACES = `
  <button class="pick-row">Codex <span class="pick-row-aside">⌘3</span></button>
  <button class="pick-row" aria-current="page">Note</button>`;

describe("what is raised from the foot", () => {
  beforeAll(async () => {
    await import("../index.css");
  });

  afterEach(async () => {
    document.body.innerHTML = "";
    await page.viewport(1280, 800);
  });

  // The thumb that called it finds "close" where the word was, and the rows on the same edge
  it("stands on the word that raised it on a phone", async () => {
    await page.viewport(390, 800);
    mountSheet(PLACES);
    const place = element(".foot-place").getBoundingClientRect();
    const close = element("#close").getBoundingClientRect();
    const rows = [...document.querySelectorAll(".pick-row")].map((row) => wordsLeft(row));

    expect([close.left, close.top]).toStrictEqual([place.left, place.top]);
    expect(new Set(rows)).toStrictEqual(new Set([place.left]));
  });

  // The word that raised it says what it is about, so the board may not lie over it
  it("leaves the word that raised it in sight on a wide window, its own words on that edge", async () => {
    await page.viewport(1280, 800);
    mountSheet(PLACES);
    const place = element(".foot-place").getBoundingClientRect();
    const rows = [...document.querySelectorAll(".pick-row")].map((row) => wordsLeft(row));

    expect(element(".foot-sheet").getBoundingClientRect().bottom).toBeLessThanOrEqual(place.top);
    expect(new Set(rows)).toStrictEqual(new Set([place.left]));
  });

  it("takes the whole width of a phone, and a column of a wide window", async () => {
    await page.viewport(390, 800);
    mountSheet(PLACES);
    expect(element(".foot-sheet").getBoundingClientRect().width).toBe(390);

    await page.viewport(1280, 800);
    mountSheet(PLACES);
    expect(element(".foot-sheet").getBoundingClientRect().width).toBe(300);
  });

  it("keeps close where it is when its words take a second line", async () => {
    await page.viewport(320, 800);
    mountSheet(PLACES);
    const alone = element("#close").getBoundingClientRect();
    element(".foot-sheet > .foot-row").insertAdjacentHTML(
      "beforeend",
      `<button class="foot-word">書き出しの語</button>`.repeat(4),
    );
    const words = [...document.querySelectorAll(".foot-sheet > .foot-row > .foot-word")];

    expect(element("#close").getBoundingClientRect().top).toBe(alone.top);
    expect(
      Math.max(...words.map((word) => word.getBoundingClientRect().right)),
    ).toBeLessThanOrEqual(320);
    expect(Math.min(...words.map((word) => word.getBoundingClientRect().top))).toBeLessThan(
      alone.top,
    );
  });

  // Right after words of different lengths they began at a new place on every row. A board is no
  // wider than its rows, so its far end is near
  it("sets what belongs to a word in one column at the right", () => {
    mountSheet(
      `${PLACES}<button class="pick-row">今すぐ同期 <span class="pick-row-aside">⌘⇧S</span></button>`,
    );
    const ends = [...document.querySelectorAll(".pick-row-aside")].map(
      (aside) => aside.getBoundingClientRect().right,
    );

    expect(ends).toHaveLength(2);
    expect(new Set(ends)).toStrictEqual(
      new Set([element(".pick-row").getBoundingClientRect().right - 8]),
    );
  });

  it("holds more rows than the window is high by scrolling them, its foot in sight", async () => {
    await page.viewport(390, 500);
    mountSheet(`<button class="pick-row">行</button>`.repeat(40));
    const sheet = element(".foot-sheet").getBoundingClientRect();

    expect(sheet.top).toBeGreaterThanOrEqual(0);
    expect(element("#close").getBoundingClientRect().bottom).toBeLessThanOrEqual(500);
    expect(element(".foot-sheet-body").scrollHeight).toBeGreaterThan(sheet.height);
  });
});

/** Each page with one line of its words, in the boxes its screen draws them in. */
const PAGES = {
  Scrawl: `<div class="scrawl"><div class="scrawl-scroll"><div class="scrawl-column"><p data-line>行</p></div></div></div>`,
  Note: `<div class="workspace"><div class="detail-pane"><div class="detail-panes"><div class="detail-body"><p data-line>行</p></div></div></div></div>`,
  "a place with nothing in it": `<div class="workspace"><div class="page-empty"><p class="page-empty-title" data-line>行</p></div></div>`,
  Settings: `<div class="settings"><div class="settings-column"><button class="pick-row" data-line>行</button></div></div>`,
};

/** Where the words of `route` start, measured from the left of the window. */
function wordsStart(route: string): number {
  mountShell(route);
  return wordsLeft(element("[data-line]"));
}

describe("the edge the words start from", () => {
  beforeAll(async () => {
    await import("../index.css");
    await import("./workspace.css");
    await import("./scrawl.css");
    await import("./settings.css");
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  // A step to the side at every change of place was what read as "some left, some right"
  it.each([
    [390, 20],
    [1000, 180],
    [1280, 320],
  ])("is one on every page of a window %ipx wide", async (width, left) => {
    await page.viewport(width, 800);

    expect(Object.values(PAGES).map((route) => wordsStart(route))).toStrictEqual([
      left,
      left,
      left,
      left,
    ]);
  });

  it("is the word's at the foot on a phone", async () => {
    await page.viewport(390, 800);
    const start = wordsStart(PAGES.Scrawl);

    expect(Math.round(element(".foot-place").getBoundingClientRect().left)).toBe(start);
  });
});

describe("the shell on a wide window", () => {
  beforeAll(async () => {
    await import("../index.css");
    await import("./workspace.css");
    await page.viewport(1280, 800);
  });

  afterEach(async () => {
    document.body.innerHTML = "";
    await page.viewport(1280, 800);
  });

  // Square and on the page's own ground, it read as a piece of another app beside the column at the
  // left, which is rounded
  it("lifts what is called up off the page, rounded, on a ground of its own", () => {
    mountSheet(PLACES, NOTE_PAGE);
    const sheet = getComputedStyle(element(".foot-sheet"));

    expect(sheet.borderRadius).toBe("10px");
    expect(sheet.boxShadow).not.toBe("none");
    expect(sheet.backgroundColor).toBe(token("--app-board"));
  });

  // Whatever is called up lies over it, so it is never pushed aside
  it("gives the whole page to the note", () => {
    mountShell(NOTE_PAGE);
    const { left, right } = element(".detail-pane").getBoundingClientRect();

    expect([left, right]).toStrictEqual([0, 1280]);
  });
});

// "Only the note" (ui-design): what it can be asked is a press away, and not on the page
describe("the words of an open note on a wide window", () => {
  beforeAll(async () => {
    await import("../index.css");
    await page.viewport(1280, 800);
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  const opacityOf = (selector: string): string => getComputedStyle(element(selector)).opacity;

  it("shows where you are alone, and the rest once the keyboard comes to the row", async () => {
    mountShell(NOTE_PAGE, `<button class="foot-word foot-near" id="write">書く</button>`);
    expect([opacityOf(".foot-place"), opacityOf("#write")]).toStrictEqual(["1", "0"]);

    element(".foot-place").focus();

    await expect.poll(() => opacityOf("#write")).toBe("1");
  });

  // The board stands at the mark that called it, and would hang from nothing once the pointer left
  it("keeps the one a board was called from in sight", async () => {
    mountShell(
      NOTE_PAGE,
      `<button class="foot-word foot-near" id="write">書く</button>
       <button class="foot-word foot-near" id="more" aria-expanded="true">…</button>`,
    );

    await expect.poll(() => [opacityOf("#more"), opacityOf("#write")]).toStrictEqual(["1", "0"]);
  });
});

// It has the size backend/src/services/windows.rs gives it, and what is past that is not seen: over
// the line, as they stand in the app, the rows were outside it
describe("the window over another app", () => {
  beforeAll(async () => {
    await import("../index.css");
    await page.viewport(640, 288);
    document.documentElement.classList.add("capture-page");
  });

  afterAll(async () => {
    document.documentElement.classList.remove("capture-page");
    document.body.innerHTML = "";
    await page.viewport(1280, 800);
  });

  it("holds what a word could be, under its line", () => {
    const rows = `<button class="pick-row">#tag</button>`.repeat(7);
    document.body.innerHTML = `
      <div id="root"><div class="capture-line"><div class="capture-bar">
        <div class="capture-field under-board">
          <div class="over-field board"><div class="field-rows">${rows}</div></div>
          <textarea class="capture-input" rows="1"></textarea>
        </div>
      </div></div></div>`;
    const line = element(".capture-line").getBoundingClientRect();
    const board = element(".over-field").getBoundingClientRect();

    expect(board.top).toBeGreaterThan(line.bottom);
    expect(board.bottom).toBeLessThanOrEqual(288);
    expect(board.height).toBeGreaterThan(6 * 32);
  });
});

describe("the board under a word that narrows a search", () => {
  const ROWS = ["すべて", "Scrawl", "Note", "Codex"]
    .map((word) => `<button class="pick-row">${word}</button>`)
    .join("");

  /** The column with the board of its `last` word out, or of its first. */
  function mountColumn(words: string[], last: boolean): DOMRect {
    const out = last ? words.length - 1 : 0;
    const line = words
      .map(
        (word, i) => `
        <div class="under-board">
          <button class="sheet-word"><span>${word}</span><span class="icon" style="width: 12px"></span></button>
          ${i === out ? `<div class="side-narrow-board board"><div class="field-rows">${ROWS}</div></div>` : ""}
        </div>`,
      )
      .join("");
    document.body.innerHTML = `
      <nav class="side-column flex flex-col" style="width: var(--sidebar-width); transition: none">
        <div class="p-2">
          <div><div class="side-narrow-veil"></div><div class="side-narrow">${line}</div></div>
        </div>
        <div>${`<button class="pick-row list-row">一つ目</button>`.repeat(6)}</div>
      </nav>`;
    return element(".side-narrow-board").getBoundingClientRect();
  }

  beforeAll(async () => {
    await import("../index.css");
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  afterAll(() => page.viewport(1280, 800));

  it("begins at the word's own edge, right under it", () => {
    const board = mountColumn(["種類", "期間", "タグ"], false);
    const word = element(".sheet-word > span").getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(element(".side-narrow-board .pick-row"));

    expect(range.getBoundingClientRect().left).toBeCloseTo(word.left, 0);
    expect(board.top).toBeGreaterThan(word.bottom);
    expect(board.top - word.bottom).toBeLessThan(20);
  });

  // The rows under it open a note, and a press meant to put the board away is not one
  it("keeps a press beside it from the list under it", () => {
    const board = mountColumn(["種類", "期間", "タグ"], false);
    const veil = element(".side-narrow-veil");

    expect(veil.contains(document.elementFromPoint(board.right + 10, board.top + 40))).toBe(true);
    expect(veil.contains(document.elementFromPoint(board.left + 40, board.top + 20))).toBe(false);
    // Another word is one press away
    const next = element(".under-board + .under-board").getBoundingClientRect();
    expect(
      element(".under-board + .under-board").contains(
        document.elementFromPoint(next.left + 4, next.top + 8),
      ),
    ).toBe(true);
  });

  it("stays inside a phone's window under the last word", async () => {
    await page.viewport(390, 844);

    const board = mountColumn(["Scrawl", "This month", "#design"], true);

    expect(board.right).toBeLessThanOrEqual(390);
  });

  // Only the tags can be that many, and the board says them all
  it.each([
    [1280, 240],
    [390, 318],
  ])("keeps them on one line in a window of %ipx", async (window, width) => {
    await page.viewport(window, 844);
    mountColumn(["Scrawl", "This month", "#design #perf #CognitiveBias"], true);

    const line = element(".side-narrow").getBoundingClientRect();
    const last = element(".under-board:last-child > .sheet-word").getBoundingClientRect();

    expect(element(".side-column").getBoundingClientRect().width).toBe(width);
    expect(last.right).toBeLessThanOrEqual(line.right + 1);
    expect(last.height).toBeLessThanOrEqual(44);
    expect(last.top).toBeCloseTo(
      element(".under-board > .sheet-word").getBoundingClientRect().top,
      0,
    );
  });
});

describe("what floats over the app", () => {
  beforeAll(async () => {
    await import("../index.css");
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  // Whatever is called up enters with one movement. If it appeared like something that had been
  // there all along, the press and what came up would not connect
  it("rises a sheet from the foot", () => {
    document.body.innerHTML = `<div class="foot-sheet-layer"><div class="foot-sheet"></div></div>`;

    const style = getComputedStyle(element(".foot-sheet"));

    expect(style.animationName).toBe("mm-rise");
    expect(style.animationDuration).toBe("0.18s");
  });
});
