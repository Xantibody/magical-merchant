import { describe, it, expect, afterEach, vi } from "vitest";
import { render, cleanup, waitFor, fireEvent, screen } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { mockIPC, clearMocks } from "@tauri-apps/api/mocks";
import ScrawlEntry from "./ScrawlEntry";
import { toScrawlItems } from "../lib/items";
import type { NoteItem } from "../lib/items";
import { placeKey, places } from "../lib/places";
import type { DeviceContext } from "../lib/parse-scrawl";

function at(latitude: number, longitude: number): DeviceContext {
  return { os: "macos", arch: "aarch64", location: { latitude, longitude } };
}

const NO_TITLES = new Map<string, string>();

/** One record written at `context`, pressed. */
function renderEntry(context: DeviceContext): HTMLElement {
  const [item] = toScrawlItems("2026-11-08", [`- [09:00:00] walk ${JSON.stringify(context)}`]);
  const { container } = render(() => (
    <ScrawlEntry
      item={item}
      notes={[]}
      selecting={false}
      selected={false}
      open
      onOpenChange={vi.fn<(open: boolean) => void>()}
      onToggle={vi.fn<() => void>()}
      onSelect={vi.fn<() => void>()}
      onPromote={vi.fn<() => void>()}
      onCopy={vi.fn<() => void>()}
      onDelete={vi.fn<() => Promise<void>>().mockResolvedValue()}
      noteTitles={NO_TITLES}
      onOpenLink={vi.fn<() => void>()}
      onOpenNote={vi.fn<() => void>()}
      onUnlinkNote={vi.fn<() => void>()}
    />
  ));
  return container;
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

/** What was kept with the record, said over its actions. */
const keptWith = (container: HTMLElement): string | null | undefined =>
  container.querySelector(".entry-kept")?.textContent;

describe("ScrawlEntry › the place it was written at", () => {
  afterEach(() => {
    cleanup();
    clearMocks();
  });

  it("says the coordinate until its own place resolves, and no other record's name", async () => {
    const container = renderEntry(at(23.4567, 76.5432));
    answerPlaces("Elsewhere");
    await places.load([at(-1.2345, -4.5678)]);
    expect(keptWith(container)).toBe("09:00 · 23.4567, 76.5432 · macos");

    answerPlaces("Harbour");
    await places.load([at(23.4567, 76.5432)]);

    await waitFor(() => expect(keptWith(container)).toBe("09:00 · Harbour · macos"));
  });
});

interface Openable {
  onDelete?: () => Promise<void>;
  onTakeBack?: () => void;
}

interface Opened {
  container: HTMLElement;
  onSelect: ReturnType<typeof vi.fn<() => void>>;
  onOpenNote: ReturnType<typeof vi.fn<(note: NoteItem) => void>>;
  onUnlinkNote: ReturnType<typeof vi.fn<(note: NoteItem) => void>>;
}

/** A record written on a phone, with a Note grown from it, that a tap opens. */
function renderOpenable(given: Openable = {}): Opened {
  const context: DeviceContext = { os: "android", arch: "aarch64", battery: 49, s: "widget" };
  const [item] = toScrawlItems("2026-11-08", [`- [09:00:00] walk ${JSON.stringify(context)}`]);
  const note: NoteItem = {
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
  const [open, setOpen] = createSignal(false);
  const onSelect = vi.fn<() => void>();
  const onOpenNote = vi.fn<(note: NoteItem) => void>();
  const onUnlinkNote = vi.fn<(note: NoteItem) => void>();
  const { container } = render(() => (
    <ScrawlEntry
      item={item}
      notes={[note]}
      selecting={false}
      selected={false}
      open={open()}
      onOpenChange={setOpen}
      onToggle={vi.fn<() => void>()}
      onSelect={onSelect}
      onPromote={vi.fn<() => void>()}
      onCopy={vi.fn<() => void>()}
      onDelete={given.onDelete ?? vi.fn<() => Promise<void>>().mockResolvedValue()}
      onTakeBack={given.onTakeBack}
      noteTitles={NO_TITLES}
      onOpenLink={vi.fn<() => void>()}
      onOpenNote={onOpenNote}
      onUnlinkNote={onUnlinkNote}
    />
  ));
  return { container, onSelect, onOpenNote, onUnlinkNote };
}

describe("ScrawlEntry › at rest and pressed", () => {
  afterEach(() => {
    cleanup();
    clearMocks();
  });

  // What is kept with a record is kept to be asked for: at rest the page is the words alone
  it("draws nothing but the words until the record is pressed", () => {
    const { container } = renderOpenable();

    expect(container.textContent).toBe("walk");
  });

  it("says all that was kept with it once pressed", () => {
    const { container } = renderOpenable();

    fireEvent.click(screen.getByText("walk"));

    expect(keptWith(container)).toBe("09:00 · ウィジェット · android · 49%");
  });

  it("lists the Note it grew into, with the word that lets the two go", () => {
    const { onOpenNote, onUnlinkNote } = renderOpenable();
    fireEvent.click(screen.getByText("walk"));

    fireEvent.click(screen.getByRole("button", { name: "育った Note Note" }));
    expect(onOpenNote).toHaveBeenCalledTimes(1);

    const unlink = screen.getByRole("button", { name: "「育った Note」との関係を解除" });
    expect(unlink.textContent).toBe("外す");
    fireEvent.click(unlink);
    expect(onUnlinkNote).toHaveBeenCalledTimes(1);
  });

  it("folds on a second tap", () => {
    renderOpenable();
    fireEvent.click(screen.getByText("walk"));
    expect(screen.queryByRole("toolbar")).not.toBeNull();

    fireEvent.click(screen.getByText("walk"));

    expect(screen.queryByRole("toolbar")).toBeNull();
  });

  // No word for it stands on the page, so the pressed record is the way in
  it("starts choosing several from the pressed record", () => {
    const { onSelect } = renderOpenable();
    fireEvent.click(screen.getByText("walk"));

    const actions = screen.getByRole("toolbar", { name: "この記録の操作" });
    expect([...actions.querySelectorAll("button")].map((b) => b.textContent)).toStrictEqual([
      "コピー",
      "Note にする",
      "選択",
      "削除",
    ]);
    expect(actions.querySelector(".icon")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "選択" }));

    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  // It lasts five seconds and there is no other place to say it
  it("still offers to take back the line just sent", () => {
    const { container } = renderOpenable({ onTakeBack: vi.fn<() => void>() });

    expect(container.textContent).toBe("walk取り消す");
  });
});

describe("ScrawlEntry › its delete", () => {
  afterEach(() => {
    cleanup();
    clearMocks();
  });

  // 96: no dialog over the journal, and no second bar asking; the press itself has to last
  it("deletes only once the press has been held", async () => {
    const onDelete = vi.fn<() => Promise<void>>().mockResolvedValue();
    renderOpenable({ onDelete });
    fireEvent.click(screen.getByText("walk"));
    const held = screen.getByRole("button", { name: /^削除 \(/u });

    fireEvent.click(held);
    expect(onDelete).not.toHaveBeenCalled();

    fireEvent(held, new PointerEvent("pointerdown", { pointerType: "mouse", bubbles: true }));
    await waitFor(() => expect(onDelete).toHaveBeenCalledTimes(1), { timeout: 1500 });
  });

  it("says how it works when let go too soon", async () => {
    const onDelete = vi.fn<() => Promise<void>>().mockResolvedValue();
    renderOpenable({ onDelete });
    fireEvent.click(screen.getByText("walk"));
    const held = screen.getByRole("button", { name: /^削除 \(/u });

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
