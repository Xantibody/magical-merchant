import { describe, it, expect, beforeAll, afterEach } from "vitest";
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

const LIST = `
  <div class="list-pane">
    <div class="list-scroll">
      <div class="list-group-label">8月</div>
      <div class="swipe-row list-swipe">
        <button class="list-row swipe-face list-row--selected"><span class="list-row-title">開いた Note</span></button>
      </div>
      <div class="swipe-row list-swipe">
        <button class="list-row swipe-face" id="other"><span class="list-row-title">ほかの Note の、列の幅にはとても収まらないくらいに長い長い題</span></button>
      </div>
    </div>
  </div>`;

/** A note as a wide window shows it: the page alone. Its list is called (LIST, on a sheet). */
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
      expect(words.slice(1).map((word, at) => word.left - words[at].right)).toStrictEqual([20, 20]);
      expect(new Set(words.map((word) => word.top)).size).toBe(1);
    },
  );

  // The words are told from the writing by their tone and one line, so they wear no box
  it("draws one line over it, and no box, shadow or ground behind its words", () => {
    mountShell();
    const line = getComputedStyle(element(".foot-line"));
    const word = getComputedStyle(element(".foot-word"));

    expect([line.borderTopWidth, line.borderTopColor]).toStrictEqual(["1px", token("--app-rule")]);
    expect([word.borderTopWidth, word.boxShadow, word.backgroundColor]).toStrictEqual([
      "0px",
      "none",
      "rgba(0, 0, 0, 0)",
    ]);
  });
});

/** The sheet a word raises, over the page it was raised from, with a list over its rows or not. */
function mountSheet(rows: string, list = "", route?: string): void {
  mountShell(route);
  document.body.insertAdjacentHTML(
    "beforeend",
    `<div class="foot-sheet-layer">
      <div class="foot-sheet-veil"></div>
      <section class="foot-sheet ${list && "foot-sheet--tall"}">
        ${list && `<div class="foot-sheet-list">${list}</div>`}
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
  it.each(WIDTHS)("stands on the word that raised it on %s", async (_name, width, left) => {
    await page.viewport(width, 800);
    mountSheet(PLACES);
    const place = element(".foot-place").getBoundingClientRect();
    const close = element("#close").getBoundingClientRect();
    const rows = [...document.querySelectorAll(".pick-row")].map(
      (row) => row.getBoundingClientRect().left,
    );

    expect([close.left, close.top]).toStrictEqual([place.left, place.top]);
    expect(new Set(rows)).toStrictEqual(new Set([left]));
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

  // What belongs to a word follows it: a key set at the far end would be read as its own column
  it("sets what belongs to a word right after it", () => {
    mountSheet(PLACES);
    const row = element(".pick-row").getBoundingClientRect();
    const aside = element(".pick-row-aside").getBoundingClientRect();

    expect(aside.right).toBeLessThan(row.left + 120);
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
  Note: `<div class="workspace workspace--detail"><div class="detail-pane"><div class="detail-panes"><div class="detail-body"><p data-line>行</p></div></div></div></div>`,
  Settings: `<div class="settings"><div class="settings-column"><button class="pick-row" data-line>行</button></div></div>`,
};

/** Where the words of `route` start, measured from the left of the window. */
function wordsStart(route: string): number {
  mountShell(route);
  return Math.round(element("[data-line]").getBoundingClientRect().left);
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

  // One ground, one line. A shadow, a corner or a second tone would be another thing to read
  it.each([
    ["the list", LIST],
    ["the places alone", ""],
  ])("parts %s from the page beside it by a line and nothing else", (_, list) => {
    mountSheet(PLACES, list, NOTE_PAGE);
    const sheet = getComputedStyle(element(".foot-sheet"));

    // Without it, words the sheet lies over are cut mid-letter and read as broken
    expect(sheet.borderRightWidth).toBe("1px");
    expect(sheet.borderRightColor).toBe(token("--app-rule"));
    expect(sheet.backgroundColor).toBe(token("--app-surface"));
    expect([sheet.borderRadius, sheet.boxShadow]).toStrictEqual(["0px", "none"]);
  });

  it("draws that line once where the list is", () => {
    mountSheet(PLACES, LIST, NOTE_PAGE);

    expect(getComputedStyle(element(".foot-sheet-list")).borderRightWidth).toBe("0px");
  });

  it("lines the word up with the titles over it", () => {
    mountSheet(PLACES, LIST, NOTE_PAGE);

    expect(element("#close").getBoundingClientRect().left).toBeCloseTo(
      element("#other .list-row-title").getBoundingClientRect().left,
      0,
    );
  });

  // Where you are is brighter, not boxed: a ground under one row would be a second mark
  it("tells the open note from the others by its words alone", () => {
    mountSheet(PLACES, LIST, NOTE_PAGE);
    const open = getComputedStyle(element(".list-row--selected .list-row-title"));
    const other = getComputedStyle(element("#other .list-row-title"));

    expect([open.color, open.fontWeight]).toStrictEqual([token("--app-text"), "600"]);
    expect([other.color, other.fontWeight]).toStrictEqual([token("--app-text-muted"), "400"]);
    expect(getComputedStyle(element(".list-row--selected")).backgroundColor).toBe(
      getComputedStyle(element("#other")).backgroundColor,
    );
  });

  // The page is not pushed aside for the list: the line being read stays under the eye
  it("lays a called list over the page, from the top of the window to the places", () => {
    mountShell(NOTE_PAGE);
    const before = element(".detail-pane").getBoundingClientRect();
    mountSheet(PLACES, LIST, NOTE_PAGE);
    const list = element(".foot-sheet-list").getBoundingClientRect();

    expect(element(".detail-pane").getBoundingClientRect()).toStrictEqual(before);
    expect([before.left, before.right]).toStrictEqual([0, 1280]);
    expect([list.left, list.top]).toStrictEqual([0, 0]);
    // However long a title is, it is cut: the column is as wide as every other list
    expect(element(".foot-sheet").getBoundingClientRect().right).toBe(300);
    expect(list.bottom).toBe(element(".foot-sheet-body").getBoundingClientRect().top);
    expect(element(".foot-sheet-list .list-pane").getBoundingClientRect().height).toBeGreaterThan(
      400,
    );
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

  // A sheet is as wide as the list, and a row with more words than that would show the rest of
  // them past its edge
  it("puts them away while a sheet is up over the row", async () => {
    mountShell(NOTE_PAGE, `<button class="foot-word foot-near" id="write">書く</button>`);
    element(".foot-place").focus();
    await expect.poll(() => opacityOf("#write")).toBe("1");

    document.body.insertAdjacentHTML("beforeend", `<div class="foot-sheet-layer"></div>`);

    await expect.poll(() => opacityOf("#write")).toBe("0");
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
