import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within } from "@solidjs/testing-library";
import { mockIPC, mockWindows, clearMocks } from "@tauri-apps/api/mocks";
import { memoryHistory } from "@solidjs/router";
import { ShellProvider, useShell } from "../lib/shell";
import type { Shell } from "../lib/shell";
import { readStartFullscreen } from "../lib/fullscreen";
import { chooseTheme } from "../lib/theme";
import UndoToast from "../components/UndoToast";
import { TestRouter } from "../test-router";
import Settings from "./Settings";

// The reason for mockIPC rather than vi.mock is written in commands.test.ts
const URL_236P = "data:image/svg+xml;base64,PHN2Zy8+";

const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36";

interface SavedGlyph {
  name: string;
  format: string;
  dataBase64: string;
}

const saved: SavedGlyph[] = [];
const deleted: string[] = [];
const fullscreenCalls: unknown[] = [];
let keyChecks: number;
/** The answer to `plugin:app|version`. A test making a device that cannot read it sets null */
let appVersion: string | null;
/** Whether this device has a bucket and the key to it. */
let connected: boolean;

const HANDLERS: Record<string, (args: unknown) => unknown> = {
  list_glyphs: () => [{ name: "236p", filename: "236p.svg", format: "svg", bytes: 512 }],
  read_glyphs: () => [{ name: "236p", url: URL_236P }],
  save_glyph: (args) => {
    saved.push(args as SavedGlyph);
  },
  delete_glyph: (args) => {
    deleted.push((args as { name: string }).name);
  },
  get_sync_config: () =>
    connected
      ? { bucket_url: "https://r2.example/notes", region: "auto", key_id: "key-id" }
      : { bucket_url: "", region: "", key_id: "" },
  is_sync_config_editable: () => true,
  // The last thing Settings asks of the sync settings when it opens
  has_sync_key: () => {
    keyChecks += 1;
    return connected;
  },
  "plugin:window|set_fullscreen": (args) => {
    fullscreenCalls.push(args);
    return null;
  },
  "plugin:app|version": () => {
    if (appVersion === null) {
      throw new Error("app.version not allowed");
    }
    return appVersion;
  },
};

function mockCommands(): void {
  appVersion = "1.2.3";
  connected = false;
  mockWindows("main");
  mockIPC((cmd, args) => {
    const handler = HANDLERS[cmd];
    if (!handler) {
      throw new Error(`unexpected command ${cmd}`);
    }
    return handler(args);
  });
}

/** The tests run in Chromium, so the UA is pinned to keep the host Mac's out of them. */
function pretendUserAgent(userAgent: string): void {
  Object.defineProperty(navigator, "userAgent", { value: userAgent, configurable: true });
}

/** The shell the screen under test talks to: which sheet is up is read from here. */
let shellOf: Shell | undefined;

function ShellProbe(): null {
  shellOf = useShell();
  return null;
}

/** A row of the page or of a sheet. Its name is its word and what follows it, as "Theme Dark". */
function row(word: string): HTMLElement {
  return screen.getByRole("button", { name: new RegExp(`^${word}`, "u") });
}

/** The words down the page, as they are read. */
function rowsOnPage(): string[] {
  return within(screen.getByRole("region", { name: "設定" }))
    .getAllByRole("button")
    .map((one) => one.textContent);
}

/**
 * Waits until the screen has read the sync settings. If a test ends part way, clearMocks takes
 * the commands away and the later one fails.
 */
async function renderSettings(url = "/"): Promise<void> {
  render(() => (
    <ShellProvider>
      <ShellProbe />
      <TestRouter
        history={memoryHistory(url)}
        screens={{ "/": Settings, "/templates": () => {} }}
      />
      <UndoToast />
    </ShellProvider>
  ));
  await waitFor(() => expect(keyChecks).toBe(1));
}

/** The sheet a row raises. */
function raise(word: string): Promise<HTMLElement> {
  fireEvent.click(row(word));
  return screen.findByRole("dialog");
}

function fileInput(): HTMLInputElement {
  return screen.getByLabelText<HTMLInputElement>("画像を追加", { selector: "input" });
}

function folderInput(): HTMLInputElement {
  return screen.getByLabelText<HTMLInputElement>("フォルダから追加", { selector: "input" });
}

function setup(): void {
  localStorage.clear();
  saved.length = 0;
  deleted.length = 0;
  fullscreenCalls.length = 0;
  keyChecks = 0;
  shellOf = undefined;
  mockCommands();
}

function teardown(): void {
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, "userAgent");
  // The unlisten on teardown uses the mocks, so they are cleared after it
  cleanup();
  clearMocks();
  localStorage.clear();
  document.body.innerHTML = "";
}

describe("Settings › the page", () => {
  beforeEach(setup);
  afterEach(teardown);

  // The words and what they are set to. What each is for, and how it is changed, is behind the word
  it("lists what can be set, a word to a line, with nothing raised", async () => {
    pretendUserAgent(MAC);

    await renderSettings();

    expect(rowsOnPage()).toStrictEqual([
      "言語 システム",
      "テーマ システム",
      "起動時に全画面",
      "テンプレート",
      "特殊文字",
      "アプリの外から",
      "同期",
    ]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  // The only place that names the build on the device. Without it, Android gives no clue at
  // all that an old build is still installed
  it("names the build under them", async () => {
    await renderSettings();

    await expect(screen.findByText("Magical Merchant 1.2.3")).resolves.toBeDefined();
  });

  // A device without the permission must not fail here. Settings is the screen one comes to
  // in order to fix sync, and failing to open is worse trouble than an unreadable version
  it("says nothing of the build when it cannot be read", async () => {
    appVersion = null;

    await renderSettings();

    expect(row("同期")).toBeDefined();
    await waitFor(() => expect(screen.queryByText(/Magical Merchant/u)).toBeNull());
  });
});

describe("Settings › the sync", () => {
  beforeEach(setup);
  afterEach(teardown);

  it("raises the sheet that connects a bucket where there is none", async () => {
    await renderSettings();

    const sheet = await raise("同期");

    expect(within(sheet).getByLabelText("接続コード")).toBeDefined();
  });

  // The same sheet a failure at the foot raises: the sync says of itself one thing in one place
  it("raises the sync's own sheet once one is connected", async () => {
    connected = true;
    await renderSettings();
    await screen.findByRole("button", { name: "同期 オン" });

    fireEvent.click(row("同期"));

    await waitFor(() => expect(shellOf?.sheet()).toBe("sync"));
  });

  // The sync's own sheet leads here. Landing on the page left the user one press short of what it
  // was talking about
  it("raises the bucket's sheet for a link that asks for it, once", async () => {
    await renderSettings("/?ask=connection");
    await screen.findByLabelText("接続コード");

    fireEvent.click(screen.getByRole("button", { name: "閉じる" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  // A press on the page puts the sheet away. A URL typed and not tried yet must not go with it
  it("keeps a bucket's URL typed but not tried while the sheet is away", async () => {
    await renderSettings();
    await raise("同期");
    fireEvent.click(row("1 台目を設定する"));
    const typed = "https://r2.example/notes";
    fireEvent.input(await screen.findByLabelText("バケットの URL"), { target: { value: typed } });

    fireEvent.click(screen.getByRole("button", { name: "閉じる" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await raise("同期");

    expect(screen.getByLabelText<HTMLInputElement>("バケットの URL").value).toBe(typed);
  });
});

describe("Settings › start in fullscreen", () => {
  beforeEach(setup);
  afterEach(teardown);

  it("is off on a Mac until it is asked for", async () => {
    pretendUserAgent(MAC);

    await renderSettings();

    expect(row("起動時に全画面").ariaPressed).toBe("false");
  });

  // Only a Mac has a window that can go fullscreen. On Android pressing it would do nothing
  it("is not offered off a Mac", async () => {
    pretendUserAgent(ANDROID);

    await renderSettings();

    expect(rowsOnPage()).not.toContain("起動時に全画面");
  });

  it("is remembered and goes fullscreen right away", async () => {
    pretendUserAgent(MAC);
    await renderSettings();

    fireEvent.click(row("起動時に全画面"));

    await waitFor(() => expect(row("起動時に全画面").textContent).toBe("起動時に全画面 オン"));
    expect(readStartFullscreen()).toBe(true);
    await waitFor(() => expect(fullscreenCalls).toHaveLength(1));
  });

  // Switching it off leaves the window alone. A setting must not undo a fullscreen in use
  it("leaves the window alone when switched off", async () => {
    pretendUserAgent(MAC);
    await renderSettings();
    fireEvent.click(row("起動時に全画面"));
    await waitFor(() => expect(fullscreenCalls).toHaveLength(1));

    fireEvent.click(row("起動時に全画面"));

    expect(readStartFullscreen()).toBe(false);
    expect(fullscreenCalls).toHaveLength(1);
  });
});

// The theme is chosen here and nowhere else. There is no reason to keep something touched
// a few times a year in a place seen every time
describe("Settings › the language and the theme", () => {
  beforeEach(setup);
  afterEach(() => {
    teardown();
    // The choice stays in the module. It is reset so it does not carry into the next test
    chooseTheme("system");
    localStorage.clear();
    delete document.documentElement.dataset.theme;
  });

  /** The few words a row brings out under it. */
  function bringOut(word: string): Promise<HTMLElement> {
    fireEvent.click(row(word));
    return screen.findByRole("group", { name: word });
  }

  it("offers the themes in one line, the one in use marked", async () => {
    await renderSettings();

    const themes = await bringOut("テーマ");

    expect(
      within(themes)
        .getAllByRole("button")
        .map((one) => [one.textContent, one.ariaPressed]),
    ).toStrictEqual([
      ["システム", "true"],
      ["ライト", "false"],
      ["ダーク", "false"],
    ]);
  });

  // Three words are chosen from where the press was, and the page they change is not covered
  it("brings them out right under the row, and puts them away at a second press", async () => {
    await renderSettings();
    expect(row("テーマ").ariaExpanded).toBe("false");

    const themes = await bringOut("テーマ");

    expect(row("テーマ").nextElementSibling?.contains(themes)).toBe(true);
    expect([row("テーマ").ariaExpanded, screen.queryByRole("dialog")]).toStrictEqual([
      "true",
      null,
    ]);
    fireEvent.click(row("テーマ"));
    await waitFor(() => expect(screen.queryByRole("group", { name: "テーマ" })).toBeNull());
  });

  // Under the row the one in use is among them already, in bold
  it("says what a row is set to once, open or not", async () => {
    await renderSettings();
    expect(row("テーマ").textContent).toBe("テーマ システム");

    await bringOut("テーマ");

    expect(row("テーマ").textContent).toBe("テーマ");
  });

  it("has one row open at a time", async () => {
    await renderSettings();
    await bringOut("テーマ");

    await bringOut("言語");

    expect(screen.queryByRole("group", { name: "テーマ" })).toBeNull();
  });

  // They stay: what a theme looks like is seen on the page, and the next is one press away
  it("paints the app, remembers the choice and stays open", async () => {
    await renderSettings();
    const themes = await bringOut("テーマ");

    fireEvent.click(within(themes).getByRole("button", { name: "ダーク" }));

    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(localStorage.getItem("theme")).toBe("dark");
    await waitFor(() =>
      expect(within(themes).getByRole("button", { name: "ダーク" }).ariaPressed).toBe("true"),
    );
    fireEvent.click(row("テーマ"));
    await waitFor(() => expect(row("テーマ").textContent).toBe("テーマ ダーク"));
  });

  it("writes the languages in themselves", async () => {
    await renderSettings();

    const offered = within(await bringOut("言語")).getAllByRole("button");

    expect(offered.map((one) => one.textContent)).toStrictEqual(["システム", "日本語", "English"]);
  });
});

/** Presses the one glyph, then the bin on its own sheet for as long as that takes. */
async function holdDelete(): Promise<void> {
  fireEvent.click(screen.getByRole("button", { name: ":236p:" }));
  const own = await screen.findByRole("dialog", { name: ":236p:" });
  const bin = within(own).getByRole("button", { name: /^削除 \(/u });
  fireEvent(bin, new PointerEvent("pointerdown", { pointerType: "mouse", bubbles: true }));
  await vi.advanceTimersByTimeAsync(950);
}

describe("Settings › glyphs", () => {
  beforeEach(setup);
  afterEach(teardown);

  /** The sheet, once what is registered is on it. */
  const openGlyphs = async (): Promise<void> => {
    await renderSettings();
    await raise("特殊文字");
    await screen.findByText(":236p:");
  };

  it("says each registered glyph as it is written in a body", async () => {
    await openGlyphs();

    expect(screen.getByRole("group", { name: "特殊文字" }).textContent).toBe(":236p:");
  });

  // The name is made from the file name. It can be retyped, but usually it is fine as is
  it("prefills the name from the chosen file and registers it", async () => {
    await openGlyphs();
    const file = new File(["<svg/>"], "623K.svg", { type: "image/svg+xml" });
    fireEvent.change(fileInput(), { target: { files: [file] } });

    const name = await screen.findByLabelText<HTMLInputElement>("名前");
    expect(name.value).toBe("623k");
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].name).toBe("623k");
    expect(saved[0].format).toBe("svg");
    expect(atob(saved[0].dataBase64)).toBe("<svg/>");
    await expect(screen.findByText(":623k: を登録しました")).resolves.toBeDefined();
  });

  it("refuses an image that is neither png nor svg", async () => {
    await openGlyphs();
    const file = new File(["GIF89a"], "anim.gif", { type: "image/gif" });
    fireEvent.change(fileInput(), { target: { files: [file] } });

    await expect(screen.findByText("PNG か SVG の画像を選んでください")).resolves.toBeDefined();
    expect(screen.queryByLabelText("名前")).toBeNull();
  });

  // Choosing a whole folder registers everything at once under the file names, without
  // asking for a name. A README mixed in is dropped, and only the count is reported
  it("registers every png and svg in a chosen folder under its file name", async () => {
    await openGlyphs();
    const files = [
      new File(["<svg/>"], "623K.svg", { type: "image/svg+xml" }),
      new File(["png"], "214p.png", { type: "image/png" }),
      new File(["# moves"], "README.md", { type: "text/markdown" }),
    ];
    fireEvent.change(folderInput(), { target: { files } });

    await expect(screen.findByText("2 件を登録(1 件はスキップ)")).resolves.toBeDefined();
    expect(saved.map((glyph) => `${glyph.name}.${glyph.format}`)).toStrictEqual([
      "623k.svg",
      "214p.png",
    ]);
    expect(screen.queryByLabelText("名前")).toBeNull();
  });

  // For a WebView that cannot offer folder picking, a multi-selection takes the same path
  it("registers several files picked at once the same way", async () => {
    await openGlyphs();
    const files = [
      new File(["<svg/>"], "623K.svg", { type: "image/svg+xml" }),
      new File(["png"], "214p.png", { type: "image/png" }),
    ];
    fireEvent.change(fileInput(), { target: { files } });

    await expect(screen.findByText("2 件を登録しました")).resolves.toBeDefined();
    expect(saved).toHaveLength(2);
  });

  // With only one image, picking from a folder still confirms the name
  it("still asks for the name when the folder holds one image", async () => {
    await openGlyphs();
    const file = new File(["<svg/>"], "623K.svg", { type: "image/svg+xml" });
    fireEvent.change(folderInput(), { target: { files: [file] } });

    const name = await screen.findByLabelText<HTMLInputElement>("名前");
    expect(name.value).toBe("623k");
    expect(saved).toHaveLength(0);
  });

  it("offers no save for a name that breaks the rule, and lets go of the image", async () => {
    await openGlyphs();
    const file = new File(["<svg/>"], "x.svg", { type: "image/svg+xml" });
    fireEvent.change(fileInput(), { target: { files: [file] } });
    const name = await screen.findByLabelText<HTMLInputElement>("名前");

    fireEvent.input(name, { target: { value: "Bad Name" } });
    await waitFor(() => expect(screen.queryByRole("button", { name: "保存" })).toBeNull());
    fireEvent.keyDown(name, { key: "Enter" });
    fireEvent.click(screen.getByRole("button", { name: "やめる" }));

    await expect(screen.findByText(":236p:")).resolves.toBeDefined();
    expect(saved).toHaveLength(0);
  });

  // The sheet every thing has, and the way out of it is the list it was pressed in
  it("asks about the one pressed on its own sheet, and goes back to the list", async () => {
    await openGlyphs();

    fireEvent.click(screen.getByRole("button", { name: ":236p:" }));
    const own = await screen.findByRole("dialog", { name: ":236p:" });
    expect(own.querySelector(".pick-row")).toBeNull();
    fireEvent.click(within(own).getByRole("button", { name: "閉じる" }));

    await expect(screen.findByRole("dialog", { name: "特殊文字" })).resolves.toBeDefined();
  });

  // A deletion can be undone at once. Five seconds is a tombstone; it really goes after that
  it("deletes after the undo window", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await openGlyphs();

    await holdDelete();

    await waitFor(() => expect(screen.queryByText(":236p:")).toBeNull());
    expect(deleted).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(5000);
    expect(deleted).toStrictEqual(["236p"]);
  });

  it("keeps the glyph when undo is pressed in time", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await openGlyphs();

    await holdDelete();
    await waitFor(() => expect(screen.queryByText(":236p:")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "元に戻す" }));

    await expect(screen.findByText(":236p:")).resolves.toBeDefined();
    await vi.advanceTimersByTimeAsync(5000);
    expect(deleted).toHaveLength(0);
  });
});
