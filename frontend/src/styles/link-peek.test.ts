import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { page } from "vitest/browser";

/**
 * A linked note (88) is raised over the one being read on the sheet everything called up is on.
 * Its text has the column it will have once it is opened, and some of the page it was called from
 * stays in sight over it, however long it is.
 */

const LONG = "<p>長い本文がここに続いて、行の終わりまで届く。</p>".repeat(60);

const NOTE_WITH_PEEK = `
  <div class="app">
    <div class="app-column">
      <main class="app-main">
        <div class="workspace workspace--detail">
          <div class="detail-pane">
            <div class="detail-panes">
              <div class="detail-body"><div class="markdown-preview"><p>本文</p></div></div>
            </div>
          </div>
          <div class="foot-sheet-layer">
            <section class="foot-sheet foot-sheet--full">
              <div class="foot-sheet-body">
                <article class="link-peek">
                  <h2 class="link-peek-title">短いメモ</h2>
                  <div class="markdown-preview peeked">${LONG}</div>
                </article>
              </div>
              <div class="foot-row"><button class="foot-word foot-word--first">閉じる</button></div>
            </section>
          </div>
        </div>
      </main>
    </div>
  </div>`;

function box(selector: string): DOMRect {
  const found = document.querySelector(selector);
  if (!found) {
    throw new Error(`expected ${selector} to be mounted`);
  }
  return found.getBoundingClientRect();
}

describe.each([
  ["a phone", 390, 844],
  ["a wide window", 1280, 800],
])("a linked note raised on %s", (_name, width, height) => {
  beforeAll(async () => {
    await import("../index.css");
    await import("./workspace.css");
    await page.viewport(width, height);
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  async function mount(): Promise<void> {
    document.body.innerHTML = NOTE_WITH_PEEK;
    await Promise.all(document.getAnimations().map((animation) => animation.finished));
  }

  it("has the column its text will have when it is opened", async () => {
    await mount();

    expect(box(".peeked").left).toBeCloseTo(box(".detail-body .markdown-preview").left, 0);
    expect(box(".link-peek-title").left).toBeCloseTo(box(".peeked").left, 0);
  });

  it("leaves a third of the page in sight, and its way out", async () => {
    await mount();

    expect(box(".foot-sheet").top).toBeGreaterThan(height * 0.3);
    expect(box(".foot-word").bottom).toBeLessThanOrEqual(height);
  });
});
