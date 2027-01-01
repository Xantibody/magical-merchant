// Every scene shoot takes: where it starts, what is done to reach it, and what shows once it is
// there. The surfaces and states are CLAUDE.md's UI Architecture, over the records in fixtures/.

import type { ChainablePromiseElement } from "webdriverio";

export type Width = "wide" | "phone";

export interface Scene {
  name: string;
  widths: Width[];
  /** Path and query, loaded fresh for every shot. */
  url: string;
  /** localStorage on top of the shot's own (theme, language, first run seen); null removes a key. */
  storage?: Record<string, string | null>;
  /** What is done once the page is up. */
  act?: (browser: WebdriverIO.Browser) => Promise<void>;
  /** Present once the scene is reached, once or many times over (a list's rows). */
  ready: string;
}

const both: Width[] = ["wide", "phone"];

/** The note most scenes open: tags, a link, a list. */
const note = "/notes?file=20260801_093000.md";
/** The one Codex, three versions behind its draft. */
const codex = "/codex?file=20260701_090000.md";

/** Ctrl, not ⌘: the app takes either, and ⌘ would reach the macOS menu first (⌘H, ⌘W). */
async function press(browser: WebdriverIO.Browser, ...keys: string[]): Promise<void> {
  await browser.keys(["Control", ...keys]);
}

/**
 * The element's own click, as a script: WebDriver's click leaves the pointer over the element and
 * the focus ring on it, which a shot of what the click opened would then carry.
 */
async function clickOn(
  browser: WebdriverIO.Browser,
  element: WebdriverIO.Element | ChainablePromiseElement,
): Promise<void> {
  await browser.execute((target: HTMLElement) => {
    target.click();
  }, element);
}

/** Refuses a selector that names several elements, unless `strict: false` asks for the first. */
async function click(
  browser: WebdriverIO.Browser,
  selector: string,
  options: { strict?: boolean } = {},
): Promise<void> {
  const element = await browser.$(selector, options);
  await element.waitForExist({ timeout: 10_000 });
  await clickOn(browser, element);
}

/** A row of the sheet that is up, by its id (`lib/pick.ts`). */
function row(id: string): string {
  return `.foot-sheet [data-pick="${id}"]`;
}

/** The places, called up by the word at the foot. */
async function places(browser: WebdriverIO.Browser): Promise<void> {
  await click(browser, ".foot-line .foot-place");
  await browser.$(row("/codex")).waitForExist({ timeout: 10_000 });
}

/** What can be made, called up by the first mark after the × and its line on the places. */
async function make(browser: WebdriverIO.Browser): Promise<void> {
  await places(browser);
  await click(browser, ".foot-sheet > .foot-row > .foot-mark:nth-child(3)");
  await browser.$(row("jot")).waitForExist({ timeout: 10_000 });
}

/** The search with something typed: a word, or a day in figures. */
async function search(browser: WebdriverIO.Browser, words: string): Promise<void> {
  await press(browser, "k");
  const field = await browser.$(".search-input");
  await field.waitForExist({ timeout: 10_000 });
  await field.setValue(words);
}

/** The template the fixtures write a day with. A wide window's list is called up first. */
async function openDaily(browser: WebdriverIO.Browser): Promise<void> {
  await browser.$(".templates").waitForExist({ timeout: 10_000 });
  const listed = await browser.$(".templates .list-pane").isExisting();
  if (!listed) {
    await places(browser);
  }
  await browser.$(".list-pane .record", { strict: false }).waitForExist({ timeout: 10_000 });
  // webdriverio's own map on $$ answers a promise; a plain array maps as usual
  const rows = [...(await browser.$$(".list-pane .record"))];
  const titles = await Promise.all(rows.map((one) => one.getText()));
  const daily = rows[titles.findIndex((title) => title.includes("daily"))];
  if (daily === undefined) {
    throw new Error(`no template row reads "daily": ${titles.join(" / ")}`);
  }
  await clickOn(browser, daily);
}

/** What one of the settings brings out: a sheet, or a few words under its row. */
function setting(name: string, id: string, ready = ".foot-sheet"): Scene {
  return {
    name: `settings-${name}`,
    widths: both,
    url: "/settings",
    act: (browser) => click(browser, `.settings [data-pick="${id}"]`),
    ready,
  };
}

export const scenes: Scene[] = [
  {
    name: "first-run",
    widths: both,
    url: "/",
    storage: { "first-run-dismissed": null },
    ready: ".foot-sheet",
  },
  { name: "scrawl", widths: both, url: "/", ready: '.day-group[data-day="2026-08-01"]' },
  {
    name: "scrawl-entry",
    widths: both,
    url: "/",
    // The newest line, so that nothing is scrolled to reach it
    act: (browser) => click(browser, "[data-entry] .entry-text", { strict: false }),
    ready: ".under",
  },
  { name: "places", widths: both, url: "/", act: places, ready: row("/codex") },
  {
    // A wide window's list stands over the places, and nowhere else
    name: "places-list",
    widths: ["wide"],
    url: note,
    act: places,
    ready: ".foot-sheet .record",
  },
  { name: "make", widths: both, url: "/notes", act: make, ready: row("jot") },
  {
    name: "quick-jot",
    widths: both,
    url: "/notes",
    act: async (browser) => {
      await make(browser);
      await click(browser, row("jot"));
    },
    ready: ".foot-sheet-layer .capture-line",
  },
  {
    name: "template-picker",
    widths: both,
    url: "/notes",
    act: async (browser) => {
      await make(browser);
      await click(browser, row("template"));
    },
    ready: row("daily.md"),
  },
  {
    name: "search",
    widths: both,
    url: "/notes",
    act: (browser) => press(browser, "k"),
    ready: ".foot-sheet .search-input",
  },
  {
    name: "search-word",
    widths: both,
    url: "/notes",
    act: (browser) => search(browser, "flyout"),
    ready: ".sheet-found .record",
  },
  {
    name: "search-day",
    widths: both,
    url: "/notes",
    act: (browser) => search(browser, "8/1"),
    ready: ".sheet-found .record",
  },
  {
    name: "search-tag",
    widths: both,
    url: "/",
    act: (browser) => click(browser, ".entry-text .tag-inline", { strict: false }),
    ready: ".sheet-found .record",
  },
  {
    name: "keys",
    widths: ["wide"],
    url: note,
    act: (browser) => browser.keys(["?"]),
    ready: ".foot-sheet .pick-row-aside",
  },
  { name: "notes-list", widths: ["phone"], url: "/notes", ready: ".list-pane .record" },
  { name: "note-viewer", widths: both, url: note, ready: ".note-title-view" },
  {
    name: "note-code-mermaid",
    widths: both,
    url: "/notes?file=20260802_141500.md",
    ready: ".mermaid-figure svg",
  },
  {
    name: "note-mindmap",
    widths: both,
    url: "/notes?file=20260804_170000.md",
    ready: ".mindmap-view svg g",
  },
  { name: "note-writing", widths: both, url: `${note}&edit=1`, ready: ".ProseMirror" },
  {
    name: "note-sheet",
    widths: both,
    url: "/notes?file=20260806_120000.md",
    act: (browser) => press(browser, "."),
    ready: row("map"),
  },
  {
    name: "note-tags",
    widths: both,
    url: note,
    act: async (browser) => {
      await press(browser, ".");
      await click(browser, ".tag-editor .sheet-word--ask");
    },
    ready: ".tag-editor-offered",
  },
  {
    name: "note-details",
    widths: both,
    url: note,
    act: (browser) => press(browser, "Shift", "I"),
    ready: ".foot-sheet .sheet-details",
  },
  { name: "codex-list", widths: ["phone"], url: "/codex", ready: ".list-pane .record" },
  { name: "codex-viewer", widths: both, url: codex, ready: ".note-title-view" },
  {
    name: "codex-versions",
    widths: both,
    url: codex,
    act: (browser) => press(browser, "Shift", "H"),
    ready: ".foot-sheet [data-pick]",
  },
  {
    name: "codex-compared",
    widths: both,
    url: codex,
    act: async (browser) => {
      await press(browser, "Shift", "H");
      // The last of them is the oldest, which differs the most
      await click(browser, ".foot-sheet [data-pick]:last-child");
    },
    ready: ".markdown-preview--marked",
  },
  { name: "settings", widths: both, url: "/settings", ready: ".settings .pick-row" },
  setting("language", "language", ".settings .under"),
  setting("theme", "theme", ".settings .under"),
  setting("glyphs", "glyphs"),
  setting("outside", "outside"),
  setting("connection", "sync"),
  { name: "templates", widths: ["phone"], url: "/templates", ready: ".templates .record" },
  {
    name: "template-editor",
    widths: both,
    url: "/templates",
    act: openDaily,
    ready: ".template-body-input",
  },
  {
    name: "template-sheet",
    widths: both,
    url: "/templates",
    act: async (browser) => {
      await openDaily(browser);
      await browser.$(".template-body-input").waitForExist({ timeout: 10_000 });
      await press(browser, ".");
    },
    ready: row("today"),
  },
];
