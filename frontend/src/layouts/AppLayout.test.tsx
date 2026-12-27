import { flush } from "solid-js";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { Mock } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within } from "@solidjs/testing-library";
import { mockIPC, clearMocks } from "@tauri-apps/api/mocks";
import { page } from "vitest/browser";
import { useLocation, useNavigate } from "@solidjs/router";
import type { Location } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { useShell } from "../lib/shell";
import type { Shell } from "../lib/shell";
import { NO_FILTER } from "../lib/browse";
import { t } from "../lib/i18n";
import { landing } from "../test-landing";
import { TestRouter } from "../test-router";
import { HINT_HOLD_MS } from "../lib/hints";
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
  // Connected, with its key: the first-run card stays away and the state reads "synced"
  get_sync_config: () => ({
    bucket_url: "https://r2.invalid/notes",
    region: "auto",
    key_id: "key-id",
    auto_sync: false,
    sync_on_start: false,
  }),
  has_sync_key: () => true,
  read_glyphs: () => [],
  "plugin:deep-link|get_current": () => null,
  "plugin:geolocation|check_permissions": () => ({
    location: "denied",
    coarseLocation: "denied",
  }),
  create_draft: () => NEW_FILE,
  // The one-line window rereads the day to take a line back
  read_scrawl_by_date: () => [],
  // What the search field and the palette read the moment they open, with or without a scope
  recent_records: () => [],
  search_records: () => [],
  search_all: () => [],
  list_notes: () => [],
  list_scrawl_dates: () => [],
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

const ROUTE_PATHS = ["/", "/notes", "/codex", "/browse", "/templates", "/settings"];

/** Mounts the chrome at `/`, then moves to `path` the way a press inside the app would. */
async function renderApp(path = "/"): Promise<void> {
  render(() => (
    <TestRouter
      root={AppLayout}
      screens={Object.fromEntries(ROUTE_PATHS.map((routePath) => [routePath, Screen]))}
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
function press(key: string, init: KeyboardEventInit = {}, target: EventTarget = document.body) {
  fireEvent(target as Element, new KeyboardEvent("keydown", { key, bubbles: true, ...init }));
}

const createDrafts = () => calls.filter((call) => call.cmd === "create_draft");

async function setupApp(): Promise<void> {
  await page.viewport(1280, 800);
  // Browser mode keeps a real localStorage: `list-tucked` and the like would leak between tests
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

  it("opens the search field on ⌘K", async () => {
    await renderApp("/notes");

    press("k", { metaKey: true });

    await waitFor(() => expect(theShell().searchSeed()).toStrictEqual({}));
    expect(document.querySelector(".search-input")).not.toBeNull();
  });

  // Browse's one chosen tag is carried in, so the search stays inside what is on screen
  it("opens the search field within the tag chosen on Browse", async () => {
    await renderApp("/browse");
    theShell().setBrowseFilter({ ...NO_FILTER, tags: ["sf6"] });

    press("k", { metaKey: true });

    await waitFor(() => expect(theShell().searchSeed()).toStrictEqual({ tags: ["sf6"] }));
  });

  it("makes a Note from the table's ⌘N and opens it to write", async () => {
    await renderApp("/");

    press("n", { metaKey: true });

    await waitFor(() => expect(here()).toBe(`/notes?file=${NEW_FILE}&edit=1`));
    expect(createDrafts()).toHaveLength(1);
    expect(createDrafts()[0].args).toMatchObject({ body: "", tags: [] });
    expect(createDrafts()[0].args).not.toHaveProperty("kind");
  });

  it("opens the palette on ?", async () => {
    await renderApp("/notes");

    press("?");

    await waitFor(() => expect(theShell().paletteOpen()).toBe(true));
    expect(screen.getByRole("dialog", { name: t().palette.dialogLabel })).toBeDefined();
  });

  it("leaves ? to a field being typed into", async () => {
    await renderApp("/notes");
    const field = document.createElement("input");
    document.body.append(field);

    press("?", {}, field);

    expect(theShell().paletteOpen()).toBe(false);
  });

  // The palette already open keeps the scope it was opened with; a second `?` would reset it
  it("does not reopen the palette on ? while it is open", async () => {
    await renderApp("/notes");
    theShell().openPalette({ tags: ["sf6"] });

    press("?", {}, globalThis);

    expect(theShell().paletteOpen()).toBe(true);
    expect(theShell().paletteScope()).toStrictEqual({ tags: ["sf6"] });
  });

  it.each(["/", "/browse"])("starts a search from a typed character on %s", async (path) => {
    await renderApp(path);

    press("a");

    await waitFor(() => expect(theShell().searchSeed()).toStrictEqual({}));
  });

  // A note's viewer has keys of its own (e and Enter write)
  it("does not start a search from a typed character on /notes", async () => {
    await renderApp("/notes");

    press("a");

    expect(theShell().searchSeed()).toBeNull();
  });

  it("closes the popover and the page alone on Esc", async () => {
    await renderApp("/notes");
    theShell().togglePopover("sync");
    theShell().setPaper(true);

    press("Escape", {}, globalThis);

    expect(theShell().popover()).toBeNull();
    expect(theShell().paper()).toBe(false);
  });

  it("closes the palette and the page alone on Esc", async () => {
    await renderApp("/notes");
    theShell().openPalette();
    theShell().setPaper(true);

    press("Escape", {}, globalThis);

    expect(theShell().paletteOpen()).toBe(false);
    expect(theShell().paper()).toBe(false);
  });
});

/** The word at a phone's foot, or null where the foot belongs to something else. */
const footWord = (): HTMLElement | null => document.querySelector<HTMLElement>(".foot-word");

const nothing = (): void => {
  // Stands in for a call whose effect is not under test
};

/** Presses one of the places the word at the foot lists. */
async function choosePlace(name: string): Promise<void> {
  const word = footWord();
  if (!word) {
    throw new Error("the foot's word is not mounted");
  }
  fireEvent.click(word);
  await waitFor(() => expect(document.querySelector(".search")).not.toBeNull());
  // The word is still there under the list, and it may say the same name
  const list = document.querySelector<HTMLElement>(".search");
  if (list) {
    fireEvent.click(within(list).getByRole("button", { name }));
  }
}

describe("AppLayout › スマホの足元", () => {
  beforeEach(async () => {
    await setupApp();
    await page.viewport(390, 844);
  });
  afterEach(teardownApp);

  it("says where you are in one word, and nothing else stands over the page", async () => {
    await renderApp("/notes");

    expect(document.querySelector(".foot-line")?.textContent).toBe("Note");
    expect(document.querySelector(".app-route")?.querySelectorAll("button")).toHaveLength(1);
  });

  it("lists the places on a press, and goes to the one chosen", async () => {
    await renderApp("/notes");

    await choosePlace("Codex");

    await waitFor(() => expect(here()).toBe("/codex"));
    expect(theShell().searchSeed()).toBeNull();
  });

  // The one you are on is open already, so its top is the only thing left to ask for
  it("goes back to the top when the place you are on is chosen", async () => {
    await renderApp("/notes");
    const list = document.createElement("div");
    list.className = "list-scroll";
    list.style.cssText = "height: 100px; overflow: auto";
    list.innerHTML = '<div style="height: 2000px"></div>';
    document.querySelector(".app-main")?.append(list);
    list.scrollTop = 900;

    await choosePlace("Note");

    await waitFor(() => expect(list.scrollTop).toBe(0));
    expect(here()).toBe("/notes");
  });

  it("asks for a day in Scrawl, wherever it is asked from", async () => {
    await renderApp("/notes");

    await choosePlace(t().capture.menuDate);

    await waitFor(() => expect(here()).toBe("/"));
    await waitFor(() => expect(theShell().popover()).toBe("calendar"));
  });

  it("is the way out on a level", async () => {
    const headerBack = vi.fn<() => void>();
    await renderApp("/notes");

    theShell().setHeaderBack(headerBack);
    await waitFor(() => expect(footWord()?.textContent).toBe("‹ Note"));
    fireEvent.click(screen.getByRole("button", { name: `${t().common.back} · Note` }));

    expect(headerBack).toHaveBeenCalledTimes(1);
    expect(theShell().searchSeed()).toBeNull();
  });

  it("marks a failed save, and its details are the first row of the list", async () => {
    await renderApp("/notes");
    expect(document.querySelector(".foot-fault")).toBeNull();

    theShell().setSaveState({ status: "failed", at: "" });
    await waitFor(() => expect(document.querySelector(".foot-fault")).not.toBeNull());
    fireEvent.click(screen.getByRole("button", { name: `Note · ${t().status.saveFailed}` }));
    fireEvent.click(await screen.findByRole("button", { name: t().status.saveFailed }));

    await waitFor(() => expect(theShell().popover()).toBe("sync"));
  });

  it("goes away for the page alone", async () => {
    await renderApp("/notes");

    theShell().setPaper(true);

    await waitFor(() => expect(footWord()).toBeNull());
  });

  it("gives the foot to the one-line window", async () => {
    await renderApp("/notes");

    theShell().setQuickJot(true);

    await waitFor(() => expect(footWord()).toBeNull());
  });

  it("gives the foot to the writing screen", async () => {
    await renderApp("/notes?file=a.md&edit=1");

    expect(footWord()).toBeNull();
  });

  // A template open in its editor is a form like writing
  it("gives a template's editor the foot", async () => {
    await renderApp("/templates");
    expect(footWord()).not.toBeNull();

    theShell().setHeaderBack(nothing);

    await waitFor(() => expect(footWord()).toBeNull());
  });
});

/** The board that names the places, or null while nobody has asked for it. */
const placeBoard = (): HTMLElement | null =>
  document.querySelector<HTMLElement>(".popover-anchor--places .key-panel");

/** One row of that board, called by a press on the word at the foot. */
async function boardRow(label: string): Promise<HTMLElement> {
  const word = footWord();
  if (!word) {
    throw new Error("the foot's word is not mounted");
  }
  fireEvent.click(word);
  await waitFor(() => expect(placeBoard()).not.toBeNull());
  const board = placeBoard();
  if (!board) {
    throw new Error("the board did not open");
  }
  // A row says its key after its name
  return within(board).getByRole("button", { name: new RegExp(`^${label}`, "u") });
}

/**
 * Hands the shell a list beside the page, the way Workspace does on a wide window. The grip is
 * portalled onto `edge`, so it has to be a real element on the page.
 */
function listBeside(tucked: boolean): Mock<(tucked: boolean) => void> {
  const tuck = vi.fn<(tucked: boolean) => void>();
  const edge = document.createElement("div");
  document.body.append(edge);
  theShell().setPageLevels({
    out: () => null,
    cover: () => null,
    beside: { tucked: () => tucked, tuck, edge },
  });
  return tuck;
}

/** Holds the word at the foot until its ring blooms, and lets go where it was pressed. */
async function standRing(): Promise<void> {
  const word = footWord();
  if (!word) {
    throw new Error("the foot's word is not mounted");
  }
  const box = word.getBoundingClientRect();
  const at = { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 };
  fireEvent.pointerDown(word, { button: 0, pointerId: 1, ...at });
  await waitFor(() => expect(screen.queryByRole("menu", { name: t().reach.ring })).not.toBeNull());
  fireEvent.pointerUp(word, { button: 0, pointerId: 1, ...at });
}

async function chooseFromRing(label: string): Promise<void> {
  await standRing();
  fireEvent.click(screen.getByRole("menuitem", { name: label }));
}

describe("AppLayout › 広い窓の足元", () => {
  beforeEach(setupApp);
  afterEach(teardownApp);

  it("says where you are in one word, and nothing else stands over the page", async () => {
    await renderApp("/notes");

    expect(document.querySelector(".foot-line")?.textContent).toBe("Note");
    expect(document.querySelector(".app-route")?.querySelectorAll("button")).toHaveLength(1);
    expect(placeBoard()).toBeNull();
  });

  it("opens the board of places over itself, and folds it on the same press", async () => {
    await renderApp("/notes");

    const note = await boardRow("Note");
    expect(note.getAttribute("aria-current")).toBe("page");
    expect(footWord()?.getAttribute("aria-expanded")).toBe("true");

    footWord()?.click();
    await waitFor(() => expect(placeBoard()).toBeNull());
  });

  it("goes to the place chosen and puts the board away", async () => {
    await renderApp("/notes");

    fireEvent.click(await boardRow("Codex"));

    await waitFor(() => expect(here()).toBe("/codex"));
    await waitFor(() => expect(placeBoard()).toBeNull());
  });

  it("opens the search field from the board", async () => {
    await renderApp("/notes");

    fireEvent.click(await boardRow(t().palm.search));

    await waitFor(() => expect(theShell().searchSeed()).toStrictEqual({}));
    expect(theShell().popover()).toBeNull();
  });

  // Quiet while all is well: only what failed marks the page
  it("marks a failure on the word, and says it on the board, which leads to its details", async () => {
    await renderApp("/notes");
    expect(document.querySelector(".foot-fault")).toBeNull();

    theShell().setSaveState({ status: "failed", at: "" });
    await waitFor(() => expect(document.querySelector(".foot-fault")).not.toBeNull());
    const state = await boardRow(t().status.saveFailed);
    expect(state.dataset.tone).toBe("failed");
    fireEvent.click(state);

    await waitFor(() => expect(theShell().popover()).toBe("sync"));
  });

  // The list is still there while a note is written, so the word under it is too
  it("stays while a note is written, and goes away for the page alone", async () => {
    await renderApp("/notes?file=a.md&edit=1");
    expect(footWord()).not.toBeNull();

    theShell().setPaper(true);

    await waitFor(() => expect(footWord()).toBeNull());
  });
});

describe("AppLayout › 場所の移動と作成", () => {
  beforeEach(setupApp);
  afterEach(teardownApp);

  // The place you are on, pressed again with its list tucked: the list is what was asked for
  it("brings the tucked list back instead of moving when the board's Note is pressed on /notes", async () => {
    await renderApp("/notes?file=a.md");
    const tuck = listBeside(true);

    fireEvent.click(await boardRow("Note"));

    expect(tuck).toHaveBeenCalledExactlyOnceWith(false);
    // The router commits a move inside a transition, a few ms after the click (the next test
    // waits for one); give it far longer than that before saying none happened
    await sleep(150);
    expect(here()).toBe("/notes?file=a.md");
  });

  it("moves to /notes when the list beside the page is out", async () => {
    await renderApp("/notes?file=a.md");
    const tuck = listBeside(false);

    fireEvent.click(await boardRow("Note"));

    await waitFor(() => expect(here()).toBe("/notes"));
    expect(tuck).not.toHaveBeenCalled();
  });

  it("moves to /notes from another place even with a list tucked", async () => {
    await renderApp("/codex?file=a.md");
    const tuck = listBeside(true);

    fireEvent.click(await boardRow("Note"));

    await waitFor(() => expect(here()).toBe("/notes"));
    expect(tuck).not.toHaveBeenCalled();
  });

  it("makes a Codex from the ring and opens it to write", async () => {
    await renderApp("/notes");

    await chooseFromRing(t().reach.newCodex);

    await waitFor(() => expect(here()).toBe(`/codex?file=${NEW_FILE}&edit=1`));
    expect(createDrafts()).toHaveLength(1);
    expect(createDrafts()[0].args).toMatchObject({ body: "", tags: [], kind: "codex" });
  });

  it("makes a Note from the ring with its kind named", async () => {
    await renderApp("/");

    await chooseFromRing(t().reach.newNote);

    await waitFor(() => expect(here()).toBe(`/notes?file=${NEW_FILE}&edit=1`));
    expect(createDrafts()[0].args).toMatchObject({ kind: "note" });
  });

  it("says a Codex could not be made when the ring's Codex is refused", async () => {
    refused.add("create_draft");
    await renderApp("/notes");

    await chooseFromRing(t().reach.newCodex);

    await waitFor(() => expect(theShell().toast()?.message).toBe(t().codex.createFailed));
    expect(here()).toBe("/notes");
  });

  it("says a Note could not be made when the ring's Note is refused", async () => {
    refused.add("create_draft");
    await renderApp("/notes");

    await chooseFromRing(t().reach.newNote);

    await waitFor(() => expect(theShell().toast()?.message).toBe(t().notes.createFailed));
    expect(here()).toBe("/notes");
  });

  it("says a Note could not be made when ⌘N is refused", async () => {
    refused.add("create_draft");
    await renderApp("/");

    press("n", { metaKey: true });

    await waitFor(() => expect(theShell().toast()?.message).toBe(t().notes.createFailed));
    expect(here()).toBe("/");
  });

  // The template sheet hangs from a list's own "new", so from Scrawl the Note list is where it opens
  it("opens the template sheet over the Note list from Scrawl, a frame later", async () => {
    await renderApp("/");

    await chooseFromRing(t().palm.fromTemplate);

    expect(theShell().popover()).toBeNull();
    await waitFor(() => expect(here()).toBe("/notes"));
    await waitFor(() => expect(theShell().popover()).toBe("new-note-menu"));
  });

  it("opens the template sheet where it is on /codex", async () => {
    await renderApp("/codex");

    await chooseFromRing(t().palm.fromTemplate);

    await waitFor(() => expect(theShell().popover()).toBe("new-note-menu"));
    expect(here()).toBe("/codex");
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
    const headerBack = vi.fn<() => void>();
    await renderApp("/notes");
    await waitFor(() => expect(android.press).toBeDefined());
    theShell().setHeaderBack(headerBack);
    theShell().setQuickJot(true);
    theShell().openSearch();
    await standRing();

    pressBack();
    await waitFor(() => expect(screen.queryByRole("menu", { name: t().reach.ring })).toBeNull());
    expect(theShell().quickJot()).toBe(true);
    // The page alone takes the word away, so its ring can only have stood before
    theShell().setPaper(true);

    pressBack();
    expect(theShell().quickJot()).toBe(false);
    expect(theShell().searchSeed()).not.toBeNull();

    pressBack();
    expect(theShell().searchSeed()).toBeNull();
    expect(theShell().paper()).toBe(true);

    // The palette and the search field never stand together; the palette sits under the field
    theShell().openPalette();
    pressBack();
    expect(theShell().paletteOpen()).toBe(false);
    expect(theShell().paper()).toBe(true);

    pressBack();
    expect(theShell().paper()).toBe(false);
    expect(headerBack).not.toHaveBeenCalled();

    pressBack();
    expect(headerBack).toHaveBeenCalledTimes(1);

    theShell().setHeaderBack(null);
    pressBack(true);
    expect(historyBack).toHaveBeenCalledTimes(1);
    expect(android.exit).not.toHaveBeenCalled();

    pressBack(false);
    expect(android.exit).toHaveBeenCalledExactlyOnceWith(0);
  });
});

/** The names on a board, top to bottom. */
const namesOn = (board: string): string[] =>
  [...document.querySelectorAll(`${board} .key-panel-row`)].map(
    (row) => row.firstChild?.textContent ?? "",
  );

const releaseCommand = (): void => {
  document.body.dispatchEvent(new KeyboardEvent("keyup", { key: "Meta", bubbles: true }));
};

describe("AppLayout › ⌘ を押しているあいだの板", () => {
  beforeEach(setupApp);
  afterEach(teardownApp);

  const PLACES = ".popover-anchor--places";
  const PAGE = ".popover-anchor--page";

  const holdCommand = (): void => press("Meta", { metaKey: true });
  /** What Workspace hands over for an open note, with `write` watched. */
  function openNote(write = vi.fn<() => void>()): typeof write {
    theShell().setNoteState(noteState({ write }));
    return write;
  }

  it("names the places and what the open note can be asked, and goes when the key is let go", async () => {
    await renderApp("/notes");
    openNote();

    holdCommand();

    await waitFor(() =>
      expect(namesOn(PLACES).slice(0, 5)).toStrictEqual([
        "Scrawl",
        "Note",
        "Codex",
        "絞る",
        "探す",
      ]),
    );
    expect(namesOn(PAGE)).toStrictEqual(["書く", "マップ", "この Note のこと"]);

    releaseCommand();
    await waitFor(() => expect(document.querySelector(".key-panel")).toBeNull());
  });

  // A shortcut pressed at the usual speed is not a question
  it("shows nothing for a key pressed with ⌘ at once", async () => {
    await renderApp("/notes");

    holdCommand();
    press("b", { metaKey: true });
    await sleep(HINT_HOLD_MS + 100);

    expect(document.querySelector(".key-panel")).toBeNull();
  });

  it("leaves the page's corner alone where no note is open", async () => {
    await renderApp("/settings");

    holdCommand();

    await waitFor(() => expect(namesOn(PLACES)).not.toHaveLength(0));
    expect(document.querySelector(PAGE)).toBeNull();
  });

  // The pointer is a way in too: a row pressed does it, and the boards have done their work
  it("does what a pressed row says, and goes with ⌘ still down", async () => {
    await renderApp("/notes");
    const write = openNote();
    holdCommand();

    fireEvent.click(await screen.findByRole("button", { name: /^書く/u }));

    expect(write).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(document.querySelector(".key-panel")).toBeNull());
  });

  it("does not come up over the search field", async () => {
    await renderApp("/notes");
    theShell().openSearch();
    await waitFor(() => expect(document.querySelector(".search-input")).not.toBeNull());

    holdCommand();
    await sleep(HINT_HOLD_MS + 100);

    expect(document.querySelector(".key-panel")).toBeNull();
  });
});
