import { describe, expect, it } from "vitest";

/**
 * The same thing looks the same wherever it is called from. Each surface used to bring its own
 * button, menu and dialog, and no test saw it: every one of them worked. This reads the
 * components instead, so a second look for something that has one fails by name.
 */

// What is copied into ui/ draws its button once, and is held to where it is used instead
const sources = Object.entries(
  import.meta.glob(["../**/*.tsx", "!../**/*.test.tsx", "!./ui/*.tsx"], {
    query: "?raw",
    import: "default",
    eager: true,
  }) as Record<string, string>,
);

/** What is pressed, by the class that draws it. */
const PRESSED = {
  // Words: a row of a sheet, one on the row at the foot, one of a few on a line
  words: ["foot-word", "pick-row", "sheet-word"],
  // A picture instead of a word, on the row at the foot
  marks: ["foot-mark"],
  // Where you are, by its word; on a phone's level the ‹ that goes back there
  place: ["foot-place"],
  // What was written, wherever it is listed
  records: ["record"],
  // The one place each is needed
  single: [
    // The press that has to be held
    "hold-button",
    // The keyboard's way to what can be done with the words it lies over. It draws only its ring
    "under-opener",
    // Takes back the words just sent, and undoes what a toast tells of
    "entry-take-back",
    "undo-toast-action",
    // Notation over the keyboard, drawn because its words would not fit
    "markdown-toolbar-tool",
    // The × after a tag
    "sheet-own-remove",
    // The days beside the list
    "scrubber-thumb",
    // The browser harness's stand-in for the desktop under the one-line window
    "capture-stand-in-scrim",
  ],
};

function files(pattern: RegExp): string[] {
  return sources
    .filter(([, code]) => pattern.test(code))
    .map(([file]) => file.replace(/^.*\//u, ""))
    .toSorted();
}

/** Each `<button` with the first class it wears. */
function buttons(): { file: string; wears: string }[] {
  return sources.flatMap(([file, code]) =>
    code
      .split(/<button\b/u)
      .slice(1)
      .map((tag) => ({
        file,
        wears: /class=(?:\{\[?\s*)?["`](?<first>[\w-]+)/u.exec(tag)?.groups?.first ?? "no class",
      })),
  );
}

describe("one look for one thing", () => {
  it("reads the components", () => {
    expect(sources.length).toBeGreaterThan(30);
    expect(buttons().length).toBeGreaterThan(30);
  });

  it("draws what is pressed in one of the ways there are", () => {
    const known = new Set(Object.values(PRESSED).flat());

    expect(buttons().filter(({ wears }) => !known.has(wears))).toStrictEqual([]);
  });

  // A Note, a place and what a search found are one row
  it("draws every row of the column at the left in one place", () => {
    expect(files(/<SidebarMenuButton\b/u)).toStrictEqual(["SideButton.tsx"]);
  });

  it("raises everything called up on the one sheet", () => {
    expect(files(/role="dialog"|<dialog/u)).toStrictEqual(["FootSheet.tsx"]);
    expect(files(/role="(?:menu|tooltip|tablist)"|<select/u)).toStrictEqual([]);
  });

  // A note's tags are words on a line, and so is what one being typed there could be
  it("lists what a word being typed could be in rows, or on the line of the tags", () => {
    expect(files(/role="listbox"/u)).toStrictEqual(["FieldRows.tsx", "TagEditor.tsx"]);
  });

  // Side by side at the foot a picture is read at a glance, and only the ones everyone knows are
  // drawn. In a row, on a page, in a list the app speaks in words. What the selected words can be
  // made is a letter that looks like it. The rest draws a × beside the thing it takes off, the
  // glass a search field is known by, and the caret that says a word brings a board
  it("draws an icon only at the foot, over the keyboard, for selected words, to search and as a ×", () => {
    expect(files(/<Icon\b/u)).toStrictEqual([
      "FootLine.tsx",
      "FootMark.tsx",
      "HoldButton.tsx",
      "MarkdownToolbar.tsx",
      "ScrawlActions.tsx",
      "SearchNarrow.tsx",
      "SideColumn.tsx",
      "TagEditor.tsx",
      "TextMarks.tsx",
    ]);
  });
});
