import { describe, it, expect, afterAll, afterEach, beforeAll, beforeEach, vi } from "vitest";
import { render, fireEvent, cleanup, screen, waitFor, within } from "@solidjs/testing-library";
import { mockIPC, clearMocks } from "@tauri-apps/api/mocks";
import { page } from "vitest/browser";
import SearchField from "./SearchField";
import type { SearchHit, TagUsage } from "../lib/commands";
import { loadGlyphs } from "../lib/glyphs";
import { SEARCH_CAP } from "../lib/search-condition";

function hit(title: string, change: Partial<SearchHit> = {}): SearchHit {
  return {
    kind: "note",
    title,
    snippet: title,
    date: "2026-09-01",
    filename: `${title}.md`,
    index: null,
    tags: [],
    match_start: null,
    match_len: null,
    ...change,
  };
}

interface Search {
  query: string;
  tags: string[];
  filter: { kind: string | null; from: string | null; to: string | null };
}

const TAGS: TagUsage[] = ["design", "perf", "sync"].map((tag) => ({ tag, notes: 1, entries: 1 }));

/** What the core answers with; `undefined` is a search that finds nothing. */
type Find = (asked: Search) => SearchHit[] | undefined;

/** A core that cannot read for this one word. */
const failingFor =
  (word: string, otherwise: SearchHit[]): Find =>
  ({ query }) => {
    if (query === word) {
      // oxlint-disable-next-line no-throw-literal
      throw { kind: "io", message: "disk gone" };
    }
    return otherwise;
  };

/** The search, over a core that finds `find(asked)` whatever is asked. */
function renderField(find: SearchHit[] | Find, tags = TAGS, tag?: string) {
  const searches: Search[] = [];
  mockIPC((cmd, args) => {
    if (cmd === "count_tags") {
      return tags;
    }
    const asked = args as unknown as Search;
    searches.push(asked);
    return (typeof find === "function" ? find(asked) : find) ?? [];
  });
  const onOpen = vi.fn<(hit: SearchHit) => void>();
  const onClose = vi.fn<() => void>();
  const { unmount } = render(() => (
    <SearchField tag={tag} noteTitles={new Map()} onOpen={onOpen} onClose={onClose} />
  ));
  const input = screen.getByRole<HTMLInputElement>("searchbox");
  return { searches, onOpen, onClose, unmount, input };
}

function typed(input: HTMLInputElement, value: string): void {
  fireEvent.input(input, { target: { value } });
}

const press = (name: string | RegExp): void => {
  fireEvent.click(screen.getByRole("button", { name }));
};

/** Presses a key where the focus is, and says where the focus went. */
const keyed = (key: string): Element | null => {
  fireEvent.keyDown(document.activeElement ?? document.body, { key });
  return document.activeElement;
};

/** Every record listed, as it reads. */
const records = (): (string | null)[] =>
  [...document.querySelectorAll(".record")].map((row) => row.textContent);

/** The choices in sight, the ones that are on in brackets. */
const choices = (): string[][] =>
  screen.queryAllByRole("group").map((group) =>
    within(group)
      .getAllByRole("button")
      .map((one) =>
        one.getAttribute("aria-pressed") === "true"
          ? `[${String(one.textContent)}]`
          : String(one.textContent),
      ),
  );

const KINDS = ["[すべて]", "Scrawl", "Note", "Codex"];
const PERIODS = ["[いつでも]", "今日", "今週", "今月"];

describe("SearchField", () => {
  beforeAll(() => page.viewport(1280, 800));

  afterEach(() => {
    cleanup();
    clearMocks();
  });

  it("takes the keys the moment it opens", () => {
    const { input } = renderField([]);

    expect(document.activeElement).toBe(input);
  });

  // The page is still there under it, so nothing is listed before it is asked for
  it("opens on what a search can be narrowed to, and asks nothing", async () => {
    const { searches } = renderField([hit("買い物")]);

    await screen.findByRole("button", { name: "#perf" });

    expect(choices()).toStrictEqual([KINDS, PERIODS, ["#design", "#perf", "#sync"]]);
    expect(records()).toStrictEqual([]);
    expect(searches).toHaveLength(0);
  });

  it("offers the six tags used most", async () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ tag: `t${i}`, notes: 9 - i, entries: 0 }));
    renderField([], many);

    await screen.findByRole("button", { name: "#t5" });

    expect(screen.queryByRole("button", { name: "#t6" })).toBeNull();
  });

  // A tag pressed on a record or a note asks for what else carries it. It is the first one in
  // sight whether or not it is among the most used, and a press on it lets it go
  it("opened by a tag, lists what carries it", async () => {
    const { searches } = renderField([hit("買い物")], TAGS, "Perf");

    await waitFor(() => expect(records()).toStrictEqual(["買い物 Note"]));

    expect(searches.map(({ query, tags }) => ({ query, tags }))).toStrictEqual([
      { query: "", tags: ["Perf"] },
    ]);
    await waitFor(() =>
      expect(choices()).toStrictEqual([KINDS, PERIODS, ["[#Perf]", "#design", "#sync"]]),
    );

    press("#Perf");

    await waitFor(() => expect(records()).toStrictEqual([]));
    expect(choices()).toStrictEqual([KINDS, PERIODS, ["#Perf", "#design", "#sync"]]);
  });

  // What was typed says what is wanted. The choices come back with an empty field
  it("lists what a word finds, and the choices give way to it", async () => {
    const { input } = renderField([hit("買い物")]);

    typed(input, "買");

    await waitFor(() => expect(records()).toStrictEqual(["買い物 Note"]));
    expect(choices()).toStrictEqual([]);

    typed(input, "");

    await waitFor(() => expect(records()).toStrictEqual([]));
    expect(choices()[0]).toStrictEqual(KINDS);
  });

  it("lists on a choice alone, and keeps them all in sight", async () => {
    const { searches } = renderField([hit("買い物")]);
    await screen.findByRole("button", { name: "#perf" });

    press("Codex");
    press("今日");
    press("#perf");

    await waitFor(() => expect(searches.at(-1)?.tags).toStrictEqual(["perf"]));
    expect(searches.at(-1)?.filter.kind).toBe("codex");
    expect(searches.at(-1)?.filter.from).toBe(searches.at(-1)?.filter.to);
    await waitFor(() => expect(records()).toStrictEqual(["買い物 Note"]));
    expect(choices()).toStrictEqual([
      ["すべて", "Scrawl", "Note", "[Codex]"],
      ["いつでも", "[今日]", "今週", "今月"],
      ["#design", "[#perf]", "#sync"],
    ]);
  });

  it("lets a choice go when it is pressed again, or when its line's first word is", async () => {
    renderField([]);
    await screen.findByRole("button", { name: "#perf" });
    press("Codex");
    press("今日");
    press("#perf");

    press("#perf");
    press("今日");
    press("すべて");

    expect(choices().slice(0, 2)).toStrictEqual([KINDS, PERIODS]);
    // Nothing is asked any more, so nothing is listed over the page
    expect(document.querySelector(".sheet-found")).toBeNull();
  });

  // A word is narrowed further by a choice made before it, and that has to be seen
  it("keeps the choices that narrow a word beside it", async () => {
    const { input, searches } = renderField([hit("買い物")]);
    press("Note");

    typed(input, "買");

    await waitFor(() => expect(searches.at(-1)?.query).toBe("買"));
    expect(searches.at(-1)?.filter.kind).toBe("note");
    expect(choices()).toStrictEqual([["[Note]"]]);
  });

  it("removes the last tag on Backspace in an empty field", async () => {
    const { input, searches } = renderField([hit("買い物")]);
    await screen.findByRole("button", { name: "#perf" });
    press("#perf");
    press("#sync");

    fireEvent.keyDown(input, { key: "Backspace" });

    await waitFor(() => expect(searches.at(-1)?.tags).toStrictEqual(["perf"]));
  });

  it("lists the day a number names together with the records that say the number", async () => {
    const day = `${String(new Date().getFullYear())}-01-01`;
    const both = hit("0101 号室", { date: day });
    const found: Record<string, SearchHit[]> = {
      [`/${day}`]: [hit("元日の散歩", { date: day, kind: "scrawl", index: 3 }), both],
      "0101/null": [hit("電話 0101", { date: "2020-05-05" }), both],
    };
    const { input } = renderField(({ query, filter }) => found[`${query}/${String(filter.from)}`]);

    typed(input, "0101");

    await waitFor(() =>
      expect(records()).toStrictEqual(["0101 号室 Note", "元日の散歩", "電話 0101 Note"]),
    );
  });

  it("says so when nothing is found, and only once something was asked", async () => {
    const { input } = renderField([]);
    expect(screen.queryByText("見つかりません")).toBeNull();

    typed(input, "ない");

    await expect(screen.findByText("見つかりません")).resolves.toBeInstanceOf(HTMLElement);
  });

  it("says when the list stopped at the cap", async () => {
    const { input } = renderField(Array.from({ length: SEARCH_CAP }, (_, i) => hit(`行 ${i}`)));

    typed(input, "行");

    await expect(screen.findByText("新しい 100 件まで")).resolves.toBeInstanceOf(HTMLElement);
  });

  // A search that could not run is not the same as one that found nothing, and the next one runs
  it("says why a search failed, and answers the next one", async () => {
    const { input } = renderField(failingFor("メモ", [hit("メモ帳")]));

    typed(input, "メモ");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("disk gone");
    expect(screen.queryByText("見つかりません")).toBeNull();
    typed(input, "メモ帳");

    await waitFor(() => expect(records()).toStrictEqual(["メモ帳 Note"]));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("opens the record that is pressed", async () => {
    const found = hit("買い物");
    const { input, onOpen } = renderField([found]);
    typed(input, "買");

    fireEvent.click(await screen.findByRole("button", { name: /買い物/u }));

    expect(onOpen).toHaveBeenCalledExactlyOnceWith(found);
  });

  it("opens the first record on Enter, and nothing on one that outran the search", async () => {
    const first = hit("一つ目");
    const { input, onOpen } = renderField([first, hit("一つ前", { date: "2026-08-31" })]);
    typed(input, "一つ");

    fireEvent.keyDown(input, { key: "Enter" });
    expect(onOpen).not.toHaveBeenCalled();
    await screen.findByRole("button", { name: /一つ前/u });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(onOpen).toHaveBeenCalledExactlyOnceWith(first);
  });

  // The next record is drawn below, so ↓ goes down to it, and over the first is the field
  it("walks the records with the arrows, and goes back to the field with a letter", async () => {
    const { input } = renderField([hit("一つ目"), hit("二つ目", { date: "2026-08-31" })]);
    typed(input, "つ目");
    const [first, second] = await screen.findAllByRole("button", { name: /つ目/u });

    expect(keyed("ArrowDown")).toBe(first);
    expect(keyed("ArrowDown")).toBe(second);
    expect(keyed("ArrowDown")).toBe(second);
    expect(keyed("ArrowUp")).toBe(first);
    expect(keyed("ArrowUp")).toBe(input);
    expect(keyed("ArrowDown")).toBe(first);
    expect(keyed("a")).toBe(input);
  });

  // The Enter that confirms a conversion is the IME's, and so are the arrows choosing one (#102)
  it.each([{ isComposing: true }, { keyCode: 229 }])(
    "leaves the keys to the IME: %o",
    async (ime) => {
      const { input, onOpen } = renderField([hit("一つ目")]);
      typed(input, "一つ");
      await screen.findByRole("button", { name: /一つ目/u });

      fireEvent.keyDown(input, { key: "ArrowDown", ...ime });
      fireEvent.keyDown(input, { key: "Enter", ...ime });

      expect(document.activeElement).toBe(input);
      expect(onOpen).not.toHaveBeenCalled();
    },
  );

  it("gives the keys back to what had them, unless a record was opened", async () => {
    const before = document.createElement("textarea");
    document.body.append(before);
    before.focus();
    const closed = renderField([]);

    closed.unmount();
    expect(document.activeElement).toBe(before);

    const opened = renderField([hit("一つ目")]);
    typed(opened.input, "一つ");
    fireEvent.click(await screen.findByRole("button", { name: /一つ目/u }));
    opened.unmount();
    expect(document.activeElement).not.toBe(before);
    before.remove();
  });

  describe("on a phone", () => {
    beforeAll(() => page.viewport(390, 844));

    afterAll(() => page.viewport(1280, 800));

    // The keyboard goes, and what was found has its room
    it("puts the keyboard away once a choice is made", () => {
      const { input } = renderField([]);

      press("Note");

      expect(document.activeElement).not.toBe(input);
    });

    it("leaves the keyboard down when a tag has asked already", () => {
      const { input } = renderField([hit("買い物")], TAGS, "perf");

      expect(document.activeElement).not.toBe(input);
    });
  });

  describe("glyphs", () => {
    const URL_623K = "data:image/svg+xml;base64,PHN2Zy8+";
    const TITLE = "対空は :623k: で取る、:foo: は字のまま";

    beforeEach(async () => {
      mockIPC((cmd) => (cmd === "read_glyphs" ? [{ name: "623k", url: URL_623K }] : null));
      await loadGlyphs();
    });

    afterEach(async () => {
      // The table is the app's, not the field's, so it outlives the render
      mockIPC(() => []);
      await loadGlyphs();
    });

    it("draws a registered glyph in a record found, and still underlines the word", async () => {
      const { input } = renderField([hit(TITLE)]);

      typed(input, "取る");

      const mark = await screen.findByText("取る");
      expect(mark.tagName).toBe("MARK");
      expect(document.querySelector(".record img.glyph")?.getAttribute("src")).toBe(URL_623K);
      // An unregistered name is not a glyph
      expect(records()).toStrictEqual(["対空は  で取る、:foo: は字のまま Note"]);
    });
  });
});
