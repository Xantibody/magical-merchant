import { describe, it, expect } from "vitest";

/**
 * The finish of ADR 0013, read off the stylesheets the way `motion.test.ts` reads motion. The
 * CSS is split per surface, so one more grey or one more shadow only ever looks like "this
 * surface feels a little different"; here it fails by name.
 */

const sources = import.meta.glob("./*.css", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

interface Rule {
  file: string;
  selector: string;
  body: string;
}

/** Innermost rules, so one inside `@media` reads as itself. Comments are not code. */
function rules(): Rule[] {
  const found: Rule[] = [];
  for (const [file, css] of Object.entries(sources)) {
    const code = css.replaceAll(/\/\*.*?\*\//gsu, "");
    for (const match of code.matchAll(/(?<selector>[^{}]+)\{(?<body>[^{}]*)\}/gu)) {
      found.push({
        file,
        selector: (match.groups?.selector ?? "").trim().replaceAll(/\s+/gu, " "),
        body: match.groups?.body ?? "",
      });
    }
  }
  return found;
}

function name(rule: Rule): string {
  return `${rule.file} ${rule.selector}`;
}

function shadowOf(rule: Rule): string {
  return /box-shadow:\s*(?<value>[^;]+)/u.exec(rule.body)?.groups?.value.trim() ?? "";
}

function isUndersized(rule: Rule): boolean {
  const size = /font-size:\s*(?<px>[\d.]+)px/u.exec(rule.body)?.groups?.px;
  return size !== undefined && Number(size) < 13 && Number(size) !== 12;
}

function usesLineColourForWords(rule: Rule): boolean {
  return /(?:^|[\s;])color:\s*var\(--app-(?:border|hairline|rule)\)/u.test(rule.body);
}

function hasOtherShadow(rule: Rule): boolean {
  return (
    rule.body.includes("box-shadow") &&
    !/^(?:var\(--shadow-pop\)|none.*|0 0 0 \dpx .*|inset .*)$/u.test(shadowOf(rule))
  );
}

function floatsWithBorder(rule: Rule): boolean {
  return (
    shadowOf(rule) === "var(--shadow-pop)" &&
    /(?:^|[\s;])border(?:-(?:top|right|bottom|left))?:\s*(?!\s|none)/u.test(rule.body)
  );
}

function isShadowedToast(rule: Rule): boolean {
  return rule.selector === ".undo-toast" && rule.body.includes("box-shadow");
}

/** Whatever sets words, or what holds them, anywhere but at the left edge of where they are. */
function startsElsewhere(rule: Rule): boolean {
  return [
    /text-align:\s*(?:center|right|end)/u,
    /justify-content:\s*(?:center|right|end|flex-end|space-between)/u,
    /margin(?:-left|-inline-start):\s*auto/u,
    /translateX\(-50%\)/u,
  ].some((way) => way.test(rule.body));
}

function casts(rule: Rule): boolean {
  return shadowOf(rule) === "var(--shadow-pop)";
}

/** The rules a predicate catches, by name. */
function caught(predicate: (rule: Rule) => boolean): string[] {
  return rules()
    .filter((rule) => predicate(rule))
    .map((rule) => name(rule));
}

describe("helper text", () => {
  it("is 12px or 13px at the smallest, and never between", () => {
    expect(caught(isUndersized)).toStrictEqual([]);
  });

  // They stop at about 1.5:1 as text
  it("does not use a line's colour for words", () => {
    expect(caught(usesLineColourForWords)).toStrictEqual([]);
  });
});

// Some words began at the left and some at the right, and that read as two apps. What is left
// here is a mark in the middle of its own hit area, a column that ends at its foot, the one
// column at the right that what is said of a row stands in (on a board as in a list), and the one
// mark kept apart (the settings: on the sheet of the keys, and under the column at the left)
describe("where words start", () => {
  it("is the left edge", () => {
    expect(caught(startsElsewhere)).toStrictEqual([
      "./foot-sheet.css .foot-sheet-layer",
      "./foot-sheet.css .board .pick-row > .pick-row-aside",
      "./foot.css .foot-apart",
      "./markdown-preview.css .markdown-preview .diff-sign",
      "./markdown-toolbar.css .markdown-toolbar-tool",
      "./records.css .row-side",
      "./scrawl.css .scrubber-thumb",
      "./side-column.css .side-foot",
      "./under.css .under-grown > .sheet-own-remove",
    ]);
  });
});

describe("elevation", () => {
  // The page and the column beside it are flat. What lies over them is lifted: the one board
  // everything called up stands on, a page a finger slides, the thumb and the card of a map it
  // holds, and the window over someone else's
  it("is cast by what is called up, by what a hand moves, and by the window of its own", () => {
    expect(caught(casts)).toStrictEqual([
      "./foot-sheet.css .board",
      "./foot.css :is(html.capture-page, .capture-stand-in-window) .capture-line",
      "./mindmap.css .mindmap-card:active",
      "./mindmap.css .mindmap-card:hover",
      "./palm.css .palm-lifted",
      "./scrawl.css .scrubber--awake .scrubber-thumb",
    ]);
  });

  it("has one shadow; only cancelling it, a focus ring and an inset mark are something else", () => {
    expect(caught(hasOtherShadow)).toStrictEqual([]);
  });

  it("draws no border round a box that floats", () => {
    expect(caught(floatsWithBorder)).toStrictEqual([]);
  });

  // Its dark ground already lifts it
  it("leaves the toast without a shadow", () => {
    expect(caught(isShadowedToast)).toStrictEqual([]);
  });
});
