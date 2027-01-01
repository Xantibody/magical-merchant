import "../index.css";
import { render, cleanup, fireEvent } from "@solidjs/testing-library";
import { page, userEvent } from "vitest/browser";
import type { Locator } from "vitest/browser";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { mockIPC, clearMocks } from "@tauri-apps/api/mocks";
import { glyphs, loadGlyphs } from "../lib/glyphs";
import MarkdownPreview from "./MarkdownPreview";

const FLOWCHART = ["```mermaid", "flowchart TD", "  A[Start] --> B[End]", "```"].join("\n");

/** Turn the base64 handed to the command back into a string */
function decodeBase64(base64: string): string {
  return new TextDecoder().decode(
    Uint8Array.from(atob(base64), (char) => char.codePointAt(0) ?? 0),
  );
}

/** The opening tag of the svg only. The max-width inside mermaid's <style> is the diagram's own look; what is wanted is the root attribute */
function openingTagOf(svg: string): string {
  return svg.match(/^<svg[^>]*>/u)?.[0] ?? "";
}

/** The scale the full screen diagram is drawn at, read off its transform */
function scaleOf(canvas: Locator): number {
  const { transform } = (canvas.element() as HTMLElement).style;
  return Number(/^translate\(.+\) scale\((?<scale>.+)\)$/u.exec(transform)?.groups?.scale);
}

/** A pause for seeing something not happen. `expect.element` waits until it does, so it is no use. */
function sleep(ms: number): Promise<void> {
  // oxlint-disable-next-line promise/avoid-new
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Press the word that copies a block the way a pointer does. It stays transparent and lets clicks
 * through until the block is hovered (code-copy.css), and Vitest 5's click no longer lands on it
 * unhovered
 */
async function pressCopy(block: Locator): Promise<void> {
  await userEvent.hover(block);
  await userEvent.click(block.locator(".code-copy"));
}

/** Opens the first diagram on its sheet and presses a word at its foot */
async function pressOnSheet(screen: Locator, word: string): Promise<void> {
  await expect.element(screen.locator(".mermaid-figure svg")).toBeInTheDocument();
  await userEvent.click(screen.locator(".mermaid-block"));
  await userEvent.click(screen.getByRole("button", { name: word }));
}

describe("MarkdownPreview", () => {
  afterEach(() => cleanup());

  it("draws a mermaid fence as a diagram", async () => {
    const { baseElement } = render(() => <MarkdownPreview source={FLOWCHART} />);
    const screen = page.elementLocator(baseElement);

    await expect.element(screen.locator(".mermaid-figure svg")).toBeInTheDocument();
  });

  it("opens the diagram full screen when it is tapped", async () => {
    const { baseElement } = render(() => <MarkdownPreview source={FLOWCHART} />);
    const screen = page.elementLocator(baseElement);

    await expect.element(screen.locator(".mermaid-figure svg")).toBeInTheDocument();
    await userEvent.click(screen.locator(".mermaid-block"));

    await expect.element(screen.locator(".diagram-canvas svg")).toBeInTheDocument();
  });

  // The note slides under a finger, and what is moved holds everything fixed inside it
  it("takes the whole window for it, not the note's column", async () => {
    const { baseElement } = render(() => (
      <div style={{ width: "300px", transform: "translateX(10px)" }}>
        <MarkdownPreview source={FLOWCHART} />
      </div>
    ));
    const screen = page.elementLocator(baseElement);

    await expect.element(screen.locator(".mermaid-figure svg")).toBeInTheDocument();
    await userEvent.click(screen.locator(".mermaid-block"));

    const stage = screen.locator(".diagram-stage");
    await expect.element(stage).toBeInTheDocument();
    expect(stage.element().getBoundingClientRect().left).toBe(0);
    expect(stage.element().getBoundingClientRect().width).toBe(window.innerWidth);
  });

  it("closes the full screen diagram on Escape", async () => {
    const { baseElement } = render(() => <MarkdownPreview source={FLOWCHART} />);
    const screen = page.elementLocator(baseElement);

    await expect.element(screen.locator(".mermaid-figure svg")).toBeInTheDocument();
    await userEvent.click(screen.locator(".mermaid-block"));
    await expect.element(screen.locator(".diagram-stage")).toBeInTheDocument();
    const heard = vi.fn<(e: Event) => void>();
    globalThis.addEventListener("keydown", heard);

    await userEvent.keyboard("{Escape}");

    await expect.element(screen.locator(".diagram-stage")).not.toBeInTheDocument();
    // The page under it would go one step back on the same press
    globalThis.removeEventListener("keydown", heard);
    expect(heard).not.toHaveBeenCalled();
  });

  it("fits the diagram to the screen when it opens, and the words at the foot size it", async () => {
    const { baseElement } = render(() => <MarkdownPreview source={FLOWCHART} />);
    const screen = page.elementLocator(baseElement);

    await expect.element(screen.locator(".mermaid-figure svg")).toBeInTheDocument();
    await userEvent.click(screen.locator(".mermaid-block"));
    const canvas = screen.locator(".diagram-canvas");
    await expect.element(canvas).toBeInTheDocument();

    // A transform is on it from the moment it opens (fit). Up to twice the natural size
    const fitted = scaleOf(canvas);
    expect(fitted).toBeGreaterThan(0);
    expect(fitted).toBeLessThanOrEqual(2);

    await userEvent.click(screen.getByRole("button", { name: "大きく" }));
    expect(scaleOf(canvas)).toBeCloseTo(fitted * 1.25);

    await userEvent.click(screen.getByRole("button", { name: "全体" }));
    expect(scaleOf(canvas)).toBeCloseTo(fitted);

    await userEvent.click(screen.getByRole("button", { name: "閉じる" }));
    await expect.element(canvas).not.toBeInTheDocument();
  });

  it("zooms toward the wheel without closing", async () => {
    const { baseElement } = render(() => <MarkdownPreview source={FLOWCHART} />);
    const screen = page.elementLocator(baseElement);

    await expect.element(screen.locator(".mermaid-figure svg")).toBeInTheDocument();
    await userEvent.click(screen.locator(".mermaid-block"));
    const zoom = screen.locator(".diagram-stage");
    await expect.element(zoom).toBeInTheDocument();
    const canvas = screen.locator(".diagram-canvas");
    const fitted = scaleOf(canvas);

    const wheel = new WheelEvent("wheel", {
      deltaY: -300,
      clientX: 10,
      clientY: 10,
      bubbles: true,
      cancelable: true,
    });
    fireEvent(zoom.element(), wheel);

    // If preventDefault was called, it never reaches the page scroll or the browser zoom
    expect(wheel.defaultPrevented).toBe(true);
    expect(scaleOf(canvas)).toBeGreaterThan(fitted);
    // Pressing the background does not close it: it cannot be told from the start of a drag
    await userEvent.click(zoom);
    await expect.element(zoom).toBeInTheDocument();
  });

  it("leaves prose alone", async () => {
    const { baseElement } = render(() => <MarkdownPreview source="# 見出し" />);
    const screen = page.elementLocator(baseElement);

    await expect.element(screen.locator(".markdown-preview h1")).toBeInTheDocument();
    expect(baseElement.querySelector(".mermaid-block")).toBeNull();
  });

  // Enter in the viewer starts writing (Workspace listens on the window)
  it("opens the diagram the keyboard stands on, and keeps that Enter to itself", async () => {
    const heard = vi.fn<(e: KeyboardEvent) => void>();
    globalThis.addEventListener("keydown", heard);
    const { baseElement } = render(() => <MarkdownPreview source={FLOWCHART} />);
    const screen = page.elementLocator(baseElement);
    await expect.element(screen.locator(".mermaid-figure svg")).toBeInTheDocument();

    baseElement.querySelector<HTMLElement>(".mermaid-block")?.focus();
    await userEvent.keyboard("{Enter}");

    await expect.element(screen.locator(".diagram-canvas svg")).toBeInTheDocument();
    expect(heard).not.toHaveBeenCalled();
    globalThis.removeEventListener("keydown", heard);
  });

  describe("glyph registry", () => {
    const answer = [{ name: "236p", url: "data:image/svg+xml;base64,PHN2Zy8+" }];

    beforeEach(async () => {
      mockIPC((cmd) => (cmd === "read_glyphs" ? answer : null));
      await loadGlyphs();
    });

    afterEach(() => clearMocks());

    // The registry is re-read on every return to the window. Drawing every diagram again for a
    // table that did not change costs a whole render and swaps the figure under the reader
    it("keeps the drawn diagram when a re-read brings the same images", async () => {
      const { baseElement } = render(() => (
        <MarkdownPreview source={`:236p:\n\n${FLOWCHART}`} glyphs={glyphs()} />
      ));
      const screen = page.elementLocator(baseElement);
      await expect.element(screen.locator(".mermaid-figure svg")).toBeInTheDocument();
      const before = baseElement.querySelector(".mermaid-figure svg");

      await loadGlyphs();
      await sleep(500);

      expect(baseElement.querySelector(".mermaid-figure svg")).toBe(before);
    });
  });

  describe("saving a diagram from its sheet", () => {
    const calls: { cmd: string; args: Record<string, unknown> }[] = [];

    beforeEach(() => {
      calls.length = 0;
      mockIPC((cmd, args) => {
        calls.push({ cmd, args: (args ?? {}) as Record<string, unknown> });
        return { saved: true };
      });
    });

    afterEach(() => clearMocks());

    it("hands the sized svg to the save command, named after the note", async () => {
      const { baseElement } = render(() => (
        <MarkdownPreview source={FLOWCHART} exportStem="20260903_101010" />
      ));
      const screen = page.elementLocator(baseElement);

      await pressOnSheet(screen, "SVG");

      await expect.poll(() => calls.map((call) => call.cmd)).toStrictEqual(["save_export"]);
      expect(calls[0].args.suggestedName).toBe("20260903_101010-1.svg");
      const opening = openingTagOf(decodeBase64(calls[0].args.dataBase64 as string));
      expect(opening).toContain('xmlns="http://www.w3.org/2000/svg"');
      expect(opening).not.toContain("max-width");
    });

    it("hands a png to the save command", async () => {
      const { baseElement } = render(() => <MarkdownPreview source={FLOWCHART} />);
      const screen = page.elementLocator(baseElement);

      await pressOnSheet(screen, "PNG");

      await expect.poll(() => calls.map((call) => call.cmd)).toStrictEqual(["save_export"]);
      expect(calls[0].args.suggestedName).toBe("diagram-1.png");
      // The base64 of the first 8 bytes of a PNG (\x89PNG\r\n\x1a\n)
      expect(calls[0].args.dataBase64).toMatch(/^iVBORw0KGgo/u);
    });

    /**
     * canvas returns `data:,` for a diagram that is too large. Handing over an empty
     * base64 lets a PNG with no content through the dialog and into "saved": that a 0 byte
     * file was created is not visible until it is opened
     */
    it("never hands an empty png to the save command", async () => {
      const toDataURL = vi
        .spyOn(HTMLCanvasElement.prototype, "toDataURL")
        .mockReturnValue("data:,");
      const errors: string[] = [];
      const { baseElement } = render(() => (
        <MarkdownPreview source={FLOWCHART} onError={(message) => errors.push(message)} />
      ));
      const screen = page.elementLocator(baseElement);

      await pressOnSheet(screen, "PNG");

      await expect.poll(() => errors).toStrictEqual(["図を保存できませんでした"]);
      expect(calls).toStrictEqual([]);
      toDataURL.mockRestore();
    });

    it("reports a failed save instead of staying silent", async () => {
      mockIPC(() => {
        throw new Error("disk full");
      });
      const errors: string[] = [];
      const { baseElement } = render(() => (
        <MarkdownPreview source={FLOWCHART} onError={(message) => errors.push(message)} />
      ));
      const screen = page.elementLocator(baseElement);

      await pressOnSheet(screen, "SVG");

      await expect.poll(() => errors).toStrictEqual(["図を保存できませんでした"]);
    });
  });

  describe("copying code", () => {
    const written: string[] = [];
    const clipboard = Object.getOwnPropertyDescriptor(Navigator.prototype, "clipboard");

    beforeEach(() => {
      written.length = 0;
      // Headless Chromium does not allow writing to the clipboard. All that is wanted here
      // is "the raw source of the block that was pressed is handed over"
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: (text: string) => {
            written.push(text);
            return Promise.resolve();
          },
        },
      });
    });

    afterEach(() => {
      if (clipboard) {
        Object.defineProperty(Navigator.prototype, "clipboard", clipboard);
      }
      // Remove the override put on the instance and go back to the real one on the prototype
      Reflect.deleteProperty(navigator, "clipboard");
    });

    it("copies the fence source of the block it sits in", async () => {
      const source = ["```ts", "const a = 1;", "```", "", "```ts", "const b = 2;", "```"].join(
        "\n",
      );
      const { baseElement } = render(() => <MarkdownPreview source={source} />);
      const screen = page.elementLocator(baseElement);

      await expect.element(screen.locator("pre").nth(1)).toBeInTheDocument();
      await pressCopy(screen.locator("pre").nth(1));

      await expect.poll(() => written).toStrictEqual(["const b = 2;\n"]);
      await expect.element(screen.locator(".code-copy").nth(1)).toHaveTextContent("コピーしました");
      await expect
        .element(screen.locator(".code-copy").nth(0))
        .not.toHaveTextContent("コピーしました");
    });
  });
});
