import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { renderDiffBlock } from "../lib/diff-block";

/**
 * A diff row says whether it was added or removed through its background. If the row's
 * colour stops at the width of the code and does not reach the pre's padding, the coloured
 * band floats inside the block and it can no longer be read where one row ends.
 */
function element(selector: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(selector);
  if (!found) {
    throw new Error(`expected ${selector} to be mounted`);
  }
  return found;
}

function mountDiff(code: string): void {
  document.body.innerHTML = `
    <div class="detail-pane">
      <div class="detail-body">
        <div class="markdown-preview">${renderDiffBlock(code)}</div>
      </div>
    </div>`;
}

describe("diff rows in the preview", () => {
  beforeAll(async () => {
    await import("../index.css");
    await import("./workspace.css");
    await import("./markdown-preview.css");
  });

  afterEach(() => {
    document.body.innerHTML = "";
    delete document.documentElement.dataset.theme;
  });

  it("bleeds the row background out to both edges of the code block", () => {
    mountDiff("+added\n");

    const row = element(".diff-add").getBoundingClientRect();
    const pre = element("pre").getBoundingClientRect();

    expect(row.width).toBeCloseTo(pre.width, 0);
    expect(row.left).toBeCloseTo(pre.left, 0);
  });

  // If a `color-mix` operand is missing, the background falls through as transparent
  it("tints the row from the status tokens", () => {
    mountDiff("+added\n-removed\n");

    expect(getComputedStyle(element(".diff-add")).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
    expect(getComputedStyle(element(".diff-del")).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
  });

  // `color-mix` is used so that one declaration gives a strength suited to both the light
  // and the dark ground. Back at a fixed colour, green and red float on the dark theme's black
  it("follows the theme without a second rule", () => {
    mountDiff("+added\n");
    const light = getComputedStyle(element(".diff-add")).backgroundColor;

    document.documentElement.dataset.theme = "dark";

    expect(getComputedStyle(element(".diff-add")).backgroundColor).not.toBe(light);
  });
});

/**
 * The word that copies it stays at the top right of the block. A code block shows a long line by
 * scrolling sideways, so if the word flowed with its contents, it would leave the screen the
 * moment the reader scrolled to the part they want to read.
 */
const LONG_LINE = "const answer = 1;".padEnd(400, "-");

/** The word as markdown.ts attaches it to a code block */
const COPY = '<button type="button" class="code-copy">コピー</button>';

function mountCodeBlock(copy: string): void {
  document.body.innerHTML = `
    <div class="detail-pane">
      <div class="detail-body">
        <div class="markdown-preview" style="width: 320px">
          <pre class="shiki"><code>${LONG_LINE}</code>${copy}</pre>
        </div>
      </div>
    </div>`;
}

describe("the word that copies a block of code", () => {
  beforeAll(async () => {
    await import("../index.css");
    await import("./workspace.css");
    await import("./markdown-preview.css");
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("stays inside the visible block when the code is scrolled sideways", () => {
    mountCodeBlock(COPY);
    const pre = element("pre");
    const code = element("pre code");

    // Scroll both, so that "scrolled right" holds whichever one is the scroll box
    pre.scrollLeft = pre.scrollWidth;
    code.scrollLeft = code.scrollWidth;

    // There is length to scroll sideways at all (at 0 here, the rest checks nothing)
    expect(Math.max(pre.scrollLeft, code.scrollLeft)).toBeGreaterThan(0);
    const copy = element(".code-copy").getBoundingClientRect();
    const block = pre.getBoundingClientRect();
    expect(copy.right).toBeLessThanOrEqual(block.right);
    expect(copy.left).toBeGreaterThan(block.left);
  });

  it("is not there until the pointer or the keyboard comes to it", () => {
    mountCodeBlock(COPY);
    const copy = element(".code-copy");

    expect(getComputedStyle(copy).pointerEvents).toBe("none");

    copy.focus({ focusVisible: true } as FocusOptions);

    expect(getComputedStyle(copy).pointerEvents).toBe("auto");
  });

  // It does not change the height of the page. A block whose height differs between the editor
  // and reading shifts the body (#168)
  it("adds nothing to the height of the block it sits in", () => {
    mountCodeBlock(COPY);
    const withCopy = element("pre").getBoundingClientRect().height;

    mountCodeBlock("");

    expect(element("pre").getBoundingClientRect().height).toBe(withCopy);
  });
});

describe("links in the preview", () => {
  beforeAll(async () => {
    await import("../index.css");
    await import("./markdown-preview.css");
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  // The same link is a tinted title in Scrawl, in the search and while writing; a line under it
  // here alone would make it read as something else
  it("draws a link to a Note as everywhere else, and underlines only a link out of the app", () => {
    document.body.innerHTML = `
      <p class="outside"><a class="note-link" href="#">短いメモ</a></p>
      <div class="markdown-preview">
        <p><a class="note-link inside" href="#">短いメモ</a> <a class="out" href="https://example.com">外</a></p>
      </div>`;

    const line = (selector: string): string =>
      getComputedStyle(element(selector)).textDecorationLine;

    expect(line(".inside")).toBe(line(".outside .note-link"));
    expect(line(".out")).toBe("underline");
  });
});
