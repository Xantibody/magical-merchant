import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { page } from "vitest/browser";

/**
 * Clicking the preview swaps it for the editor in place. If the position or size of a
 * character differs at all, the body visibly shifts and the premise "put the cursor on the
 * character at the clicked point" breaks too. Build the same body in both DOMs and compare
 * the geometry of every block.
 */

/**
 * Build the same body in the DOM each surface actually emits.
 * - Code block: in the preview Shiki emits it as `pre.shiki`
 * - Table: markdown-it puts the header row in `thead` and the text directly in the cell.
 *   Milkdown (prosemirror-tables) has only `tbody`, the header row is
 *   `tr[data-is-header]`, and a cell's contents are paragraphs
 */
function bodyBlocks(surface: "preview" | "editor"): string {
  const preClass = surface === "preview" ? "shiki" : "";
  const table =
    surface === "preview"
      ? "<table><thead><tr><th>見出し</th><th>値</th></tr></thead>" +
        "<tbody><tr><td>a</td><td>b</td></tr></tbody></table>"
      : '<table><tbody><tr data-is-header="true"><th><p>見出し</p></th><th><p>値</p></th></tr>' +
        "<tr><td><p>a</p></td><td><p>b</p></td></tr></tbody></table>";
  return `
  <p>一段目の本文。</p>
  <h2>見出し</h2>
  <p>二段目の本文。</p>
  <pre class="${preClass}"><code>const a = 1;</code></pre>
  <blockquote><p>引用</p></blockquote>
  ${table}
  <p>結び。</p>`;
}

const BLOCK_SELECTORS = [
  ":scope > p:nth-of-type(1)",
  ":scope > h2",
  ":scope > p:nth-of-type(2)",
  ":scope > pre",
  ":scope > blockquote",
  ":scope > table",
  ":scope > table th:nth-of-type(2)",
  ":scope > table td:nth-of-type(1)",
  ":scope > p:nth-of-type(3)",
];

const SVG = '<svg viewBox="0 0 200 100" width="200" height="100"></svg>';

function preview(blocks: string): string {
  return `<div class="markdown-preview">${blocks}</div>`;
}

/** ProseMirror writes its blocks with no whitespace between them, unlike markdown-it */
function editor(blocks: string): string {
  return `
    <div class="milkdown-editor">
      <div class="milkdown">
        <div class="ProseMirror editor" contenteditable="true">${blocks.trim().replaceAll(/>\s+</gu, "><")}</div>
      </div>
    </div>`;
}

function element(selector: string, root: ParentNode = document): HTMLElement {
  const found = root.querySelector<HTMLElement>(selector);
  if (!found) {
    throw new Error(`expected ${selector} to be mounted`);
  }
  return found;
}

function mountDetail(body: string, view: "editor" | "mindmap" | "preview" = "editor"): HTMLElement {
  document.body.innerHTML = `
    <div class="app">
      <main class="app-main">
        <div class="workspace workspace--detail">
          <div class="detail-pane">
            <input class="note-title-input" value="タイトル" />
            <div class="detail-body" data-view="${view}">${body}</div>
          </div>
        </div>
      </main>
    </div>`;
  return element(".detail-body");
}

/** The block container: .markdown-preview for the preview, .ProseMirror for the editor */
function blockRoot(body: HTMLElement): HTMLElement {
  return body.querySelector<HTMLElement>(".ProseMirror") ?? element(".markdown-preview", body);
}

interface Geometry {
  left: number;
  width: number;
  top: number;
  fontSize: string;
  lineHeight: string;
  fontStyle: string;
  backgroundColor: string;
}

/** Round away the sub-pixel jitter */
function round(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Positions are relative to the top left of the body area */
function geometry(target: HTMLElement, body: HTMLElement): Geometry {
  const rect = target.getBoundingClientRect();
  const origin = body.getBoundingClientRect();
  const style = getComputedStyle(target);
  return {
    left: round(rect.left - origin.left),
    width: round(rect.width),
    top: round(rect.top - origin.top),
    fontSize: style.fontSize,
    lineHeight: style.lineHeight,
    fontStyle: style.fontStyle,
    backgroundColor: style.backgroundColor,
  };
}

/** getComputedStyle is a live reference, so copy the values out before the next DOM is built */
function captionType(target: HTMLElement): Record<string, string> {
  const style = getComputedStyle(target);
  return { fontSize: style.fontSize, color: style.color, marginTop: style.marginTop };
}

function measureBlocks(
  body: string,
  view?: "editor" | "mindmap" | "preview",
): Record<string, Geometry> {
  const detail = mountDetail(body, view);
  const root = blockRoot(detail);
  return Object.fromEntries(
    BLOCK_SELECTORS.map((selector) => [selector, geometry(element(selector, root), detail)]),
  );
}

describe("note body: preview and editor draw the same page", () => {
  beforeAll(async () => {
    await import("../index.css");
    // These are not in index.css (they load with the lazy view), so import them explicitly
    await import("./workspace.css");
    await import("./editor.css");
    await import("./markdown-preview.css");
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  // The body area's padding changes on mobile (767px and below). Check both widths
  it.each([
    ["mobile", 414, 896],
    ["desktop", 1280, 800],
  ])("keeps every block where the preview drew it (%s)", async (_name, width, height) => {
    await page.viewport(width, height);
    const previewed = measureBlocks(preview(bodyBlocks("preview")));
    const edited = measureBlocks(editor(bodyBlocks("editor")));

    expect(edited).toStrictEqual(previewed);
  });

  // Enter starts a new paragraph, so a note written a line at a time is a run of
  // paragraphs. A full blank line between them reads as a double-spaced page; the step
  // from one to the next stays close to the step of a wrapped line
  it.each([
    ["preview", preview],
    ["editor", editor],
  ])("steps consecutive paragraphs almost like wrapped lines (%s)", async (_name, surface) => {
    await page.viewport(1280, 800);
    const root = blockRoot(mountDetail(surface("<p>一行目</p><p>二行目</p>")));
    const first = element(":scope > p:nth-of-type(1)", root);
    const second = element(":scope > p:nth-of-type(2)", root);

    const line = parseFloat(getComputedStyle(first).lineHeight);
    const step = second.getBoundingClientRect().top - first.getBoundingClientRect().top;

    expect(line / parseFloat(getComputedStyle(first).fontSize)).toBeCloseTo(1.7);
    expect(step - line).toBeGreaterThan(0);
    expect(step - line).toBeLessThanOrEqual(line / 3);
  });

  // A URL ran past the page on a phone instead of wrapping. The editor breaks a long word
  // because the browser does so in anything contenteditable; the viewer has to ask for it. In a
  // quote, normalize's grid also kept the line as wide as its longest word
  it.each([
    ["preview", "paragraph", preview, (url: string) => `<p>${url}</p>`],
    ["editor", "paragraph", editor, (url: string) => `<p>${url}</p>`],
    ["preview", "quote", preview, (url: string) => `<blockquote><p>${url}</p></blockquote>`],
    ["editor", "quote", editor, (url: string) => `<blockquote><p>${url}</p></blockquote>`],
  ])("wraps a long unbroken word (%s, %s)", async (_name, _block, surface, block) => {
    await page.viewport(414, 896);
    const root = blockRoot(mountDetail(surface(block(`https://example.com/${"1".repeat(80)}`))));
    const text = document.createRange();
    text.selectNodeContents(element("p", root));

    expect(text.getBoundingClientRect().right).toBeLessThanOrEqual(
      root.getBoundingClientRect().right,
    );
  });

  // A URL broke at its first hyphen and left the rest of that line empty, since a soft break
  // wins over breaking inside a word. A link runs to the end of the line instead
  it.each([
    ["preview", preview],
    ["editor", editor],
  ])("fills the line before breaking a long link (%s)", async (_name, surface) => {
    await page.viewport(414, 896);
    const url = `https://example.com/magical-${"m".repeat(80)}`;
    const root = blockRoot(mountDetail(surface(`<p><a href="${url}">${url}</a></p>`)));
    const [firstLine] = element("a", root).getClientRects();

    expect(root.getBoundingClientRect().right - firstLine.right).toBeLessThan(24);
  });

  // A tap on the viewer's page writes at that spot (R3), so it shows the I-beam that says so
  it("gives the viewer's page the I-beam of a place to write", async () => {
    await page.viewport(1280, 800);
    mountDetail(preview(bodyBlocks("preview")), "preview");

    expect(getComputedStyle(element(".markdown-preview")).cursor).toBe("text");
  });

  // While the cursor is away, mermaid hides the source in the editor too and shows only the
  // figure. In that state the figure and the block after it must sit at the same height as
  // in the preview. A figure written with `%% caption:` grows taller by the caption, so
  // drawing it on only one side shifts the body under the figure (the same break as #168)
  it.each([
    ["without a caption", ""],
    ["with a caption", '<figcaption class="mermaid-caption">図1 — 同期の流れ</figcaption>'],
  ])("hangs a mermaid figure at the same height in both (%s)", (_name, caption) => {
    const before = "<p>前</p>";
    const after = "<p>後</p>";
    const previewBody = mountDetail(
      preview(
        `${before}<figure class="mermaid-block"><div class="mermaid-figure">${SVG}</div>` +
          `${caption}</figure>${after}`,
      ),
    );
    const previewSvg = geometry(element("svg", previewBody), previewBody);
    const previewAfter = geometry(
      element(":scope > p:nth-of-type(2)", blockRoot(previewBody)),
      previewBody,
    );

    const editorBody = mountDetail(
      editor(
        `${before}<div class="code-block-view has-diagram"><pre><code>graph TD</code></pre>` +
          `<div class="mermaid-editor-preview">${SVG}</div>${caption}</div>${after}`,
      ),
    );
    const editorSvg = geometry(element("svg", editorBody), editorBody);
    const editorAfter = geometry(
      element(":scope > p:nth-of-type(2)", blockRoot(editorBody)),
      editorBody,
    );

    expect(editorSvg).toStrictEqual(previewSvg);
    expect(editorAfter).toStrictEqual(previewAfter);
  });

  // Matching geometry still passes if both sides are left as a bare figcaption.
  // The caption's type must come from the one sheet the two surfaces share
  // (diagram-caption.css): if only one side failed to load it, this fails
  it("takes the caption's type from the sheet both surfaces share", () => {
    const caption = '<figcaption class="mermaid-caption">図1</figcaption>';
    const previewBody = mountDetail(
      preview(
        `<figure class="mermaid-block"><div class="mermaid-figure">${SVG}</div>${caption}</figure>`,
      ),
    );
    const bodyFontSize = getComputedStyle(previewBody).fontSize;
    const previewType = captionType(element("figcaption", previewBody));

    const editorBody = mountDetail(
      editor(
        `<div class="code-block-view has-diagram"><pre><code>graph TD</code></pre>` +
          `<div class="mermaid-editor-preview">${SVG}</div>${caption}</div>`,
      ),
    );

    expect(previewType.fontSize).not.toBe(bodyFontSize);
    expect(previewType.marginTop).not.toBe("0px");
    expect(captionType(element("figcaption", editorBody))).toStrictEqual(previewType);
  });

  // The next block must move down by exactly the height the caption adds.
  // Equal heights on both sides still pass at 0px, which means "neither one is drawn"
  it("pushes the block after the diagram down by the caption", () => {
    const figure = (caption: string): string =>
      preview(
        `<figure class="mermaid-block"><div class="mermaid-figure">${SVG}</div>` +
          `${caption}</figure><p>後</p>`,
      );
    const plain = mountDetail(figure(""));
    const plainAfter = geometry(element(":scope > p", blockRoot(plain)), plain).top;

    const captioned = mountDetail(figure('<figcaption class="mermaid-caption">図1</figcaption>'));
    const captionedAfter = geometry(element(":scope > p", blockRoot(captioned)), captioned).top;

    expect(captionedAfter).toBeGreaterThan(plainAfter);
  });

  // Open Props' normalize caps p/li/blockquote/headings at a 20-60ch readability measure.
  // A ch is the width of "0", so Japanese wraps at about half that many characters and the
  // right half of the column goes empty. .detail-body sets the column width, so every block
  // must stretch to fill the column
  it.each([
    ["preview", preview],
    ["editor", editor],
  ])("lets every block fill the column, not a ch-based measure (%s)", async (_name, wrap) => {
    await page.viewport(1280, 800);
    const long =
      "日本語の本文は一文字が二桁ぶんの幅を持つので、桁で決めた上限幅ではすぐに折り返してしまう。";
    const body = mountDetail(
      wrap(
        `<h2>${long}</h2><p>${long}</p><blockquote><p>${long}</p></blockquote><ul><li>${long}</li></ul>`,
      ),
    );
    const root = blockRoot(body);
    const column = root.getBoundingClientRect().width;
    const quote = element(":scope > blockquote", root);
    const quoteStyle = getComputedStyle(quote);
    const quoteInner =
      column -
      Number.parseFloat(quoteStyle.borderLeftWidth) -
      Number.parseFloat(quoteStyle.paddingLeft) -
      Number.parseFloat(quoteStyle.paddingRight);
    const list = element(":scope > ul", root);
    const listInner = column - Number.parseFloat(getComputedStyle(list).paddingLeft);

    expect(element(":scope > h2", root).getBoundingClientRect().width).toBeCloseTo(column, 0);
    expect(element(":scope > p", root).getBoundingClientRect().width).toBeCloseTo(column, 0);
    expect(quote.getBoundingClientRect().width).toBeCloseTo(column, 0);
    expect(element("blockquote > p", root).getBoundingClientRect().width).toBeCloseTo(
      quoteInner,
      0,
    );
    expect(element("li", root).getBoundingClientRect().width).toBeCloseTo(listInner, 0);
  });

  // In both modes it is .detail-body that scrolls. If the editor scrolled itself,
  // .detail-body's padding would become a fixed frame, and the scrollTop at the moment of
  // the click would have to be copied over to another element
  it("scrolls the body itself while editing, not the editor", () => {
    const paragraphs = Array.from({ length: 80 }, (_, i) => `<p>段落 ${i}</p>`).join("");
    const body = mountDetail(editor(paragraphs));
    const milkdown = element(".milkdown-editor", body);

    expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
    expect(milkdown.scrollHeight).toBeLessThanOrEqual(milkdown.clientHeight + 0.5);
  });

  // Even with a short body the editor fills the area, so clicking the padding starts writing
  it("stretches a short editor to the bottom of the body", () => {
    const body = mountDetail(editor("<p>一行だけ</p>"));
    const style = getComputedStyle(body);
    const inner =
      body.clientHeight -
      Number.parseFloat(style.paddingTop) -
      Number.parseFloat(style.paddingBottom);

    expect(element(".ProseMirror", body).getBoundingClientRect().height).toBeGreaterThanOrEqual(
      inner - 0.5,
    );
  });
});

describe("note head: the title column follows the body", () => {
  beforeAll(async () => {
    await import("../index.css");
    await import("./workspace.css");
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  function mountHead(
    mapOpen: boolean,
    pinned = false,
  ): { head: HTMLElement; title: HTMLElement; text: HTMLElement } {
    const flag = mapOpen ? "--map" : "";
    document.body.innerHTML = `
      <div class="app">
        <main class="app-main">
          <div class="workspace">
            <div class="list-pane"></div>
            <div class="detail-pane detail-pane${flag} ${pinned ? "detail-pane--panel" : ""}">
              <div class="detail-head"><div class="detail-title-row"><input class="note-title-input" value="題" /></div></div>
              <div class="detail-panes detail-panes${flag}">
                <div class="detail-body"><div class="markdown-preview"><p>本文</p></div></div>
                ${mapOpen ? '<aside class="detail-map"></aside>' : ""}
              </div>
              <aside class="note-panel ${pinned ? "note-panel--open" : ""}"></aside>
            </div>
          </div>
        </main>
      </div>`;
    return {
      head: element(".detail-head"),
      title: element(".note-title-input"),
      text: element(".markdown-preview"),
    };
  }

  const leftOf = (el: HTMLElement): number => round(el.getBoundingClientRect().left);
  const centerOf = (el: HTMLElement): number => {
    const rect = el.getBoundingClientRect();
    return round(rect.left + rect.width / 2);
  };

  // Laying the map alongside on the right shifts the body column left. The title starts where
  // the body text starts, whatever stands to the right of it
  it.each([
    ["without the map", false, false],
    ["with the map alongside", true, false],
    ["with the panel docked", false, true],
    ["with the map and the panel", true, true],
  ])("starts the title where the body text starts (%s)", async (_name, mapOpen, pinned) => {
    await page.viewport(1400, 800);
    const { title, text } = mountHead(mapOpen, pinned);

    expect(leftOf(title)).toBe(leftOf(text));
  });

  // Docking the panel must not throw the text you are reading sideways. Where the room to the
  // right of the column covers the panel's 320px, the column does not move at all
  it.each([
    ["without the map", 1720, false],
    ["with the map alongside", 2080, true],
  ])(
    "keeps the body column in place when the panel docks with room to spare (%s)",
    async (_name, width, mapOpen) => {
      await page.viewport(width, 800);
      const before = leftOf(mountHead(mapOpen).text);
      const docked = mountHead(mapOpen, true);

      expect(leftOf(docked.text)).toBe(before);
      expect(docked.text.getBoundingClientRect().width).toBeCloseTo(640, 0);
      expect(leftOf(docked.title)).toBe(leftOf(docked.text));
    },
  );

  // Where that room runs out, the column moves left only as far as it must to end 28px short
  // of the panel, and no further. Re-centring would move it by half the panel, 160px
  it.each([
    ["without the map", 1280, false],
    ["with the map alongside", 1600, true],
  ])(
    "moves the body column only by what the panel cannot take from the margin (%s)",
    async (_name, width, mapOpen) => {
      await page.viewport(width, 800);
      const before = leftOf(mountHead(mapOpen).text);
      const docked = mountHead(mapOpen, true);
      const body = element(".detail-body").getBoundingClientRect();
      const shift = before - leftOf(docked.text);

      expect(shift).toBeGreaterThan(0);
      expect(shift).toBeLessThan(160);
      expect(round(docked.text.getBoundingClientRect().right)).toBe(round(body.right - 28));
      expect(leftOf(docked.title)).toBe(leftOf(docked.text));
    },
  );

  // Cut at the map's edge, a long title would wrap over a column of empty space. It runs on
  // over the map and stops 28px before the right edge
  it("runs the head over the map, stopping 28px short of it", async () => {
    await page.viewport(1400, 800);
    const { head } = mountHead(true);

    const right =
      head.getBoundingClientRect().right - Number.parseFloat(getComputedStyle(head).paddingRight);
    expect(round(right)).toBe(round(element(".detail-map").getBoundingClientRect().right - 28));
  });

  // Where there is no width to stand them side by side, the map replaces the body. The
  // title is centred over the map, which now holds the whole column
  it("centers the head over the map once the map replaces the body", async () => {
    await page.viewport(1000, 800);
    const { head } = mountHead(true);

    expect(centerOf(head)).toBe(centerOf(element(".detail-map")));
  });
});

describe("the note panel", () => {
  beforeAll(async () => {
    await import("../index.css");
    await import("./workspace.css");
    await import("./note-panel.css");
  });

  afterEach(async () => {
    document.body.innerHTML = "";
    await page.viewport(1280, 800);
  });

  function mountPanel(state: "closed" | "open"): HTMLElement {
    document.body.innerHTML = `
      <div class="app">
        <div class="app-column">
          <main class="app-main">
            <div class="workspace">
              <div class="detail-pane ${state === "open" ? "detail-pane--panel" : ""}">
                <div class="detail-head"></div>
                <div class="detail-panes"><div class="detail-body"></div></div>
                <aside class="note-panel ${state === "open" ? "note-panel--open" : ""}"></aside>
              </div>
            </div>
          </main>
        </div>
      </div>`;
    return element(".note-panel");
  }

  // Open, the body column gives it room. With no shadow it is part of the page
  it("takes its width from the body", () => {
    const panel = mountPanel("open");

    expect(element(".detail-panes").getBoundingClientRect().right).toBeCloseTo(
      panel.getBoundingClientRect().left,
      0,
    );
    expect(getComputedStyle(panel).boxShadow).toBe("none");
  });

  // If the hit area stayed while it is closed, the right 320px of the body could not be pressed
  it("is out of the way and out of reach while it is closed", () => {
    const style = getComputedStyle(mountPanel("closed"));

    expect(style.opacity).toBe("0");
    expect(style.visibility).toBe("hidden");
    expect(style.pointerEvents).toBe("none");
    expect(style.transform).toBe("matrix(1, 0, 0, 1, 24, 0)");
  });
});

/**
 * The list is a fixed column beside the body, out unless the note's grip has tucked it. An
 * invisible edge that opens it on hover would leave a wide window with no visible way to the
 * other notes (D1, D2).
 */
function mountList(detail = false, panel = false): HTMLElement {
  document.body.innerHTML = `
    <div class="app">
      <div class="app-column">
        <main class="app-main">
          <div class="workspace ${detail ? "workspace--detail" : ""}">
            <div class="list-pane">
              <div class="list-scroll"></div>
              <div class="list-pane-foot"></div>
            </div>
            <div class="detail-pane ${panel ? "detail-pane--panel" : ""}"></div>
          </div>
        </main>
      </div>
    </div>`;
  return element(".list-pane");
}

describe("the list column", () => {
  beforeAll(async () => {
    await import("../index.css");
    await import("./workspace.css");
  });

  afterEach(async () => {
    document.body.innerHTML = "";
    await page.viewport(1280, 800);
  });

  it("stands 300px wide and pushes the body to its right", async () => {
    await page.viewport(1280, 800);
    const pane = mountList();

    const rect = pane.getBoundingClientRect();
    const detail = element(".detail-pane").getBoundingClientRect();

    expect(rect.width).toBeCloseTo(300, 0);
    // One page: only the line on the list's own edge parts the two (palm.css)
    expect(detail.left - rect.right).toBeCloseTo(0, 0);
  });

  it("runs down to the bottom of the page", async () => {
    await page.viewport(1280, 800);
    const pane = mountList();

    const main = element(".app-main").getBoundingClientRect();

    expect(pane.getBoundingClientRect().bottom).toBeCloseTo(main.bottom, 0);
  });

  // A column of the row, not a sheet laid over the body
  it("stands in the flow", async () => {
    await page.viewport(1280, 800);

    expect(getComputedStyle(mountList()).position).toBe("relative");
  });

  // List + docked panel would leave the body too little at 860. While the panel
  // is docked on a window that narrow, the list steps aside; with room it stays
  it.each([
    [860, "none"],
    [1099, "none"],
    [1100, "flex"],
    [1280, "flex"],
  ])("at %ipx with the panel docked, the list's display is %s", async (width, display) => {
    await page.viewport(width, 800);

    expect(getComputedStyle(mountList(false, true)).display).toBe(display);
  });

  it("stays out under 1100px while the panel is closed", async () => {
    await page.viewport(860, 800);

    expect(getComputedStyle(mountList()).display).toBe("flex");
  });

  it("is the whole page on a phone", async () => {
    await page.viewport(390, 800);
    const pane = mountList();

    expect(pane.getBoundingClientRect().width).toBeCloseTo(390, 0);
  });

  /**
   * On a phone the list and the body are one page each and swap in the same place. Without
   * motion in the swap it cannot be read whether the row that was tapped opened or the
   * screen jumped somewhere else. It rises over 180ms, the same as the history page
   * (`history.css`).
   */
  it("rises when the note takes the page on a phone", async () => {
    await page.viewport(390, 800);
    mountList(true);

    const style = getComputedStyle(element(".detail-pane"));

    expect(style.animationName).toBe("mm-rise");
    expect(style.animationDuration).toBe("0.18s");
  });

  // In a wide window the list and the body stand side by side and the pages do not swap
  it("does not rise where the list and the body stand side by side", async () => {
    await page.viewport(1280, 800);
    mountList(true);

    expect(getComputedStyle(element(".detail-pane")).animationName).toBe("none");
  });
});

function mountViewer({ panel = false, peek = false } = {}): void {
  document.body.innerHTML = `
    <div class="detail-pane ${panel || peek ? "detail-pane--panel" : ""}">
      <div class="note-strip">
        <button type="button" class="icon-button note-panel-toggle" aria-expanded="${panel}">…</button>
      </div>
      <div class="detail-head"><h1 class="note-title-view">題</h1></div>
      <div class="detail-panes">
        <div class="detail-body"><div class="markdown-preview"><p>本文</p></div></div>
      </div>
    </div>`;
}

describe("the viewer on a wide window: a title, then its words", () => {
  beforeAll(async () => {
    await import("../index.css");
    await import("./workspace.css");
    await import("./palm.css");
    await page.viewport(1280, 800);
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  const stripOpacity = (): string => getComputedStyle(element(".note-strip")).opacity;

  it("sets the title 30px with a 1% tighter spacing, 32px over the body", () => {
    mountViewer();
    const title = element(".note-title-view");

    expect(getComputedStyle(title).fontSize).toBe("30px");
    expect(getComputedStyle(title).letterSpacing).toBe("-0.3px");
    expect(
      round(
        element(".markdown-preview").getBoundingClientRect().top -
          title.getBoundingClientRect().bottom,
      ),
    ).toBe(32);
  });

  // Its buttons are on the board ⌘ calls. The row stays, so nothing moves when they show
  it("keeps the strip out of sight and its row in place", () => {
    mountViewer();

    expect(stripOpacity()).toBe("0");
    expect(element(".note-strip").getBoundingClientRect().height).toBe(52);
  });

  it("shows the strip once the keyboard is in it", async () => {
    mountViewer();

    element(".note-strip button").focus();

    await expect.poll(stripOpacity).toBe("1");
  });

  // The strip holds the button that folds the panel away again
  it("keeps the strip in sight while the note panel is open", () => {
    mountViewer({ panel: true });

    expect(stripOpacity()).toBe("1");
  });

  // The record beside the page has its own way out, so nothing over the page is needed for it
  it("stays out of sight while a pressed link's record stands beside the page", () => {
    mountViewer({ peek: true });

    expect(stripOpacity()).toBe("0");
  });
});

function middle(el: HTMLElement): number {
  const box = el.getBoundingClientRect();
  return box.top + box.height / 2;
}

function mountPhone(detail: string): void {
  document.body.innerHTML = `
    <div class="app"><main class="app-main">
      <div class="workspace ${detail}">
        <div class="list-pane"><div class="list-scroll">
          <div class="list-group-label">8月</div>
          <div class="swipe-row list-swipe">
            <button class="list-row swipe-face list-row--selected"><span class="list-row-title">題</span></button>
          </div>
        </div></div>
        <div class="detail-pane"><div class="detail-panes"><div class="detail-body">
          <div class="detail-head"><h1 class="note-title-view">題</h1></div>
          <div class="markdown-preview"><p>本文</p></div>
        </div></div></div>
      </div>
    </main></div>`;
}

describe("a phone's Note: titles under months, then a title over its words", () => {
  beforeAll(async () => {
    await import("../index.css");
    await import("./palm.css");
    await import("./workspace.css");
    await import("./history.css");
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("lines the months and the titles up on one edge, the title at the body's size", async () => {
    await page.viewport(390, 844);
    mountPhone("");
    const row = element(".list-row");
    const month = getComputedStyle(element(".list-group-label"));

    expect(getComputedStyle(element(".list-row-title")).fontSize).toBe("16px");
    expect(round(row.getBoundingClientRect().height)).toBe(47);
    expect(round(element(".list-row-title").getBoundingClientRect().left)).toBe(20);
    expect(month.paddingLeft).toBe("20px");
    expect(month.fontWeight).toBe("400");
  });

  it("runs a line from the month to the page's edge, as from Scrawl's days", async () => {
    await page.viewport(390, 844);
    mountPhone("");
    const line = getComputedStyle(element(".list-group-label"), "::after");

    expect(line.height).toBe("1px");
    expect(Number.parseFloat(line.width)).toBeGreaterThan(250);
  });

  // The note that was open is not a state of the list: a phone shows one of the two
  it("lights no row", async () => {
    await page.viewport(390, 844);
    mountPhone("");

    expect(getComputedStyle(element(".list-row")).backgroundColor).toBe(
      getComputedStyle(element(".list-pane")).backgroundColor,
    );
  });

  // The bar says what is being compared and holds the way out of it
  it("stands the compare bar clear over the line at the foot", async () => {
    await page.viewport(390, 844);
    document.body.innerHTML = `
      <div class="app"><div class="app-column"><main class="app-main">
        <div class="workspace workspace--detail"><div class="detail-pane">
          <div class="detail-panes"><div class="detail-body"></div></div>
          <div class="compare-bar"><span class="compare-bar-text">版 2 と比較中</span>
            <button class="icon-button compare-bar-close">×</button></div>
        </div></div>
        <div class="foot-line"><button class="foot-word">‹ Codex</button></div>
      </main></div></div>`;
    // The page and the bar both rise into their places
    await Promise.all(document.getAnimations().map((animation) => animation.finished));
    const bar = element(".compare-bar").getBoundingClientRect();
    const close = element(".compare-bar-close");
    const box = close.getBoundingClientRect();

    expect(bar.bottom).toBeLessThanOrEqual(element(".foot-word").getBoundingClientRect().top);
    expect(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)).toBe(
      close,
    );
  });

  it("keeps the title and the words in place when the pencil is pressed", async () => {
    await page.viewport(390, 844);
    mountPhone("workspace--detail");
    const title = middle(element(".note-title-view"));
    const words = element(".markdown-preview").getBoundingClientRect().top;

    document.body.innerHTML = `
      <div class="app"><main class="app-main"><div class="workspace workspace--detail">
        <div class="detail-pane">
          <div class="detail-head"><div class="detail-title-row"><input class="note-title-input" value="題" /></div></div>
          <div class="detail-panes"><div class="detail-body"><div class="markdown-preview"><p>本文</p></div></div></div>
        </div>
      </div></main></div>`;

    expect(Math.abs(middle(element(".note-title-input")) - title)).toBeLessThan(1);
    expect(Math.abs(element(".markdown-preview").getBoundingClientRect().top - words)).toBeLessThan(
      1,
    );
  });

  it("reads a note as a 28px title over 16px words", async () => {
    await page.viewport(390, 844);
    mountPhone("workspace--detail");
    const title = getComputedStyle(element(".note-title-view"));
    const text = getComputedStyle(element(".markdown-preview"));

    expect(title.fontSize).toBe("28px");
    expect(text.fontSize).toBe("16px");
    expect(Number.parseFloat(text.lineHeight)).toBeCloseTo(30.4, 1);
    expect(
      round(
        element(".markdown-preview").getBoundingClientRect().top -
          element(".note-title-view").getBoundingClientRect().bottom,
      ),
    ).toBe(20);
  });
});
