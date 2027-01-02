import { describe, it, expect, beforeAll, afterEach } from "vitest";

/**
 * A card of the map carries the words of a heading or of an item of a list, and the Markdown in
 * them (lib/mindmap.ts): a link out of the app, code. A card is not a note's body, so nothing
 * said of `.markdown-preview` reaches it. They read on a card as they do in the body, and not
 * as a browser draws them when no sheet says anything.
 */

const WORDS = `読む <a href="https://example.com/">example</a> と <code>code --flag</code>`;

const BODY_AND_CARD = `
  <div class="markdown-preview"><p>${WORDS}</p></div>
  <div class="mindmap-view">
    <div class="mindmap-cards">
      <div class="mindmap-card mindmap-card--lines">
        <div class="mindmap-card-title">${WORDS}</div>
        <div class="mindmap-card-line">
          <p class="mindmap-card-word">${WORDS}</p>
          <p class="mindmap-card-under">${WORDS}</p>
        </div>
      </div>
    </div>
  </div>`;

function one(selector: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(selector);
  if (!found) {
    throw new Error(`expected ${selector} to be mounted`);
  }
  return found;
}

/** How a link out of the app is told from the words around it. */
function linkLook(selector: string) {
  const { color, textDecorationLine, wordBreak } = getComputedStyle(one(selector));
  return { color, textDecorationLine, wordBreak };
}

/** How code is told from the words around it, in the measure of the words it stands among. */
function codeLook(selector: string) {
  const code = one(selector);
  const style = getComputedStyle(code);
  const size = parseFloat(style.fontSize);
  const around = parseFloat(getComputedStyle(code.parentElement as HTMLElement).fontSize);
  return {
    ground: style.backgroundColor,
    face: style.fontFamily,
    corner: style.borderRadius,
    size: (size / around).toFixed(2),
    sides: (parseFloat(style.paddingLeft) / size).toFixed(2),
    over: (parseFloat(style.paddingTop) / size).toFixed(2),
  };
}

describe.each(["light", "dark"])("Markdown on a card of the map, in the %s theme", (theme) => {
  beforeAll(async () => {
    await import("../index.css");
    await import("./markdown-preview.css");
    await import("./mindmap.css");
  });

  afterEach(() => {
    document.body.innerHTML = "";
    delete document.documentElement.dataset.theme;
  });

  it.each([".mindmap-card-title", ".mindmap-card-word", ".mindmap-card-under"])(
    "draws a link in %s as the body draws one",
    (where) => {
      document.documentElement.dataset.theme = theme;
      document.body.innerHTML = BODY_AND_CARD;

      expect(linkLook(`${where} a`)).toStrictEqual(linkLook(".markdown-preview a"));
    },
  );

  it.each([".mindmap-card-title", ".mindmap-card-word", ".mindmap-card-under"])(
    "draws code in %s as the body draws it",
    (where) => {
      document.documentElement.dataset.theme = theme;
      document.body.innerHTML = BODY_AND_CARD;

      expect(codeLook(`${where} code`)).toStrictEqual(codeLook(".markdown-preview code"));
    },
  );
});
