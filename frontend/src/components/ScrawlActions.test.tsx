import { describe, it, expect, afterEach, beforeAll, vi } from "vitest";
import { page } from "vitest/browser";
import { render, cleanup, waitFor, fireEvent, screen } from "@solidjs/testing-library";
import { mockIPC, clearMocks } from "@tauri-apps/api/mocks";
import ScrawlActions from "./ScrawlActions";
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
    onClose: vi.fn<() => void>(),
  };
}

/** What a press on a record written at `context` brings out, with the Notes grown from it. */
function mount(context: DeviceContext = PHONE, notes: NoteItem[] = []): ReturnType<typeof called> {
  const [item] = toScrawlItems("2026-11-08", [`- [09:00:00] walk ${JSON.stringify(context)}`]);
  const did = called();
  render(() => <ScrawlActions item={item} notes={notes} {...did} />);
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

const button = (name: string | RegExp): HTMLElement => screen.getByRole("button", { name });

/** What was kept with the record besides its words and its time, where it is said. */
const kept = (): string | null | undefined => document.querySelector(".sheet-line")?.textContent;

describe("ScrawlActions", () => {
  beforeAll(async () => {
    await import("../index.css");
  });
  afterEach(async () => {
    cleanup();
    clearMocks();
    await page.viewport(1280, 800);
  });

  // One line: when it was, three pictures everyone knows, and the one thing that takes a word
  it("says when, and what can be done, on one line", () => {
    mount();

    expect(screen.getByRole("group", { name: "この記録" }).textContent).toBe("09:00Note にする");
    expect(
      [...document.querySelectorAll(".under-row [aria-label]")].map((one) =>
        one.getAttribute("aria-label"),
      ),
    ).toStrictEqual(["09:00 詳細", "コピー", "選択", "削除 (押し続けて削除)"]);
  });

  it.each([320, 390, 1280])("keeps them on that one line on %ipx", async (width) => {
    await page.viewport(width, 844);
    mount();

    const tops = [...document.querySelectorAll(".under button")].map(
      (one) => one.getBoundingClientRect().top,
    );

    expect(new Set(tops).size).toBe(1);
    expect(button("Note にする").getBoundingClientRect().right).toBeLessThan(width);
  });

  // Kept to be asked for: where it was and what wrote it say nothing until the time is pressed
  it("says all that was kept with it once its time is pressed, and folds it again", () => {
    mount();
    expect(kept()).toBeUndefined();

    fireEvent.click(button("09:00 詳細"));
    expect(button("09:00 詳細").getAttribute("aria-expanded")).toBe("true");
    expect(kept()).toBe("ウィジェット · android · 49%");

    fireEvent.click(button("09:00 詳細"));
    expect(kept()).toBeUndefined();
  });

  it("says the coordinate until its own place resolves, and no other record's name", async () => {
    answerPlaces("Elsewhere");
    await places.load([at(-1.2345, -4.5678)]);
    mount(at(23.4567, 76.5432));
    fireEvent.click(button("09:00 詳細"));
    expect(kept()).toBe("23.4567, 76.5432 · macos");

    answerPlaces("Harbour");
    await places.load([at(23.4567, 76.5432)]);

    await waitFor(() => expect(kept()).toBe("Harbour · macos"));
  });

  // Nothing was kept with a line another program appended
  it("only says the time of a record that kept nothing else", () => {
    const [item] = toScrawlItems("2026-11-08", ["- [09:00:00] walk"]);
    render(() => <ScrawlActions item={item} notes={[]} {...called()} />);

    expect(screen.queryByRole("button", { name: /09:00/u })).toBeNull();
    expect(screen.getByText("09:00")).toBeDefined();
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
  const found = document.querySelector(`.under-grown ${selector}`);
  if (!found) {
    throw new Error(`expected ${selector}`);
  }
  return found.getBoundingClientRect();
}

describe("ScrawlActions › the Note it grew into", () => {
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

  // The kind is read down one column, here as in the days around it, whatever stands before it
  it("says its kind at the right edge, with the × clear of it and of the title", async () => {
    await page.viewport(390, 844);
    mount(PHONE, [{ ...GROWN, title: "とても長い題の Note がここまで伸びて折り返す".repeat(2) }]);
    const words = document.createRange();
    words.selectNodeContents(document.querySelector(".under-grown .record-words") as Element);

    expect(box(".row-side").right).toBe(390);
    expect(box(".sheet-own-remove .icon").right).toBeLessThan(box(".row-side").left);
    expect(words.getBoundingClientRect().right).toBeLessThan(box(".sheet-own-remove .icon").left);
  });
});
