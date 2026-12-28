import { describe, it, expect, afterEach, beforeEach } from "vitest";
import { render, cleanup } from "@solidjs/testing-library";
import { mockIPC, clearMocks } from "@tauri-apps/api/mocks";
import TagText from "./TagText";
import { loadGlyphs } from "../lib/glyphs";

const URL_236P = "data:image/svg+xml;base64,PHN2Zy8+";

async function registerGlyphs(assets: { name: string; url: string }[]): Promise<void> {
  mockIPC((cmd) => (cmd === "read_glyphs" ? assets : null));
  await loadGlyphs();
}

const TITLES = new Map([["20260813_083000", "短いメモ"]]);

describe("TagText › a link to a Note", () => {
  afterEach(cleanup);

  const drawn = (text: string): { words: string | null; links: (string | undefined)[] } => {
    const { container } = render(() => <TagText text={text} noteTitles={TITLES} />);
    return {
      words: container.textContent,
      links: [...container.querySelectorAll<HTMLElement>(".note-link")].map(
        (link) => link.dataset.file,
      ),
    };
  };

  it("reads as the title of the Note it points at", () => {
    expect(drawn("続きは [[20260813_083000]] にまとめた #design")).toStrictEqual({
      words: "続きは 短いメモ にまとめた #design",
      links: ["20260813_083000.md"],
    });
  });

  it("reads as the words written for it", () => {
    expect(drawn("詳しくは [[20260813_083000|あのメモ]] で")).toStrictEqual({
      words: "詳しくは あのメモ で",
      links: ["20260813_083000.md"],
    });
  });

  // A Note that is not there is not made to look like it is
  it("stays as it was written when there is no such Note", () => {
    expect(drawn("続きは [[20200101_000000]] に")).toStrictEqual({
      words: "続きは [[20200101_000000]] に",
      links: [],
    });
  });
});

describe("TagText", () => {
  beforeEach(() => registerGlyphs([{ name: "236p", url: URL_236P }]));

  afterEach(() => {
    cleanup();
    clearMocks();
    document.body.innerHTML = "";
  });

  it("renders a registered shortcode as an image", () => {
    const { container } = render(() => <TagText text="起き攻めは :236p: 重ね" />);

    const img = container.querySelector<HTMLImageElement>("img.glyph");
    expect(img?.getAttribute("src")).toBe(URL_236P);
    expect(img?.alt).toBe(":236p:");
    expect(container.textContent).toBe("起き攻めは  重ね");
  });

  it("still colours tags around the image", () => {
    const { container } = render(() => <TagText text=":236p: 重ね #fgc" />);

    expect(container.querySelector("img.glyph")).not.toBeNull();
    expect(container.querySelector(".tag-inline")?.textContent).toBe("#fgc");
  });

  // `:` is not a tag character, so `#fgc` is a tag even right after the image
  it("reads a tag glued to the shortcode", () => {
    const { container } = render(() => <TagText text=":236p:#fgc" />);

    expect(container.querySelector(".tag-inline")?.textContent).toBe("#fgc");
  });

  it("leaves an unregistered shortcode and times as text", () => {
    const { container } = render(() => <TagText text="12:30:45 に :foo: を確認" />);

    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toBe("12:30:45 に :foo: を確認");
  });

  // The registry is re-read on every return to the window. Every entry in Scrawl drawing its
  // text again for a table that did not change is work nobody sees
  it("keeps the drawn image when a re-read brings the same images", async () => {
    const { container } = render(() => <TagText text="起き攻めは :236p: 重ね" />);
    const before = container.querySelector("img.glyph");

    await registerGlyphs([{ name: "236p", url: URL_236P }]);

    expect(container.querySelector("img.glyph")).toBe(before);
  });

  it("renders plain text when nothing is registered", async () => {
    await registerGlyphs([]);
    const { container } = render(() => <TagText text=":236p:" />);

    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toBe(":236p:");
  });
});
