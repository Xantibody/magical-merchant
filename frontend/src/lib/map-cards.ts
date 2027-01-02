/**
 * What the map of a note is made of: which of its headings and list items are cards, what hangs
 * on what, and where each card lies before a hand moves it. Nothing is drawn or measured here.
 */

import type { MindmapNode } from "./mindmap";

/** An item of a list, and what stands under an indent below it. */
interface MapLine {
  content: string;
  under: string[];
}

export interface MapCard {
  /** The titles on the way to it, so it is the same card after an edit elsewhere in the note. */
  key: string;
  /** HTML, as `outlineToTree` rendered it, and so is every line. */
  title: string;
  lines: MapLine[];
  /** The lines that have something under them are words short enough to stand in a column. */
  hasColumn: boolean;
  /** What hangs on it. */
  next: MapCard[];
  /** It hangs on an `if`, and is what to do once that holds. */
  isThen: boolean;
}

interface Size {
  width: number;
  height: number;
}

interface Place {
  x: number;
  y: number;
}

/** From a card to what hangs on it, and from a card to the one under it. */
const STEP = 56;
const GAP = 18;

/** The longest word a column is made for, in letters as wide as they are high. */
const LONGEST_WORD = 6;

/** Separates the titles in a key. No title has it in it. */
const SEPARATOR = "\u001F";

function isCalled(node: { title: string }, name: string): boolean {
  return node.title.trim().toLowerCase() === name;
}

/** Whether they are a list and nothing else, of so many levels at most. */
function isListOf(levels: number, nodes: readonly MindmapNode[]): boolean {
  return nodes.every(
    ({ isHeading, children }) =>
      !isHeading && (children.length === 0 || (levels > 1 && isListOf(levels - 1, children))),
  );
}

/** How wide a line is when it is read, by its letters: a Latin one is half of a Japanese one. */
function widthOf(html: string): number {
  return [...html.replaceAll(/<[^>]*>/gu, "")].reduce(
    (sum, letter) => sum + (letter < "\u0300" ? 0.5 : 1),
    0,
  );
}

function hasColumn(lines: readonly MapLine[]): boolean {
  const words = lines.filter(({ under }) => under.length > 0);
  return words.length > 0 && words.every(({ content }) => widthOf(content) <= LONGEST_WORD);
}

function cardsUnder(nodes: readonly MindmapNode[], above: string): MapCard[] {
  const cards: MapCard[] = [];
  const named = new Map<string, number>();
  for (const { content, children } of nodes) {
    const nth = named.get(content) ?? 0;
    named.set(content, nth + 1);
    const key = [above, content, nth].join(SEPARATOR);
    // On the first card a list without an indent would be the note over again, with nothing to move
    const isOnCard = isListOf(2, children) && (above !== "" || !isListOf(1, children));
    const lines = isOnCard
      ? children.map((item) => ({
          content: item.content,
          under: item.children.map((one) => one.content),
        }))
      : [];
    const card: MapCard = {
      key,
      title: content,
      lines,
      hasColumn: hasColumn(lines),
      next: isOnCard ? [] : cardsUnder(children, key),
      isThen: false,
    };
    const before = cards.at(-1);
    if (before && isCalled(card, "then") && isCalled(before, "if")) {
      before.next.push({ ...card, isThen: true });
    } else {
      cards.push(card);
    }
  }
  return cards;
}

/** The first card of each tree. A body with several first headings is as many trees. */
export function mapCards(root: MindmapNode): MapCard[] {
  return cardsUnder(root.content === "" ? root.children : [root], "");
}

/** The card, and everything that hangs on it. */
export function withHanging(card: MapCard): MapCard[] {
  return [card, ...card.next.flatMap((next) => withHanging(next))];
}

/**
 * Where each card lies: a column for every step away from the first card, and each card in the
 * middle of what hangs on it.
 */
export function layCards(
  roots: readonly MapCard[],
  sizeOf: (card: MapCard) => Size,
): Map<string, Place> {
  const widest: number[] = [];
  /** How much height each card takes, with what hangs on it. */
  const rooms = new Map<string, number>();
  const roomOf = (card: MapCard): number => rooms.get(card.key) ?? 0;
  const heightOf = (cards: readonly MapCard[]): number =>
    cards.reduce((sum, card) => sum + roomOf(card) + GAP, -GAP);

  const measure = (cards: readonly MapCard[], step: number): void => {
    for (const card of cards) {
      const { width, height } = sizeOf(card);
      widest[step] = Math.max(widest[step] ?? 0, width);
      measure(card.next, step + 1);
      rooms.set(card.key, Math.max(height, heightOf(card.next)));
    }
  };
  measure(roots, 0);

  const places = new Map<string, Place>();
  const lay = (cards: readonly MapCard[], step: number, left: number, top: number): void => {
    let y = top;
    for (const card of cards) {
      const middle = y + roomOf(card) / 2;
      places.set(card.key, { x: left, y: middle - sizeOf(card).height / 2 });
      lay(card.next, step + 1, left + widest[step] + STEP, middle - heightOf(card.next) / 2);
      y += roomOf(card) + GAP;
    }
  };
  lay(roots, 0, 0, 0);
  return places;
}
