import { createRoot, createSignal, flush, onSettled, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import {
  describe,
  it,
  expect,
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  onTestFinished,
  vi,
} from "vitest";
import { render, fireEvent, cleanup, screen, waitFor, within } from "@solidjs/testing-library";
import { mockIPC, clearMocks } from "@tauri-apps/api/mocks";
import { page, userEvent } from "vitest/browser";
import SideColumn from "./SideColumn";
import type { SideColumnProps } from "./SideColumn";
import type { SearchHit, TagUsage } from "../lib/commands";
import { loadGlyphs } from "../lib/glyphs";
import type { PickRow } from "../lib/pick";
import { SEARCH_CAP } from "../lib/search-condition";
import type { FoundNote } from "../lib/search-hits";
import { ShellProvider, useShell } from "../lib/shell";
import type { SideRow } from "../lib/side-list";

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

const NOTES = [
  {
    filename: "20260902_090000.md",
    path: "",
    time: "2026-09-02T09:00:00",
    tags: [],
    preview: "# 二日",
    kind: "note",
  },
  {
    filename: "20260901_090000.md",
    path: "",
    time: "2026-09-01T09:00:00",
    tags: [],
    preview: "# 育つ文書",
    kind: "codex",
  },
];

interface Setup {
  find?: SearchHit[] | Find;
  tags?: TagUsage[];
  /** The screen on show has files of its own. As a function, they are read again as they change. */
  rows?: SideRow[] | (() => SideRow[]);
  make?: PickRow[];
  /** A tag was pressed to get here. */
  tag?: string;
  props?: Partial<SideColumnProps>;
}

const place = (label: string, change: Partial<PickRow> = {}): PickRow => ({
  id: label,
  label,
  run: vi.fn<() => void>(),
  ...change,
});

/** The column, over a core that finds `find(asked)` whatever is asked. */
function renderColumn({ find = [], tags = TAGS, rows, make, tag, props }: Setup = {}) {
  const searches: Search[] = [];
  mockIPC((cmd, args) => {
    if (cmd === "count_tags") {
      return tags;
    }
    if (cmd === "list_notes") {
      return NOTES;
    }
    const asked = args as unknown as Search;
    searches.push(asked);
    return (typeof find === "function" ? find(asked) : find) ?? [];
  });
  const calls = {
    onSettings: vi.fn<() => void>(),
    onNote: vi.fn<(route: string) => void>(),
    onHit: vi.fn<(hit: SearchHit) => void>(),
    onMap: vi.fn<(notes: FoundNote[], tags: string[]) => void>(),
    onClose: vi.fn<() => void>(),
  };
  // Called up over a screen that has said what it has, as the app does
  const Screen = (): JSX.Element => {
    const shell = useShell();
    const [called, setCalled] = createSignal(false);
    onSettled(() => {
      if (rows) {
        shell.setList(() => ({ rows: typeof rows === "function" ? rows() : rows, make }));
      }
      if (tag) {
        shell.findTag(tag);
      }
      setCalled(true);
    });
    return (
      <Show when={called()}>
        <SideColumn
          asked
          searching
          places={[place("Codex"), place("Note", { here: true }), place("Scrawl")]}
          make={[place("Note を作る")]}
          {...calls}
          {...props}
        />
      </Show>
    );
  };
  const { unmount } = render(() => (
    <ShellProvider>
      <Screen />
    </ShellProvider>
  ));
  flush();
  const input = screen.getByRole<HTMLInputElement>("searchbox");
  return { ...calls, searches, unmount, input };
}

const row = (label: string, change: Partial<SideRow> = {}): SideRow => ({
  id: label,
  label,
  here: false,
  open: vi.fn<() => void>(),
  ...change,
});

function typed(input: HTMLInputElement, value: string): void {
  fireEvent.input(input, { target: { value } });
}

const press = (name: string | RegExp): void => {
  fireEvent.click(screen.getByRole("button", { name }));
};

/** Presses a key where the focus is, and says where the focus went. */
const keyed = (key: string, change: KeyboardEventInit = {}): Element | null => {
  fireEvent.keyDown(document.activeElement ?? document.body, { key, ...change });
  return document.activeElement;
};

/** The middle of what is drawn there, as a pointer event says it. */
const middleOf = (el: Element): { clientX: number; clientY: number } => {
  const box = el.getBoundingClientRect();
  return { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 };
};

/** Every row over the places, as it reads. */
const listed = (): (string | null)[] =>
  [...document.querySelectorAll("[data-slot='sidebar-content'] button")].map(
    (one) => one.textContent,
  );

/** The words that narrow a search, as they read: what each is set to, or else what it is. */
const narrowed = (): (string | null)[] =>
  screen
    .queryAllByRole("group", { name: "絞り込み" })
    .flatMap((group) => within(group).getAllByRole("button"))
    .map((one) => one.textContent);

/** What the board that is out offers, the ones that are on in brackets. */
const offered = (): string[] =>
  screen
    .queryAllByRole("option")
    .map((one) =>
      one.getAttribute("aria-checked") === "true"
        ? `[${String(one.textContent)}]`
        : String(one.textContent),
    );

/** Presses one of the words once it is there: the tags in use are read first. */
const narrowTo = async (word: string): Promise<void> => {
  fireEvent.click(await screen.findByRole("button", { name: new RegExp(`^${word}`, "u") }));
};

/** And then a choice on the board it brings. */
const narrow = async (word: string, choice: string): Promise<void> => {
  await narrowTo(word);
  fireEvent.mouseDown(screen.getByRole("option", { name: choice }));
};

/** The row of the board the keys are on. */
const keysOn = (): string | null | undefined =>
  screen.queryAllByRole("option").find((one) => one.ariaSelected === "true")?.textContent;

/** The row that lays what a tag gathers on a map. */
const mapRow = (): HTMLElement | null => screen.queryByRole("button", { name: "マップで見る" });

describe("SideColumn", () => {
  beforeAll(async () => {
    await import("../index.css");
    await page.viewport(1280, 800);
  });

  afterEach(() => {
    cleanup();
    clearMocks();
  });

  describe("what the screen has", () => {
    it("lists it by name, the one on the page on a ground of its own", () => {
      renderColumn({ rows: [row("一つ目"), row("二つ目", { here: true, side: "未保存" })] });

      expect(listed()).toStrictEqual(["一つ目", "二つ目 未保存"]);
      const here = screen.getByRole("button", { name: /二つ目/u });
      expect([here.getAttribute("aria-current"), here.dataset.active]).toStrictEqual([
        "page",
        "true",
      ]);
      expect(screen.getByRole("button", { name: "一つ目" }).dataset.active).toBeUndefined();
    });

    // Scrawl and Settings have none of their own, and a Note is what is looked for from there
    it("lists the Notes where a screen has nothing of its own", async () => {
      const { onNote, onClose } = renderColumn();

      await waitFor(() => expect(listed()).toStrictEqual(["二日"]));
      press("二日");

      expect(onNote).toHaveBeenCalledExactlyOnceWith("/notes?file=20260902_090000.md");
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("opens the one that is pressed, and goes", () => {
      const open = vi.fn<() => void>();
      const { onClose } = renderColumn({ rows: [row("一つ目", { open })] });

      press("一つ目");

      expect(open).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    // What can be done with it stands under its title, which a stroke to the left on it calls up
    it("asks about a row by a stroke on it, where it can be asked", () => {
      const ask = vi.fn<() => void>();
      renderColumn({ rows: [row("一つ目", { ask }), row("二つ目")] });
      const [first, second] = document.querySelectorAll<HTMLElement>("[data-id]");

      first?.dispatchEvent(new CustomEvent("palm:ask"));

      expect(ask).toHaveBeenCalledTimes(1);
      expect([first?.dataset.swipe, second?.dataset.swipe]).toStrictEqual(["", undefined]);
    });

    // The list is read again on every return to the window and every sync. A hand stepping
    // through it with ↓ stays on its row
    it("keeps its rows, and the keys on one, when the screen reads its list again", () => {
      const [rows, setRows] = createRoot(() => createSignal([row("一つ目"), row("二つ目")]));
      renderColumn({ rows });
      const second = screen.getByRole("button", { name: "二つ目" });
      second.focus();

      setRows([row("新しい"), row("一つ目"), row("二つ目")]);
      flush();

      expect(listed()).toStrictEqual(["新しい", "一つ目", "二つ目"]);
      expect(document.activeElement).toBe(second);
    });

    // 7: "make" let go on a row writes there instead, at its end
    it("takes what is made onto the row it is carried to", async () => {
      const append = vi.fn<() => void>();
      const { onClose } = renderColumn({ rows: [row("一つ目"), row("二つ目", { append })] });
      await waitFor(() =>
        expect(screen.getByRole("navigation").getBoundingClientRect().left).toBe(0),
      );
      const make = screen.getByRole("button", { name: "作る" });
      const from = middleOf(make);
      const to = middleOf(screen.getByRole("button", { name: "二つ目" }));

      fireEvent.pointerDown(make, { pointerType: "mouse", button: 0, ...from });
      fireEvent.pointerMove(make, { pointerType: "mouse", ...to });
      flush();
      expect(document.querySelector(".carry-words")?.textContent).toBe("「二つ目」の末尾に書く");
      fireEvent.pointerUp(make, { pointerType: "mouse", ...to });

      expect(append).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  // Its own first letters stand on one edge, whatever they name, and a title ends where the row
  // does. Its ground is a step darker than the page: that alone parts the two
  it("sets every word on one edge, on a ground with no line and no shadow", async () => {
    renderColumn({ rows: [row("一つ目", { here: true }), row("とても長い題".repeat(9))] });
    const column = screen.getByRole("navigation");
    await waitFor(() => expect(column.getBoundingClientRect().left).toBe(0));
    const names = [...column.querySelectorAll<HTMLElement>(".side-name")];

    expect(new Set(names.map((name) => name.getBoundingClientRect().left))).toStrictEqual(
      new Set([16]),
    );
    expect(new Set(names.map((name) => name.getBoundingClientRect().height)).size).toBe(1);
    expect(names[1].scrollWidth).toBeGreaterThan(names[1].clientWidth);
    const { width, height } = column.getBoundingClientRect();
    const { backgroundColor, borderRightWidth, boxShadow } = getComputedStyle(column);
    expect([width, height, borderRightWidth, boxShadow]).toStrictEqual([240, 800, "0px", "none"]);
    expect(backgroundColor).not.toBe(getComputedStyle(document.body).backgroundColor);
  });

  describe("the places", () => {
    it("stand under it, and what failed over them", () => {
      renderColumn({
        props: { places: [place("同期できません", { tone: "danger" }), place("Note")] },
      });
      const places = screen.getByRole("list", { name: "場所" });

      expect(
        within(places)
          .getAllByRole("button")
          .map((one) => one.textContent),
      ).toStrictEqual(["同期できません", "Note"]);
      expect(
        getComputedStyle(within(places).getByRole("button", { name: "同期できません" })).color,
      ).not.toBe(getComputedStyle(within(places).getByRole("button", { name: "Note" })).color);
    });

    // Asked of the Notes, a word says nothing of what the next surface has
    it("forget what was asked before", async () => {
      const codex = place("Codex");
      const { input } = renderColumn({
        find: [hit("買い物")],
        rows: [row("一つ目")],
        props: { places: [codex] },
      });
      typed(input, "買");
      await waitFor(() => expect(listed()).toStrictEqual(["買い物 Note"]));

      press("Codex");

      expect(codex.run).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(listed()).toStrictEqual(["一つ目"]));
      expect(input.value).toBe("");
    });

    it("have the settings and what can be made after them", async () => {
      const { onSettings } = renderColumn({
        rows: [],
        make: [place("テンプレートを作る")],
      });

      press("設定");
      expect(onSettings).toHaveBeenCalledTimes(1);

      press("作る");
      const sheet = await screen.findByRole("dialog", { name: "作る" });
      expect(
        within(sheet)
          .getAllByRole("button")
          .map((one) => one.textContent)
          .filter(Boolean),
      ).toStrictEqual(["テンプレートを作る", "Note を作る"]);
    });
  });

  describe("the search over it", () => {
    it("takes the keys when it is what was asked for", () => {
      const { input } = renderColumn();

      expect(document.activeElement).toBe(input);
    });

    it("offers what a search can be narrowed to, and asks nothing", async () => {
      const { searches } = renderColumn({ find: [hit("買い物")], rows: [row("一つ目")] });

      await narrowTo("タグ");

      expect(offered()).toStrictEqual(["#design", "#perf", "#sync"]);
      expect(listed()).toStrictEqual(["一つ目"]);
      expect(searches).toHaveLength(0);
    });

    // Called up to choose a Note from, the column says nothing of a search but its field
    it("offers nothing until the caret is in it", async () => {
      const { input } = renderColumn({ rows: [row("一つ目")], props: { searching: false } });
      expect(narrowed()).toStrictEqual([]);

      input.focus();
      await waitFor(() => expect(narrowed()).toStrictEqual(["種類", "期間", "タグ"]));
      expect(offered()).toStrictEqual([]);

      screen.getByRole("button", { name: "一つ目" }).focus();
      await waitFor(() => expect(narrowed()).toStrictEqual([]));
    });

    it("brings what a word can be set to under it, and puts it away again", async () => {
      renderColumn();

      press("種類");
      expect(offered()).toStrictEqual(["[すべて]", "Scrawl", "Note", "Codex"]);
      expect(screen.getByRole("button", { name: "種類" }).ariaExpanded).toBe("true");

      press("期間");
      expect(offered()).toStrictEqual(["[いつでも]", "今日", "今週", "今月"]);

      press("期間");
      await waitFor(() => expect(offered()).toStrictEqual([]));
    });

    it("puts the board away alone when what is beside it is pressed", () => {
      const { onClose } = renderColumn();
      press("種類");

      fireEvent.click(document.querySelector(".side-narrow-veil") as Element);

      expect(offered()).toStrictEqual([]);
      expect(onClose).not.toHaveBeenCalled();
    });

    it("has no word for the tags while there is none in use", async () => {
      renderColumn({ tags: [] });

      await waitFor(() => expect(narrowed()).toStrictEqual(["種類", "期間"]));
    });

    it("offers the six tags used most", async () => {
      const many = Array.from({ length: 9 }, (_, i) => ({
        tag: `t${i}`,
        notes: 9 - i,
        entries: 0,
      }));
      renderColumn({ tags: many });

      await narrowTo("タグ");

      expect(offered()).toStrictEqual(["#t0", "#t1", "#t2", "#t3", "#t4", "#t5"]);
    });

    // A tag pressed on a record or a note asks for what else carries it. It is the first one in
    // sight whether or not it is among the most used, and a press on it lets it go
    it("opened by a tag, lists what carries it", async () => {
      const { searches } = renderColumn({
        find: [hit("買い物")],
        tag: "Perf",
        rows: [row("一つ目")],
      });

      await waitFor(() => expect(listed()).toStrictEqual(["買い物 Note"]));

      expect(searches.map(({ query, tags }) => ({ query, tags }))).toStrictEqual([
        { query: "", tags: ["Perf"] },
      ]);
      await waitFor(() => expect(narrowed()).toStrictEqual(["種類", "期間", "#Perf"]));

      press("タグ #Perf");
      expect(offered()).toStrictEqual(["[#Perf]", "#design", "#sync"]);
      fireEvent.mouseDown(screen.getByRole("option", { name: "#Perf" }));

      await waitFor(() => expect(listed()).toStrictEqual(["一つ目"]));
      expect(narrowed()).toStrictEqual(["種類", "期間", "タグ"]);
    });

    // The words stay where they are, or what was found would jump as the keys go to it
    it("lists what a word finds in place of what the screen has", async () => {
      const { input } = renderColumn({ find: [hit("買い物")], rows: [row("一つ目")] });
      await waitFor(() => expect(narrowed()).toHaveLength(3));

      typed(input, "買");

      await waitFor(() => expect(listed()).toStrictEqual(["買い物 Note"]));
      expect(narrowed()).toStrictEqual(["種類", "期間", "タグ"]);
      screen.getByRole("button", { name: /買い物/u }).focus();
      flush();
      expect(narrowed()).toStrictEqual(["種類", "期間", "タグ"]);

      typed(input, "");

      await waitFor(() => expect(listed()).toStrictEqual(["一つ目"]));
    });

    it("lists on a choice alone, and says each in the place of its word", async () => {
      const { searches } = renderColumn({ find: [hit("買い物")] });

      await narrow("期間", "今日");
      await narrow("タグ", "#perf");
      await narrow("種類", "Codex");

      await waitFor(() => expect(searches.at(-1)?.filter.kind).toBe("codex"));
      expect(searches.at(-1)?.tags).toStrictEqual(["perf"]);
      expect(searches.at(-1)?.filter.from).toBe(searches.at(-1)?.filter.to);
      await waitFor(() => expect(listed()).toStrictEqual(["買い物 Note"]));
      expect(narrowed()).toStrictEqual(["Codex", "今日", "#perf"]);
      // One press is one choice: the board goes with it
      expect(offered()).toStrictEqual([]);
    });

    it("lets a choice go when it is pressed again, or when its board's first row is", async () => {
      renderColumn({ rows: [row("一つ目")] });
      await narrow("種類", "Codex");
      await narrow("期間", "今日");
      await narrow("タグ", "#perf");

      await narrow("タグ", "#perf");
      await narrow("期間", "今日");
      await narrow("種類", "すべて");

      expect(narrowed()).toStrictEqual(["種類", "期間", "タグ"]);
      // Nothing is asked any more, so what the screen has is back
      expect(listed()).toStrictEqual(["一つ目"]);
    });

    // A word is narrowed further by a choice made before it, and that has to be seen
    it("keeps the choices that narrow a word over what it finds", async () => {
      const { input, searches } = renderColumn({ find: [hit("買い物")] });
      await narrow("期間", "今日");

      typed(input, "買");

      await waitFor(() => expect(searches.at(-1)?.query).toBe("買"));
      expect(searches.at(-1)?.filter.from).not.toBeNull();
      expect(narrowed()).toContain("今日");
    });

    // The tags in use are read while they are wanted, and the one that is on outlives that
    it("still says the tag that is on once the keys go to what was found", async () => {
      renderColumn({ find: [hit("買い物")] });
      await narrow("タグ", "#perf");

      const first = await screen.findByRole("button", { name: /買い物/u });
      first.focus();
      flush();

      expect(narrowed()).toStrictEqual(["種類", "期間", "#perf"]);
    });

    it("removes the last tag on Backspace in an empty field", async () => {
      const { input, searches } = renderColumn({ find: [hit("買い物")] });
      await narrow("タグ", "#perf");
      await narrow("タグ", "#sync");
      expect(narrowed()).toStrictEqual(["種類", "期間", "#perf #sync"]);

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
      const { input } = renderColumn({
        find: ({ query, filter }) => found[`${query}/${String(filter.from)}`],
      });

      typed(input, "0101");

      await waitFor(() =>
        expect(listed()).toStrictEqual(["0101 号室 Note", "元日の散歩 Scrawl", "電話 0101 Note"]),
      );
    });

    it("says so when nothing is found, and only once something was asked", async () => {
      const { input } = renderColumn();
      expect(screen.queryByText("見つかりません")).toBeNull();

      typed(input, "ない");

      await expect(screen.findByText("見つかりません")).resolves.toBeInstanceOf(HTMLElement);
    });

    it("says when the list stopped at the cap", async () => {
      const { input } = renderColumn({
        find: Array.from({ length: SEARCH_CAP }, (_, i) => hit(`行 ${i}`)),
      });

      typed(input, "行");

      await expect(screen.findByText("新しい 100 件まで")).resolves.toBeInstanceOf(HTMLElement);
    });

    // A search that could not run is not the same as one that found nothing, and the next one runs
    it("says why a search failed, and answers the next one", async () => {
      const { input } = renderColumn({ find: failingFor("メモ", [hit("メモ帳")]) });

      typed(input, "メモ");
      const alert = await screen.findByRole("alert");
      expect(alert.textContent).toContain("disk gone");
      expect(screen.queryByText("見つかりません")).toBeNull();
      typed(input, "メモ帳");

      await waitFor(() => expect(listed()).toStrictEqual(["メモ帳 Note"]));
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("opens the record that is pressed, and goes", async () => {
      const found = hit("買い物");
      const { input, onHit, onClose } = renderColumn({ find: [found] });
      typed(input, "買");

      fireEvent.click(await screen.findByRole("button", { name: /買い物/u }));

      expect(onHit).toHaveBeenCalledExactlyOnceWith(found);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("opens the first record on Enter, and nothing on one that outran the search", async () => {
      const first = hit("一つ目");
      const { input, onHit } = renderColumn({
        find: [first, hit("一つ前", { date: "2026-08-31" })],
      });
      typed(input, "一つ");

      fireEvent.keyDown(input, { key: "Enter" });
      expect(onHit).not.toHaveBeenCalled();
      await screen.findByRole("button", { name: /一つ前/u });
      fireEvent.keyDown(input, { key: "Enter" });

      expect(onHit).toHaveBeenCalledExactlyOnceWith(first);
    });
  });

  // What the rows say one under another, laid out to be read together
  describe("the map of what carries a tag", () => {
    const NOTE = hit("朝の決まり");
    const CODEX = hit("夜の決まり", { kind: "codex" });
    const LINE = hit("早く寝る #if-then", { kind: "scrawl", filename: null, index: 2 });

    it("is made of the Notes and the Codexes found, and the column goes", async () => {
      const { onMap, onClose } = renderColumn({ find: [NOTE, CODEX, LINE], tag: "if-then" });
      await waitFor(() => expect(mapRow()).not.toBeNull());

      press("マップで見る");

      expect(onMap).toHaveBeenCalledExactlyOnceWith(
        [
          { kind: "note", filename: "朝の決まり.md", title: "朝の決まり" },
          { kind: "codex", filename: "夜の決まり.md", title: "夜の決まり" },
        ],
        ["if-then"],
      );
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    // What was found before stays drawn until the answer lands, and a map of it would be of another tag
    it("is not made of what the search before it found", async () => {
      const found: Record<string, SearchHit[]> = {
        "if-then": [NOTE, CODEX],
        "if-then sync": [CODEX],
      };
      const { onMap, onClose } = renderColumn({
        find: ({ tags }) => found[tags.join(" ")],
        tag: "if-then",
      });
      await screen.findByRole("button", { name: /朝の決まり/u });
      await narrow("タグ", "#sync");

      press("マップで見る");
      expect(onMap).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
      await waitFor(() => expect(screen.queryByRole("button", { name: /朝の決まり/u })).toBeNull());
      press("マップで見る");

      expect(onMap).toHaveBeenCalledExactlyOnceWith(
        [{ kind: "codex", filename: "夜の決まり.md", title: "夜の決まり" }],
        ["if-then", "sync"],
      );
    });

    it("is there for a tag that was typed", async () => {
      const { input } = renderColumn({ find: [NOTE] });

      typed(input, "#if-then");

      await waitFor(() => expect(mapRow()).not.toBeNull());
    });

    it("is not there for a word alone", async () => {
      const { input } = renderColumn({ find: [NOTE] });

      typed(input, "決まり");

      await screen.findByRole("button", { name: /朝の決まり/u });
      expect(mapRow()).toBeNull();
    });

    it("is not there for a tag that no Note carries", async () => {
      renderColumn({ find: [LINE], tag: "if-then" });

      await screen.findByRole("button", { name: /早く寝る/u });
      expect(mapRow()).toBeNull();
    });
  });

  describe("its keys", () => {
    it("are its own once it was asked for, and start from the one on the page", () => {
      renderColumn({
        rows: [row("一つ目"), row("二つ目", { here: true }), row("三つ目")],
        props: { searching: false },
      });
      expect(document.activeElement).toBe(screen.getByRole("navigation", { name: "一覧" }));

      expect(keyed("ArrowDown")?.textContent).toBe("二つ目");
      expect(keyed("ArrowDown")?.textContent).toBe("三つ目");
      expect(keyed("ArrowDown")?.textContent).toBe("三つ目");
      expect(keyed("ArrowUp")?.textContent).toBe("二つ目");
    });

    // The next record is drawn below, so ↓ goes down to it, and over the first is the field
    // Rows stand on each other: a ring 2px out would lie over the next one's ground
    it("are ringed inside the row they are on", async () => {
      renderColumn({ rows: [row("一つ目"), row("二つ目")] });

      await userEvent.keyboard("{ArrowDown}");

      const on = document.activeElement as HTMLElement;
      const { outlineStyle, outlineWidth, outlineOffset } = getComputedStyle(on);
      expect([on.textContent, outlineStyle, outlineWidth, outlineOffset]).toStrictEqual([
        "一つ目",
        "solid",
        "2px",
        "-2px",
      ]);
    });

    it("walk what was found, and go back to the field with a letter", async () => {
      const { input } = renderColumn({
        find: [hit("一つ目"), hit("二つ目", { date: "2026-08-31" })],
      });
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

    // The caret stays in the field, as it does under what / brings
    it("are the board's while one is out", async () => {
      const { input, searches } = renderColumn({ find: [hit("一つ目")], rows: [row("二つ目")] });
      press("種類");
      expect(keysOn()).toBeUndefined();

      expect(keyed("ArrowDown")).toBe(input);
      keyed("ArrowDown");
      expect(keysOn()).toBe("Scrawl");
      keyed("ArrowUp");
      keyed("ArrowUp");
      expect(keysOn()).toBe("Codex");
      keyed("Enter");

      await waitFor(() => expect(searches.at(-1)?.filter.kind).toBe("codex"));
      expect(offered()).toStrictEqual([]);
    });

    it("put the board away on Escape, and what is typed puts it away too", () => {
      const { input } = renderColumn();
      // Whether an Escape is left for the page to answer (`isPageEscape`)
      const left: boolean[] = [];
      const answer = (e: KeyboardEvent): void => {
        left.push(!e.defaultPrevented);
      };
      globalThis.addEventListener("keydown", answer);
      onTestFinished(() => globalThis.removeEventListener("keydown", answer));

      press("種類");
      keyed("Escape");
      expect(offered()).toStrictEqual([]);
      keyed("Escape");
      expect(left).toStrictEqual([false, true]);

      press("種類");
      typed(input, "買");
      expect(offered()).toStrictEqual([]);
    });

    // The Enter that confirms a conversion is the IME's, and so are the arrows choosing one (#102)
    it.each([{ isComposing: true }, { keyCode: 229 }])("are left to the IME: %o", async (ime) => {
      const { input, onHit } = renderColumn({ find: [hit("一つ目")] });
      typed(input, "一つ");
      await screen.findByRole("button", { name: /一つ目/u });

      expect(keyed("ArrowDown", ime)).toBe(input);
      keyed("Enter", ime);

      expect(onHit).not.toHaveBeenCalled();
    });

    it("go back to what had them, unless something was opened", async () => {
      const before = document.createElement("textarea");
      document.body.append(before);
      before.focus();
      const closed = renderColumn();

      closed.unmount();
      expect(document.activeElement).toBe(before);

      const opened = renderColumn({ find: [hit("一つ目")] });
      typed(opened.input, "一つ");
      fireEvent.click(await screen.findByRole("button", { name: /一つ目/u }));
      opened.unmount();
      expect(document.activeElement).not.toBe(before);
      before.remove();
    });

    // Looked at by a pointer at the edge, it leaves the keys to the page
    it("stay the page's while it is only looked at", () => {
      const before = document.createElement("textarea");
      document.body.append(before);
      before.focus();

      renderColumn({ props: { asked: false, searching: false } });

      expect(document.activeElement).toBe(before);
      expect(document.querySelector(".side-veil")).toBeNull();
      before.remove();
    });
  });

  it("goes when the page beside it is pressed", () => {
    const { onClose } = renderColumn();

    fireEvent.click(document.querySelector(".side-veil") as Element);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  describe("on a phone", () => {
    beforeAll(() => page.viewport(390, 844));

    afterAll(() => page.viewport(1280, 800));

    it("leaves a strip of the page it came over, and rows as high as a finger", () => {
      renderColumn({ rows: [row("一つ目")] });

      expect(document.querySelector(".side-column")?.getBoundingClientRect().width).toBe(318);
      expect(screen.getByRole("button", { name: "一つ目" }).offsetHeight).toBeGreaterThanOrEqual(
        44,
      );
    });

    // The keyboard goes, and what was found has its room
    it("puts the keyboard away once a choice is made", async () => {
      const { input } = renderColumn();
      expect(document.activeElement).toBe(input);

      await narrow("期間", "今日");

      expect(document.activeElement).not.toBe(input);
    });

    // With the keyboard down the words are still there to be pressed
    it("narrows further after that", async () => {
      renderColumn({ find: [hit("買い物")] });
      await narrow("期間", "今日");

      await narrow("タグ", "#perf");

      await waitFor(() => expect(narrowed()).toStrictEqual(["種類", "今日", "#perf"]));
    });

    it("leaves the keyboard down when a tag has asked already", () => {
      const { input } = renderColumn({ find: [hit("買い物")], tag: "perf" });

      expect(document.activeElement).not.toBe(input);
    });

    it("gives the room of the places to what is found while the keyboard is up", async () => {
      const { input } = renderColumn({ rows: [row("一つ目")] });
      expect(screen.queryByRole("list", { name: "場所" })).toBeNull();

      input.blur();

      await expect(screen.findByRole("list", { name: "場所" })).resolves.toBeInstanceOf(
        HTMLElement,
      );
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
      const { input } = renderColumn({ find: [hit(TITLE)] });

      typed(input, "取る");

      const mark = await screen.findByText("取る");
      expect(mark.tagName).toBe("MARK");
      expect(document.querySelector(".side-name img.glyph")?.getAttribute("src")).toBe(URL_623K);
      // An unregistered name is not a glyph
      expect(listed()).toStrictEqual(["対空は  で取る、:foo: は字のまま Note"]);
    });
  });
});
