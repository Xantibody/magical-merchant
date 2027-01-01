import "../index.css";
import { cleanup } from "@solidjs/testing-library";
import { afterEach, describe, expect, it } from "vitest";
import { mountEditor } from "../test/editor";

function paste(target: Element, text: string, html: string): void {
  const clipboardData = new DataTransfer();
  clipboardData.setData("text/plain", text);
  clipboardData.setData("text/html", html);
  target.dispatchEvent(
    new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }),
  );
}

describe("Markdown pasted from another app", () => {
  afterEach(cleanup);

  // Such an app hands over the source twice, once wrapped in tags that say nothing. The tags won,
  // and every mark was saved escaped
  it.each([
    [
      "a paragraph to a line",
      "```ts\nconst a = 1;\n```\n\nafter",
      "<p>```ts</p><p>const a = 1;</p><p>```</p><p>after</p>",
      "```ts\nconst a = 1;\n```\n\nafter\n",
    ],
    [
      "one span",
      "see `x` and **b**",
      '<meta charset="utf-8"><span style="color: red">see `x` and **b**</span>',
      "see `x` and **b**\n",
    ],
    [
      "a pre around the whole file",
      "# T\n\n```ts\nconst a = 1;\n```",
      "<pre># T\n\n```ts\nconst a = 1;\n```</pre>",
      "# T\n\n```ts\nconst a = 1;\n```\n",
    ],
    ["a list", "- a\n- b", "<div>- a</div><div>- b</div>", "- a\n- b\n"],
  ])("reads it as Markdown: %s", async (_name, text, html, saved) => {
    const h = await mountEditor();
    paste(h.view.dom, text, html);

    expect(h.markdown()).toBe(saved);
  });

  it.each([
    ["formatting of its own", "use `x` now", "<p>use `x` <strong>now</strong></p>", "**now**"],
    ["code that is not Markdown", "a\nb", "<pre>a\nb</pre>", "```\na\nb\n```"],
    ["plain lines", "a\nb", "<div>a</div><div>b</div>", "a\n\nb"],
  ])("goes by the tags when they say something: %s", async (_name, text, html, saved) => {
    const h = await mountEditor();
    paste(h.view.dom, text, html);

    expect(h.markdown()).toContain(saved);
  });

  it("keeps what is pasted into a code block as it is", async () => {
    const h = await mountEditor("```\na\n```");
    h.select("a", "end");
    paste(h.view.dom, "**b**", "<span>**b**</span>");

    expect(h.view.state.doc.child(0).textContent).toBe("a**b**");
  });
});
