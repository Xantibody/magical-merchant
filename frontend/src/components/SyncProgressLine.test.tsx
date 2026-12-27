import { describe, it, expect, afterEach } from "vitest";
import { createSignal, flush } from "solid-js";
import { render, screen, cleanup } from "@solidjs/testing-library";
import SyncProgressLine from "./SyncProgressLine";
import type { SyncProgress } from "../lib/sync-status";

describe("SyncProgressLine", () => {
  afterEach(() => {
    cleanup();
  });

  it("is not there while there is nothing to tell", () => {
    render(() => <SyncProgressLine progress={null} />);

    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  // The bar is read by a screen reader as its numbers, and the element stays the same one
  // while they move, or the line would start over from the left at each of them
  it("follows the numbers in place", () => {
    const [read, setRead] = createSignal<SyncProgress | null>({ done: 40, total: 300 });
    render(() => <SyncProgressLine progress={read()} />);
    const bar = screen.getByRole("progressbar");
    expect(bar.getAttribute("aria-valuetext")).toBe("同期しています 40 / 300");

    setRead({ done: 150, total: 300 });
    flush();

    expect(screen.getByRole("progressbar")).toBe(bar);
    expect(bar.getAttribute("aria-valuenow")).toBe("150");
    expect(bar.querySelector<HTMLElement>(".sync-progress-line")?.style.transform).toBe(
      "scaleX(0.5)",
    );
  });
});
