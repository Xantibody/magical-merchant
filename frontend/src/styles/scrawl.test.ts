import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { page } from "vitest/browser";

/**
 * The delete bar floats over Scrawl while selecting. If the scroll area's bottom padding is
 * thinner than the bar, the bottom entry cannot be reached to be selected at all.
 */
function mountScrawl(entries: number): void {
  const rows = Array.from(
    { length: entries },
    (_, i) => `
      <article class="swipe-row"><div class="entry swipe-face">
        <span class="entry-time">0${i}:00</span>
        <span class="entry-rail"><span class="entry-rail-line"></span><span class="entry-rail-dot"></span></span>
        <div class="entry-body"><p class="entry-text">エントリ ${i}</p></div>
      </div></article>`,
  ).join("");

  document.body.innerHTML = `
    <div class="app">
      <main class="app-main">
        <div class="scrawl scrawl--selecting">
          <div class="scrawl-scroll">
            <div class="scrawl-column">
              <section class="day-group" data-day="2026-08-05">
                <header class="day-heading"><h2 class="day-heading-label">今日</h2></header>
                ${rows}
              </section>
            </div>
          </div>
          <div class="capture-dock">
            <div class="select-bar"><span class="select-bar-label">2 件</span></div>
          </div>
        </div>
      </main>
    </div>`;
}

function element(selector: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(selector);
  if (!found) {
    throw new Error(`expected ${selector} to be mounted`);
  }
  return found;
}

describe("scrawl under the floating delete bar", () => {
  beforeAll(async () => {
    await import("../index.css");
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("lets the last entry scroll clear of the delete bar", () => {
    mountScrawl(60);
    const scroll = element(".scrawl-scroll");
    scroll.scrollTop = scroll.scrollHeight;

    const lastEntry = [...document.querySelectorAll<HTMLElement>(".entry")].at(-1);
    const dockTop = element(".capture-dock").getBoundingClientRect().top;

    expect(lastEntry?.getBoundingClientRect().bottom).toBeLessThanOrEqual(dockTop);
  });

  it("keeps the delete bar inside the scrawl", () => {
    mountScrawl(3);

    const scrawl = element(".scrawl").getBoundingClientRect();
    const dock = element(".capture-dock").getBoundingClientRect();

    expect(dock.bottom).toBeLessThanOrEqual(scrawl.bottom + 0.5);
    expect(dock.top).toBeGreaterThanOrEqual(scrawl.top);
  });

  // A day's heading stands over its own rows, so one scrolled to the foot meets the bar there
  it("stays over a day's heading that passes under it", () => {
    mountScrawl(60);
    const bar = element(".select-bar").getBoundingClientRect();
    const heading = element(".day-heading");
    heading.style.position = "relative";
    heading.style.top = "0";
    heading.style.top = `${bar.top - heading.getBoundingClientRect().top}px`;

    const middle = { x: bar.left + bar.width / 2, y: bar.top + bar.height / 2 };
    const onTop = document.elementFromPoint(middle.x, middle.y);

    expect(onTop?.closest(".select-bar")).not.toBeNull();
  });

  // Short body or long, the three columns of time, rail and body stay aligned
  it("lines the entries up on one rail", () => {
    mountScrawl(3);
    const rails = [...document.querySelectorAll<HTMLElement>(".entry-rail-dot")].map(
      (dot) => dot.getBoundingClientRect().left,
    );

    expect(new Set(rails).size).toBe(1);
  });
});

describe("scrawl record text", () => {
  beforeAll(async () => {
    await import("../index.css");
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  // The long press that turns selection off is a finger's gesture, and `lib/long-press.ts`
  // ignores the mouse. With a mouse the record could be neither dragged over nor copied,
  // and ⌘A skipped every record on the page
  it("lets a mouse select a record's text", () => {
    document.body.innerHTML = `<p class="entry-text long-press">ベガのラッシュ止まらん</p>`;
    const mouse = globalThis.matchMedia("(hover: hover) and (pointer: fine)").matches;

    expect(mouse).toBe(true);
    expect(getComputedStyle(element(".entry-text")).userSelect).toBe("text");
  });
});

/**
 * Lay out the days with a promotion link, and under them the band of digest and tags, so
 * the separations show.
 */
function mountChrome(): void {
  document.body.innerHTML = `
    <div class="scrawl">
      <div class="scrawl-scroll">
        <div class="scrawl-column">
          <section class="day-group">
            <header class="day-heading"><h2 class="day-heading-label">今日</h2></header>
            <article class="swipe-row"><div class="entry swipe-face">
              <div class="entry-body">
                <p class="entry-text">ベガのラッシュ止まらん</p>
                <div class="entry-notes">
                  <span class="origin-chip">
                    <button class="origin-chip-open" type="button">SF6 ベガ対策メモ</button>
                  </span>
                </div>
              </div>
            </div></article>
          </section>
          <section class="day-group">
            <header class="day-heading"><h2 class="day-heading-label">昨日</h2></header>
          </section>
        </div>
      </div>
      <div class="scrawl-composer">
        <div class="scrawl-head">
          <div class="scrawl-band">
            <section class="digest-line">
              <span>4日で12件</span>
              <button class="digest-year-ago" type="button">1年前の今日</button>
              <button class="icon-button digest-close" type="button">x</button>
            </section>
            <div class="tag-filter">
              <div class="tag-filter-chips">
                <button class="tag-chip" type="button">#SF6</button>
                <button class="tag-chip" type="button">#CognitiveBias</button>
                <button class="tag-chip" type="button">#design</button>
                <button class="tag-chip" type="button">#perf</button>
                <button class="tag-chip" type="button">#sync</button>
                <button class="tag-chip" type="button">#fgc</button>
              </div>
            </div>
          </div>
          <button class="icon-button" type="button">cal</button>
        </div>
      </div>
    </div>`;
}

/** S4: the band is one row a chip high; a second line of chips or of digest would exceed it. */
const ONE_ROW = 44;

const TRANSPARENT = "rgba(0, 0, 0, 0)";

describe("scrawl chrome", () => {
  beforeAll(async () => {
    await import("../index.css");
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  // Giving the weekly summary a border and a ground adds one more box on top of the reading
  it("prints the weekly digest as words in the band, not a card", () => {
    mountChrome();
    const style = getComputedStyle(element(".digest-line"));

    expect(style.backgroundColor).toBe(TRANSPARENT);
    expect(style.borderTopWidth).toBe("0px");
  });

  // The week and the tags share one row and scroll sideways instead of wrapping
  it("keeps the week and the tags to one sideways-scrolling row", () => {
    mountChrome();
    const band = element(".scrawl-band");
    band.style.maxWidth = "240px";

    expect(element(".scrawl-head").getBoundingClientRect().height).toBeLessThanOrEqual(ONE_ROW);
    expect(band.scrollWidth).toBeGreaterThan(band.clientWidth);
    expect(getComputedStyle(band).overflowX).toBe("auto");
  });

  // S5: the day in view stays readable while its records scroll under it
  it("sticks the day heading to the top edge of the scroll area", () => {
    mountChrome();
    const scroll = element(".scrawl-scroll");
    scroll.style.flex = "none";
    scroll.style.height = "120px";
    const today = element(".day-group .entry");
    today.style.height = "600px";

    scroll.scrollTop = 300;

    const heading = element(".day-group .day-heading").getBoundingClientRect();
    expect(heading.top).toBeCloseTo(scroll.getBoundingClientRect().top, 0);
  });

  // A rule where heading size and spacing already suffice doubles the signal for a break
  it("separates one day from the next with space alone", () => {
    mountChrome();
    const second = element(".day-group + .day-group .day-heading");

    expect(getComputedStyle(second).borderTopWidth).toBe("0px");
  });

  // Nothing is filtered here, so no chip is filled. Each stands on its border alone
  it("leaves the tag chips as outlines", () => {
    mountChrome();

    expect(getComputedStyle(element(".tag-chip")).backgroundColor).toBe(TRANSPARENT);
  });

  // A promoted note is one more line of the body. A rounded border makes it an island of controls
  it("hangs the promoted note under the entry as a plain line", () => {
    mountChrome();
    const chip = element(".origin-chip");

    const style = getComputedStyle(chip);

    expect(style.backgroundColor).toBe(TRANSPARENT);
    expect(style.borderTopWidth).toBe("0px");
  });
});

/** One entry with its hidden promote button, as ScrawlEntry draws it. */
function mountEntry(): void {
  document.body.innerHTML = `
    <article class="swipe-row"><div class="entry swipe-face">
      <div class="entry-body">
        <p class="entry-text">ベガのラッシュ止まらん</p>
        <div class="entry-actions">
          <button class="icon-button entry-action" type="button">Note にする</button>
        </div>
      </div>
    </div></article>`;
}

/**
 * The `display` the stylesheets give `target` inside `@media <condition>`, read off the CSSOM.
 *
 * AIDEV-NOTE: not an emulated phone. On the CI's Linux Chromium, turning
 * Emulation.setTouchEmulationEnabled off left `(hover: none)` matching, so every later test
 * in the page ran without hover; Emulation.setEmulatedMedia has no `hover` feature at all.
 */
function displayUnder(condition: string, target: Element): string | undefined {
  const rules: CSSRule[] = [];
  for (const sheet of document.styleSheets) {
    for (const outer of sheet.cssRules) {
      if (outer instanceof CSSMediaRule && outer.conditionText === condition) {
        rules.push(...outer.cssRules);
      }
    }
  }
  const own = rules.find(
    (inner): inner is CSSStyleRule =>
      inner instanceof CSSStyleRule && target.matches(inner.selectorText),
  );
  return own?.style.display;
}

describe("the promote button on an entry", () => {
  beforeAll(async () => {
    await import("../index.css");
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  // Hidden by opacity alone it still took a tap at the entry's top right and opened the
  // promote dialog. A long press is the way in on touch
  it("is not there to tap on a screen without hover", () => {
    mountEntry();

    expect(displayUnder("(hover: none)", element(".entry-actions"))).toBe("none");
  });

  // The way in on desktop, shown on hover and on keyboard focus
  it("stays in the layout where there is hover", () => {
    mountEntry();

    expect(matchMedia("(hover: hover)").matches).toBe(true);
    expect(getComputedStyle(element(".entry-actions")).display).not.toBe("none");
  });
});

/** The colour of a line between two things, as the browser reads it back. */
function rule(): string {
  const probe = document.createElement("div");
  probe.style.color = "var(--app-rule)";
  document.body.append(probe);
  const { color } = getComputedStyle(probe);
  probe.remove();
  return color;
}

/**
 * A phone's Scrawl: the list, then the shell's line at its foot with the field carried onto it,
 * as AppLayout and Scrawl draw them together.
 */
function mountDock(entries: number): void {
  const rows = Array.from(
    { length: entries },
    (_, i) =>
      `<article class="swipe-row"><div class="entry swipe-face"><div class="entry-body"><p class="entry-text">エントリ ${i}</p></div></div></article>`,
  ).join("");
  document.body.innerHTML = `
    <div class="app">
      <div class="app-column">
        <main class="app-main">
          <div class="app-route">
            <div class="scrawl">
              <div class="scrawl-scroll"><div class="scrawl-column">${rows}</div></div>
            </div>
            <div class="foot-line">
              <button class="foot-word">Scrawl</button>
              <div class="foot-slot">
                <div class="scrawl-dock">
                  <div class="capture-bar">
                    <textarea class="capture-input" rows="1" placeholder="いま何を記録する？"></textarea>
                    <button class="capture-send">送</button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>`;
}

describe("Scrawl's field on the line at a phone's foot", () => {
  beforeAll(async () => {
    await import("../index.css");
    await page.viewport(390, 844);
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  afterAll(async () => {
    await page.viewport(1280, 800);
  });

  // The word stands where it does on every other screen; the field takes the room after it
  it("sets the field after the word, on the word's own line", () => {
    mountDock(3);
    const word = element(".foot-word").getBoundingClientRect();
    const field = element(".capture-bar").getBoundingClientRect();

    expect(word.left).toBe(20);
    expect(field.left).toBeGreaterThan(word.right);
    expect(field.top).toBe(word.top);
    expect(field.bottom).toBe(word.bottom);
  });

  // The day is short and its records are all one tone, so the line after it is what parts it
  // from the day before. It takes no height: the records stay as close as they were
  it("runs a line from the day to the page's edge", () => {
    mountDock(3);
    element(".scrawl-column").insertAdjacentHTML(
      "afterbegin",
      `<section class="day-group"><header class="day-heading day-heading--quiet"><h2 class="day-heading-label">今日</h2></header></section>`,
    );
    const heading = element(".day-heading");
    const label = element(".day-heading-label").getBoundingClientRect();
    const line = getComputedStyle(heading, "::after");

    expect(line.height).toBe("1px");
    expect(label.right + 14 + Number.parseFloat(line.width)).toBeCloseTo(370, 0);
    expect(line.backgroundColor).toBe(rule());
  });

  // The question in it says it is a field. A box round it would be the one box on the screen
  it("draws no box round the field", () => {
    mountDock(3);
    const style = getComputedStyle(element(".capture-bar"));

    expect(style.borderTopWidth).toBe("0px");
    expect(style.backgroundColor).toBe("rgba(0, 0, 0, 0)");
  });

  it("shows no send until there is something to send", () => {
    mountDock(3);
    const send = element(".capture-send") as HTMLButtonElement;
    send.disabled = true;
    expect(getComputedStyle(send).visibility).toBe("hidden");

    send.disabled = false;

    expect(getComputedStyle(send).visibility).toBe("visible");
  });

  // A wrapped question would make the resting field two lines tall beside the word
  it("keeps the field's question on one line at rest", () => {
    mountDock(3);
    const input = element(".capture-input") as HTMLTextAreaElement;
    input.placeholder = "What's on your mind? And a few more words to be sure";

    expect(input.getBoundingClientRect().height).toBeCloseTo(
      Number.parseFloat(getComputedStyle(input).lineHeight),
      0,
    );
  });

  // A draft grows upward: the word stays on the line it was on
  it("grows the field up from the word's line", () => {
    mountDock(3);
    const resting = element(".foot-word").getBoundingClientRect();
    const input = element(".capture-input") as HTMLTextAreaElement;
    input.value = "1\n2\n3\n4";

    expect(element(".foot-word").getBoundingClientRect().top).toBe(resting.top);
    expect(element(".capture-bar").getBoundingClientRect().top).toBeLessThan(resting.top);
  });

  // The line lies over the list, so the list keeps room under its last record for it
  it("leaves no record under the line", () => {
    mountDock(60);
    const scroll = element(".scrawl-scroll");
    scroll.scrollTop = scroll.scrollHeight;

    const last = [...document.querySelectorAll<HTMLElement>(".entry")].at(-1);

    expect(last?.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      element(".foot-line").getBoundingClientRect().top,
    );
  });

  // Where the keyboard leaves the page its height, the line rides on top of it
  it("lifts the line over the keyboard by the inset it is handed", () => {
    mountDock(3);
    const line = element(".foot-line");
    const resting = line.getBoundingClientRect().bottom;

    line.style.setProperty("--keyboard-lift", "300px");

    expect(resting - line.getBoundingClientRect().bottom).toBe(300);
  });
});
