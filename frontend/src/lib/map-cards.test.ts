import { describe, expect, it } from "vitest";
import type { MapCard } from "./map-cards";
import { layCards, mapCards, mapNotes, withHanging } from "./map-cards";
import { noteToTree, outlineToTree } from "./mindmap";

function cardsOf(...written: string[]): MapCard[] {
  return mapCards(outlineToTree(written.join("\n")));
}

function titles(cards: readonly MapCard[]): string[] {
  return cards.map((card) => card.title);
}

function all(roots: readonly MapCard[]): MapCard[] {
  return roots.flatMap((root) => withHanging(root));
}

/** The lines of a card. What is under an indent follows the word over it, in an array. */
function lines(card: MapCard): (string | [string, ...string[]])[] {
  return card.lines.map(({ content, under }) => (under.length > 0 ? [content, ...under] : content));
}

function keyOf(cards: readonly MapCard[], title: string): string | undefined {
  return cards.find((card) => card.title === title)?.key;
}

describe("mapCards", () => {
  it("makes no card of an empty body", () => {
    expect(cardsOf("")).toStrictEqual([]);
  });

  it("makes one card of one heading", () => {
    const [card, ...rest] = cardsOf("# 計画");

    expect(rest).toStrictEqual([]);
    expect(card).toMatchObject({ title: "計画", lines: [], next: [] });
  });

  it("hangs each heading on the one it is under", () => {
    const [root] = cardsOf("# 計画", "## 前日", "## 当日", "### 朝", "- 集合");

    expect(titles(root.next)).toStrictEqual(["前日", "当日"]);
    expect(titles(root.next[1].next)).toStrictEqual(["朝"]);
  });

  // A card for every line of a list would be a map of nothing but lines
  it("keeps a list with nothing nested in it as the lines of the card it is under", () => {
    const [root] = cardsOf("# 計画", "## 前日", "- 買い出し", "- 仕込み", "## 当日");

    expect(lines(root.next[0])).toStrictEqual(["買い出し", "仕込み"]);
    expect(root.next[0].next).toStrictEqual([]);
  });

  // What a word over an indent says of a thing is read together with the thing, as a table is
  it("keeps what is under one indent on that card too, each with the word over it", () => {
    const [root] = cardsOf("# 計画", "## 前日", "- 買い出し", "  - 野菜", "  - 肉", "- 仕込み");

    expect(lines(root.next[0])).toStrictEqual([["買い出し", "野菜", "肉"], "仕込み"]);
    expect(root.next[0].next).toStrictEqual([]);
  });

  it("makes a card of each where one of them leads on further", () => {
    const [root] = cardsOf("# 計画", "## 前日", "- 店", "  - 八百屋", "    - 野菜", "- 仕込み");

    expect(root.next[0].lines).toStrictEqual([]);
    expect(titles(root.next[0].next)).toStrictEqual(["店", "仕込み"]);
    expect(lines(root.next[0].next[0])).toStrictEqual([["八百屋", "野菜"]]);
  });

  it("makes a card of every heading, also of one with nothing under it", () => {
    const [root] = cardsOf("# 計画", "## 当日", "### 朝", "### 夜");

    expect(root.next[0].lines).toStrictEqual([]);
    expect(titles(root.next[0].next)).toStrictEqual(["朝", "夜"]);
  });

  it("makes a card of each line where a heading stands beside them", () => {
    const [root] = cardsOf("# 計画", "## 当日", "- 集合", "### 夜");

    expect(root.next[0].lines).toStrictEqual([]);
    expect(titles(root.next[0].next)).toStrictEqual(["集合", "夜"]);
  });

  // One card alone is the note over again, and there is nothing in it to move
  it("spreads the lines of the first card out", () => {
    const [root] = cardsOf("# 買い物", "- 卵", "- 牛乳");

    expect(root.lines).toStrictEqual([]);
    expect(titles(root.next)).toStrictEqual(["卵", "牛乳"]);
  });

  it("keeps them on it where there is an indent, which makes them one thing", () => {
    const [root] = cardsOf("# 起きたら", "- if", "  - 目が覚めた", "- then", "  - 水を飲む");

    expect(lines(root)).toStrictEqual([
      ["if", "目が覚めた"],
      ["then", "水を飲む"],
    ]);
    expect(root.next).toStrictEqual([]);
  });

  describe("a column for the words over an indent", () => {
    it.each([
      [["- if", "  - 目が覚めた"], true],
      [["- condition", "  - 目が覚めた"], true],
      [["- **きっかけ**", "  - 目が覚めた"], true],
      [["- 一か月前までに決めること", "  - 業者"], false],
      [["- 前日", "  - 業者", "- 一か月前までに決めること", "  - 業者"], false],
      // A line of its own takes the width of the card, and is not in the column
      [["- if", "  - 目が覚めた", "- 続くかどうかは一週間あとに見る"], true],
      [["- 卵", "- 牛乳"], false],
    ])("%j: %s", (written, hasColumn) => {
      const [root] = cardsOf("# 計画", "## 項目", ...written);

      expect(root.next[0].hasColumn).toBe(hasColumn);
    });
  });

  it("gives each of several first headings a tree of its own", () => {
    expect(titles(cardsOf("# A", "# B"))).toStrictEqual(["A", "B"]);
  });

  describe("if and then", () => {
    const RULE = ["# 習慣", "## 朝", "### if", "- 起きたら", "### then", "- 水を飲む"];

    it("hangs a then on the if before it", () => {
      const [root] = cardsOf(...RULE);
      const [when, ...rest] = root.next[0].next;

      expect(rest).toStrictEqual([]);
      expect(when).toMatchObject({ title: "if", isThen: false });
      expect(lines(when)).toStrictEqual(["起きたら"]);
      expect(when.next).toMatchObject([{ title: "then", isThen: true }]);
      expect(lines(when.next[0])).toStrictEqual(["水を飲む"]);
    });

    it("takes them however they are capitalized", () => {
      const [root] = cardsOf("# 習慣", "## If", "- 起きたら", "## THEN", "- 水を飲む");

      expect(titles(root.next)).toStrictEqual(["If"]);
      expect(titles(root.next[0].next)).toStrictEqual(["THEN"]);
    });

    it("leaves a then with no if before it where it was written", () => {
      const [root] = cardsOf("# 習慣", "## 朝", "- 起きたら", "## then", "- 水を飲む");

      expect(titles(root.next)).toStrictEqual(["朝", "then"]);
      expect(root.next[1].isThen).toBe(false);
    });
  });

  describe("the key of a card", () => {
    it("is its own, also where two are called the same", () => {
      const cards = all(cardsOf("# A", "## B", "### C", "## B", "### C", "### C", "# A"));

      expect(new Set(cards.map((card) => card.key)).size).toBe(cards.length);
    });

    // What a hand moved is found again by it after the next keystroke
    it("stays when something is written elsewhere", () => {
      const before = all(cardsOf("# A", "## B", "## C"));
      const after = all(cardsOf("# A", "## 前に足した", "## B", "- 行", "## C"));

      expect(keyOf(after, "B")).toBe(keyOf(before, "B"));
      expect(keyOf(after, "C")).toBe(keyOf(before, "C"));
    });
  });
});

/** The map of several notes, each given as its title and the lines under it. */
function notes(...bodies: string[][]): MapCard[] {
  return mapNotes(
    bodies.map(([title, ...body], i) => ({
      route: `/notes?file=${i}`,
      title,
      tree: noteToTree(title, body.join("\n")),
    })),
  );
}

describe("mapNotes", () => {
  it("makes no card of no note", () => {
    expect(notes()).toStrictEqual([]);
  });

  it("makes each note a tree, whose first card leads to it", () => {
    const roots = notes(["朝", "## 前", "### 一"], ["夜"]);

    expect(titles(roots)).toStrictEqual(["朝", "夜"]);
    expect(roots.map((root) => root.note)).toStrictEqual([
      { route: "/notes?file=0", title: "朝" },
      { route: "/notes?file=1", title: "夜" },
    ]);
    expect(titles(roots[0].next)).toStrictEqual(["前"]);
    expect(roots[0].next[0].note).toBeUndefined();
  });

  it("keeps two notes of one name apart", () => {
    const cards = all(notes(["朝", "## 前"], ["朝", "## 前"]));

    expect(new Set(cards.map((card) => card.key)).size).toBe(4);
  });

  // Among others a card is something to move as it is, and every line on its own would bury them
  it("keeps a flat list on the card of its note, unless that note is all there is", () => {
    expect(lines(notes(["買い物", "- 卵", "- 牛乳"], ["夜"])[0])).toStrictEqual(["卵", "牛乳"]);
    expect(titles(notes(["買い物", "- 卵", "- 牛乳"])[0].next)).toStrictEqual(["卵", "牛乳"]);
  });

  it("keeps a list with an indent on the card of its note, by itself or not", () => {
    const rule = ["起きたら", "- if", "  - 目が覚めた", "- then", "  - 水を飲む"];
    const table = [
      ["if", "目が覚めた"],
      ["then", "水を飲む"],
    ];

    expect(lines(notes(rule)[0])).toStrictEqual(table);
    expect(lines(notes(rule, ["夜"])[0])).toStrictEqual(table);
  });

  it("hangs a note called then on no note called if", () => {
    expect(titles(notes(["if"], ["then"]))).toStrictEqual(["if", "then"]);
  });
});

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

type Size = Pick<Box, "width" | "height">;

const SIZE: Size = { width: 100, height: 40 };
const TALL: Size = { width: 200, height: 2000 };
const WIDE: Size = { width: 2000, height: 200 };

/** Every card where it was laid, by its title. The ones named in `odd` are of another size. */
function laid(
  roots: MapCard[],
  odd: Record<string, Size> = {},
  room: Size = TALL,
): Map<string, Box> {
  const sizeOf = (card: MapCard): Size => odd[card.title] ?? SIZE;
  const places = layCards(roots, sizeOf, room);
  const boxes = new Map<string, Box>();
  for (const card of all(roots)) {
    const place = places.get(card.key);
    if (!place) {
      throw new Error(`not laid: ${card.title}`);
    }
    boxes.set(card.title, { ...sizeOf(card), ...place });
  }
  return boxes;
}

function at(boxes: Map<string, Box>, title: string): Box {
  const box = boxes.get(title);
  if (!box) {
    throw new Error(`no card: ${title}`);
  }
  return box;
}

function middle(box: Box): number {
  return box.y + box.height / 2;
}

function touch(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

describe("layCards", () => {
  it("places nothing where there is nothing", () => {
    expect(layCards([], () => SIZE, WIDE).size).toBe(0);
  });

  it("starts at the corner", () => {
    expect(at(laid(cardsOf("# A")), "A")).toMatchObject({ x: 0, y: 0 });
  });

  it("goes to the right a step at a time, past the widest card of each step", () => {
    const boxes = laid(cardsOf("# A", "## B", "### D", "- d", "## C", "### E", "- e"), {
      C: { width: 200, height: 40 },
    });

    expect(at(boxes, "B").x).toBe(at(boxes, "C").x);
    expect(at(boxes, "D").x).toBe(at(boxes, "E").x);
    expect(at(boxes, "D").x).toBeGreaterThan(at(boxes, "C").x + 200);
  });

  it("puts a card in the middle of what hangs on it", () => {
    const boxes = laid(cardsOf("# A", "## B", "## C"));

    expect(middle(at(boxes, "A"))).toBe((middle(at(boxes, "B")) + middle(at(boxes, "C"))) / 2);
  });

  it("puts what hangs on a tall card in the middle of it", () => {
    const boxes = laid(cardsOf("# A", "## B"), { A: { width: 100, height: 200 } });

    expect(middle(at(boxes, "B"))).toBe(middle(at(boxes, "A")));
  });

  // One under another, a few notes would be drawn too small to read in a wide window
  it("lays the trees under one another or side by side, as the room is", () => {
    const roots = cardsOf("# A", "# B", "# C");

    expect([...laid(roots, {}, TALL).values()].map(({ x }) => x)).toStrictEqual([0, 0, 0]);
    expect([...laid(roots, {}, WIDE).values()].map(({ y }) => y)).toStrictEqual([0, 0, 0]);
  });

  it("puts the next tree where there is most room left", () => {
    const boxes = laid(
      cardsOf("# A", "# B", "# C"),
      { A: { width: 100, height: 300 } },
      { width: 300, height: 300 },
    );

    expect(at(boxes, "B").x).toBeGreaterThan(at(boxes, "A").x + 100);
    expect(at(boxes, "C").x).toBe(at(boxes, "B").x);
    expect(at(boxes, "C").y).toBeGreaterThan(at(boxes, "B").y + SIZE.height);
  });

  it.each([TALL, WIDE, { width: 800, height: 600 }])("lets no two cards touch in %o", (room) => {
    const boxes = [
      ...laid(
        cardsOf(
          "# A",
          "## B",
          "### if",
          "- 1",
          "### then",
          "- 2",
          "## C",
          "- D",
          "  - 3",
          "    - 5",
          "- E",
          "# F",
          "## G",
          "### H",
          "- 4",
        ),
        { if: { width: 240, height: 300 }, D: { width: 40, height: 90 }, F: SIZE },
        room,
      ).values(),
    ];

    expect(boxes).toHaveLength(10);
    expect(boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => touch(a, b)))).toStrictEqual(
      [],
    );
  });
});
