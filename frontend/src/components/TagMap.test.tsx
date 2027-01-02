import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { page, userEvent } from "vitest/browser";
import TagMap from "./TagMap";
import type { FoundNote } from "../lib/search-hits";

const MORNING: FoundNote = { kind: "note", filename: "a.md", title: "朝" };
const NIGHT: FoundNote = { kind: "codex", filename: "b.md", title: "夜" };

const BODIES: Record<string, string> = {
  "a.md": "# 朝\n\n## 起きたら\n\n- 水を飲む",
  "b.md": "# 夜\n\n- 本を開く",
};

/** The names of the pictures that were saved. */
const saved: string[] = [];

function renderMap(notes: FoundNote[]) {
  const calls = {
    onOpen: vi.fn<(route: string) => void>(),
    onClose: vi.fn<() => void>(),
    onError: vi.fn<(message: string) => void>(),
  };
  render(() => <TagMap notes={notes} tags={["if-then", "sync"]} {...calls} />);
  return calls;
}

const cards = (): string[] =>
  [...document.querySelectorAll(".mindmap-card")].map((card) => card.textContent);

describe("TagMap", () => {
  beforeAll(async () => {
    await import("../index.css");
  });
  beforeEach(async () => {
    await page.viewport(1280, 800);
    saved.length = 0;
    mockIPC((cmd, args) => {
      if (cmd === "save_export") {
        saved.push((args as { suggestedName: string }).suggestedName);
        return { saved: true };
      }
      const { filename } = args as { filename: string };
      if (!(filename in BODIES)) {
        // oxlint-disable-next-line no-throw-literal
        throw { kind: "io", message: "gone" };
      }
      return { body: BODIES[filename], revision: "1" };
    });
  });
  afterEach(() => {
    cleanup();
    clearMocks();
  });

  it("has every note on it, in the order they were found", async () => {
    renderMap([MORNING, NIGHT]);

    await expect.poll(cards).toStrictEqual(["朝", "起きたら水を飲む", "夜本を開く"]);
  });

  it("fills the window, and its × puts it away", async () => {
    const { onClose } = renderMap([MORNING, NIGHT]);
    await expect.poll(() => cards().length).toBe(3);

    const map = document.querySelector<HTMLElement>(".mindmap-view");
    expect(map?.offsetWidth).toBe(1280);
    expect(map?.offsetHeight).toBeGreaterThan(700);

    await userEvent.click(screen.getByRole("button", { name: "閉じる" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("opens the note whose first card is pressed", async () => {
    const { onOpen } = renderMap([MORNING, NIGHT]);

    await userEvent.click(await screen.findByRole("link", { name: "夜" }));

    expect(onOpen).toHaveBeenCalledExactlyOnceWith("/codex?file=b.md");
  });

  it("is saved as one picture, named after the tags that gathered it", async () => {
    renderMap([MORNING, NIGHT]);
    await expect.poll(() => cards().length).toBe(3);

    await userEvent.click(screen.getByRole("button", { name: "マップを画像で保存" }));

    await expect.poll(() => saved).toStrictEqual(["if-then-sync-map.png"]);
  });

  // One broken file is no reason to show none of them, and none to pass it off as an empty note
  it("says on its card that a note could not be read", async () => {
    renderMap([MORNING, { kind: "note", filename: "c.md", title: "昼" }]);

    await expect.poll(cards).toStrictEqual(["朝", "起きたら水を飲む", "昼読めませんでした"]);
  });
});
