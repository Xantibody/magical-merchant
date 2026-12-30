import { describe, it, expect, afterEach, beforeAll, vi } from "vitest";
import { page } from "vitest/browser";
import { render, cleanup, waitFor, fireEvent, screen } from "@solidjs/testing-library";
import { mockIPC, clearMocks } from "@tauri-apps/api/mocks";
import ScrawlSheet from "./ScrawlSheet";
import { toScrawlItems } from "../lib/items";
import type { NoteItem } from "../lib/items";
import { placeKey, places } from "../lib/places";
import type { DeviceContext } from "../lib/parse-scrawl";

const PHONE: DeviceContext = { os: "android", arch: "aarch64", battery: 49, s: "widget" };

function at(latitude: number, longitude: number): DeviceContext {
  return { os: "macos", arch: "aarch64", location: { latitude, longitude } };
}

const GROWN: NoteItem = {
  kind: "note",
  id: "20261108_100000.md",
  filename: "20261108_100000.md",
  path: "",
  date: "2026-11-08",
  time: "10:00",
  title: "育った Note",
  tags: [],
  preview: "育った Note",
  origin: "2026-11-08T09:00:00",
};

function called() {
  return {
    onCopy: vi.fn<() => void>(),
    onPromote: vi.fn<() => void>(),
    onSelect: vi.fn<() => void>(),
    onDelete: vi.fn<() => void>(),
    onOpenNote: vi.fn<(note: NoteItem) => void>(),
    onUnlinkNote: vi.fn<(note: NoteItem) => void>(),
    onFindTag: vi.fn<(tag: string) => void>(),
    onClose: vi.fn<() => void>(),
  };
}

/** The sheet of a record written at `context`, with the Notes grown from it. */
function mount(
  context: DeviceContext = PHONE,
  notes: NoteItem[] = [],
  text = "walk",
): ReturnType<typeof called> {
  const [item] = toScrawlItems("2026-11-08", [`- [09:00:00] ${text} ${JSON.stringify(context)}`]);
  const did = called();
  render(() => <ScrawlSheet item={item} notes={notes} noteTitles={new Map()} {...did} />);
  return did;
}

/** Answer `resolve_places` with a name for each coordinate asked about. */
function answerPlaces(name: string): void {
  mockIPC((cmd, payload) => {
    if (cmd !== "resolve_places") {
      return null;
    }
    const { coordinates } = payload as { coordinates: [number, number][] };
    return coordinates.map(([latitude, longitude]) => [placeKey(latitude, longitude), name]);
  });
}

/** What was kept with the record, said under its words. */
const kept = (): string | null | undefined =>
  document.querySelector(".sheet-head .sheet-line")?.textContent;

/** What stands on the row at the foot, in order: what each is called, and the lines between. */
const atFoot = (): string[] =>
  [...document.querySelectorAll(".foot-sheet > .foot-row > *")].map(
    (one) => one.getAttribute("aria-label") ?? one.className,
  );

const button = (name: string | RegExp): HTMLElement => screen.getByRole("button", { name });

describe("ScrawlSheet", () => {
  beforeAll(async () => {
    await import("../index.css");
  });
  afterEach(async () => {
    cleanup();
    clearMocks();
    await page.viewport(1280, 800);
  });

  it("says what was written, and all that was kept with it", () => {
    mount();

    expect(screen.getByRole("heading").textContent).toBe("walk");
    expect(kept()).toBe("09:00 · ウィジェット · android · 49%");
  });

  it("says the coordinate until its own place resolves, and no other record's name", async () => {
    answerPlaces("Elsewhere");
    await places.load([at(-1.2345, -4.5678)]);
    mount(at(23.4567, 76.5432));
    expect(kept()).toBe("09:00 · 23.4567, 76.5432 · macos");

    answerPlaces("Harbour");
    await places.load([at(23.4567, 76.5432)]);

    await waitFor(() => expect(kept()).toBe("09:00 · Harbour · macos"));
  });

  // What makes another thing of it is a word. What leaves it alone and what changes it are
  // pictures everyone knows, and a line stands between the two
  it("makes a Note by a word, and does the rest by marks at the foot", () => {
    mount();

    expect([...document.querySelectorAll(".pick-row")].map((row) => row.textContent)).toStrictEqual(
      ["Note にする"],
    );
    expect(atFoot()).toStrictEqual([
      "閉じる",
      "foot-split",
      "コピー",
      "foot-split",
      "選択",
      "削除 (押し続けて削除)",
    ]);
  });

  it.each([
    ["コピー", "onCopy"],
    ["Note にする", "onPromote"],
    ["選択", "onSelect"],
  ] as const)("goes away and does %s", (name, does) => {
    const did = mount();

    fireEvent.click(button(name));

    expect(did.onClose).toHaveBeenCalledTimes(1);
    expect(did[does]).toHaveBeenCalledTimes(1);
  });

  it("looks for a tag among its words", () => {
    const { onFindTag } = mount(PHONE, [], "walk #home");

    fireEvent.click(screen.getByText("#home"));
    fireEvent.click(screen.getByText(/walk/u));

    expect(onFindTag.mock.calls).toStrictEqual([["home"]]);
  });

  // 96: no dialog over the journal, and no second bar asking; the press itself has to last
  it("deletes only once the press has been held", async () => {
    const { onDelete } = mount();
    const held = button(/^削除 \(/u);

    fireEvent.click(held);
    expect(onDelete).not.toHaveBeenCalled();

    fireEvent(held, new PointerEvent("pointerdown", { pointerType: "mouse", bubbles: true }));
    await waitFor(() => expect(onDelete).toHaveBeenCalledTimes(1), { timeout: 1500 });
  });

  it("says how the bin works when let go too soon", async () => {
    const { onDelete } = mount();
    const held = button(/^削除 \(/u);

    fireEvent(held, new PointerEvent("pointerdown", { pointerType: "mouse", bubbles: true }));
    // oxlint-disable-next-line promise/avoid-new
    await new Promise((resolve) => {
      setTimeout(resolve, 200);
    });
    fireEvent(held, new PointerEvent("pointerup", { pointerType: "mouse", bubbles: true }));

    expect(onDelete).not.toHaveBeenCalled();
    expect(held.textContent).toContain("押し続けて削除");
  });
});

/** Where a part of the grown Note's row is drawn. */
function box(selector: string): DOMRect {
  const found = document.querySelector(`.sheet-grown ${selector}`);
  if (!found) {
    throw new Error(`expected ${selector}`);
  }
  return found.getBoundingClientRect();
}

describe("ScrawlSheet › the Note it grew into", () => {
  beforeAll(async () => {
    await import("../index.css");
  });
  afterEach(async () => {
    cleanup();
    await page.viewport(1280, 800);
  });

  it("opens it from its row, as wherever a Note is listed", () => {
    const { onClose, onOpenNote } = mount(PHONE, [GROWN]);

    fireEvent.click(button("育った Note Note"));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onOpenNote).toHaveBeenCalledExactlyOnceWith(GROWN);
  });

  it("lets the two go by its ×, and stays up to show it", () => {
    const { onClose, onUnlinkNote } = mount(PHONE, [GROWN]);

    fireEvent.click(button("「育った Note」との関係を解除"));

    expect(onUnlinkNote).toHaveBeenCalledExactlyOnceWith(GROWN);
    expect(onClose).not.toHaveBeenCalled();
  });

  // The kind is read down one column, on a sheet as in a list, whatever stands before it
  it("says its kind at the right edge, with the × clear of it and of the title", async () => {
    await page.viewport(390, 844);
    mount(PHONE, [{ ...GROWN, title: "とても長い題の Note がここまで伸びて折り返す".repeat(2) }]);
    const words = document.createRange();
    words.selectNodeContents(document.querySelector(".sheet-grown .record-words") as Element);

    expect(box(".row-side").right).toBe(370);
    expect(box(".sheet-own-remove .icon").right).toBeLessThan(box(".row-side").left);
    expect(words.getBoundingClientRect().right).toBeLessThan(box(".sheet-own-remove .icon").left);
  });
});
