import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { page } from "vitest/browser";

/**
 * While a finger slides the writing away (61), the page to be read must be drawn under it, where
 * the words it has will be: the finger moves the page being written, and shows the other in the
 * gap it leaves. Without it the gap was empty and dark for the whole slide.
 */

const READING_UNDER_WRITING = `
  <div class="app">
    <div class="app-column">
      <main class="app-main">
        <div class="workspace">
          <div class="detail-peek" aria-hidden="true">
            <h1 class="note-title-view">短いメモ</h1>
            <div class="markdown-preview"><p>本文</p></div>
          </div>
          <div class="detail-pane palm-lifted" style="transform: translateX(130px)">
            <div class="detail-panes"><div class="detail-body"><p>本文</p></div></div>
          </div>
        </div>
      </main>
    </div>
  </div>`;

/** Which of the two pages is drawn at `x`. */
const pageAt = (x: number): Element | null | undefined =>
  document.elementFromPoint(x, 300)?.closest(".detail-peek, .detail-pane");

function element(selector: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(selector);
  if (!found) {
    throw new Error(`expected ${selector} to be mounted`);
  }
  return found;
}

describe("the page under one being slid away", () => {
  beforeAll(async () => {
    await import("../index.css");
    await import("./workspace.css");
    await page.viewport(390, 844);
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("is drawn across the screen, its words on the edge they are read at", () => {
    document.body.innerHTML = READING_UNDER_WRITING;
    const under = element(".detail-peek").getBoundingClientRect();

    expect([under.width, under.height]).toStrictEqual([390, 844]);
    expect(element(".detail-peek .note-title-view").getBoundingClientRect().left).toBe(20);
  });

  it("is seen in the gap the page over it leaves, and nowhere else", () => {
    document.body.innerHTML = READING_UNDER_WRITING;

    expect([pageAt(40), pageAt(300)]).toStrictEqual([
      element(".detail-peek"),
      element(".detail-pane"),
    ]);
  });
});
