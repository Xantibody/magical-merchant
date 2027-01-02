import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { mapPicture } from "./map-picture";

const CARD = { x: 100, y: 40, width: 120, height: 60 };
/** Between the cards and the edge of the picture, and how many pixels each of its own takes. */
const [MARGIN, SHARP] = [28, 4];

/** The cards as the map draws them, looked at from far away. */
function cards(inside = ""): HTMLElement {
  document.body.innerHTML = `
    <div class="mindmap-view">
      <div class="mindmap-cards" style="transform: translate(-900px, 7px) scale(0.2)">
        <div class="mindmap-card" style="transform: translate(${CARD.x}px, ${CARD.y}px)">${inside}</div>
      </div>
    </div>
    <style>.mindmap-card { width: ${CARD.width}px; height: ${CARD.height}px; padding: 0 }</style>`;
  return document.querySelector(".mindmap-cards") as HTMLElement;
}

function styled(css: string): void {
  document.body.insertAdjacentHTML("beforeend", `<style>${css}</style>`);
}

/** A colour as the page says it (`oklab(…)` for a mixed one), as a pixel of it. */
function pixel(color: string): string {
  const context = new OffscreenCanvas(1, 1).getContext("2d") as OffscreenCanvasRenderingContext2D;
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
  return `rgb(${red}, ${green}, ${blue})`;
}

interface Picture {
  width: number;
  height: number;
  /** The colour at a spot of the map, in the map's own measure. */
  at: (x: number, y: number) => string;
}

async function read(base64: string): Promise<Picture> {
  const bytes = Uint8Array.from(atob(base64), (char) => char.codePointAt(0) ?? 0);
  const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
  context.drawImage(bitmap, 0, 0);
  return {
    width: bitmap.width,
    height: bitmap.height,
    at: (x, y) => {
      const [left, top] = [x - CARD.x + MARGIN, y - CARD.y + MARGIN];
      const [red, green, blue] = context.getImageData(left * SHARP, top * SHARP, 1, 1).data;
      return `rgb(${red}, ${green}, ${blue})`;
    },
  };
}

const MIDDLE = [CARD.x + CARD.width / 2, CARD.y + CARD.height / 2] as const;

describe("mapPicture", () => {
  beforeAll(async () => {
    await import("../index.css");
    await import("../styles/mindmap.css");
  });
  beforeEach(async () => {
    await page.viewport(1280, 800);
  });
  afterEach(() => {
    document.body.innerHTML = "";
    delete document.documentElement.dataset.theme;
  });

  it("is as big as the cards and a margin, and four times as sharp, however they are looked at", async () => {
    const picture = await read(await mapPicture(cards(), CARD));

    expect(picture).toMatchObject({
      width: (CARD.width + 2 * MARGIN) * SHARP,
      height: (CARD.height + 2 * MARGIN) * SHARP,
    });
  });

  it.each(["light", "dark"])("has the colours of the page in the %s theme", async (theme) => {
    document.documentElement.dataset.theme = theme;
    const map = cards();
    const colorOf = (el: Element) => pixel(getComputedStyle(el).backgroundColor);

    const picture = await read(await mapPicture(map, CARD));

    expect(picture.at(...MIDDLE)).toBe(colorOf(map.querySelector(".mindmap-card") as Element));
    expect(picture.at(CARD.x - MARGIN + 1, CARD.y - MARGIN + 1)).toBe(colorOf(document.body));
  });

  // The ground says it is a canvas and not a page, and a dot stands in the middle of each square
  it("has the dots of the ground", async () => {
    const picture = await read(await mapPicture(cards(), CARD));

    expect(picture.at(CARD.x + 10, CARD.y - 10)).not.toBe(picture.at(CARD.x, CARD.y - 10));
  });

  // A picture loads nothing from outside itself. What is written beside the image still has its card
  it("keeps the size of a card whose image it cannot show", async () => {
    const image = '<svg xmlns="http://www.w3.org/2000/svg" width="90" height="50"/>';
    const url = URL.createObjectURL(new Blob([image], { type: "image/svg+xml" }));
    const map = cards(`<img src="${url}" alt="">`);
    styled(".mindmap-card { width: max-content; height: auto }");
    await (map.querySelector("img") as HTMLImageElement).decode();
    const card = map.querySelector(".mindmap-card") as HTMLElement;
    const size = { width: card.offsetWidth, height: card.offsetHeight };

    const picture = await read(await mapPicture(map, { ...CARD, ...size }));

    URL.revokeObjectURL(url);
    expect(size.height).toBeGreaterThan(50);
    expect(picture.at(CARD.x + 50, CARD.y + size.height - 4)).toBe(
      pixel(getComputedStyle(card).backgroundColor),
    );
  });

  // The picture of a few cards is narrower than a phone, and its own width is all a query sees there
  it("keeps the rules of the window it is made in", async () => {
    const map = cards();
    styled("@media (min-width: 768px) { .mindmap-card { background: rgb(0, 128, 0) } }");
    styled("@media (max-width: 767px) { .mindmap-card { background: rgb(128, 0, 0) } }");

    const picture = await read(await mapPicture(map, CARD));

    expect(picture.at(...MIDDLE)).toBe("rgb(0, 128, 0)");
  });
});
