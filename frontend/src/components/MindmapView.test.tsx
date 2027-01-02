import { render, cleanup } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { userEvent } from "vitest/browser";
import { describe, it, expect, afterEach } from "vitest";
import MindmapView from "./MindmapView";
import { mapCards, mapNotes } from "../lib/map-cards";
import { noteToTree, outlineToTree } from "../lib/mindmap";

const OUTLINE = ["# 計画", "## 前日", "- 買い出し", "- 仕込み", "## 当日", "### 朝", "- 集合"].join(
  "\n",
);

interface Mounted {
  box: HTMLDivElement;
  setSource: (source: string) => void;
}

function query<T extends Element>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) {
    throw new Error(`見つからない: ${selector}`);
  }
  return el;
}

/** The map in a box of its own size, as the pane beside the body gives it. */
function mount(source: string, style: Record<string, string> = {}): Mounted {
  const [text, setText] = createSignal(source);
  const { baseElement } = render(() => (
    <div class="test-box" style={{ width: "600px", height: "400px", ...style }}>
      <MindmapView roots={mapCards(outlineToTree(text()))} />
    </div>
  ));
  return {
    box: query(baseElement, ".test-box"),
    setSource: (next) => {
      setText(next);
      flush();
    },
  };
}

function titles(box: HTMLElement): string[] {
  return [...box.querySelectorAll(".mindmap-card-title")].map((el) => el.textContent);
}

function card(box: HTMLElement, title: string): HTMLElement {
  const found = [...box.querySelectorAll<HTMLElement>(".mindmap-card")].find(
    (el) => el.querySelector(".mindmap-card-title")?.textContent === title,
  );
  if (!found) {
    throw new Error(`カードがない: ${title}`);
  }
  return found;
}

/** Where the letters of a line on a card stand, by what it says. */
function lettersOf(box: HTMLElement, text: string): DOMRect {
  const found = [...box.querySelectorAll(".mindmap-card-line *")].find(
    (el) => el.textContent === text,
  );
  if (!found) {
    throw new Error(`行がない: ${text}`);
  }
  const letters = document.createRange();
  letters.selectNodeContents(found);
  return letters.getBoundingClientRect();
}

/** Where a card is, apart from how the whole map lies. */
function placeOf(box: HTMLElement, title: string): string {
  return card(box, title).style.transform;
}

/** How the whole map lies: moved aside and zoomed. */
function viewOf(box: HTMLElement): string {
  return query<HTMLElement>(box, ".mindmap-cards").style.transform;
}

function zoomOf(box: HTMLElement): number {
  return Number(/scale\((?<k>[\d.]+)\)/u.exec(viewOf(box))?.groups?.k ?? 0);
}

/** Whether every card is in the box. */
function isInside(box: HTMLElement): boolean {
  const room = box.getBoundingClientRect();
  return [...box.querySelectorAll(".mindmap-card")].every((el) => {
    const { left, right, top, bottom } = el.getBoundingClientRect();
    return left >= room.left && right <= room.right && top >= room.top && bottom <= room.bottom;
  });
}

async function opened(source = OUTLINE, style: Record<string, string> = {}): Promise<Mounted> {
  const mounted = mount(source, style);
  await expect.poll(() => titles(mounted.box).length).toBeGreaterThan(0);
  return mounted;
}

/** By the mouse of the browser itself: from the middle of the card to a spot in the box. */
async function drag(from: HTMLElement, box: HTMLElement, to: { x: number; y: number }) {
  await userEvent.dragAndDrop(from, query(box, ".mindmap-view"), { targetPosition: to });
  flush();
}

describe("MindmapView", () => {
  afterEach(() => cleanup());

  it("見出しをカードに、その下のリストをカードの行に描く", async () => {
    const { box } = await opened();

    expect(titles(box)).toStrictEqual(["計画", "前日", "当日", "朝"]);
    expect(card(box, "前日").textContent).toContain("買い出し");
    // One line to each card but the first
    expect(box.querySelectorAll(".mindmap-view path")).toHaveLength(3);
  });

  describe("字下げのあるリスト", () => {
    it("上の言葉を左の列に、その下の行を右の列に揃える", async () => {
      const { box } = await opened(
        "# 起きたら\n\n- if\n  - 目が覚めた\n- then\n  - 水を飲む\n  - 窓を開ける",
      );

      expect(titles(box)).toStrictEqual(["起きたら"]);
      expect(lettersOf(box, "if").left).toBe(lettersOf(box, "then").left);
      expect(lettersOf(box, "目が覚めた").left).toBeGreaterThan(lettersOf(box, "then").right);
      expect(lettersOf(box, "水を飲む").left).toBe(lettersOf(box, "目が覚めた").left);
      expect(lettersOf(box, "窓を開ける").left).toBe(lettersOf(box, "目が覚めた").left);
      expect(lettersOf(box, "水を飲む").top).toBe(lettersOf(box, "then").top);
    });

    it("上の言葉が長ければ、その下に置く", async () => {
      const { box } = await opened("# 引っ越し\n\n- 一か月前までに決めること\n  - 業者");

      expect(lettersOf(box, "業者").top).toBeGreaterThanOrEqual(
        lettersOf(box, "一か月前までに決めること").bottom,
      );
      expect(lettersOf(box, "業者").left).toBeGreaterThan(
        lettersOf(box, "一か月前までに決めること").left,
      );
    });
  });

  it("本文が変わったら描き直す", async () => {
    const { box, setSource } = await opened("# 前の本文");

    setSource("# 後の本文");

    expect(titles(box)).toStrictEqual(["後の本文"]);
  });

  describe("描く場所の大きさに合わせる", () => {
    // On a phone the list picks a note while the detail pane is display: none. Measured there,
    // every card is 0 × 0
    it("隠れたまま開かれても、見えたときに全体が収まる", async () => {
      const { box } = mount(OUTLINE, { display: "none" });
      expect(titles(box)).toStrictEqual([]);

      box.style.display = "block";

      await expect.poll(() => titles(box).length).toBe(4);
      expect(isInside(box)).toBe(true);
    });

    it("描く場所の大きさが変わったら収め直す", async () => {
      const { box } = await opened();
      const wide = zoomOf(box);

      box.style.width = "300px";

      await expect.poll(() => zoomOf(box)).toBeLessThan(wide);
      expect(isInside(box)).toBe(true);
    });

    describe("木がいくつもあるとき", () => {
      const TREES = ["一", "二", "三", "四"].map((title) => `# ${title}`).join("\n\n");
      const TALL = { width: "120px", height: "600px" };
      const columnsOf = (box: HTMLElement) =>
        new Set(titles(box).map((title) => card(box, title).getBoundingClientRect().left)).size;
      const turnOver = (box: HTMLElement) => {
        box.style.width = TALL.height;
        box.style.height = TALL.width;
      };

      it("描く場所の形が変わったら、木の列を組み直す", async () => {
        const { box } = await opened(TREES, TALL);
        expect(columnsOf(box)).toBe(1);

        turnOver(box);

        await expect.poll(() => columnsOf(box)).toBe(4);
        expect(isInside(box)).toBe(true);
      });

      it("手で動かしたあとは組み直さず、収め直すだけにする", async () => {
        const { box } = await opened(TREES, TALL);
        await drag(card(box, "一"), box, { x: 60, y: 500 });
        const places = titles(box).map((title) => placeOf(box, title));
        const lay = viewOf(box);

        turnOver(box);

        await expect.poll(() => viewOf(box)).not.toBe(lay);
        expect(titles(box).map((title) => placeOf(box, title))).toStrictEqual(places);
        expect(isInside(box)).toBe(true);
      });
    });
  });

  describe("カードをつかむ", () => {
    it("そのカードが、つながる先を連れて動く", async () => {
      const { box } = await opened();
      const before = new Map(titles(box).map((title) => [title, placeOf(box, title)]));
      const gap = () =>
        card(box, "朝").getBoundingClientRect().top - card(box, "当日").getBoundingClientRect().top;
      const apart = gap();

      await drag(card(box, "当日"), box, { x: 300, y: 380 });

      expect(placeOf(box, "当日")).not.toBe(before.get("当日"));
      expect(placeOf(box, "朝")).not.toBe(before.get("朝"));
      expect(gap()).toBeCloseTo(apart, 1);
      expect(placeOf(box, "計画")).toBe(before.get("計画"));
      expect(placeOf(box, "前日")).toBe(before.get("前日"));
    });

    it("縮めて描いていても離した所がカードの真ん中になり、地は動かない", async () => {
      const { box } = await opened(OUTLINE, { width: "200px" });
      const lay = viewOf(box);
      expect(zoomOf(box)).toBeLessThan(1);

      await drag(card(box, "前日"), box, { x: 120, y: 60 });

      const at = card(box, "前日").getBoundingClientRect();
      const room = box.getBoundingClientRect();
      expect(at.left + at.width / 2 - room.left).toBeCloseTo(120, -1);
      expect(at.top + at.height / 2 - room.top).toBeCloseTo(60, -1);
      expect(viewOf(box)).toBe(lay);
    });

    it("線がついてくる", async () => {
      const { box } = await opened();
      const ends = () => [...box.querySelectorAll("path")].map((path) => path.getAttribute("d"));
      const before = ends();

      await drag(card(box, "前日"), box, { x: 320, y: 60 });

      expect(ends()[0]).not.toBe(before[0]);
      expect(ends()[1]).toBe(before[1]);
    });

    // Typing beside the map redraws it, and what was arranged must not jump back at each pause
    it("本文を書き足しても、動かした分は残る", async () => {
      const { box, setSource } = await opened();
      await drag(card(box, "前日"), box, { x: 320, y: 60 });
      const moved = placeOf(box, "前日");

      setSource(`${OUTLINE}\n- 解散`);

      expect(card(box, "朝").textContent).toContain("解散");
      expect(placeOf(box, "前日")).not.toBe("translate(0px, 0px)");
      setSource(OUTLINE);
      expect(placeOf(box, "前日")).toBe(moved);
    });
  });

  // Holding the pointer from the first press would send the click to the card
  it("カードの中のリンクは押せる", async () => {
    const { box } = await opened("# 計画\n\n## [地図](#map)");
    const pressed: EventTarget[] = [];
    box.addEventListener("click", (e) => {
      e.preventDefault();
      pressed.push(e.target as EventTarget);
    });

    await userEvent.click(query(box, "a"));

    expect(pressed).toStrictEqual([query(box, "a")]);
  });

  describe("いくつかの Note を並べる", () => {
    const NOTES = [
      { route: "/notes?file=a", title: "朝", tree: noteToTree("朝", "## 前\n\n- 一\n- 二") },
      { route: "/codex?file=b", title: "夜", tree: noteToTree("夜", "- [地図](#map)") },
    ];

    async function several(): Promise<{ box: HTMLDivElement; opened: string[] }> {
      const went: string[] = [];
      const { baseElement } = render(() => (
        <div class="test-box" style={{ width: "600px", height: "400px" }}>
          <MindmapView roots={mapNotes(NOTES)} onOpen={(route) => went.push(route)} />
        </div>
      ));
      const box = query<HTMLDivElement>(baseElement, ".test-box");
      await expect.poll(() => titles(box).length).toBe(3);
      return { box, opened: went };
    }

    it("最初のカードを押すと、その Note を開く", async () => {
      const { box, opened: went } = await several();

      await userEvent.click(card(box, "夜"), { position: { x: 4, y: 4 } });
      await userEvent.click(card(box, "前"));

      expect(went).toStrictEqual(["/codex?file=b"]);
    });

    it("最初のカードの行にあるリンクは、そのリンクのまま押せる", async () => {
      const { box, opened: went } = await several();
      const pressed: EventTarget[] = [];
      box.addEventListener("click", (e) => {
        e.preventDefault();
        pressed.push(e.target as EventTarget);
      });
      const link = query(card(box, "夜"), ".mindmap-card-line a");

      await userEvent.click(link);

      expect(pressed).toStrictEqual([link]);
      expect(went).toStrictEqual([]);
    });

    it("最初のカードを動かしても、開かない", async () => {
      const { box, opened: went } = await several();
      const before = placeOf(box, "夜");

      await drag(card(box, "夜"), box, { x: 300, y: 380 });

      expect(placeOf(box, "夜")).not.toBe(before);
      expect(went).toStrictEqual([]);
    });
  });

  describe("地をつかむ", () => {
    it("全体が動き、カードどうしは動かない", async () => {
      const { box } = await opened();
      const before = viewOf(box);
      const places = titles(box).map((title) => placeOf(box, title));

      await userEvent.dragAndDrop(query(box, ".mindmap-view"), query(box, ".mindmap-view"), {
        sourcePosition: { x: 8, y: 8 },
        targetPosition: { x: 60, y: 40 },
      });
      flush();

      expect(viewOf(box)).not.toBe(before);
      expect(titles(box).map((title) => placeOf(box, title))).toStrictEqual(places);
    });
  });

  it("カードの上でも回せば拡大する", async () => {
    const { box } = await opened();
    const before = zoomOf(box);

    card(box, "計画").dispatchEvent(
      new WheelEvent("wheel", { deltaY: -100, bubbles: true, cancelable: true }),
    );
    flush();

    expect(zoomOf(box)).toBeGreaterThan(before);
  });

  // The cards fill most of a phone's map, so two fingers nearly always land on them
  it("2 本の指は、カードの上からでも拡大する", async () => {
    Object.defineProperty(navigator, "maxTouchPoints", { value: 2, configurable: true });
    try {
      const { box } = await opened();
      const before = zoomOf(box);
      const places = titles(box).map((title) => placeOf(box, title));
      const on = card(box, "当日");
      const { left, top } = on.getBoundingClientRect();
      const finger = (identifier: number, x: number) =>
        new Touch({ identifier, target: on, clientX: left + x, clientY: top + 10 });
      const touch = (type: string, touches: Touch[], changed: Touch[]) => {
        on.dispatchEvent(
          new TouchEvent(type, {
            touches,
            changedTouches: changed,
            bubbles: true,
            cancelable: true,
          }),
        );
        flush();
      };

      touch("touchstart", [finger(1, 10)], [finger(1, 10)]);
      touch("touchstart", [finger(1, 10), finger(2, 30)], [finger(2, 30)]);
      touch("touchmove", [finger(1, 0), finger(2, 60)], [finger(1, 0), finger(2, 60)]);

      expect(zoomOf(box)).toBeGreaterThan(before);
      expect(titles(box).map((title) => placeOf(box, title))).toStrictEqual(places);
    } finally {
      Reflect.deleteProperty(navigator, "maxTouchPoints");
    }
  });

  it.each([
    ["カード", ".mindmap-card"],
    ["余白", ".mindmap-view"],
  ])("%sをダブルクリックしても拡大しない", async (_name, selector) => {
    const { box } = await opened();
    const before = viewOf(box);

    query(box, selector).dispatchEvent(
      new MouseEvent("dblclick", { bubbles: true, clientX: 10, clientY: 10 }),
    );
    // d3-zoom's own would run as a 250ms transition, so it has to be watched that long
    // oxlint-disable-next-line promise/avoid-new
    await new Promise((resolve) => {
      setTimeout(resolve, 400);
    });
    flush();

    expect(viewOf(box)).toBe(before);
  });
});
