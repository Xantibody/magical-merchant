import { describe, it, expect, afterEach, beforeAll, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { render, cleanup, fireEvent, screen } from "@solidjs/testing-library";
import ScrawlEntry from "./ScrawlEntry";
import { toScrawlItems } from "../lib/items";
import type { DeviceContext } from "../lib/parse-scrawl";

const PLAN = "20260813_083000.md";

interface Given {
  text?: string;
  /** Its sheet is up. */
  open?: boolean;
  onTakeBack?: () => void;
}

interface Drawn {
  container: HTMLElement;
  onOpen: ReturnType<typeof vi.fn<() => void>>;
  onOpenLink: ReturnType<typeof vi.fn<(filename: string) => void>>;
  onFindTag: ReturnType<typeof vi.fn<(tag: string) => void>>;
}

/** A record written on a phone, as Scrawl lists it. */
function renderEntry(given: Given = {}): Drawn {
  const context: DeviceContext = { os: "android", arch: "aarch64", battery: 49, s: "widget" };
  const line = `- [09:00:00] ${given.text ?? "walk"} ${JSON.stringify(context)}`;
  const [item] = toScrawlItems("2026-11-08", [line]);
  const onOpen = vi.fn<() => void>();
  const onOpenLink = vi.fn<(filename: string) => void>();
  const onFindTag = vi.fn<(tag: string) => void>();
  const { container } = render(() => (
    <ScrawlEntry
      item={item}
      noteTitles={new Map([["20260813_083000", "Plan"]])}
      selecting={false}
      selected={false}
      open={given.open === true}
      onOpen={onOpen}
      onToggle={vi.fn<() => void>()}
      onTakeBack={given.onTakeBack}
      onOpenLink={onOpenLink}
      onFindTag={onFindTag}
    />
  ));
  return { container, onOpen, onOpenLink, onFindTag };
}

describe("ScrawlEntry", () => {
  beforeAll(async () => {
    await import("../index.css");
  });
  afterEach(cleanup);

  // What is kept with a record is kept to be asked for: on the page there are the words alone,
  // pressed or not
  it.each([false, true])("draws nothing but the words, its sheet up: %s", (open) => {
    const { container } = renderEntry({ open });

    expect(container.textContent).toBe("walk");
  });

  it("is bold while its sheet is up, as what is open is in a list", () => {
    renderEntry({ open: true });

    expect(getComputedStyle(screen.getByText("walk")).fontWeight).toBe("700");
  });

  it("asks about the record on a tap", () => {
    const { onOpen } = renderEntry();

    fireEvent.click(screen.getByText("walk"));

    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  // A tag is the one word in a record that says where to go on from here
  it("looks for the tag a tap lands on, and leaves the record alone", () => {
    const { onOpen, onFindTag } = renderEntry({ text: "walk #Morning-run home" });

    fireEvent.click(screen.getByText("#Morning-run"));

    expect(onFindTag.mock.calls).toStrictEqual([["Morning-run"]]);
    expect(onOpen).not.toHaveBeenCalled();
  });

  // It lasts five seconds and there is no other place to say it
  it("still offers to take back the line just sent", () => {
    const { container } = renderEntry({ onTakeBack: vi.fn<() => void>() });

    expect(container.textContent).toBe("walk取り消す");
  });
});

const opener = (): HTMLElement => screen.getByRole("button", { name: "この記録" });

// The words are read, not pressed, so they are no button of their own: without one beside them a
// keyboard had no way to what can be done with a record
describe("ScrawlEntry › from the keyboard", () => {
  beforeAll(async () => {
    await import("../index.css");
  });
  afterEach(cleanup);

  it("asks about the record on Enter", async () => {
    const { onOpen } = renderEntry();

    await userEvent.tab();
    expect(document.activeElement).toBe(opener());

    await userEvent.keyboard("{Enter}");
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("says which record it asks about", () => {
    renderEntry();

    expect(opener().getAttribute("aria-describedby")).toBe(screen.getByText("walk").id);
  });

  // It lies over the words, where a press is still theirs: they are dragged over and copied
  it("rings the whole record, and takes no press from its words", async () => {
    renderEntry();
    const words = screen.getByText("walk");
    const box = words.getBoundingClientRect();

    await userEvent.tab();
    const ring = opener().getBoundingClientRect();

    expect(getComputedStyle(opener()).outlineStyle).toBe("solid");
    expect(ring.left).toBeLessThan(box.left);
    expect([ring.top, ring.bottom]).toStrictEqual([box.top, box.bottom]);
    expect(document.elementFromPoint(box.left + 5, box.top + box.height / 2)).toBe(words);
  });

  it("raises the Note a link points at, and asks nothing about the record", async () => {
    const { onOpen, onOpenLink } = renderEntry({ text: "see [[20260813_083000]]" });

    await userEvent.tab();
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "Plan" }));
    await userEvent.keyboard("{Enter}");

    expect(onOpenLink).toHaveBeenCalledExactlyOnceWith(PLAN);
    expect(onOpen).not.toHaveBeenCalled();
  });
});
