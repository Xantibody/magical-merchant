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
  <hr>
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
  ":scope > hr",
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

/**
 * The body in the boxes the app nests it in (AppLayout, Workspace). Each of them is a flex item
 * that may be narrower than what it holds: leave one out, and a long word widens the whole page
 * here where the app would have had to wrap it.
 */
function mountDetail(body: string, view: "editor" | "mindmap" | "preview" = "editor"): HTMLElement {
  document.body.innerHTML = `
    <div class="app">
      <div class="app-column">
        <main class="app-main">
          <div class="workspace">
            <div class="detail-pane">
              <div class="detail-title-row" data-title="タイトル"><textarea rows="1" class="note-title-input">タイトル</textarea></div>
              <div class="detail-panes">
                <div class="detail-body" data-view="${view}">${body}</div>
              </div>
            </div>
          </div>
        </main>
      </div>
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

function middle(el: HTMLElement): number {
  const box = el.getBoundingClientRect();
  return box.top + box.height / 2;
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

  // Every word of a body reads at the size its page sets (.detail-body), and code a step smaller
  // wherever it stands. Open Props' normalize sized p and ul themselves at 1.1rem, which the
  // page's own size never reached: the body read 17.6px where 15px was asked, and code in a
  // block came out smaller than code in a line
  it.each([
    ["preview", "mobile", 414, preview, "項目"],
    ["preview", "desktop", 1280, preview, "項目"],
    ["editor", "mobile", 414, editor, "<p>項目</p>"],
    ["editor", "desktop", 1280, editor, "<p>項目</p>"],
  ] as const)("reads every word of the body at 16px (%s, %s)", async (...row) => {
    const [surface, , width, wrap, item] = row;
    await page.viewport(width, 800);
    const root = blockRoot(
      mountDetail(
        wrap(
          `${bodyBlocks(surface)}<ul><li>${item}</li></ul><ol><li>${item}</li></ol>` +
            "<p>文中の <code>code</code></p>",
        ),
      ),
    );
    const size = (selector: string): string => getComputedStyle(element(selector, root)).fontSize;
    const words = [":scope > p", "ul > li", "ol > li", "blockquote > p", "th", "td"];

    expect(Object.fromEntries(words.map((one) => [one, size(one)]))).toStrictEqual(
      Object.fromEntries(words.map((one) => [one, "16px"])),
    );
    expect(size("p > code")).toBe("14.4px");
    expect(size("pre > code")).toBe(size("p > code"));
  });

  // A heading never outranks the one above it, and never sinks into the body. `####` and below
  // had no rule of their own, and what every heading starts from drew them at 24px and 20px in
  // the heaviest weight: larger than `###`, and bolder than `##`
  it.each([
    ["preview", preview],
    ["editor", editor],
  ])("steps a heading down from the one above it (%s)", async (_name, wrap) => {
    await page.viewport(1280, 800);
    const root = blockRoot(
      mountDetail(wrap("<h2>二</h2><h3>三</h3><h4>四</h4><h5>五</h5><h6>六</h6><p>本文</p>")),
    );
    const drawn = (tag: string): { size: number; weight: number } => {
      const style = getComputedStyle(element(tag, root));
      return { size: parseFloat(style.fontSize), weight: Number(style.fontWeight) };
    };
    const body = drawn("p");
    const levels = ["h2", "h3", "h4", "h5", "h6"].map((tag) => drawn(tag));
    const sizes = levels.map((level) => level.size);
    const weights = levels.map((level) => level.weight);

    expect(sizes).toStrictEqual(sizes.toSorted((a, b) => b - a));
    expect(weights).toStrictEqual(weights.toSorted((a, b) => b - a));
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(body.size);
    expect(Math.min(...weights)).toBeGreaterThan(body.weight);
  });

  // ~~struck~~ is the body's own words with a line through them. The viewer writes it as s and
  // the editor as del, which every del started out as a red block with pale red words on it
  it.each([
    ["preview", preview, "s"],
    ["editor", editor, "del"],
  ] as const)("strikes words through without painting them (%s)", (_name, wrap, tag) => {
    const root = blockRoot(mountDetail(wrap(`<p>前 <${tag}>消した</${tag}> 後</p>`)));
    const struck = getComputedStyle(element(tag, root));

    expect(struck.textDecorationLine).toBe("line-through");
    expect(struck.color).toBe(getComputedStyle(element("p", root)).color);
    expect(struck.backgroundColor).toBe("rgba(0, 0, 0, 0)");
  });

  // `---` is one line, 1px of the border's colour. Every hr started out 2px high on a ground of
  // its own, so under the 1px border a second line was drawn, in a colour the OS chose
  it.each([
    ["preview", preview],
    ["editor", editor],
  ])("rules one 1px line (%s)", (_name, wrap) => {
    const rule = element("hr", blockRoot(mountDetail(wrap("<p>前</p><hr><p>後</p>"))));

    expect(rule.getBoundingClientRect().height).toBe(1);
    expect(getComputedStyle(rule).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  });

  // A table's heading is told by its ground and its weight. Every th started out in a colour of
  // its own as well, which in the light theme was a step blacker than any word the app writes
  it.each([
    ["preview", preview],
    ["editor", editor],
  ] as const)("writes a table's heading in the colour of its cells (%s)", (name, wrap) => {
    const root = blockRoot(mountDetail(wrap(bodyBlocks(name))));

    expect(getComputedStyle(element("th", root)).color).toBe(
      getComputedStyle(element("td", root)).color,
    );
  });

  // A linked note raised over the page is on a board, whose own words are smaller. Its body
  // reads at the size it will have once it is opened
  it("reads a raised note at the size of its own page", async () => {
    await page.viewport(1280, 800);
    document.body.innerHTML = `<div class="board"><div class="note-peek">${preview(
      "<p>本文</p><ul><li>項目</li></ul>",
    )}</div></div>`;

    expect(getComputedStyle(element(".note-peek p")).fontSize).toBe("16px");
    expect(getComputedStyle(element(".note-peek li")).fontSize).toBe("16px");
  });

  // A URL ran past the page on a phone instead of wrapping. The editor breaks a long word
  // because the browser does so in anything contenteditable; the viewer has to ask for it. In a
  // quote, the grid a blockquote is (reset.css) also kept the line as wide as its longest word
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

  // Code in a sentence wraps with the sentence. Every code outside a block started out unable
  // to break at all, so a command longer than a phone is wide ran off the page
  it.each([
    ["preview", "a command", preview, "pnpm exec vitest run src/styles --reporter verbose"],
    ["editor", "a command", editor, "pnpm exec vitest run src/styles --reporter verbose"],
    ["preview", "one long word", preview, "a".repeat(80)],
    ["editor", "one long word", editor, "a".repeat(80)],
  ])("wraps code in a sentence (%s, %s)", async (_name, _kind, surface, code) => {
    await page.viewport(414, 896);
    const root = blockRoot(mountDetail(surface(`<p>実行は <code>${code}</code> で。</p>`)));
    const text = document.createRange();
    text.selectNodeContents(element("p", root));

    expect(text.getBoundingClientRect().right).toBeLessThanOrEqual(
      root.getBoundingClientRect().right,
    );
  });

  // The editor keeps a typed space a space by its `white-space` (editor.css says why). Code in
  // a sentence had one of its own, under which the browser writes every other space as U+00A0
  it("keeps the editor's white-space in code in a sentence", () => {
    const root = blockRoot(mountDetail(editor("<p>前 <code>a  b</code> 後</p>")));

    expect(getComputedStyle(element("code", root)).whiteSpace).toBe(
      getComputedStyle(root).whiteSpace,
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

  // Open Props' normalize capped p/li/blockquote/headings at a 20-60ch readability measure.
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

  function mountHead(mapOpen: boolean): {
    head: HTMLElement;
    title: HTMLElement;
    text: HTMLElement;
  } {
    const flag = mapOpen ? "--map" : "";
    document.body.innerHTML = `
      <div class="app">
        <main class="app-main">
          <div class="workspace">
            <div class="detail-pane detail-pane${flag}">
              <div class="detail-head"><div class="detail-title-row" data-title="題"><textarea rows="1" class="note-title-input">題</textarea></div></div>
              <div class="detail-panes detail-panes${flag}">
                <div class="detail-body"><div class="markdown-preview"><p>本文</p></div></div>
                ${mapOpen ? '<aside class="detail-map"></aside>' : ""}
              </div>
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

  // Laying the map alongside on the right shifts the body column left. The title starts where
  // the body text starts, whatever stands to the right of it
  it.each([
    ["without the map", false],
    ["with the map alongside", true],
  ])("starts the title where the body text starts (%s)", async (_name, mapOpen) => {
    await page.viewport(1400, 800);
    const { title, text } = mountHead(mapOpen);

    expect(leftOf(title)).toBe(leftOf(text));
    expect(text.getBoundingClientRect().width).toBeCloseTo(640, 0);
  });

  // Cut at the map's edge, a long title would wrap over a column of empty space. It runs on
  // over the map and stops 28px before the right edge
  it("runs the head over the map, stopping 28px short of it", async () => {
    await page.viewport(1400, 800);
    const { head } = mountHead(true);

    const right =
      head.getBoundingClientRect().right - Number.parseFloat(getComputedStyle(head).paddingRight);
    expect(round(right)).toBe(round(element(".detail-map").getBoundingClientRect().right - 28));
  });

  // Where there is no width to stand them side by side, the map replaces the body. The title
  // stays where it was, as if there were no map
  it("holds the title still when the map replaces the body", async () => {
    await page.viewport(1000, 800);
    const alone = leftOf(mountHead(false).title);

    expect(leftOf(mountHead(true).title)).toBe(alone);
  });
});

const READ_TITLE = `<h1 class="note-title-view">題</h1>`;
const WRITTEN_TITLE = `<div class="detail-title-row" data-title="題"><textarea rows="1" class="note-title-input">題</textarea></div>`;

function mountNote(title: string): void {
  document.body.innerHTML = `
    <div class="detail-pane">
      <div class="detail-head">${title}</div>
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

  it("sets the title 30px with a 1% tighter spacing, 32px over the body", () => {
    mountNote(READ_TITLE);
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

  // Writing starts where the eye is: the title is one size, and no line moves under the caret
  it("keeps the title and the words in place when writing starts", () => {
    mountNote(READ_TITLE);
    const title = middle(element(".note-title-view"));
    const words = element(".markdown-preview").getBoundingClientRect().top;
    const { fontSize } = getComputedStyle(element(".note-title-view"));

    mountNote(WRITTEN_TITLE);

    expect(getComputedStyle(element(".note-title-input")).fontSize).toBe(fontSize);
    expect(Math.abs(middle(element(".note-title-input")) - title)).toBeLessThan(1);
    expect(Math.abs(element(".markdown-preview").getBoundingClientRect().top - words)).toBeLessThan(
      1,
    );
  });
});

describe("what comes out under a title that stays", () => {
  beforeAll(async () => {
    await import("../index.css");
    await import("./workspace.css");
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("leaves most of the page to the text, however long it is", async () => {
    await page.viewport(1280, 800);
    mountNote(`<div class="note-title">${READ_TITLE}</div>
      <div class="under"><div class="under-row"></div>
        <div class="under-part"><div style="height: 3000px"></div></div>
      </div>`);

    expect(element(".under-part").getBoundingClientRect().height).toBe(320);
  });
});

/** Read on a phone, the title is the top of the page that scrolls. */
function mountPhone(): void {
  document.body.innerHTML = `
    <div class="app"><main class="app-main">
      <div class="workspace">
        <div class="detail-pane"><div class="detail-panes"><div class="detail-body">
          <div class="detail-head"><h1 class="note-title-view">題</h1></div>
          <div class="markdown-preview"><p>本文</p></div>
        </div></div></div>
      </div>
    </main></div>`;
}

describe("a phone's Note: a title over its words", () => {
  beforeAll(async () => {
    await import("../index.css");
    await import("./palm.css");
    await import("./workspace.css");
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("keeps the title and the words in place when the pencil is pressed", async () => {
    await page.viewport(390, 844);
    mountPhone();
    const title = middle(element(".note-title-view"));
    const words = element(".markdown-preview").getBoundingClientRect().top;

    document.body.innerHTML = `
      <div class="app"><main class="app-main"><div class="workspace">
        <div class="detail-pane">
          <div class="detail-head"><div class="detail-title-row" data-title="題"><textarea rows="1" class="note-title-input">題</textarea></div></div>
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
    mountPhone();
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
