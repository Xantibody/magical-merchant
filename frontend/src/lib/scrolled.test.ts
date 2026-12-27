import { describe, it, expect, afterEach } from "vitest";
import { watchScrolled } from "./scrolled";

/** A scroller 100px square whose content is `width` × `height`, somewhere under a watched root. */
function scroller(width: number, height: number): HTMLElement {
  document.body.innerHTML = `<div id="root"><section>
    <div id="page" style="width: 100px; height: 100px; overflow: auto">
      <div style="width: ${width}px; height: ${height}px"></div>
    </div>
  </section></div>`;
  return document.querySelector("#page") as HTMLElement;
}

describe("watchScrolled", () => {
  let stop: (() => void) | undefined;

  const watch = (): void => {
    stop = watchScrolled(document.querySelector("#root") as HTMLElement);
  };

  afterEach(() => {
    stop?.();
    document.body.innerHTML = "";
  });

  it("marks a page that has left its top, until it is back there", async () => {
    const page = scroller(50, 1000);
    watch();

    page.scrollTop = 40;
    await expect.poll(() => page.dataset.scrolled).toBeDefined();

    page.scrollTop = 0;
    await expect.poll(() => page.dataset.scrolled).toBeUndefined();
  });

  // A row of chips has no top to fade at
  it("leaves a row that scrolls sideways alone", async () => {
    const row = scroller(1000, 20);
    watch();
    let scrolled = false;
    row.addEventListener("scroll", () => {
      scrolled = true;
    });

    row.scrollLeft = 40;
    await expect.poll(() => scrolled).toBe(true);

    expect(row.dataset.scrolled).toBeUndefined();
  });
});
