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

function mountShell(inner: string): HTMLElement {
  document.body.innerHTML = `<div class="app">${inner}</div>`;
  return element(".app");
}

const NOTE_PAGE = `
  <div class="workspace">
    <div class="list-pane">
      <div class="list-scroll">
        <div class="list-group-label">8月</div>
        <div class="swipe-row list-swipe">
          <button class="list-row swipe-face list-row--selected"><span class="list-row-title">開いた Note</span></button>
        </div>
        <div class="swipe-row list-swipe">
          <button class="list-row swipe-face" id="other"><span class="list-row-title">ほかの Note</span></button>
        </div>
      </div>
      <div class="list-pane-foot"><button class="new-note">+</button></div>
    </div>
    <div class="detail-pane"><button class="sheet-grip"><span class="sheet-grip-bar"></span></button></div>
  </div>`;

const BROWSE_PAGE = `
  <div class="browse">
    <aside class="browse-facets"></aside>
    <div class="browse-results"></div>
  </div>`;

const SETTINGS_PAGE = `
  <div class="settings"><nav class="settings-nav"></nav><div class="settings-page"></div></div>`;

const SCRAWL_PAGE = `
  <div class="scrawl">
    <div class="scrawl-scroll"></div>
    <div class="scrawl-composer"><div class="capture-bar"></div></div>
  </div>`;

/** A note read to its last line with no list beside it: its words fill the page down to the foot. */
const alone = (workspace: string, pane: string): string => `
  <div class="workspace ${workspace}">
    <div class="list-pane"></div>
    <div class="detail-pane ${pane}">
      <div class="detail-panes">
        <div class="detail-body"><div class="markdown-preview" style="height: 100%"></div></div>
      </div>
    </div>
  </div>`;
const PANEL_PAGE = alone("", "detail-pane--panel");
const TUCKED_PAGE = alone("workspace--tucked", "");

/** Whether the two lie over each other anywhere. */
function meet(one: HTMLElement, other: HTMLElement): boolean {
  const a = one.getBoundingClientRect();
  const b = other.getBoundingClientRect();
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

/**
 * The shell as AppLayout builds it on a wide window: the page, and the word at its foot. The page
 * is a note beside its list unless another is given.
 */
function mountWide(route = NOTE_PAGE): HTMLElement {
  return mountShell(`
      <div class="app-column">
        <main class="app-main"><div class="app-route">
          ${route}
          <div class="foot-line"><button class="foot-word">Note</button><div class="foot-slot"></div></div>
        </div></main>
      </div>`);
}

/**
 * The shell on a phone: one word at the foot and the page's own mark opposite it.
 */
function mountPhone(): HTMLElement {
  return mountShell(`
      <div class="app-column">
        <main class="app-main"><div class="view"></div></main>
      </div>
      <div class="foot-line">
        <button class="foot-word">Note</button>
        <div class="foot-slot"></div>
      </div>
      <button class="compose-fab"></button>`);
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
    const app = mountPhone();

    const { bottom } = app.getBoundingClientRect();

    expect(bottom).toBeLessThanOrEqual(globalThis.innerHeight + 0.5);
  });

  it("uses the whole viewport when there are no system bars", () => {
    setInsets("0px", "0px");
    const app = mountPhone();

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

/** What a press on the middle of the box reaches. */
function underMiddle(box: DOMRect): Element | null {
  return document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
}

function mountAction(): HTMLElement {
  document.body.innerHTML = `<button class="icon-button" data-hint-key="⌘N"></button>`;
  return element("[data-hint-key]");
}

/** The badge is a pseudo-element, so whether it shows can only be read from content. */
function badge(target: HTMLElement): string {
  return getComputedStyle(target, "::after").content;
}

describe("the shell on a wide window", () => {
  beforeAll(async () => {
    await import("../index.css");
    await import("./workspace.css");
    await import("./browse.css");
    await import("./settings.css");
    await page.viewport(1280, 800);
  });

  afterEach(async () => {
    document.body.innerHTML = "";
    await page.viewport(1280, 800);
  });

  // Nothing beside the page and no margin round it: what was written has the whole window
  it("gives the page the window from edge to edge", () => {
    mountWide();
    const main = element(".app-main").getBoundingClientRect();

    expect([main.left, main.top, main.right, main.bottom]).toStrictEqual([0, 0, 1280, 800]);
  });

  // One ground, one line. A shadow, a corner or a second tone would be another thing to read
  it("parts the list from the page by a line and nothing else", () => {
    mountWide();
    const list = getComputedStyle(element(".list-pane"));
    const note = getComputedStyle(element(".detail-pane"));

    expect(list.borderRightWidth).toBe("1px");
    expect(list.borderRightColor).toBe(token("--app-rule"));
    expect(list.backgroundColor).toBe(note.backgroundColor);
    expect([list.borderRadius, note.borderRadius, note.boxShadow]).toStrictEqual([
      "0px",
      "0px",
      "none",
    ]);
  });

  it.each([
    ["Note", NOTE_PAGE, ".list-pane"],
    ["Browse", BROWSE_PAGE, ".browse-facets"],
    ["Settings", SETTINGS_PAGE, ".settings-nav"],
  ])("keeps the line where it is from one screen to the next (%s)", (_name, html, column) => {
    mountWide(html);
    const box = element(column).getBoundingClientRect();

    expect([box.left, box.right, box.bottom]).toStrictEqual([0, 300, 800]);
    expect(getComputedStyle(element(column)).borderRightColor).toBe(token("--app-rule"));
  });

  it("lines the word up with the titles, and the + with their other end", () => {
    mountWide();
    const word = element(".foot-word").getBoundingClientRect();
    const plus = element(".new-note").getBoundingClientRect();

    expect(word.left).toBeCloseTo(
      element("#other .list-row-title").getBoundingClientRect().left,
      0,
    );
    expect(plus.right).toBeLessThan(300);
    // One row, and each takes its own press
    expect(Math.abs(plus.top + plus.height / 2 - (word.top + word.height / 2))).toBeLessThan(1);
    expect(underMiddle(plus)).toBe(element(".new-note"));
    expect(underMiddle(word)).toBe(element(".foot-word"));
  });

  // Where you are is brighter, not boxed: a ground under one row would be a second mark
  it("tells the open note from the others by its words alone", () => {
    mountWide();
    const open = getComputedStyle(element(".list-row--selected .list-row-title"));
    const other = getComputedStyle(element("#other .list-row-title"));

    expect([open.color, open.fontWeight]).toStrictEqual([token("--app-text"), "600"]);
    expect([other.color, other.fontWeight]).toStrictEqual([token("--app-text-muted"), "400"]);
    expect(getComputedStyle(element(".list-row--selected")).backgroundColor).toBe(
      getComputedStyle(element("#other")).backgroundColor,
    );
  });

  // The word stands over whatever the page has at that corner, so the page keeps clear of it
  it.each([
    ["Scrawl's field", 800, SCRAWL_PAGE, ".capture-bar"],
    ["Scrawl's field", 920, SCRAWL_PAGE, ".capture-bar"],
    ["Scrawl's field", 1024, SCRAWL_PAGE, ".capture-bar"],
    // Under 1100px the docked panel has taken the list's place, and the words run to that corner
    ["a note beside its panel", 800, PANEL_PAGE, ".markdown-preview"],
    ["a note beside its panel", 1099, PANEL_PAGE, ".markdown-preview"],
    ["a note with its list tucked", 800, TUCKED_PAGE, ".markdown-preview"],
  ])("keeps %s clear of the word at %ipx", async (_name, width, html, words) => {
    await page.viewport(width, 768);
    mountWide(html);

    expect(meet(element(words), element(".foot-word"))).toBe(false);
  });

  // The line is all there is to see until the pointer is on it
  it("draws no grip on the line at rest", () => {
    mountWide();
    const grip = element(".sheet-grip").getBoundingClientRect();

    expect(getComputedStyle(element(".sheet-grip-bar")).opacity).toBe("0");
    expect(grip.left + grip.width / 2).toBeCloseTo(300, 0);
  });
});

describe("the shell on a phone", () => {
  beforeAll(async () => {
    await import("../index.css");
  });

  afterEach(async () => {
    document.body.innerHTML = "";
    await page.viewport(1280, 800);
  });

  // No bar to reach up for: the page starts at the top edge, and nothing lies over it there
  it("keeps no bar over the page", async () => {
    await page.viewport(390, 800);
    mountPhone();

    expect(element(".app-main").getBoundingClientRect().top).toBeCloseTo(0, 0);
    expect(document.elementFromPoint(370, 20)?.className).toBe("view");
  });

  // R1, R2: where you are is low on the left, the page's one act low on the right, on one line
  it("lays the word and the page's mark on one line at the foot, a thumb's size each", async () => {
    await page.viewport(390, 800);
    mountPhone();

    const word = element(".foot-word").getBoundingClientRect();
    const mark = element(".compose-fab").getBoundingClientRect();

    expect(word.left).toBe(20);
    expect(word.top).toBe(mark.top);
    expect(word.bottom).toBe(mark.bottom);
    expect(word.top).toBeGreaterThan(800 * (2 / 3));
    for (const box of [word, mark]) {
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    // A 24px mark in a 48px box: its edge is on the 20px gutter the text keeps
    expect(390 - mark.right + 12).toBe(20);
  });

  // The controls are told from the writing by their tone alone, so they must not wear a box
  it("draws no box, shadow or ground behind them", async () => {
    await page.viewport(390, 800);
    mountPhone();

    for (const selector of [".foot-word", ".compose-fab"]) {
      const style = getComputedStyle(element(selector));
      expect(style.borderTopWidth).toBe("0px");
      expect(style.boxShadow).toBe("none");
      expect(style.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    }
  });

  // What is written ends at a line, and what is pressed is under it. The rows meet it whole: a
  // fade over it as well would say the same thing twice
  it("parts the foot from the page by one line, edge to edge", async () => {
    await page.viewport(390, 800);
    mountPhone();
    const line = element(".foot-line");

    expect(getComputedStyle(line).borderTopWidth).toBe("1px");
    expect(line.getBoundingClientRect().width).toBe(390);
    expect(getComputedStyle(line, "::before").content).toBe("none");
  });

  // Its ground hides the rows scrolled under it, and a row nobody sees must not open. A stroke
  // up here is the note's sheet (palm-gestures.ts), which asks for the line under the finger too
  it("takes the press beside the word, and leaves the rows over it to the page", async () => {
    await page.viewport(390, 800);
    mountPhone();
    const line = element(".foot-line");
    const word = element(".foot-word").getBoundingClientRect();

    expect(document.elementFromPoint(word.right + 60, word.top + 24)?.closest(".foot-line")).toBe(
      line,
    );
    expect(
      document.elementFromPoint(word.right + 60, line.getBoundingClientRect().top - 8)?.className,
    ).toBe("view");
  });
});

describe("what floats over the app", () => {
  beforeAll(async () => {
    await import("../index.css");
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  // Menus, the palette, pages and the restore button all enter with one movement. If the
  // palette appeared like something that had been there all along, pressing ⌘K and what
  // came up would not connect
  it("rises the palette like every other thing that floats", () => {
    document.body.innerHTML = `<div class="palette-overlay"><div class="palette"></div></div>`;

    const style = getComputedStyle(element(".palette"));

    expect(style.animationName).toBe("mm-rise");
    expect(style.animationDuration).toBe("0.18s");
  });
});

describe("the hint layer", () => {
  beforeAll(async () => {
    await import("../index.css");
  });

  afterEach(() => {
    delete document.documentElement.dataset.hints;
    document.body.innerHTML = "";
  });

  it("draws nothing until the modifier is being held", () => {
    const action = mountAction();

    expect(badge(action)).toBe("none");
  });

  // The badge is a pseudo-element. Not one DOM node is added while it is showing
  it("prints the key from the attribute while the modifier is held", () => {
    const action = mountAction();

    document.documentElement.dataset.hints = "";

    expect(badge(action)).toBe('"⌘N"');
    expect(action.childElementCount).toBe(0);
  });

  /**
   * The collections of the component library (Kobalte) write a row's internal identifier
   * into `data-key`. Menu, list, tab and accordion, four families, all do the same, so
   * excluding by role is not enough: the badge reads only our own attribute name.
   */
  it("draws no badge for the identifier a component library writes", () => {
    document.body.innerHTML = `<div role="menuitem" data-key="item-3">削除</div>
      <div role="option" data-key="hit-7">ノート</div>`;

    document.documentElement.dataset.hints = "";

    expect(badge(element('[role="menuitem"]'))).toBe("none");
    expect(badge(element('[role="option"]'))).toBe("none");
  });
});

/**
 * Only one status popover hangs off the window, over the word at the foot on both widths.
 *
 * The base that hangs it under its anchor (`.popover-anchor { top: 100% }`) cannot be used
 * here. `.app` is the full height of the window, so straight below it is off screen and its
 * `overflow: hidden` cuts it away. Pressing it would change only the state and show nothing.
 */
function mountSyncPopover(): HTMLElement {
  document.body.innerHTML = `
    <div class="app">
      <div class="app-column">
        <main class="app-main"><div class="view"></div></main>
      </div>
      <div class="popover-anchor popover-anchor--sync">
        <div class="popover" style="width: 260px; height: 180px;">sync</div>
      </div>
    </div>`;
  return element(".popover");
}

describe("the sync panel", () => {
  beforeAll(async () => {
    await import("../index.css");
  });

  afterEach(async () => {
    document.body.innerHTML = "";
    await page.viewport(1280, 800);
  });

  // Where the board that led to it stood
  it("opens at the window's foot on a wide window", async () => {
    await page.viewport(1280, 800);
    const rect = mountSyncPopover().getBoundingClientRect();

    expect(rect.left).toBeCloseTo(10, 0);
    expect(rect.bottom).toBeCloseTo(790, 0);
  });

  it("opens inside the window on a phone", async () => {
    await page.viewport(390, 800);
    const rect = mountSyncPopover().getBoundingClientRect();

    expect(rect.top).toBeGreaterThanOrEqual(0);
    expect(rect.bottom).toBeLessThanOrEqual(800);
    expect(rect.left).toBeGreaterThanOrEqual(0);
    expect(rect.right).toBeLessThanOrEqual(390);
  });
});
