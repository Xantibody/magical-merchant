/**
 * All of a map as one picture (`components/MindmapView.tsx`), as the cards lie when it is asked
 * for. What is on the screen is HTML, which no canvas draws: it goes into an SVG that carries it
 * with the app's own rules, and that is an image.
 */

import { drawPng, pngCanvasSize } from "./diagram-export";
import type { Size } from "./diagram-export";

interface Area extends Size {
  x: number;
  y: number;
}

/** Between the cards and the edge of the picture, as on the screen. */
const MARGIN = 28;
/** A letter stays sharp when it is looked at twice as large on a screen of twice the pixels. */
const SHARP = 4;
/**
 * Twice what a diagram may have: of several notes a map is as wide as a window and as high.
 * Chromium and WebKit on a Mac drew twice as many again in under a second; the 16M that stop a
 * diagram are those of iOS, where this app is not
 */
const MOST_PIXELS = 2 ** 25;

/** From one dot of the ground to the next. */
export const DOTS = 20;

const SVG = "http://www.w3.org/2000/svg";

/**
 * The app's rules, as they hold in this window: in a picture a media query would ask how wide the
 * picture is.
 */
function rulesHere(rules: CSSRuleList): string[] {
  return [...rules].flatMap((rule) => {
    if (!(rule instanceof CSSMediaRule)) {
      return [rule.cssText];
    }
    return matchMedia(rule.conditionText).matches ? rulesHere(rule.cssRules) : [];
  });
}

/**
 * An SVG with those rules in it, and every value they name as the page reads it. Open Props gives
 * its colours to `html`, and the root of a picture is an `svg`.
 */
function sheeted(): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  const style = document.createElementNS(SVG, "style");
  const rules = [...document.styleSheets].flatMap((sheet) => rulesHere(sheet.cssRules)).join("\n");
  style.textContent = rules;
  svg.append(style);
  const page = getComputedStyle(document.documentElement);
  svg.style.fontSize = page.fontSize;
  for (const [name] of rules.matchAll(/--[\w-]+(?=\s*:)/gu)) {
    svg.style.setProperty(name, page.getPropertyValue(name));
  }
  return svg;
}

/** The map in `cards` (`.mindmap-cards`), whose cards cover `area` in its own measure, as a PNG. */
export async function mapPicture(cards: HTMLElement, area: Area): Promise<string> {
  const size = {
    width: Math.ceil(area.width) + 2 * MARGIN,
    height: Math.ceil(area.height) + 2 * MARGIN,
  };
  const svg = sheeted();
  svg.setAttribute("width", `${size.width}`);
  svg.setAttribute("height", `${size.height}`);
  const html = document.createElementNS(SVG, "foreignObject");
  html.setAttribute("width", "100%");
  html.setAttribute("height", "100%");
  const [left, top] = [MARGIN - area.x, MARGIN - area.y];
  const body = document.createElement("body");
  const ground = document.createElement("div");
  ground.className = "mindmap-view";
  ground.style.width = `${size.width}px`;
  ground.style.height = `${size.height}px`;
  ground.style.backgroundSize = `${DOTS}px ${DOTS}px`;
  ground.style.backgroundPosition = `${left}px ${top}px`;
  const drawn = cards.cloneNode(true) as HTMLElement;
  drawn.style.transform = `translate(${left}px, ${top}px)`;
  // An image from outside is not drawn in here, and a card without it would end short of its lines
  const shown = cards.querySelectorAll(".mindmap-card");
  for (const [i, card] of drawn.querySelectorAll<HTMLElement>(".mindmap-card").entries()) {
    const { width, height } = getComputedStyle(shown[i]);
    card.style.minWidth = width;
    card.style.minHeight = height;
  }
  ground.append(drawn);
  body.append(ground);
  html.append(body);
  svg.append(html);
  return await drawPng(
    new XMLSerializer().serializeToString(svg),
    pngCanvasSize(size, SHARP, MOST_PIXELS),
    getComputedStyle(document.body).backgroundColor,
  );
}
