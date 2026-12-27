import { createSignal, flush } from "solid-js";
import { describe, it, expect, afterAll, afterEach, beforeAll, beforeEach, vi } from "vitest";
import { render, fireEvent, cleanup, screen, waitFor } from "@solidjs/testing-library";
import { mockIPC, clearMocks } from "@tauri-apps/api/mocks";
import { page } from "vitest/browser";
import SearchField from "./SearchField";
import type { SearchFieldCommand } from "./SearchField";
import type { SearchHit } from "../lib/commands";
import type { FootPlace } from "../lib/foot-places";
import { loadGlyphs } from "../lib/glyphs";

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

function renderField(hits: SearchHit[], tags: string[] = [], commands: SearchFieldCommand[] = []) {
  const searches: Search[] = [];
  mockIPC((cmd, args) => {
    if (cmd === "search_records") {
      searches.push(args as unknown as Search);
      return hits;
    }
    return cmd === "recent_records" ? hits.slice(0, (args as { limit: number }).limit) : [];
  });
  const onOpen = vi.fn<(hit: SearchHit) => void>();
  const onClose = vi.fn<() => void>();
  render(() => (
    <SearchField
      seed={{ tags }}
      commands={commands}
      places={[]}
      onOpen={onOpen}
      onClose={onClose}
    />
  ));
  const input = screen.getByRole<HTMLInputElement>("searchbox");
  return { searches, onOpen, onClose, input };
}

function typed(input: HTMLInputElement, value: string): void {
  fireEvent.input(input, { target: { value } });
}

/** The first result's title. */
const label = (): Element | null => document.querySelector(".palette-row-label");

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

  // A search that could not run is not the same as one that found nothing, and the next one runs
  it("says why a search failed, and answers the next one", async () => {
    const { input } = renderField([hit("買い物")]);
    await screen.findByText("買い物");
    mockIPC(() => {
      // oxlint-disable-next-line no-throw-literal
      throw { kind: "io", message: "disk gone" };
    });
    typed(input, "メモ");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("disk gone");
    expect(document.querySelector(".search-empty:not([role])")).toBeNull();

    mockIPC(() => [hit("メモ帳")]);
    typed(input, "メモ帳");

    await waitFor(() => expect(label()?.textContent).toBe("メモ帳"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("opens on the newest records and the chips, without searching", async () => {
    const { searches } = renderField([hit("買い物")]);

    await screen.findByText("買い物");
    expect(screen.queryByRole("group", { name: "種類" })).not.toBeNull();
    expect(searches).toHaveLength(0);
  });

  it("stops the newest records at twenty", async () => {
    const many = Array.from({ length: 25 }, (_, i) => hit(`記録${String(i)}`));
    renderField(many);

    await screen.findByText("記録19");
    expect(screen.queryByText("記録20")).toBeNull();
  });

  it("lists the day a number names, then the records that say the number", async () => {
    const { input } = renderField([]);
    const day = `${String(new Date().getFullYear())}-01-01`;
    const both = hit("0101 号室", { date: day });
    const answers: { asked: string; found: SearchHit[] }[] = [
      { asked: `/${day}/${day}`, found: [hit("元日の散歩", { date: day }), both] },
      { asked: "0101/null/null", found: [hit("電話 0101"), both] },
    ];
    mockIPC((_cmd, args) => {
      const { query, filter } = args as unknown as Search;
      const wanted = `${query}/${String(filter.from)}/${String(filter.to)}`;
      return answers.filter(({ asked }) => asked === wanted).flatMap(({ found }) => found);
    });

    typed(input, "0101");

    await screen.findByText("元日の散歩");
    const rows = [...document.querySelectorAll(".palette-row-label")].map((el) => el.textContent);
    expect(rows).toStrictEqual(["元日の散歩", "0101 号室", "電話 0101"]);
  });

  it("says nothing is found only when something was asked", async () => {
    const { input } = renderField([]);

    await waitFor(() => expect(screen.queryByText(/見つかりません/u)).toBeNull());
    typed(input, "ない");

    await screen.findByText(/見つかりません/u);
  });

  // WKWebView gives a button no focus on click, so the field would see focus go nowhere and
  // close under the pointer before the click arrived
  it("keeps the focus when a chip is pressed with the mouse", () => {
    renderField([]);

    const notPrevented = fireEvent.mouseDown(screen.getByRole("button", { name: "Note" }));

    expect(notPrevented).toBe(false);
  });

  it("lists on its own once a word is typed, and brings the chips", async () => {
    const { input } = renderField([hit("買い物")]);

    typed(input, "kai");

    await screen.findByText("買い物");
    expect(screen.queryByRole("button", { name: "今週" })).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Codex" })).not.toBeNull();
  });

  it("opens with the tag it was given", async () => {
    const { searches } = renderField([hit("買い物")], ["sync"]);

    await screen.findByText("買い物");
    expect(searches[0]?.tags).toStrictEqual(["sync"]);
  });

  it("narrows by the chips, and a chip pressed again lets go", async () => {
    const { searches } = renderField([hit("買い物")], ["sync"]);
    await screen.findByText("買い物");

    fireEvent.click(screen.getByRole("button", { name: "Codex" }));
    fireEvent.click(screen.getByRole("button", { name: "今日" }));
    await waitFor(() => {
      expect(searches.at(-1)?.filter.kind).toBe("codex");
      expect(searches.at(-1)?.filter.from).not.toBeNull();
    });

    fireEvent.click(screen.getByRole("button", { name: "今日" }));
    fireEvent.click(screen.getByRole("button", { name: "すべて" }));

    await waitFor(() => {
      expect(searches.at(-1)?.filter).toStrictEqual({ kind: null, from: null, to: null });
    });
  });

  // The chip stays a condition: the field does not fold around a choice still on
  it("keeps the list when the word goes but a chip is still on", async () => {
    const { input } = renderField([hit("買い物")]);
    typed(input, "kai");
    await screen.findByText("買い物");
    fireEvent.click(screen.getByRole("button", { name: "Note" }));

    typed(input, "");

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Note" }).getAttribute("aria-pressed")).toBe(
        "true",
      );
    });
    expect(screen.queryByText("買い物")).not.toBeNull();
  });

  it("removes the last tag on Backspace in an empty field", async () => {
    const { input, searches } = renderField([hit("買い物")], ["sync", "sf6"]);
    await screen.findByText("買い物");

    fireEvent.keyDown(input, { key: "Backspace" });

    await waitFor(() => {
      expect(searches.at(-1)?.tags).toStrictEqual(["sync"]);
    });
  });

  it("says what to do when nothing is found", async () => {
    const { input } = renderField([]);

    typed(input, "ない");

    await expect(
      screen.findByText("見つかりません。条件を一つ外してみてください。"),
    ).resolves.toBeInstanceOf(HTMLElement);
  });

  it("says the list stopped at the cap", async () => {
    const many = Array.from({ length: 100 }, (_, i) => hit(`行 ${String(i)}`));
    const { input } = renderField(many);

    typed(input, "gyo");

    await expect(screen.findByText("100 件まで")).resolves.toBeInstanceOf(HTMLElement);
  });

  it("opens the record that is pressed", async () => {
    const found = hit("買い物");
    const { input, onOpen } = renderField([found]);
    typed(input, "kai");

    fireEvent.click(await screen.findByRole("button", { name: /買い物/u }));

    expect(onOpen).toHaveBeenCalledExactlyOnceWith(found);
  });

  // The results read from the top as Scrawl does: the next one is drawn below, so ↓ moves to it
  it("opens with Enter, and the arrows move the choice", async () => {
    const second = hit("二つ目");
    const { input, onOpen } = renderField([hit("一つ目"), second]);
    typed(input, "ord");
    await waitFor(() => expect(document.querySelector(".palette-count")).not.toBeNull());

    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(onOpen).toHaveBeenCalledExactlyOnceWith(second);
  });

  // The Enter that confirms a conversion is the IME's, and so are the arrows choosing one (#102)
  it.each([{ isComposing: true }, { keyCode: 229 }])(
    "leaves the keys to the IME: %o",
    async (ime) => {
      const { input, onOpen, onClose } = renderField([hit("一つ目"), hit("二つ目")]);
      typed(input, "ord");
      await screen.findByText("二つ目");

      fireEvent.keyDown(input, { key: "ArrowDown", ...ime });
      fireEvent.keyDown(input, { key: "Enter", ...ime });
      fireEvent.keyDown(input, { key: "Escape", ...ime });

      expect(onOpen).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
    },
  );

  it("closes on Esc", () => {
    const { input, onClose } = renderField([]);

    fireEvent.keyDown(input, { key: "Escape" });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("gives the keys back to what had them", () => {
    const before = document.createElement("textarea");
    document.body.append(before);
    before.focus();
    const { input } = renderField([]);

    fireEvent.keyDown(input, { key: "Escape" });

    expect(document.activeElement).toBe(before);
    before.remove();
  });

  describe("commands", () => {
    const settings: SearchFieldCommand = {
      id: "go-settings",
      label: "設定を開く",
      icon: "gear",
      shortcut: "⌘,",
      run: vi.fn<() => void>(),
    };

    afterEach(() => vi.mocked(settings.run).mockClear());

    it("offers the places on an empty field, and Enter stays on the first record", async () => {
      const found = hit("週次の件");
      const scrawl: SearchFieldCommand = {
        ...settings,
        id: "go-scrawl",
        label: "Scrawl",
        place: true,
      };
      const { input, onOpen } = renderField([found], [], [settings, scrawl]);

      await screen.findByText("週次の件");

      expect(screen.queryByRole("button", { name: /Scrawl/u })).not.toBeNull();
      expect(screen.queryByText("設定を開く")).toBeNull();
      fireEvent.keyDown(input, { key: "Enter" });
      expect(onOpen).toHaveBeenCalledExactlyOnceWith(found);
    });

    it("offers a command whose name matches the word", async () => {
      const { input, onClose } = renderField([], [], [settings]);
      typed(input, "設定");

      fireEvent.click(await screen.findByRole("button", { name: /設定を開く/u }));

      expect(settings.run).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    // Enter is for the record found. A word that happens to name a command must not run it
    it("keeps Enter on the first record when both match", async () => {
      const found = hit("週次の件");
      const { input, onOpen } = renderField([found], [], [settings]);
      typed(input, "設定");
      await waitFor(() => expect(document.querySelector(".palette-count")).not.toBeNull());

      fireEvent.keyDown(input, { key: "Enter" });

      expect(onOpen).toHaveBeenCalledExactlyOnceWith(found);
      expect(settings.run).not.toHaveBeenCalled();
    });

    it("runs nothing on an Enter that outran the search", async () => {
      const { input, onOpen } = renderField([hit("週次の件")], [], [settings]);
      typed(input, "設定");

      fireEvent.keyDown(input, { key: "Enter" });

      expect(settings.run).not.toHaveBeenCalled();
      expect(onOpen).not.toHaveBeenCalled();
      await screen.findByText("週次の件");
    });

    it("does not offer commands once a chip narrows the search", async () => {
      renderField([hit("週次の件")], ["sync"], [settings]);

      await screen.findByText("週次の件");

      expect(screen.queryByText("設定を開く")).toBeNull();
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

    it("draws a registered glyph in a result's title, as Scrawl does", async () => {
      renderField([hit(TITLE)]);

      await waitFor(() => {
        expect(label()?.querySelector("img.glyph")?.getAttribute("src")).toBe(URL_623K);
      });
      // An unregistered name is not a glyph
      expect(label()?.textContent).toBe("対空は  で取る、:foo: は字のまま");
    });

    it("still underlines the word typed beside the glyph", async () => {
      const { input } = renderField([hit(TITLE)]);

      typed(input, "取る");

      await waitFor(() => {
        expect(label()?.querySelector("mark")?.textContent).toBe("取る");
      });
      expect(label()?.querySelector("img.glyph")).not.toBeNull();
    });
  });

  describe("as drawn", () => {
    beforeAll(async () => {
      await import("../index.css");
    });

    // The field stays at the foot, but what it finds reads from the top as Scrawl does: the
    // places first, then the records, newest first
    it("draws the rows in their order from the top", async () => {
      const scrawl: SearchFieldCommand = {
        id: "go-scrawl",
        label: "Scrawl",
        icon: "gear",
        shortcut: "",
        place: true,
        run: vi.fn<() => void>(),
      };
      renderField([hit("一つ目"), hit("二つ目")], [], [scrawl]);
      await screen.findByText("二つ目");

      const tops = [...document.querySelectorAll(".palette-row")].map(
        (row) => row.getBoundingClientRect().top,
      );

      expect(tops).toHaveLength(3);
      expect(tops).toStrictEqual(tops.toSorted((a, b) => a - b));
    });
  });
});

function phonePlaces(): FootPlace[] {
  return [
    { id: "/settings", label: "設定", run: vi.fn<() => void>() },
    { id: "/notes", label: "Note", run: vi.fn<() => void>() },
    { id: "/", label: "Scrawl", here: true, run: vi.fn<() => void>() },
  ];
}

/** Everything the field lists, each row as it reads. */
const rowTexts = (): (string | null)[] =>
  [...document.querySelectorAll("[data-row]")].map((row) => row.textContent);

describe("SearchField on a phone", () => {
  const settings: SearchFieldCommand = {
    id: "sync-now",
    label: "今すぐ同期",
    icon: "gear",
    shortcut: "⌘S",
    run: vi.fn<() => void>(),
  };

  function call(options: { hits?: SearchHit[]; listed?: FootPlace[]; places?: boolean } = {}) {
    const asked: string[] = [];
    mockIPC((cmd) => {
      asked.push(cmd);
      return cmd === "search_records" ? (options.hits ?? []) : [hit("最近の記録")];
    });
    const onOpen = vi.fn<(hit: SearchHit) => void>();
    const onClose = vi.fn<() => void>();
    render(() => (
      <SearchField
        seed={{ places: options.places }}
        commands={[settings]}
        places={options.listed ?? phonePlaces()}
        onOpen={onOpen}
        onClose={onClose}
      />
    ));
    return { asked, onOpen, onClose, input: screen.getByRole<HTMLInputElement>("searchbox") };
  }

  beforeAll(async () => {
    await import("../index.css");
    await page.viewport(390, 844);
  });

  afterEach(() => {
    cleanup();
    clearMocks();
  });

  afterAll(() => page.viewport(1280, 800));

  // Asked where to go, it answers that alone: no records, no chips, no headings, no marks
  it("lists the places by their names and nothing else", async () => {
    const { asked } = call({ places: true });

    expect(rowTexts()).toStrictEqual(["設定", "Note", "Scrawl"]);
    expect(document.querySelector(".search .icon")).toBeNull();
    expect(screen.queryByRole("group", { name: "種類" })).toBeNull();
    expect(document.querySelector(".palette-section")).toBeNull();
    expect(document.querySelector(".palette-row--active")).toBeNull();
    expect(screen.getByText("Scrawl").closest("[aria-current=page]")).not.toBeNull();
    // Nothing is shown, so nothing is read
    await Promise.resolve();
    expect(asked).toStrictEqual([]);
  });

  // A sync failing meanwhile adds its row on top. The place under the thumb is still that place
  it("keeps the places standing when a failure joins them", () => {
    mockIPC(() => []);
    const [listed, setListed] = createSignal<FootPlace[]>(phonePlaces());
    render(() => (
      <SearchField
        seed={{ places: true }}
        commands={[]}
        places={listed()}
        onOpen={vi.fn<() => void>()}
        onClose={vi.fn<() => void>()}
      />
    ));
    const scrawl = screen.getByRole("button", { name: "Scrawl" });

    setListed([
      { id: "fault", label: "同期に失敗", fault: true, run: vi.fn<() => void>() },
      ...phonePlaces(),
    ]);
    flush();

    expect(rowTexts()).toStrictEqual(["同期に失敗", "設定", "Note", "Scrawl"]);
    expect(screen.getByRole("button", { name: "Scrawl" })).toBe(scrawl);
  });

  // The word was pressed to go somewhere: a keyboard coming up would cover half the way
  it("keeps the keyboard down when called for the places, and brings it for a search", () => {
    const { input } = call({ places: true });
    expect(document.activeElement).not.toBe(input);
    expect(document.querySelector(".search")?.contains(document.activeElement)).toBe(true);
    cleanup();

    const search = call();
    expect(document.activeElement).toBe(search.input);
  });

  it("goes to the place pressed, and closes", () => {
    const listed = phonePlaces();
    const { onClose } = call({ listed, places: true });

    fireEvent.click(screen.getByRole("button", { name: "Note" }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(listed[1]?.run).toHaveBeenCalledTimes(1);
  });

  // A narrow window has a keyboard too. The focus is on the list then, not on the field
  it("goes to the place the arrows lit on an Enter, and to none before they do", () => {
    const listed = phonePlaces();
    const { onClose } = call({ listed, places: true });
    const list = document.activeElement as HTMLElement;

    fireEvent.keyDown(list, { key: "Enter" });
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(list, { key: "ArrowDown" });
    expect(document.querySelector(".palette-row--active")?.textContent).toBe("Note");
    fireEvent.keyDown(list, { key: "Enter" });

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(listed[1]?.run).toHaveBeenCalledTimes(1);
  });

  // Nothing is lit on an empty field, so there is nothing Enter could have been aimed at
  it("does nothing on an Enter in the empty field", () => {
    const listed = phonePlaces();
    const { input, onClose } = call({ listed });

    fireEvent.keyDown(input, { key: "Enter" });

    expect(onClose).not.toHaveBeenCalled();
    for (const place of listed) {
      expect(place.run).not.toHaveBeenCalled();
    }
  });

  it("finds by a word: the records in their own words, and the chips to narrow them", async () => {
    const { input } = call({ hits: [hit("会議メモ"), hit("散歩", { kind: "scrawl" })] });

    typed(input, "メモ");

    await screen.findByText("散歩");
    expect(rowTexts()).toStrictEqual(["会議メモ", "散歩"]);
    expect(screen.queryByRole("group", { name: "種類" })).not.toBeNull();
    expect(document.querySelector(".kind-dot")).toBeNull();
    expect(document.querySelector(".palette-count")).toBeNull();
    expect(document.querySelector(".palette-row--active")).toBeNull();
  });

  // Found in the body and not in the title, the row would otherwise not say why it is there
  it("adds the words around a match only where the title does not hold it", async () => {
    const { input } = call({
      hits: [
        hit("献立", { snippet: "金曜はカレーにする", match_start: 3, match_len: 3 }),
        hit("旅行", { snippet: "旅行 荷物は前の日に" }),
      ],
    });

    typed(input, "カレー");

    await screen.findByText("旅行");
    expect(rowTexts()).toStrictEqual(["献立金曜はカレーにする", "旅行"]);
  });

  // What stays behind a word: a sync by hand has no button on a phone's page
  it("runs a command named by the word", async () => {
    const { input } = call();

    typed(input, "同期");
    fireEvent.click(await screen.findByRole("button", { name: "今すぐ同期" }));

    expect(settings.run).toHaveBeenCalledTimes(1);
  });

  it("closes on the word that took the place of the screen's name", () => {
    const { onClose } = call({ places: true });

    fireEvent.click(screen.getByRole("button", { name: "閉じる" }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
