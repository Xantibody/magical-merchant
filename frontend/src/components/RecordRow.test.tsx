import { describe, it, expect, afterEach, beforeAll, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import RecordRow from "./RecordRow";

const nothing = (): void => {
  // Stands in for a press that is not under test
};

function row(name: RegExp): HTMLElement {
  return screen.getByRole("button", { name });
}

function box(selector: string, at = 0): DOMRect {
  const found = document.querySelectorAll(selector)[at];
  if (!found) {
    throw new Error(`expected ${selector} to be mounted`);
  }
  return found.getBoundingClientRect();
}

describe("RecordRow", () => {
  beforeAll(async () => {
    await import("../index.css");
  });

  afterEach(cleanup);

  // A name followed by its kind started every kind somewhere else
  it("stands every kind in one column at the right, whatever its words are", () => {
    render(() => (
      <div style={{ width: "350px" }}>
        <RecordRow side="Note" onOpen={nothing}>
          短い
        </RecordRow>
        <RecordRow side="Codex" onOpen={nothing}>
          もっとずっと長くて、一行にはとても収まらないので次の行へ続いていく題
        </RecordRow>
      </div>
    ));

    expect(box(".row-side", 0).left).toBe(box(".row-side", 1).left);
    expect(box(".row-side").width).toBe(48);
    expect(box(".row-side").right).toBe(box(".record").right);
    expect(box(".record-words", 1).right).toBeLessThanOrEqual(box(".row-side").left);
    expect(row(/短い/u).textContent).toBe("短い Note");
  });

  it("gives its words the whole row when nothing stands beside them", () => {
    render(() => (
      <div style={{ width: "350px" }}>
        <RecordRow onOpen={nothing}>一行</RecordRow>
      </div>
    ));

    expect(document.querySelector(".row-side")).toBeNull();
    expect(box(".record-words").width).toBe(350);
    expect(box(".record").height).toBe(43);
  });

  it("opens when it is pressed", () => {
    const onOpen = vi.fn<() => void>();
    render(() => <RecordRow onOpen={onOpen}>一行</RecordRow>);

    fireEvent.click(row(/一行/u));

    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});
