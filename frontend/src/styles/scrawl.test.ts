import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { page } from "vitest/browser";

function element(selector: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(selector);
  if (!found) {
    throw new Error(`expected ${selector} to be mounted`);
  }
  return found;
}

const FIELD = `
  <button class="foot-word foot-word--first foot-place">Scrawl</button>
  <div class="foot-slot">
    <div class="capture-bar">
      <textarea class="capture-input" rows="1" placeholder="いま何を記録する？"></textarea>
    </div>
  </div>`;

/** Scrawl over the row at the foot, as the shell and the view draw them together. */
function mountScrawl(entries: number, foot = FIELD): void {
  const rows = Array.from(
    { length: entries },
    (_, i) => `
      <article class="entry">
        <p class="record entry-text long-press">エントリ ${i}</p>
      </article>`,
  ).join("");
  document.body.innerHTML = `
    <div class="app">
      <div class="app-column">
        <main class="app-main">
          <div class="app-route">
            <div class="scrawl">
              <div class="scrawl-scroll">
                <div class="scrawl-column">
                  <section class="day-group">
                    <header class="record-heading"><h2 class="record-heading-label">今日</h2></header>
                    ${rows}
                    <button class="record"><span class="record-words">育った Note</span> <span class="row-side">Note</span></button>
                  </section>
                </div>
              </div>
            </div>
            <div class="foot-line foot-row">${foot}</div>
          </div>
        </main>
      </div>
    </div>`;
}

/** The colour of a line between two things, as the browser reads it back. */
function rule(): string {
  const probe = document.createElement("div");
  probe.style.color = "var(--app-rule)";
  document.body.append(probe);
  const { color } = getComputedStyle(probe);
  probe.remove();
  return color;
}

const WIDTHS = [
  ["a phone", 390, 20],
  ["a wide window", 1280, 320],
] as const;

describe("Scrawl's page", () => {
  beforeAll(async () => {
    await import("../index.css");
  });

  afterEach(async () => {
    document.body.innerHTML = "";
    await page.viewport(1280, 800);
  });

  // The day, a line of Scrawl and a Note among them begin at one edge; which kind the Note is
  // stands in the column at the other
  it.each(WIDTHS)("starts every word at one left edge on %s", async (_name, width, left) => {
    await page.viewport(width, 800);
    mountScrawl(3);
    const starts = [...document.querySelectorAll(".record-heading-label, .record")].map(
      (one) => one.getBoundingClientRect().left,
    );
    const kind = element(".row-side").getBoundingClientRect();
    const column = element(".day-group").getBoundingClientRect();

    expect(new Set(starts)).toStrictEqual(new Set([left]));
    expect([kind.left, kind.right]).toStrictEqual([column.right - 48, column.right]);
  });

  // The page ends where the row at the foot begins, so no record is ever under it
  it.each(WIDTHS)("scrolls the last record clear of the foot on %s", async (_name, width) => {
    await page.viewport(width, 800);
    mountScrawl(60);
    const scroll = element(".scrawl-scroll");
    scroll.scrollTop = scroll.scrollHeight;

    const last = [...document.querySelectorAll<HTMLElement>(".record")].at(-1);
    const foot = element(".foot-line").getBoundingClientRect();

    expect(last?.getBoundingClientRect().bottom).toBeLessThanOrEqual(foot.top);
    expect([foot.left, foot.right, foot.bottom]).toStrictEqual([0, width, 800]);
  });

  // The day is short and its records are all one tone, so the line after it is what parts it
  // from the day before. It takes no height: the records stay as close as they were
  it("runs a line from the day to the column's edge", async () => {
    await page.viewport(390, 800);
    mountScrawl(3);
    const heading = element(".record-heading").getBoundingClientRect();
    const label = element(".record-heading-label").getBoundingClientRect();
    const line = getComputedStyle(element(".record-heading"), "::after");

    expect(line.height).toBe("1px");
    expect(label.right + 14 + Number.parseFloat(line.width)).toBeCloseTo(heading.right, 0);
    expect(line.backgroundColor).toBe(rule());
  });

  // The long press that turns selection off is a finger's gesture, and `lib/long-press.ts`
  // ignores the mouse. With a mouse the record could be neither dragged over nor copied,
  // and ⌘A skipped every record on the page
  it("lets a mouse select a record's text", () => {
    mountScrawl(1);
    const mouse = globalThis.matchMedia("(hover: hover) and (pointer: fine)").matches;

    expect(mouse).toBe(true);
    expect(getComputedStyle(element(".entry-text")).userSelect).toBe("text");
  });
});

describe("the field at the foot", () => {
  beforeAll(async () => {
    await import("../index.css");
    await page.viewport(390, 800);
  });

  afterEach(async () => {
    document.body.innerHTML = "";
    await page.viewport(390, 800);
  });

  // The word stands where it does on every other screen; the field takes the room after it
  it("stands after the word, on the word's own line", () => {
    mountScrawl(3);
    const word = element(".foot-word").getBoundingClientRect();
    const field = element(".capture-input").getBoundingClientRect();

    expect(word.left).toBe(20);
    expect(field.left).toBeGreaterThan(word.right);
    expect(field.right).toBe(370);
    expect([field.top, field.bottom]).toStrictEqual([word.top, word.bottom]);
  });

  // With something to send, "record" is said where the place was, so nothing appears at the
  // right and the words being typed do not move
  it("says record where the place was, without moving the field", () => {
    mountScrawl(3);
    const word = element(".foot-place").getBoundingClientRect();
    const field = element(".capture-input").getBoundingClientRect();

    element(".capture-bar").insertAdjacentHTML(
      "afterbegin",
      `<button class="foot-word foot-word--first capture-send">記録する</button>`,
    );

    expect(getComputedStyle(element(".foot-place")).display).toBe("none");
    expect(element(".capture-send").getBoundingClientRect().left).toBe(word.left);
    expect(element(".capture-input").getBoundingClientRect().left).toBe(field.left);
  });

  // A mouse has no stroke that brings the column, and a draft may wait here for days: the ‹ that
  // calls it stays, and only the word after it becomes "record"
  it("keeps the way to the column beside record on a wide window", async () => {
    await page.viewport(1280, 800);
    mountScrawl(3);
    const place = element(".foot-place");
    place.innerHTML = `<span class="icon" style="display: inline-flex; width: 18px; height: 18px"></span>Scrawl`;
    const before = element(".foot-place .icon").getBoundingClientRect();
    const field = element(".capture-input").getBoundingClientRect();

    element(".capture-bar").insertAdjacentHTML(
      "afterbegin",
      `<button class="foot-word foot-word--first capture-send">記録する</button>`,
    );

    const mark = element(".foot-place .icon").getBoundingClientRect();
    const send = element(".capture-send").getBoundingClientRect();
    expect(mark.left).toBe(before.left);
    expect(document.elementFromPoint(mark.left + 9, mark.top + 9)?.closest("button")).toBe(place);
    expect(document.elementFromPoint(send.left + 1, send.top + 22)).toBe(element(".capture-send"));
    // As far from the mark as the name was, with nothing of the name left between them
    expect(send.left - mark.right).toBeCloseTo(8 - 6, 0);
    expect(element(".capture-input").getBoundingClientRect().left).toBe(field.left);
  });

  // A wrapped question would make the resting field two lines tall beside the word
  it("keeps the question on one line at rest", () => {
    mountScrawl(3);
    const input = element(".capture-input") as HTMLTextAreaElement;
    const resting = input.getBoundingClientRect().height;

    input.placeholder = "What's on your mind? And a few more words to be sure it does not fit";

    expect(input.getBoundingClientRect().height).toBe(resting);
    expect(resting).toBe(44);
  });

  // A draft grows upward: the word stays on the line it was on
  it("grows up from the word's line", () => {
    mountScrawl(3);
    const word = element(".foot-word").getBoundingClientRect();
    const input = element(".capture-input") as HTMLTextAreaElement;

    input.value = "1\n2\n3\n4";

    expect(element(".foot-word").getBoundingClientRect().top).toBe(word.top);
    expect(input.getBoundingClientRect().top).toBeLessThan(word.top);
    expect(input.getBoundingClientRect().bottom).toBe(word.bottom);
  });

  // Where the keyboard leaves the page its height, the row rides on top of it, and the page
  // gives way: the newest record is not under the keyboard
  it("lifts over the keyboard by the inset it is handed", () => {
    mountScrawl(3);
    const line = element(".foot-line");
    const resting = line.getBoundingClientRect().bottom;

    document.documentElement.style.setProperty("--keyboard-lift", "300px");

    expect(resting - line.getBoundingClientRect().bottom).toBe(300);
    expect(element(".scrawl").getBoundingClientRect().bottom).toBe(
      line.getBoundingClientRect().top,
    );
    document.documentElement.style.removeProperty("--keyboard-lift");
  });
});
