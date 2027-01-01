import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { calledFrom, followHand } from "./called-from";

const at = (style: string, inside = ""): string =>
  `<button style="position: fixed; padding: 0; border: none; ${style}">${inside}</button>`;
const find = (selector: string): HTMLElement => document.querySelector(selector) as HTMLElement;
const press = (on: Element, clientX: number, clientY: number): void => {
  on.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX, clientY }));
};

describe("where something was called from", () => {
  let rest: () => void;

  beforeEach(() => {
    rest = followHand();
  });

  afterEach(() => {
    rest();
    document.body.innerHTML = "";
  });

  it("is nowhere before anything is pressed", () => {
    expect(calledFrom()).toBeNull();
  });

  it("is the button, whatever in it was pressed", () => {
    document.body.innerHTML = at("left: 40px; top: 100px; width: 44px; height: 32px", "<i>x</i>");
    press(find("i"), 60, 110);

    expect(calledFrom()).toStrictEqual({ left: 40, top: 100, bottom: 132 });
  });

  // A row of Settings is as wide as the page: its left edge can be a long way from the hand
  it("is where along a wide row the hand was", () => {
    document.body.innerHTML = at("left: 0; top: 100px; width: 400px; height: 47px");
    press(find("button"), 300, 120);

    expect(calledFrom()).toStrictEqual({ left: 300, top: 100, bottom: 147 });
  });

  it("is where down a tall one it was", () => {
    document.body.innerHTML = at("left: 0; top: 0; width: 400px; height: 300px");
    press(find("button"), 300, 120);

    expect(calledFrom()).toStrictEqual({ left: 300, top: 120, bottom: 120 });
  });

  it("is the button the keyboard is on, and nowhere for a shortcut", async () => {
    document.body.innerHTML = at("left: 40px; top: 100px; width: 44px; height: 32px");
    find("button").focus();
    await userEvent.keyboard("{Enter}");
    expect(calledFrom()).toStrictEqual({ left: 40, top: 100, bottom: 132 });
    await userEvent.keyboard("k");

    expect(calledFrom()).toBeNull();
  });

  // What is asked for from a board takes its place
  it("stays where it was for what is pressed on a board", () => {
    document.body.innerHTML = `${at("left: 40px; top: 100px; width: 44px; height: 32px")}
      <div class="foot-sheet"><b>x</b></div>`;
    press(find("button"), 60, 110);
    press(find("b"), 5, 300);

    expect(calledFrom()).toStrictEqual({ left: 40, top: 100, bottom: 132 });
  });
});
