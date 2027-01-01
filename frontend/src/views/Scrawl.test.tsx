import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, within, waitFor } from "@solidjs/testing-library";
import { mockIPC, mockWindows, clearMocks } from "@tauri-apps/api/mocks";
import { page, userEvent } from "vitest/browser";
import { useLocation, useNavigate } from "@solidjs/router";
import { flush, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { ShellProvider, useShell } from "../lib/shell";
import type { Shell } from "../lib/shell";
import { TestRouter } from "../test-router";
import FootLine from "../components/FootLine";
import { formatDayLine } from "../lib/day-labels";
import Scrawl from "./Scrawl";

/** The dates move: which days are loaded at first is counted back from today. */
const pad = (value: number): string => String(value).padStart(2, "0");
const isoOf = (date: Date): string =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

const NOW = new Date();
const TODAY = isoOf(NOW);
const YEAR_AGO = isoOf(new Date(NOW.getFullYear() - 1, NOW.getMonth(), NOW.getDate()));

/**
 * The list loads only the most recent 14 days at first. Lining up that many days that hold
 * records makes a year ago a day that is not loaded, and jumping there reloads the list.
 */
const RECENT_DATES = Array.from({ length: 14 }, (_, back) =>
  isoOf(new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() - back)),
);

/** An older day that is loaded from the start. */
const PAST_DAY = isoOf(new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() - 10));

const DAYS: Record<string, string[]> = {
  [TODAY]: ["- [08:15:00] 朝ラン 5km #運動", "- [21:34:00] ベガのラッシュ止まらん #SF6"],
  [PAST_DAY]: ["- [11:00:00] 坂道だけ走った #run", "- [12:30:00] 小文字で書いた #memo"],
  [YEAR_AGO]: ["- [12:00:00] 去年のきょう"],
};

/** Recording rewrites it, so it is rebuilt for each test. */
let days: Record<string, string[]>;
let captureFailure: Error | undefined;

/** What `list_notes` returns. Each test starts with none. */
let notes: Record<string, unknown>[];

/** Stand-ins for the two reads of the first screen, to hold one back or fail it. */
let readDays: (() => Promise<unknown>) | undefined;
let listNotes: (() => Promise<unknown>) | undefined;

/** The commands called, in order. This is how the number of trips to the core is counted. */
let calls: string[];

const countOf = (command: string): number => calls.filter((cmd) => cmd === command).length;

const DATES = [...RECENT_DATES, YEAR_AGO];

const HANDLERS: Record<string, (args: Record<string, unknown>) => unknown> = {
  // A capture rereads only the day it wrote to
  read_scrawl_by_date: ({ date }) => days[String(date)] ?? [],
  // The same pick as core: the newest `recent` days and the ones named, newest first, once each
  read_scrawl_days: ({ recent, extra }) => {
    if (readDays) {
      return readDays();
    }
    const wanted = [...new Set([...DATES.slice(0, Number(recent)), ...(extra as string[])])];
    return {
      dates: DATES,
      days: wanted
        .toSorted((a, b) => b.localeCompare(a))
        .map((date) => ({ date, entries: days[date] ?? [] })),
    };
  },
  list_notes: () => (listNotes ? listNotes() : notes),
  read_note: () => ({ body: "# Weekly review\n\nRead on", revision: "1" }),
  // It appends, so it becomes the newest record of that day
  save_quick_capture: ({ text }) => {
    if (captureFailure) {
      throw captureFailure;
    }
    days[TODAY]?.push(`- [22:00:00] ${String(text)}`);
  },
  // The same guard as core: an index that no longer holds the line the screen read is refused
  delete_scrawl_entry: ({ date, index, raw }) => {
    const lines = days[String(date)] ?? [];
    if (lines[Number(index)] !== raw) {
      throw new Error(`Stale: scrawl entry ${String(index)}`);
    }
    lines.splice(Number(index), 1);
  },
};

/**
 * The mouth that asks for a reload from outside the screen. It is the same `refreshData`
 * that sync and a focus return press, and the toast is read from here too.
 */
let shell: Shell;

function ShellHandle(): null {
  shell = useShell();
  return null;
}

/** The current location, used to see where a press leads. */
let location: ReturnType<typeof useLocation>;
let navigate: ReturnType<typeof useNavigate>;

/** The word at the foot, pressed: AppLayout's business, not this screen's. */
function nowhere(): void {
  // AppLayout.test.tsx covers where it leads
}

/** The shell's line at the foot, as AppLayout mounts it; Scrawl's field goes into it. */
function WithFoot(props: { children?: JSX.Element }): JSX.Element {
  location = useLocation();
  navigate = useNavigate();
  const footShell = useShell();
  return (
    <>
      {props.children}
      <Show when={!footShell.placesAway()}>
        <FootLine
          word="Scrawl"
          out={false}
          choices={[]}
          onPress={nowhere}
          slot={footShell.setPlacesSlot}
        />
      </Show>
    </>
  );
}

function mountScrawl(): void {
  render(() => (
    <ShellProvider>
      <ShellHandle />
      <TestRouter
        root={WithFoot}
        screens={{
          "/": Scrawl,
          "/notes": () => <p>NOTES</p>,
        }}
      />
    </ShellProvider>
  ));
}

/** Two frames on: whatever has arrived has been drawn. */
async function drawn(): Promise<void> {
  const painted = Promise.withResolvers<number>();
  requestAnimationFrame(() => requestAnimationFrame(painted.resolve));
  await painted.promise;
}

/** A Note written today, as `list_notes` hands it over. */
const noteOf = (title: string): Record<string, unknown> => ({
  kind: "note",
  filename: "20260101_090000.md",
  path: "",
  time: `${TODAY}T09:30:00+09:00`,
  preview: `# ${title}`,
  tags: [],
});

/** Wait until the list arrives. */
async function openScrawl(): Promise<void> {
  mountScrawl();
  await screen.findByText("ベガのラッシュ止まらん");
}

/** What stands under the record that was pressed. */
const under = (): HTMLElement | null => screen.queryByRole("group", { name: "この記録" });

/** Presses the record that reads `text`, which brings out what can be done with it. */
function press(text: string): HTMLElement {
  fireEvent.click(screen.getByText(text));
  return screen.getByRole("group", { name: "この記録" });
}

/** Starts choosing several, the record that reads `text` first. */
function chooseFrom(text: string): void {
  fireEvent.click(within(press(text)).getByRole("button", { name: "選択" }));
}

const dayHeadings = (): (string | null)[] =>
  [...document.querySelectorAll(".record-heading")].map((heading) => heading.textContent);

async function setupScrawl(): Promise<void> {
  await page.viewport(1280, 800);
  localStorage.clear();
  days = structuredClone(DAYS);
  notes = [];
  readDays = undefined;
  listNotes = undefined;
  captureFailure = undefined;
  calls = [];
  mockWindows("main");
  mockIPC((cmd, args) => {
    calls.push(cmd);
    const handler = HANDLERS[cmd];
    if (!handler) {
      throw new Error(`unexpected command ${cmd}`);
    }
    return handler((args ?? {}) as Record<string, unknown>);
  });
}

function teardownScrawl(): void {
  cleanup();
  clearMocks();
  document.body.innerHTML = "";
}

describe("Scrawl › 読み込み", () => {
  beforeEach(setupScrawl);
  afterEach(teardownScrawl);

  // It is the first screen. A trip per day, each run on the main thread, held the window
  // for every one of them before anything could be typed
  it("reads the dates and the visible days in one call", async () => {
    await openScrawl();

    expect(countOf("read_scrawl_days")).toBe(1);
    expect(countOf("list_scrawl_dates")).toBe(0);
    expect(countOf("read_scrawl_by_date")).toBe(0);
  });

  // The Notes come from a second read. Drawn as each arrived, a Note cut in between rows
  // already being read and pushed every day below it down
  it("draws nothing until the records and the Notes are both here", async () => {
    const late = Promise.withResolvers<Record<string, unknown>[]>();
    listNotes = () => late.promise;
    mountScrawl();
    await waitFor(() => expect(countOf("list_notes")).toBe(1));
    // The records have landed by now, and the page has had its turn to draw them
    await drawn();

    expect(document.querySelector(".entry")).toBeNull();
    expect(screen.queryByText("今日はまだ何も記録していません。")).toBeNull();

    late.resolve([noteOf("混ざる Note")]);
    await screen.findByText("混ざる Note");
    expect(screen.getByText("ベガのラッシュ止まらん")).not.toBeNull();
  });

  it("draws the records alone when the Notes cannot be read", async () => {
    listNotes = () => Promise.reject(new Error("unreadable"));
    await openScrawl();

    expect(document.querySelector(".row-side")).toBeNull();
  });

  it("comes back as it was left, before anything is read again", async () => {
    notes = [noteOf("混ざる Note")];
    await openScrawl();
    navigate("/notes");
    await screen.findByText("NOTES");
    const never = Promise.withResolvers<never>();
    readDays = () => never.promise;
    listNotes = () => never.promise;

    navigate("/");
    await waitFor(() => expect(document.querySelector(".scrawl")).not.toBeNull());

    expect(screen.getByText("ベガのラッシュ止まらん")).not.toBeNull();
    expect(screen.getByText("混ざる Note")).not.toBeNull();
  });

  // dataVersion rises on every return to the window, and the journal is reread each time
  it("rereads them in one call when the data changes", async () => {
    await openScrawl();

    shell.refreshData();

    await waitFor(() => expect(countOf("read_scrawl_days")).toBe(2));
    expect(countOf("read_scrawl_by_date")).toBe(0);
  });
});

describe("Scrawl capture failures", () => {
  beforeEach(setupScrawl);
  afterEach(teardownScrawl);

  it("keeps the draft after a failed save and lets it be retried", async () => {
    await openScrawl();
    captureFailure = new Error("disk full");
    const input = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "書き留める" });
    fireEvent.input(input, { target: { value: "残しておきたい記録" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() =>
      expect(shell.toast()?.message).toBe("記録を保存できませんでした。入力は残っています。"),
    );
    expect(input.value).toBe("残しておきたい記録");
    expect(days[TODAY]).toHaveLength(DAYS[TODAY].length);

    captureFailure = undefined;
    fireEvent.keyDown(input, { key: "Enter" });
    await screen.findByText("残しておきたい記録");
    await waitFor(() => expect(input.value).toBe(""));
    expect(days[TODAY]).toHaveLength(DAYS[TODAY].length + 1);
  });
});

function lineIn(): HTMLTextAreaElement {
  return screen.getByRole<HTMLTextAreaElement>("textbox", { name: "書き留める" });
}

describe("Scrawl › 入力行", () => {
  beforeEach(setupScrawl);
  afterEach(teardownScrawl);

  // A feed, not a conversation: the newest line of the day is the first one read
  it("runs a day's lines newest first", async () => {
    await openScrawl();

    const lines = [...document.querySelectorAll(`[data-day="${TODAY}"] .entry-text`)].map(
      (el) => el.textContent,
    );

    expect(lines).toStrictEqual(["ベガのラッシュ止まらん #SF6", "朝ラン 5km #運動"]);
  });

  // Today is the first day on the page, the older ones below it
  it("runs the days newest first", async () => {
    await openScrawl();
    const order = [...document.querySelectorAll<HTMLElement>("[data-day]")].map(
      (el) => el.dataset.day,
    );

    expect(order.length).toBeGreaterThan(1);
    expect(order[0]).toBe(TODAY);
    expect(order).toStrictEqual(order.toSorted().toReversed());
  });

  // Written on the shell's own line, beside the word that names the screen, on either width
  it.each([
    ["a phone", 390],
    ["a wide window", 1280],
  ])(
    "carries the field onto the line at the foot on %s, and adds nothing else",
    async (_, width) => {
      await page.viewport(width, 844);
      await openScrawl();

      const foot = lineIn().closest(".foot-line") as HTMLElement;

      expect(foot.querySelector(".foot-word")?.textContent).toBe("Scrawl");
      expect(lineIn().closest(".scrawl")).toBeNull();
      // Nothing typed, nothing to press for it: the search is behind the word
      expect([...foot.querySelectorAll("button")].map((one) => one.textContent)).toStrictEqual([
        "Scrawl",
      ]);
    },
  );

  // The select bar stands where the line is, so the line steps away until it is done
  it("sends the line away while selecting", async () => {
    await openScrawl();

    chooseFrom("ベガのラッシュ止まらん");

    expect(shell.placesAway()).toBe(true);
    expect(screen.queryByRole("textbox", { name: "書き留める" })).toBeNull();
    expect(document.querySelectorAll(".foot-line")).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "閉じる" }));

    expect(shell.placesAway()).toBe(false);
    expect(lineIn().closest(".foot-line")).not.toBeNull();
  });

  it("raises only the record just left", async () => {
    await openScrawl();

    fireEvent.input(lineIn(), { target: { value: "今残した記録" } });
    fireEvent.keyDown(lineIn(), { key: "Enter" });

    const left = await screen.findByText("今残した記録");
    await waitFor(() => expect(left.closest(".entry--fresh")).not.toBeNull());
    expect(document.querySelectorAll(".entry--fresh")).toHaveLength(1);
  });

  // The field lives on the shell's line but is still this screen's: a send keeps the element
  it("keeps the line on the same element across a save", async () => {
    await openScrawl();
    const before = lineIn();

    fireEvent.input(before, { target: { value: "残す" } });
    fireEvent.keyDown(before, { key: "Enter" });
    await screen.findByText("残す");

    expect(lineIn()).toBe(before);
    await waitFor(() => expect(before.value).toBe(""));
  });

  it("makes a Note with the line as its title on the modifier and Enter", async () => {
    let body: unknown;
    HANDLERS.create_draft = (args) => {
      ({ body } = args);
      return "/data/notes/20260903_091200.md";
    };
    await openScrawl();

    fireEvent.input(lineIn(), { target: { value: "週次の振り返り" } });
    fireEvent.keyDown(lineIn(), { key: "Enter", metaKey: true });

    await waitFor(() => expect(location.pathname).toBe("/notes"));
    expect(body).toBe("# 週次の振り返り\n\n");
    expect(location.search).toContain("edit=1");
    delete HANDLERS.create_draft;
  });
});

/** The element a record is drawn in. */
const entryOf = (text: string): Element | null => screen.getByText(text).closest(".entry");

describe("Scrawl › 一覧", () => {
  beforeEach(setupScrawl);
  afterEach(teardownScrawl);

  // The words written are what is read; the day is the one thing said besides them. No page
  // name, no clock, no count, no tags and no word of the week: each was asked for by nobody
  it.each([
    ["a phone", 390],
    ["a wide window", 1280],
  ])("draws the days and the words, and nothing else, on %s", async (_, width) => {
    await page.viewport(width, 844);
    notes = [noteOf("混ざる Note")];
    await openScrawl();

    expect(document.querySelector(".scrawl-scroll")?.textContent).toBe(
      [
        "今日",
        "ベガのラッシュ止まらん #SF6",
        "混ざる Note Note",
        "朝ラン 5km #運動",
        formatDayLine(PAST_DAY, NOW),
        "小文字で書いた #memo",
        "坂道だけ走った #run",
      ].join(""),
    );
  });

  it("leaves today's name out until something is written today", async () => {
    days[TODAY] = [];
    days[PAST_DAY]?.push("- [13:00:00] ベガのラッシュ止まらん");
    await openScrawl();

    expect(dayHeadings()).toStrictEqual([formatDayLine(PAST_DAY, NOW)]);
  });

  // Where to write is under the thumb already; only the emptiness is said
  it("says one line when nothing was ever written", async () => {
    days[TODAY] = [];
    days[PAST_DAY] = [];
    mountScrawl();
    await screen.findByText("今日はまだ何も記録していません。");

    expect(document.querySelector(".scrawl-scroll")?.textContent).toBe(
      "今日はまだ何も記録していません。",
    );
  });
});

/** A reread that rebuilt the whole page would lay out 14 days to show one new line. */
describe("Scrawl › rows across a reread", () => {
  beforeEach(setupScrawl);
  afterEach(teardownScrawl);

  it("keeps the rows of the other days when a capture rereads today", async () => {
    await openScrawl();
    const past = entryOf("小文字で書いた");

    fireEvent.input(lineIn(), { target: { value: "新しい記録" } });
    fireEvent.keyDown(lineIn(), { key: "Enter" });
    await screen.findByText("新しい記録");

    expect(entryOf("小文字で書いた")).toBe(past);
  });

  it("keeps today's earlier records when a capture rereads today", async () => {
    await openScrawl();
    const earlier = entryOf("ベガのラッシュ止まらん");

    fireEvent.input(lineIn(), { target: { value: "新しい記録" } });
    fireEvent.keyDown(lineIn(), { key: "Enter" });
    await screen.findByText("新しい記録");

    expect(entryOf("ベガのラッシュ止まらん")).toBe(earlier);
  });

  // A focus return or a sync rereads every day, and usually brings nothing new
  it("keeps every row a full reread did not change", async () => {
    await openScrawl();
    const today = entryOf("ベガのラッシュ止まらん");
    const past = entryOf("小文字で書いた");

    days[PAST_DAY]?.push("- [13:00:00] 同期で届いた記録");
    shell.refreshData();
    await screen.findByText("同期で届いた記録");

    expect(entryOf("ベガのラッシュ止まらん")).toBe(today);
    expect(entryOf("小文字で書いた")).toBe(past);
  });
});

/** What makes a Note of the record that reads `text`, once it is pressed. */
const promoteButtonOf = (text: string): HTMLElement =>
  within(press(text)).getByRole("button", { name: "Note にする" });

/** The marks and words on the row where several are chosen, as they are heard. */
const choosingRow = (): (string | null)[] =>
  [
    ...screen.getByRole("toolbar", { name: "まとめて削除" }).querySelectorAll("button, .foot-said"),
  ].map((one) => one.getAttribute("aria-label") ?? one.textContent);

describe("Scrawl › Note にする", () => {
  beforeEach(setupScrawl);
  afterEach(() => {
    delete HANDLERS.create_draft;
    teardownScrawl();
  });

  // What comes out under the record is the question already: a stray press asks no more than that
  it("makes the Note from under the record, and opens it", async () => {
    let body: unknown;
    HANDLERS.create_draft = (args) => {
      ({ body } = args);
      return "/data/notes/20260903_091200.md";
    };
    await openScrawl();

    const promote = promoteButtonOf("朝ラン 5km");
    expect(body).toBeUndefined();

    fireEvent.click(promote);

    await waitFor(() => expect(location.pathname).toBe("/notes"));
    expect(body).toBe("朝ラン 5km #運動");
  });

  it("stays on the journal and says so when the Note cannot be made", async () => {
    HANDLERS.create_draft = () => {
      throw new Error("disk full");
    };
    await openScrawl();

    fireEvent.click(promoteButtonOf("朝ラン 5km"));

    await waitFor(() => expect(shell.toast()?.message).toBe("Note を作れませんでした"));
    expect(location.pathname).toBe("/");
  });
});

describe("Scrawl › Note among the rows", () => {
  beforeEach(setupScrawl);
  afterEach(teardownScrawl);

  it("lists a Note among the day's records and opens it from there", async () => {
    notes = [
      {
        kind: "note",
        path: "/data/notes/20260903_091200.md",
        filename: "20260903_091200.md",
        time: `${TODAY}T09:12:00+09:00`,
        tags: [],
        preview: "Weekly review",
      },
    ];
    await openScrawl();

    fireEvent.click(await screen.findByRole("button", { name: "Weekly review Note" }));

    await waitFor(() => expect(location.pathname).toBe("/notes"));
    expect(location.search).toBe("?file=20260903_091200.md");
  });
});

describe("Scrawl › a link to a Note in a record", () => {
  beforeEach(async () => {
    // The sheet is a chunk of its own, and fetching it takes most of a second while the whole
    // suite runs. What is waited for below is the press, not the dev server
    await import("../components/LinkPeek");
    await setupScrawl();
    days[TODAY]?.push("- [22:10:00] 続きは [[20260101_090000]] に");
    notes = [noteOf("Weekly review")];
  });
  afterEach(teardownScrawl);

  // The same press as in a Note: read it and put it away, or open it for real
  it("raises the Note over the journal, and opens it when asked to", async () => {
    await openScrawl();
    const link = await screen.findByText("Weekly review", { selector: ".note-link" });

    fireEvent.click(link);

    const peek = await screen.findByRole("dialog", { name: "Weekly review" });
    await within(peek).findByText("Read on");
    expect(under()).toBeNull();

    fireEvent.click(within(peek).getByRole("button", { name: "開く" }));

    await waitFor(() => expect(location.pathname).toBe("/notes"));
    expect(location.search).toBe("?file=20260101_090000.md");
  });
});

/** A Note promoted from this morning's run. It is listed under that record once it is pressed. */
const PROMOTED = {
  kind: "note",
  path: "/data/notes/20260903_091200.md",
  filename: "20260903_091200.md",
  time: `${TODAY}T09:12:00+09:00`,
  tags: [],
  preview: "Weekly review",
  origin: `${TODAY}T08:15:00`,
};

describe("Scrawl › Note との関係の解除", () => {
  beforeEach(setupScrawl);
  afterEach(() => {
    delete HANDLERS.set_note_origin;
    teardownScrawl();
  });

  it("keeps the Note there and says so when the unlink is refused", async () => {
    notes = [PROMOTED];
    HANDLERS.set_note_origin = () => {
      throw new Error("disk full");
    };
    await openScrawl();
    press("朝ラン 5km");

    fireEvent.click(await screen.findByRole("button", { name: "「Weekly review」との関係を解除" }));

    await waitFor(() => expect(shell.toast()?.message).toBe("Note との関係を解除できませんでした"));
    // Nothing offers an undo of an unlink that did not happen
    expect(shell.toast()?.undo).toBeUndefined();
    expect(
      within(under() as HTMLElement).getByRole("button", { name: "Weekly review Note" }),
    ).toBeDefined();
  });

  // The undo is a write of its own. When it is refused the Note stays away, and only words say why
  it("says so when the undo cannot link the Note back", async () => {
    notes = [PROMOTED];
    HANDLERS.set_note_origin = () => {
      notes = [{ ...PROMOTED, origin: undefined }];
    };
    await openScrawl();
    press("朝ラン 5km");
    fireEvent.click(await screen.findByRole("button", { name: "「Weekly review」との関係を解除" }));
    await waitFor(() => expect(shell.toast()?.undo).toBeInstanceOf(Function));
    // The disk starts refusing between the unlink and its undo
    HANDLERS.set_note_origin = () => {
      throw new Error("disk full");
    };

    shell.toast()?.undo?.();

    await waitFor(() => expect(shell.toast()?.message).toBe("Note との関係を戻せませんでした"));
  });
});

/** The time a press has to last, and a little over: the fill is drawn from real time. */
function held(ms: number): Promise<void> {
  // oxlint-disable-next-line promise/avoid-new
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** Holds a held-to-confirm button down until it has gone through (96). */
async function holdDown(button: HTMLElement): Promise<void> {
  button.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse", bubbles: true }));
  await held(950);
  button.dispatchEvent(new PointerEvent("pointerup", { pointerType: "mouse", bubbles: true }));
}

/** Selects both of today's records, then holds delete down until it goes. */
async function deleteBoth(): Promise<void> {
  chooseFrom("朝ラン 5km");
  fireEvent.click(screen.getByRole("button", { name: /ベガ/u }));
  await holdDown(screen.getByRole("button", { name: /^削除 \(2件\)/u }));
}

describe("Scrawl › 記録を開く", () => {
  beforeEach(setupScrawl);
  afterEach(() => {
    vi.restoreAllMocks();
    teardownScrawl();
  });

  // Right where the press was: called up from the foot, it was a page away from what it was about
  it("brings out what can be done with it right under it, and nothing over the page", async () => {
    await openScrawl();

    const line = press("朝ラン 5km");

    expect(screen.getByText("朝ラン 5km").nextElementSibling).toBe(line);
    expect(document.querySelectorAll(".entry--open")).toHaveLength(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("goes away on a second press, on another record, and on the page itself", async () => {
    await openScrawl();
    press("朝ラン 5km");

    fireEvent.click(screen.getByText("朝ラン 5km"));
    expect(under()).toBeNull();

    press("朝ラン 5km");
    const other = press("ベガのラッシュ止まらん");
    expect(entryOf("ベガのラッシュ止まらん")?.contains(other)).toBe(true);
    expect(entryOf("朝ラン 5km")?.querySelector(".under")).toBeNull();

    fireEvent.click(document.querySelector(".scrawl-scroll") as Element);
    expect(under()).toBeNull();
  });

  // It is the next thing on the page, so Tab goes to it and Esc back to the record
  it("is next on the keyboard's way, and gives the keys back to the record", async () => {
    await openScrawl();
    const opener = entryOf("朝ラン 5km")?.querySelector<HTMLElement>(".entry-opener");
    await userEvent.tab();
    opener?.focus();

    await userEvent.keyboard("{Enter}");
    expect(opener?.getAttribute("aria-expanded")).toBe("true");
    await userEvent.tab();
    expect(under()?.contains(document.activeElement)).toBe(true);

    shell.closeSheet();
    await waitFor(() => expect(under()).toBeNull());
    expect(document.activeElement).toBe(opener);
  });

  // Its place in the day may be its neighbour's by now
  it("stays with the record that was pressed when a line lands before it", async () => {
    await openScrawl();
    press("ベガのラッシュ止まらん");
    days[TODAY]?.splice(1, 0, "- [09:00:00] 割り込んだ記録");
    shell.refreshData();
    await screen.findByText("割り込んだ記録");

    expect(entryOf("ベガのラッシュ止まらん")?.contains(under())).toBe(true);
    await holdDown(within(under() as HTMLElement).getByRole("button", { name: /^削除 \(/u }));

    await waitFor(() => expect(shell.toast()?.message).toBe("1件のエントリを削除しました"));
    expect(days[TODAY]).toStrictEqual([
      "- [08:15:00] 朝ラン 5km #運動",
      "- [09:00:00] 割り込んだ記録",
    ]);
  });

  it("goes with a record that was deleted elsewhere", async () => {
    await openScrawl();
    press("ベガのラッシュ止まらん");
    days[TODAY] = ["- [08:15:00] 朝ラン 5km #運動"];

    shell.refreshData();

    await waitFor(() => expect(under()).toBeNull());
    await waitFor(() => expect(shell.sheet()).toBeNull());
  });

  it("copies the record's text as written", async () => {
    const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    await openScrawl();

    fireEvent.click(within(press("朝ラン 5km")).getByRole("button", { name: "コピー" }));

    await waitFor(() => expect(shell.toast()?.message).toBe("コピーしました"));
    expect(write).toHaveBeenCalledWith("朝ラン 5km #運動");
  });

  // The select bar's path: one line at a time, against the line the screen read
  it("deletes the one record once its delete has been held", async () => {
    await openScrawl();

    await holdDown(within(press("朝ラン 5km")).getByRole("button", { name: /^削除 \(/u }));

    await waitFor(() => expect(shell.toast()?.message).toBe("1件のエントリを削除しました"));
    expect(days[TODAY]).toStrictEqual(["- [21:34:00] ベガのラッシュ止まらん #SF6"]);
    expect(screen.queryByText("朝ラン 5km")).toBeNull();
  });
});

/** A day long enough to scroll, drawn as the app draws it: what each row's place on the screen is. */
async function openLongDay(): Promise<HTMLElement> {
  await import("../index.css");
  days[PAST_DAY] = Array.from({ length: 60 }, (_, at) => `- [11:00:00] 行 ${at}`);
  await openScrawl();
  const column = document.querySelector<HTMLElement>(".scrawl") as HTMLElement;
  column.style.height = "600px";
  const list = column.querySelector<HTMLElement>(".scrawl-scroll") as HTMLElement;
  list.scrollTop = 900;
  return list;
}

/** The records that can be seen whole, from the top. */
function seen(list: HTMLElement): HTMLElement[] {
  const { top, bottom } = list.getBoundingClientRect();
  return [...list.querySelectorAll<HTMLElement>(".entry-text")].filter((row) => {
    const box = row.getBoundingClientRect();
    return box.top >= top && box.bottom <= bottom;
  });
}

describe("Scrawl › 開いた記録の場所", () => {
  beforeEach(setupScrawl);
  afterEach(teardownScrawl);

  // What folds over it is a line high, and the row would slip out from under the finger
  it("leaves the pressed record where it is on the screen", async () => {
    const rows = seen(await openLongDay());
    const [above, below] = [rows[1] as HTMLElement, rows[4] as HTMLElement];
    fireEvent.click(above);
    flush();
    const { top } = below.getBoundingClientRect();

    fireEvent.click(below);
    flush();

    expect(under()).not.toBeNull();
    expect(below.getBoundingClientRect().top).toBeCloseTo(top, 0);
  });

  it("brings the line into sight under the last record on the screen", async () => {
    const list = await openLongDay();

    fireEvent.click(seen(list).at(-1) as HTMLElement);

    await waitFor(() =>
      expect(under()?.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        list.getBoundingClientRect().bottom + 1,
      ),
    );
  });
});

describe("Scrawl › まとめて削除", () => {
  beforeEach(setupScrawl);
  afterEach(teardownScrawl);

  it("deletes the chosen records and says how many", async () => {
    await openScrawl();

    await deleteBoth();

    await waitFor(() => expect(shell.toast()?.message).toBe("2件のエントリを削除しました"));
    expect(days[TODAY]).toStrictEqual([]);
    expect(screen.queryByText("ベガのラッシュ止まらん")).toBeNull();
    expect(screen.queryByRole("toolbar", { name: "まとめて削除" })).toBeNull();
  });

  /**
   * The lines go one at a time, newest first. A line rewritten elsewhere after the screen read
   * it is refused midway (Stale). The line already deleted has to leave the screen, the
   * rewritten one shows as it is now, and the selection goes: its indices have shifted.
   */
  it("rereads the day, drops the selection and says how many were left when one is refused", async () => {
    await openScrawl();
    // Rewritten from another device after the screen read it. Index 0 goes second
    days[TODAY] = ["- [08:15:00] 別の端末で書き換えた", "- [21:34:00] ベガのラッシュ止まらん #SF6"];

    await deleteBoth();

    await waitFor(() => expect(shell.toast()?.message).toBe("1件のエントリを削除できませんでした"));
    expect(days[TODAY]).toStrictEqual(["- [08:15:00] 別の端末で書き換えた"]);
    await expect(screen.findByText("別の端末で書き換えた")).resolves.toBeDefined();
    expect(screen.queryByText("ベガのラッシュ止まらん")).toBeNull();
    expect(screen.queryByRole("toolbar", { name: "まとめて削除" })).toBeNull();
  });
});

describe("Scrawl › 選択の入り口", () => {
  beforeEach(setupScrawl);
  afterEach(teardownScrawl);

  it("starts with the pressed record already chosen, and says how many at the foot", async () => {
    await openScrawl();

    chooseFrom("ベガのラッシュ止まらん");

    expect(screen.getByRole("button", { name: /ベガ/u }).getAttribute("aria-pressed")).toBe("true");
    expect(choosingRow()).toStrictEqual(["閉じる", "削除 (1件) (押し続けて削除)"]);
    // Drawn as a bin, and how many it would take
    expect(screen.getByRole("toolbar", { name: "まとめて削除" }).textContent).toBe("1件");
    // Once in, the foot takes over. The same role is not shown in two places
    expect(under()).toBeNull();
  });

  // Esc, a stroke and Android's back all go by the level the screen has open (AppLayout)
  it("is one step to leave, with nothing chosen left behind", async () => {
    await openScrawl();
    expect(shell.level()).toBeNull();
    chooseFrom("ベガのラッシュ止まらん");

    shell.level()?.();
    flush();

    expect(screen.queryByRole("toolbar", { name: "まとめて削除" })).toBeNull();
    expect(shell.level()).toBeNull();
  });

  it("says what to do while nothing is chosen", async () => {
    await openScrawl();
    chooseFrom("ベガのラッシュ止まらん");

    fireEvent.click(screen.getByRole("button", { name: /ベガ/u }));

    expect(choosingRow()).toStrictEqual(["閉じる", "消すエントリを選んでください"]);
  });
});

describe("Scrawl › 選択中の読み直し", () => {
  beforeEach(setupScrawl);
  afterEach(teardownScrawl);

  /**
   * A selection points at a row by `date#index`. Leave for another app with records
   * selected, and if the automatic reload on return has added a row ahead of it on the same
   * day, the same index points at the neighbouring record. On a reload the selection is
   * dropped: after the neighbour is deleted it is too late.
   */
  it("drops the selection when the list is reloaded under it, and says why", async () => {
    await openScrawl();
    chooseFrom("朝ラン 5km");
    expect(screen.queryByRole("toolbar", { name: "まとめて削除" })).not.toBeNull();

    shell.refreshData();

    await waitFor(() => {
      expect(screen.queryByRole("toolbar", { name: "まとめて削除" })).toBeNull();
    });
    // Vanishing silently can only look like the delete that was pressed did not take
    expect(shell.toast()?.message).toBe("一覧を読み直したので選択を解除しました");
  });

  /**
   * `refreshData` is not the only thing that causes a reload. Jumping to a day not loaded
   * yet makes the resource fetch the whole list again, and if something was written from
   * outside meanwhile, the same index points at the neighbouring record. The selection is
   * dropped on the path that adds a day too.
   */
  it("drops the selection when a jump to an unloaded day reloads the list", async () => {
    await openScrawl();
    chooseFrom("朝ラン 5km");
    expect(screen.queryByRole("toolbar", { name: "まとめて削除" })).not.toBeNull();

    navigate(`/?day=${YEAR_AGO}`);

    await waitFor(() => {
      expect(screen.queryByRole("toolbar", { name: "まとめて削除" })).toBeNull();
    });
    expect(shell.toast()?.message).toBe("一覧を読み直したので選択を解除しました");
    // The day jumped to really was added (it did not stop at dropping the selection)
    await expect(screen.findByText("去年のきょう")).resolves.toBeDefined();
  });

  // A reload with nothing selected is just a refetch. There is nothing to say
  it("stays quiet when nothing was selected", async () => {
    await openScrawl();
    days[TODAY]?.push("- [22:30:00] 同期で届いた記録");

    shell.refreshData();

    await screen.findByText("同期で届いた記録");
    expect(shell.toast()).toBeNull();
  });
});
