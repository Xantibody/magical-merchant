import { describe, expect, it } from "vitest";
import { noteToTree, outlineToTree } from "./mindmap";

function contents(nodes: { content: string }[]): string[] {
  return nodes.map((n) => n.content);
}

describe("outlineToTree", () => {
  it("空の本文は空のルートになる", () => {
    expect(outlineToTree("")).toStrictEqual({ content: "", isHeading: false, children: [] });
  });

  it("ただ 1 つの見出しはルートに昇格する", () => {
    const root = outlineToTree("# 計画");
    expect(root.content).toBe("計画");
    expect(root.children).toStrictEqual([]);
  });

  it("見出しの下のリストが枝になる", () => {
    const root = outlineToTree(["# 計画", "- 買い出し", "- 仕込み"].join("\n"));
    expect(root.content).toBe("計画");
    expect(contents(root.children)).toStrictEqual(["買い出し", "仕込み"]);
  });

  it("リストの入れ子は枝の入れ子になる", () => {
    const root = outlineToTree(["# 計画", "- 買い出し", "  - 野菜", "  - 肉"].join("\n"));
    const [item] = root.children;
    expect(item.content).toBe("買い出し");
    expect(contents(item.children)).toStrictEqual(["野菜", "肉"]);
  });

  /**
   * markmap-lib discards the list in this shape (when a heading and a list sit under
   * the same parent, only the heading survives). A note mixing H1 and `-` is normal, so keep both.
   */
  it("同じ見出しの下でリストと小見出しが共存する", () => {
    const root = outlineToTree(["# 計画", "- 買い出し", "## 当日", "- 集合"].join("\n"));
    expect(root.content).toBe("計画");
    expect(contents(root.children)).toStrictEqual(["買い出し", "当日"]);
    expect(contents(root.children[1].children)).toStrictEqual(["集合"]);
  });

  it("見出しの階層が枝の階層になる", () => {
    const root = outlineToTree(["# A", "## B", "### C", "## D"].join("\n"));
    expect(root.content).toBe("A");
    expect(contents(root.children)).toStrictEqual(["B", "D"]);
    expect(contents(root.children[0].children)).toStrictEqual(["C"]);
  });

  it("トップレベルが複数あるときは空のルートでまとめる", () => {
    const root = outlineToTree(["# A", "# B"].join("\n"));
    expect(root.content).toBe("");
    expect(contents(root.children)).toStrictEqual(["A", "B"]);
  });

  it("階層を飛ばした見出し(H1 の次に H3)も直近の親につく", () => {
    const root = outlineToTree(["# A", "### C"].join("\n"));
    expect(contents(root.children)).toStrictEqual(["C"]);
  });

  it("リスト項目の段落以外(本文の地の文)は構造に含めない", () => {
    const root = outlineToTree(["# 計画", "地の文の段落。", "- 買い出し"].join("\n"));
    expect(contents(root.children)).toStrictEqual(["買い出し"]);
  });

  it("強調などのインライン記法は HTML として保つ", () => {
    const root = outlineToTree("# **大事**な計画");
    expect(root.content).toBe("<strong>大事</strong>な計画");
  });

  it("生の HTML はエスケープされる(同期で降ってきたノートかもしれない)", () => {
    const root = outlineToTree("# <script>alert(1)</script>");
    expect(root.content).not.toContain("<script>");
  });
});

// Beside others a note is told by its title, so that is the first card whatever the body begins with
describe("noteToTree", () => {
  it("is its title alone for a body with nothing to outline", () => {
    expect(noteToTree("覚え書き", "地の文だけ。")).toStrictEqual({
      content: "覚え書き",
      isHeading: true,
      children: [],
    });
  });

  it("hangs everything under the title, which is not said twice", () => {
    const root = noteToTree("計画", "# 計画\n\n## 前日\n\n- 買い出し");

    expect(root.content).toBe("計画");
    expect(contents(root.children)).toStrictEqual(["前日"]);
  });

  it("keeps a second first heading under the title too", () => {
    expect(contents(noteToTree("A", "# A\n\n- a\n\n# B").children)).toStrictEqual(["a", "B"]);
  });

  it("reads the title as plain words", () => {
    expect(noteToTree("<b>計画</b>", "").content).toBe("&lt;b&gt;計画&lt;/b&gt;");
  });
});
