import { flush, lazy } from "solid-js";
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within } from "@solidjs/testing-library";
import { mockIPC, clearMocks } from "@tauri-apps/api/mocks";
import { page } from "vitest/browser";
import { useLocation, useNavigate } from "@solidjs/router";
import type { Location } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { useShell } from "../lib/shell";
import type { Shell } from "../lib/shell";
import { t } from "../lib/i18n";
import { landing } from "../test-landing";
import { TestRouter } from "../test-router";
import { HINT_HOLD_MS } from "../lib/hints";
import { onTouch } from "../test/touch";
import { noteState } from "../test/note-state";
import AppLayout from "./AppLayout";

// Android's back: AppLayout imports the app module on demand, and only when the user agent says
// Android. The handler it registers is kept so a test can press the key itself
const android = vi.hoisted(() => ({
  press: undefined as ((payload: { canGoBack: boolean }) => void) | undefined,
  exit: vi.fn<(code?: number) => Promise<void>>(),
}));
vi.mock(import("@tauri-apps/api/app"), () => ({
  onBackButtonPress: (handler: (payload: { canGoBack: boolean }) => void) => {
    android.press = handler;
    return Promise.resolve({ unregister: () => Promise.resolve() });
  },
  exit: android.exit,
  // Read by Settings, the one real screen mounted here
  getVersion: () => Promise.resolve("1.2.3"),
}));

// AppLayout owns its ShellProvider, so the shell and the URL are read from inside a route. Every
// route mounts the same probe: what matters here is the chrome around it, not the page itself
let shell: Shell | undefined;
let location: Location | undefined;
let navigateTo: ((to: string) => void) | undefined;

function Screen(): JSX.Element {
  shell = landing(useShell());
  location = useLocation();
  const navigate = useNavigate();
  navigateTo = (to) => navigate(to);
  return <p class="probe-screen">{location.pathname}</p>;
}

function theShell(): Shell {
  if (!shell) {
    throw new Error("the shell was not captured");
  }
  return shell;
}

/** Where the router stands now, as one string: `/notes?file=…&edit=1`. */
function here(): string {
  if (!location) {
    throw new Error("the location was not captured");
  }
  return `${location.pathname}${location.search}`;
}

/** A pause for seeing something not happen. `waitFor` waits until it does, so it is no use. */
function sleep(ms: number): Promise<void> {
  // oxlint-disable-next-line promise/avoid-new
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** The ID `create_draft` answers with: the bare filename, as core returns it. */
const NEW_FILE = "20260101_120000.md";

/** The shape of the `CommandError` Tauri rejects with. The frontend reads only `kind`. */
const commandError = (kind: string, message: string): Error =>
  Object.assign(new Error(message), { kind });

let calls: { cmd: string; args: Record<string, unknown> }[];
/** Commands that reject with a CommandError in this test. */
let refused: Set<string>;

const HANDLERS: Record<string, (args: Record<string, unknown>) => unknown> = {
  // Connected, with its key: the first run's sheet stays away and the state reads "synced"
  get_sync_config: () => ({
    bucket_url: "https://r2.invalid/notes",
    region: "auto",
    key_id: "key-id",
    auto_sync: false,
    sync_on_start: false,
  }),
  has_sync_key: () => true,
  is_sync_config_editable: () => true,
  list_glyphs: () => [],
  read_glyphs: () => [],
  "plugin:deep-link|get_current": () => null,
  "plugin:geolocation|check_permissions": () => ({
    location: "denied",
    coarseLocation: "denied",
  }),
  create_draft: () => NEW_FILE,
  // The one-line window rereads the day to take a line back
  read_scrawl_by_date: () => [],
  // What the search offers the moment it opens, and what it finds
  count_tags: () => [],
  search_records: () => [],
  list_notes: () => [],
  list_scrawl_dates: () => [],
  list_templates: () => [{ filename: "weekly.md", name: "週次", tags: [], body: "" }],
  create_from_template: () => ({ filename: NEW_FILE }),
};

function mockCommands(): void {
  mockIPC(
    (cmd, args) => {
      const payload = (args ?? {}) as Record<string, unknown>;
      calls.push({ cmd, args: payload });
      if (refused.has(cmd)) {
        throw commandError("io", `refused: ${cmd}`);
      }
      const handler = HANDLERS[cmd];
      if (!handler) {
        throw new Error(`unexpected command ${cmd}`);
      }
      return handler(payload);
    },
    { shouldMockEvents: true },
  );
}

const ROUTE_PATHS = ["/", "/notes", "/codex", "/templates", "/settings"];

/**
 * Mounts the chrome at `/`, then moves to `path` the way a press inside the app would. A test
 * about what a screen and the chrome do together names the real one in `screens`.
 */
async function renderApp(
  path = "/",
  screens: Record<string, () => JSX.Element> = {},
): Promise<void> {
  render(() => (
    <TestRouter
      root={AppLayout}
      screens={{
        ...Object.fromEntries(ROUTE_PATHS.map((routePath) => [routePath, Screen])),
        ...screens,
      }}
    />
  ));
  await waitFor(() => expect(location?.pathname).toBe("/"));
  // The chrome has finished reading its sync state
  await waitFor(() => expect(calls.some((call) => call.cmd === "has_sync_key")).toBe(true));
  if (path !== "/") {
    navigateTo?.(path);
  }
  await waitFor(() => expect(here()).toBe(path));
}

/** A key pressed with nothing focused: the window's own listener is the one that hears it. */
const nothing = (): void => {
  // Stands in for a call whose effect is not under test
};

function press(key: string, init: KeyboardEventInit = {}, target: EventTarget = document.body) {
  fireEvent(target as Element, new KeyboardEvent("keydown", { key, bubbles: true, ...init }));
}

const createDrafts = () => calls.filter((call) => call.cmd === "create_draft");

/** The column at the left, or null while it is away. */
const column = (): HTMLElement | null =>
  screen.queryByRole("navigation", { name: t().library.list });

async function setupApp(): Promise<void> {
  await page.viewport(1280, 800);
  // Browser mode keeps a real localStorage: what was put away once would leak between tests
  localStorage.clear();
  shell = undefined;
  location = undefined;
  navigateTo = undefined;
  calls = [];
  refused = new Set();
  mockCommands();
}

function teardownApp(): void {
  cleanup();
  clearMocks();
  document.body.innerHTML = "";
}

describe("AppLayout › キーの振り分け", () => {
  beforeEach(setupApp);
  afterEach(teardownApp);

  // One search, by the app's own key and by the one every other app has
  it.each(["k", "f"])("opens the search on ⌘%s, the keys already in its field", async (key) => {
    await renderApp("/notes");

    press(key, { metaKey: true });

    expect(document.activeElement).toBe(screen.getByRole("searchbox"));
  });

  it("keeps what is in the search when its key is pressed again", async () => {
    await renderApp("/notes");
    press("k", { metaKey: true });
    const field = screen.getByRole<HTMLInputElement>("searchbox");
    fireEvent.input(field, { target: { value: "sf6" } });
    field.blur();

    press("k", { metaKey: true });

    expect(document.activeElement).toBe(field);
    expect(field.value).toBe("sf6");
  });

  it("opens the record found where it lives, and puts the search away", async () => {
    HANDLERS.search_records = () => [
      { kind: "scrawl", title: "朝の一行", snippet: "", date: "2026-09-03", index: 0, tags: [] },
    ];
    await renderApp("/notes");
    press("k", { metaKey: true });
    fireEvent.input(screen.getByRole("searchbox"), { target: { value: "朝" } });

    fireEvent.click(await screen.findByRole("button", { name: "朝の一行 Scrawl" }));

    await waitFor(() => expect(here()).toBe("/?day=2026-09-03"));
    expect(column()).toBeNull();
    HANDLERS.search_records = () => [];
  });

  it("makes a Note from the table's ⌘N and opens it to write", async () => {
    await renderApp("/");

    press("n", { metaKey: true });

    await waitFor(() => expect(here()).toBe(`/notes?file=${NEW_FILE}&edit=1`));
    expect(createDrafts()).toHaveLength(1);
    expect(createDrafts()[0].args).toMatchObject({ body: "", tags: [], kind: "note" });
  });

  it("leaves ? to a field being typed into", async () => {
    await renderApp("/notes");
    const field = document.createElement("input");
    document.body.append(field);

    press("?", {}, field);

    expect(theShell().sheet()).toBeNull();
  });

  it("starts a search from a character typed on Scrawl", async () => {
    await renderApp("/");

    press("a");

    expect(document.activeElement).toBe(screen.getByRole("searchbox"));
  });

  // A note's viewer has keys of its own (e and Enter write)
  it.each(["/notes", "/codex"])("leaves a character typed on %s to the page", async (route) => {
    await renderApp(route);

    press("a");

    expect(theShell().sheet()).toBeNull();
  });

  /** What is up over the page, or open on it, each as a word. */
  const layers = (): string[] =>
    [
      theShell().sheet() !== null && "sheet",
      theShell().paper() && "paper",
      theShell().level() !== null && "level",
    ].filter((layer) => layer !== false);

  // The order Android's back and the strokes take them away in
  it("takes one layer away at a press of Esc, the topmost first", async () => {
    await renderApp("/notes");
    theShell().setLevel(() => theShell().setLevel(null));
    theShell().setPaper(true);
    theShell().openSheet("sync");
    flush();
    const seen = [layers()];

    for (let presses = 0; presses < 3; presses += 1) {
      press("Escape");
      flush();
      seen.push(layers());
    }

    expect(seen).toStrictEqual([["sheet", "paper", "level"], ["paper", "level"], ["level"], []]);
  });

  /** An Esc pressed in `className`, which marks it as handled. Says whether the note was left. */
  async function escapeMarkedIn(className: string): Promise<boolean> {
    await renderApp("/notes");
    let left = false;
    theShell().setLevel(() => {
      left = true;
    });
    flush();
    const nearer = document.createElement("div");
    nearer.className = className;
    nearer.addEventListener("keydown", (e) => e.preventDefault());
    document.body.append(nearer);
    press("Escape", { cancelable: true }, nearer);
    nearer.remove();
    return left;
  }

  // The rows under a field, a list of variables: the first press was theirs
  it("stays where it is on an Esc that something nearer took", async () => {
    await expect(escapeMarkedIn("rows")).resolves.toBe(false);
  });

  // ProseMirror marks every Escape as handled, whether or not it did anything with it
  it("leaves the body on an Esc pressed in it", async () => {
    await expect(escapeMarkedIn("ProseMirror")).resolves.toBe(true);
  });

  // A search is typed with an IME too, and its Esc cancels the conversion (#102)
  it("leaves the Esc that cancels a conversion to the IME", async () => {
    await renderApp("/notes");
    press("k", { metaKey: true });

    press("Escape", { isComposing: true }, screen.getByRole("searchbox"));

    expect(theShell().sheet()).toBe("search");
  });

  // The view under the sheet listens for the same key. It must hear that the press was taken, or
  // one Esc would put the sheet away and leave the writing with it
  it("takes the Esc that closes a sheet, and leaves the next one", async () => {
    await renderApp("/notes");
    theShell().openSheet("note");
    const [first, next] = ["first", "next"].map(
      () => new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    ) as [KeyboardEvent, KeyboardEvent];

    fireEvent(document.body, first);
    fireEvent(document.body, next);

    expect(first.defaultPrevented).toBe(true);
    expect(theShell().sheet()).toBeNull();
    expect(next.defaultPrevented).toBe(false);
  });

  // What was called up belongs to the page it was called on. The column is the way between them
  it("puts the sheet away when the page changes under it", async () => {
    await renderApp("/notes");
    theShell().openSheet("sync");

    navigateTo?.("/codex");

    await waitFor(() => expect(theShell().sheet()).toBeNull());
  });

  it("says when the save landed over how the sync stands, and a failed one as a failure", async () => {
    await renderApp("/notes");
    theShell().setSaveState({ status: "savedAt", at: "22:18" });
    theShell().openSheet("sync");
    const sheet = await screen.findByRole("dialog", { name: t().header.sync });
    expect(sheet.querySelector(".sheet-line")?.textContent).toBe("22:18 に保存");

    theShell().setSaveState({ status: "failed", at: "22:18" });

    const line = await within(sheet).findByText("保存できませんでした");
    expect(line.dataset.tone).toBe("danger");
  });

  // The page alone has one word where the foot's stood, and no control over the text
  it("brings the foot back from the page alone", async () => {
    await renderApp("/notes");
    theShell().setPaper(true);

    fireEvent.click(await screen.findByRole("button", { name: "操作を戻す" }));

    expect(theShell().paper()).toBe(false);
    await waitFor(() => expect(document.querySelector(".foot-place")).not.toBeNull());
  });
});

/** The word at the foot that says where you are, or null where the foot belongs to something else. */
const footWord = (): HTMLElement | null => document.querySelector<HTMLElement>(".foot-place");
/** Scrawl's lines, more of them than the window is high. */
function longScrawl(): HTMLElement {
  const lines = document.createElement("div");
  lines.className = "scrawl-scroll";
  lines.style.cssText = "height: 100px; overflow: auto";
  lines.innerHTML = '<div style="height: 2000px"></div>';
  document.querySelector(".app-main")?.append(lines);
  return lines;
}

function pressWord(): void {
  const word = footWord();
  if (!word) {
    throw new Error("the foot's word is not mounted");
  }
  fireEvent.click(word);
}

/** The words a sheet lists and the words at its foot, as they are read. */
function wordsOn(sheet: HTMLElement): { rows: string[]; foot: string[] } {
  const texts = (selector: string): string[] =>
    [...sheet.querySelectorAll(selector)].map(
      (one) => one.getAttribute("aria-label") ?? one.textContent ?? "",
    );
  return { rows: texts(".pick-row"), foot: texts(".foot-row button") };
}

/** What stands under the column's list: the places, and the marks after them. */
function underList(called: HTMLElement): { places: string[]; marks: string[] } {
  const footer = called.querySelector("[data-slot='sidebar-footer']");
  return {
    places: [...(footer?.querySelectorAll("li") ?? [])].map((one) => one.textContent),
    marks: [...(footer?.querySelectorAll(".foot-mark") ?? [])].map((one) => one.ariaLabel ?? ""),
  };
}

/** The column at the left, called by a press on the word at the foot. */
function callList(): Promise<HTMLElement> {
  pressWord();
  return screen.findByRole("navigation", { name: t().library.list });
}

/** One press in the column: a place, or a mark under them. */
async function choose(name: string): Promise<void> {
  fireEvent.click(within(await callList()).getByRole("button", { name }));
}

/** One of the things that can be made, from "make" in the column. */
async function makeOne(name: string): Promise<void> {
  await choose(t().make.word);
  const sheet = await screen.findByRole("dialog", { name: t().make.word });
  fireEvent.click(within(sheet).getByRole("button", { name }));
}

/** Holds the word at the foot until what can be made stands over it, and lets go in place. */
async function holdWord(): Promise<HTMLElement> {
  const word = footWord();
  if (!word) {
    throw new Error("the foot's word is not mounted");
  }
  const box = word.getBoundingClientRect();
  const at = { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 };
  fireEvent.pointerDown(word, { button: 0, pointerId: 1, ...at });
  const sheet = await screen.findByRole("dialog", { name: t().make.word });
  fireEvent.pointerUp(word, { button: 0, pointerId: 1, ...at });
  return sheet;
}

/** The two widths, and the page they are read at. The foot is the same row on both. */
const WIDTHS = [
  ["a phone", 390],
  ["a wide window", 1280],
] as const;

describe("AppLayout › 足元の 1 行", () => {
  beforeEach(setupApp);
  afterEach(teardownApp);

  it.each(WIDTHS)("says where you are, and nothing else stands on the page on %s", async (_, w) => {
    await page.viewport(w, 844);
    await renderApp("/settings");

    expect(document.querySelector(".foot-line")?.textContent).toBe("設定");
    expect(document.querySelector(".app")?.querySelectorAll("button")).toHaveLength(1);
  });

  // Two rows at the foot had two ways out of the same thing, one over the other
  it.each(WIDTHS)("gives its place to a bar of the screen's own on %s", async (_, width) => {
    await page.viewport(width, 844);
    await renderApp("/");

    theShell().setPlacesAway(true);
    flush();
    expect(footWord()).toBeNull();

    theShell().setPlacesAway(false);
    flush();
    expect(footWord()).not.toBeNull();
  });

  // Codex once stood in one row with Settings, as if both were places to write. The places are the
  // rows; what is asked for from anywhere is a mark under them
  it.each(WIDTHS)("calls the column, the places under its list, on %s", async (_, width) => {
    await page.viewport(width, 844);
    await renderApp("/notes");

    const called = await callList();

    expect(underList(called)).toStrictEqual({
      places: ["Codex", "Note", "Scrawl"],
      marks: ["作る", "設定"],
    });
    expect(within(called).getByRole("button", { name: "Note" }).ariaCurrent).toBe("page");
    expect(footWord()?.ariaExpanded).toBe("true");
  });

  // A place is gone to for one of the things in it, and those are what the column lists next
  it("goes to a place that lists something else, and stays up to choose from it", async () => {
    await renderApp("/notes");

    await choose("Codex");

    await waitFor(() => expect(here()).toBe("/codex"));
    const still = column() as HTMLElement;
    expect(within(still).getByRole("button", { name: "Codex" }).ariaCurrent).toBe("page");
  });

  // Scrawl is read whole, and from it the Notes were listed already
  it.each([
    ["/codex", "Scrawl", "/"],
    ["/", "Note", "/notes"],
    ["/notes", "Note", "/notes"],
  ])("from %s it goes to %s, and the column with it", async (from, name, to) => {
    await renderApp(from);

    await choose(name);

    await waitFor(() => expect(here()).toBe(to));
    expect(column()).toBeNull();
  });

  // The one you are on is open already, so its top is the only thing left to ask for
  it.each(WIDTHS)("goes to the top of Scrawl when it is chosen there on %s", async (_, width) => {
    await page.viewport(width, 844);
    await renderApp("/");
    const lines = longScrawl();
    lines.scrollTop = 900;

    await choose("Scrawl");

    await waitFor(() => expect(lines.scrollTop).toBe(0));
    expect(here()).toBe("/");
  });

  it("opens Settings from the gear under the places", async () => {
    await renderApp("/notes");

    await choose(t().header.settings);

    await waitFor(() => expect(here()).toBe("/settings"));
    expect(column()).toBeNull();
  });

  it("puts the column away on the word that called it, on Esc and on a press beside it", async () => {
    await renderApp("/notes");

    await callList();
    pressWord();
    expect(column()).toBeNull();

    await callList();
    press("Escape", {}, globalThis);
    flush();
    expect(column()).toBeNull();

    await callList();
    fireEvent.click(document.querySelector(".side-veil") as HTMLElement);
    expect(column()).toBeNull();
  });

  it("puts away what rose from the column first, and then the column", async () => {
    await renderApp("/notes");
    await choose(t().make.word);
    await screen.findByRole("dialog", { name: t().make.word });

    press("Escape", {}, globalThis);
    flush();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(column()).not.toBeNull();

    press("Escape", {}, globalThis);
    flush();
    expect(column()).toBeNull();
  });

  // Quiet while all is well: only what failed marks the page
  it("marks a failed save, and says it over the places, which leads to its details", async () => {
    await renderApp("/notes");
    expect(document.querySelector(".foot-fault")).toBeNull();

    theShell().setSaveState({ status: "failed", at: "" });
    await waitFor(() => expect(document.querySelector(".foot-fault")).not.toBeNull());
    expect(footWord()?.getAttribute("aria-label")).toBe(`Note · ${t().status.saveFailed}`);
    const called = await callList();
    expect(underList(called).places[0]).toBe(t().status.saveFailed);
    fireEvent.click(within(called).getByRole("button", { name: t().status.saveFailed }));

    await screen.findByRole("dialog", { name: t().header.sync });
    expect(column()).toBeNull();
  });

  // A tag pressed on a page asks for what else carries it. Asked for by its key, the search has
  // forgotten it
  it("searches by the tag that was pressed, and only until the search is opened anew", async () => {
    await renderApp("/notes");

    theShell().findTag("design");
    await screen.findByRole("button", { name: `${t().search.tags} #design` });

    theShell().closeSheet();
    flush();
    press("k", { metaKey: true });
    flush();
    expect(screen.getByRole("searchbox")).not.toBeNull();
    expect(screen.queryByRole("button", { name: /#design/u })).toBeNull();
  });

  // Opened from Settings, no screen has read the notes yet, and a link in what was found would be
  // left as its bare ID
  it("names the Notes a found record links to, whatever screen it was opened from", async () => {
    const list = vi.fn<() => object[]>(() => [
      {
        kind: "note",
        path: "",
        filename: "20260813_083000.md",
        time: "2026-08-13T08:30:00+09:00",
        tags: [],
        preview: "# 短いメモ",
      },
    ]);
    HANDLERS.list_notes = list;
    HANDLERS.search_records = () => [
      {
        kind: "scrawl",
        title: "続きは [[20260813_083000]] に",
        snippet: "続きは [[20260813_083000]] に",
        date: "2026-08-14",
        filename: null,
        index: 0,
        tags: [],
        match_start: null,
        match_len: null,
      },
    ];
    await renderApp("/settings");
    expect(list).not.toHaveBeenCalled();

    theShell().findTag("design");

    await screen.findByRole("button", { name: "続きは 短いメモ に Scrawl" });
    HANDLERS.list_notes = () => [];
    HANDLERS.search_records = () => [];
  });

  describe("the map of what carries a tag", () => {
    const FILE = "20260813_083000.md";

    // No card is drawn where there is no room for one
    beforeAll(async () => {
      await import("../index.css");
    });
    beforeEach(() => {
      HANDLERS.search_records = () => [
        {
          kind: "note",
          title: "朝の決まり",
          snippet: "",
          date: "2026-08-13",
          filename: FILE,
          index: null,
          tags: ["if-then"],
        },
      ];
      HANDLERS.read_note = () => ({ body: "# 朝の決まり\n\n- 水を飲む", revision: "1" });
    });
    afterEach(() => {
      HANDLERS.search_records = () => [];
      delete HANDLERS.read_note;
      delete HANDLERS.save_export;
    });

    const openMap = async (): Promise<HTMLElement> => {
      theShell().findTag("if-then");
      fireEvent.click(await screen.findByRole("button", { name: t().search.map }));
      return screen.findByRole("dialog", { name: t().notes.map });
    };

    // The same screen, so nothing but the press itself puts the map away
    it("comes in the place of the column, and goes with the note it opens", async () => {
      await renderApp("/notes");
      const map = await openMap();
      expect(column()).toBeNull();
      const visited = history.length;

      fireEvent.click(await within(map).findByRole("link", { name: "朝の決まり" }));

      await waitFor(() => expect(here()).toBe(`/notes?file=${FILE}`));
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(history.length - visited).toBeLessThanOrEqual(1);
    });

    it("says so when its picture could not be saved", async () => {
      HANDLERS.save_export = () => {
        throw new Error("disk full");
      };
      await renderApp("/notes");
      const map = await openMap();
      await within(map).findByRole("link", { name: "朝の決まり" });

      fireEvent.click(within(map).getByRole("button", { name: t().notes.saveMap }));

      await expect(screen.findByText(t().preview.exportFailed)).resolves.toBeDefined();
    });

    it("goes by one step back, to the page it was called on", async () => {
      await renderApp("/notes");
      await openMap();

      press("Escape");

      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(column()).toBeNull();
      expect(here()).toBe("/notes");
    });
  });

  // The word does one thing wherever it stands. What is being written stays as it is under the
  // column; one step out of it is what a stroke, Esc and Android's back do
  it.each(WIDTHS)("calls the column over something being done too on %s", async (_, width) => {
    const back = vi.fn<() => void>();
    await page.viewport(width, 844);
    await renderApp("/notes");
    theShell().setLevel(back);

    await callList();

    expect(back).not.toHaveBeenCalled();
  });

  it.each(WIDTHS)("goes away for the page alone on %s", async (_, width) => {
    await page.viewport(width, 844);
    await renderApp("/notes");

    theShell().setPaper(true);

    await waitFor(() => expect(footWord()).toBeNull());
  });
});

describe("AppLayout › スマホの足元", () => {
  beforeEach(async () => {
    await setupApp();
    await page.viewport(390, 844);
  });
  afterEach(teardownApp);

  it("gives the foot to the one-line window", async () => {
    await renderApp("/notes");

    theShell().setQuickJot(true);

    await waitFor(() => expect(footWord()?.closest(".foot-line")).toBeNull());
  });

  it("gives the foot to the writing screen", async () => {
    onTouch();
    await renderApp("/notes?file=a.md&edit=1");

    expect(footWord()).toBeNull();
  });

  // A window made narrow on a computer has no keyboard coming up over its foot. Without the word
  // there was no way out of the writing in sight
  it("keeps the word while writing where there is a pointer", async () => {
    await renderApp("/notes?file=a.md&edit=1");

    expect(footWord()?.textContent).toBe("Note");
  });

  it("is what the templates are left by, too", async () => {
    await renderApp("/templates");

    expect(footWord()?.textContent).toBe("テンプレート");
  });
});

/** Two fingers to the right on a trackpad, one whole stroke. */
function strokeOut(): void {
  for (let i = 0; i < 6; i += 1) {
    fireEvent.wheel(document.querySelector(".app-main") as HTMLElement, { deltaX: -30 });
  }
}

describe("AppLayout › 場所のキー", () => {
  beforeEach(setupApp);
  afterEach(teardownApp);

  it("goes to the top of Scrawl on ⌘1 there", async () => {
    await renderApp("/");
    const lines = longScrawl();
    lines.scrollTop = 900;

    press("1", { metaKey: true });

    await waitFor(() => expect(lines.scrollTop).toBe(0));
    expect(here()).toBe("/");
  });

  // Where a note is read is not to be lost to a key pressed once too often
  it("leaves the open note as it is on ⌘2 there", async () => {
    await renderApp("/notes?file=a.md");

    press("2", { metaKey: true });
    await sleep(50);

    expect(here()).toBe("/notes?file=a.md");
  });

  it("moves to /notes from another place, and calls nothing up", async () => {
    await renderApp("/codex?file=a.md");

    press("2", { metaKey: true });

    await waitFor(() => expect(here()).toBe("/notes"));
    expect(theShell().sheet()).toBeNull();
  });

  it.each(["/", "/notes", "/templates"])(
    String.raw`calls the column with ⌘\ on %s, and puts it away with it`,
    async (path) => {
      await renderApp(path);

      press("\\", { metaKey: true });
      await waitFor(() => expect(column()).not.toBeNull());

      press("\\", { metaKey: true });
      await waitFor(() => expect(column()).toBeNull());
    },
  );

  // Two fingers to the right take the step a finger takes on a phone, and none under a sheet
  it("goes one step back on a stroke to the right", async () => {
    const back = vi.fn<() => void>();
    await renderApp("/notes");
    theShell().setLevel(back);
    theShell().openSheet("note");
    flush();

    strokeOut();
    expect(back).not.toHaveBeenCalled();

    theShell().closeSheet();
    // Another stroke, once the first has stopped (WHEEL_GAP_MS)
    await sleep(400);
    strokeOut();
    await waitFor(() => expect(back).toHaveBeenCalledTimes(1));
  });

  it("calls the column on that stroke where nothing is being done", async () => {
    await renderApp("/notes");

    strokeOut();

    await waitFor(() => expect(column()).not.toBeNull());
  });
});

/** The mouse at `x`, over `over`. */
function pointAt(x: number, over: Element = document.body): void {
  over.dispatchEvent(
    new PointerEvent("pointermove", {
      bubbles: true,
      clientX: x,
      clientY: 400,
      pointerType: "mouse",
    }),
  );
}

describe("AppLayout › 左端に寄せたマウス", () => {
  beforeEach(setupApp);
  afterEach(teardownApp);

  /** The mouse rested at the window's edge until the column has come. */
  function restAtEdge(): Promise<HTMLElement> {
    pointAt(2);
    return screen.findByRole("navigation", { name: t().library.list });
  }

  it("brings the column, and lets it go again once the mouse has left it", async () => {
    await renderApp("/notes");

    await restAtEdge();
    pointAt(600);

    await waitFor(() => expect(column()).toBeNull());
  });

  // It is only looked at: a press on the page is the page's
  it("lays nothing over the page, and takes no keys from it", async () => {
    await renderApp("/notes");
    const before = document.activeElement;

    await restAtEdge();

    expect(document.querySelector(".side-veil")).toBeNull();
    expect(document.activeElement).toBe(before);
  });

  it("keeps it while the mouse is on it", async () => {
    await renderApp("/notes");

    pointAt(100, await restAtEdge());
    await sleep(400);

    expect(column()).not.toBeNull();
  });

  it("puts it away on Esc, and asks for it on the word at the foot", async () => {
    await renderApp("/notes");
    await restAtEdge();

    press("Escape", {}, globalThis);
    await waitFor(() => expect(column()).toBeNull());

    await callList();
    pointAt(600);
    await sleep(400);
    expect(column()).not.toBeNull();
  });

  // Something was called up: what comes over it would hide what was asked for
  it("brings nothing over a sheet", async () => {
    await renderApp("/notes");
    theShell().openSheet("sync");
    flush();

    pointAt(2);
    await sleep(350);

    expect(column()).toBeNull();
  });
});

describe("AppLayout › 作る", () => {
  beforeEach(setupApp);
  afterEach(teardownApp);

  const MADE = ["テンプレートから作る", "Codex を作る", "Note を作る", "Scrawl に 1 行"];

  // One order and one look, whichever way it was asked for
  it("lists the same four from the column and from the word held", async () => {
    await renderApp("/notes");

    await choose(t().make.word);
    const called = await screen.findByRole("dialog", { name: t().make.word });
    expect(wordsOn(called).rows).toStrictEqual(MADE);
    fireEvent.click(document.querySelector(".foot-sheet-veil") as Element);
    theShell().closeSheet();
    flush();

    expect(wordsOn(await holdWord()).rows).toStrictEqual(MADE);
  });

  it.each([
    ["Codex", () => t().make.codex, "codex", "codex"],
    ["Note", () => t().make.note, "notes", "note"],
  ])("makes a %s and opens it to write", async (_name, row, path, kind) => {
    await renderApp("/settings");

    await makeOne(row());

    await waitFor(() => expect(here()).toBe(`/${path}?file=${NEW_FILE}&edit=1`));
    expect(createDrafts()).toHaveLength(1);
    expect(createDrafts()[0].args).toMatchObject({ body: "", tags: [], kind });
  });

  it.each([
    ["Codex", () => t().make.codex, () => t().codex.createFailed],
    ["Note", () => t().make.note, () => t().notes.createFailed],
  ])("says a %s could not be made when it is refused", async (_name, row, words) => {
    refused.add("create_draft");
    await renderApp("/notes");

    await makeOne(row());

    await waitFor(() => expect(theShell().toast()?.message).toBe(words()));
    expect(here()).toBe("/notes");
  });

  it("says a Note could not be made when ⌘N is refused", async () => {
    refused.add("create_draft");
    await renderApp("/");

    press("n", { metaKey: true });

    await waitFor(() => expect(theShell().toast()?.message).toBe(t().notes.createFailed));
    expect(here()).toBe("/");
  });

  it("calls the line up over any page but Scrawl, whose own is there already", async () => {
    await renderApp("/notes");
    await makeOne(t().make.jot);
    await waitFor(() => expect(theShell().quickJot()).toBe(true));
    theShell().setQuickJot(false);

    navigateTo?.("/");
    await waitFor(() => expect(here()).toBe("/"));
    await makeOne(t().make.jot);

    expect(theShell().quickJot()).toBe(false);
  });

  // The templates rise where they were asked for: no other screen has to be opened first
  it("lists the templates over the page it was asked on, and opens what is made", async () => {
    await renderApp("/");
    await makeOne(t().make.fromTemplate);
    const sheet = await screen.findByRole("dialog", { name: t().make.fromTemplate });
    expect(here()).toBe("/");

    fireEvent.click(await within(sheet).findByRole("button", { name: "週次" }));

    await waitFor(() => expect(here()).toBe(`/notes?file=${NEW_FILE}&edit=1`));
    expect(screen.queryByRole("dialog")).toBeNull();
    const made = calls.find((c) => c.cmd === "create_from_template");
    // The template's variables are written in the language on screen
    expect(made?.args).toMatchObject({ filename: "weekly.md", locale: "ja" });
    expect(made?.args.client).toBeTypeOf("object");
  });

  it("says so when a template is refused, and stays where it was", async () => {
    refused.add("create_from_template");
    await renderApp("/");
    await makeOne(t().make.fromTemplate);

    fireEvent.click(await screen.findByRole("button", { name: "週次" }));

    await waitFor(() => expect(theShell().toast()?.message).toBe(t().templates.createFailed));
    expect(here()).toBe("/");
  });
});

const ANDROID_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36";

/** One press of Android's back, the WebView saying whether it has history behind it. */
function pressBack(canGoBack = false): void {
  if (!android.press) {
    throw new Error("no back handler was registered");
  }
  android.press({ canGoBack });
  flush();
}

describe("AppLayout › Android の戻る", () => {
  beforeEach(async () => {
    await setupApp();
    // Read once, when the chrome mounts. The instance property shadows the prototype's getter
    Object.defineProperty(navigator, "userAgent", { value: ANDROID_UA, configurable: true });
    android.press = undefined;
    android.exit.mockClear();
  });
  afterEach(() => {
    teardownApp();
    Reflect.deleteProperty(navigator, "userAgent");
    vi.restoreAllMocks();
  });

  it("peels one layer per press, the topmost first, then leaves the app", async () => {
    const historyBack = vi.spyOn(globalThis.history, "back").mockImplementation(nothing);
    const back = vi.fn<() => void>();
    await renderApp("/notes");
    await waitFor(() => expect(android.press).toBeDefined());
    theShell().setLevel(back);
    theShell().setQuickJot(true);
    await holdWord();

    pressBack();
    expect(screen.queryByRole("dialog", { name: t().make.word })).toBeNull();
    expect(theShell().quickJot()).toBe(true);
    // The page alone takes the word away, so its sheet can only have stood before
    theShell().setPaper(true);

    pressBack();
    expect(theShell().quickJot()).toBe(false);
    expect(theShell().paper()).toBe(true);

    theShell().openSheet("search");
    pressBack();
    expect(theShell().sheet()).toBeNull();
    expect(theShell().paper()).toBe(true);

    pressBack();
    expect(theShell().paper()).toBe(false);
    expect(back).not.toHaveBeenCalled();

    pressBack();
    expect(back).toHaveBeenCalledTimes(1);

    theShell().setLevel(null);
    pressBack(true);
    expect(historyBack).toHaveBeenCalledTimes(1);
    expect(android.exit).not.toHaveBeenCalled();

    pressBack(false);
    expect(android.exit).toHaveBeenCalledExactlyOnceWith(0);
  });
});

const releaseCommand = (): void => {
  document.body.dispatchEvent(new KeyboardEvent("keyup", { key: "Meta", bubbles: true }));
};

const MAC_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)";

// The one time the keys are drawn: on the same sheet the word raises, for as long as ⌘ is held
describe("AppLayout › ⌘ を押しているあいだ", () => {
  // The keys are printed as this machine names them, and CI is not a Mac
  beforeEach(async () => {
    await setupApp();
    Object.defineProperty(navigator, "userAgent", { value: MAC_UA, configurable: true });
  });
  afterEach(() => {
    teardownApp();
    Reflect.deleteProperty(navigator, "userAgent");
  });

  const holdCommand = (): void => press("Meta", { metaKey: true });

  it("says what the open note can be asked and the places, each with its key, until let go", async () => {
    await renderApp("/notes");
    // What Workspace hands over for an open note
    theShell().setNoteState(noteState({}));

    holdCommand();

    expect(wordsOn(await screen.findByRole("dialog"))).toStrictEqual({
      rows: [
        "書く E",
        "マップ ⌘⇧M",
        "この Note のこと ⌘.",
        "一覧 ⌘\\",
        "今すぐ同期 ⌘⇧S",
        "Codex ⌘3",
        "Note ⌘2",
        "Scrawl ⌘1",
      ],
      foot: ["作る ⌘N", "探す ⌘K", "設定 ⌘,"],
    });

    releaseCommand();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  // It is read while the page goes on: a press beside its rows is the page's
  it("lays nothing over the page while it is up", async () => {
    await renderApp("/notes");

    holdCommand();
    await screen.findByRole("dialog");

    expect(document.querySelector(".foot-sheet-veil")).toBeNull();
  });

  // macOS keeps the release after ⌘⇧4 to itself, and the sheet would stand on the page for good
  it("goes with the first move of the pointer when the release never came", async () => {
    await renderApp("/notes");
    holdCommand();
    await screen.findByRole("dialog");

    globalThis.dispatchEvent(new PointerEvent("pointermove"));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  // A shortcut pressed at the usual speed is not a question
  it("shows nothing for a key pressed with ⌘ at once", async () => {
    await renderApp("/notes");

    holdCommand();
    press("b", { metaKey: true });
    await sleep(HINT_HOLD_MS + 100);

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("says the places alone where no note is open", async () => {
    await renderApp("/settings");

    holdCommand();

    expect(wordsOn(await screen.findByRole("dialog")).rows).toStrictEqual([
      "一覧 ⌘\\",
      "今すぐ同期 ⌘⇧S",
      "Codex ⌘3",
      "Note ⌘2",
      "Scrawl ⌘1",
    ]);
  });

  it("does not come up over the search", async () => {
    await renderApp("/notes");
    theShell().openSheet("search");

    holdCommand();
    await sleep(HINT_HOLD_MS + 100);

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("searchbox")).not.toBeNull();
  });

  // The same rows, for a hand that would rather press one than hold a key to read them
  it("stays up on ?, and does what is pressed on it", async () => {
    await renderApp("/notes");
    press("?");
    const sheet = await screen.findByRole("dialog", { name: "キー" });

    expect(wordsOn(sheet).rows).toStrictEqual([
      "一覧 ⌘\\",
      "今すぐ同期 ⌘⇧S",
      "Codex ⌘3",
      "Note ⌘2",
      "Scrawl ⌘1",
    ]);
    fireEvent.click(within(sheet).getByRole("button", { name: /Codex/u }));

    await waitFor(() => expect(here()).toBe("/codex"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("AppLayout › the first run", () => {
  beforeEach(async () => {
    await setupApp();
    // A device that cannot tell of any key was never set up
    refused.add("has_sync_key");
  });
  afterEach(teardownApp);

  it("says once that the sync can be set up later", async () => {
    await renderApp("/");
    await screen.findByLabelText("接続コード");

    press("Escape");

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    cleanup();
    calls = [];
    await renderApp("/");
    await sleep(50);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  // The place changes and a sheet is asked for in the same moment: the change must not fold it
  it("goes to where the first device is set up, and raises it", async () => {
    // Loaded when it is first gone to, as in the app: the order of the two hangs on that
    await renderApp("/", { "/settings": lazy(() => import("../views/Settings")) });

    fireEvent.click(await screen.findByRole("button", { name: "1 台目を設定する" }));

    await waitFor(() => expect(location?.pathname).toBe("/settings"));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "バケット" })).not.toBeNull());
    await sleep(50);
    expect(screen.queryByRole("dialog", { name: "バケット" })).not.toBeNull();
  });
});
