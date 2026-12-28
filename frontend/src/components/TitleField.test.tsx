import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { page, userEvent } from "vitest/browser";
import TitleField from "./TitleField";

// In Latin letters: CI has no Japanese font, and how wide its stand-in is decides what wraps
const LONG = "A title long enough to wrap on a phone and a wide window";

function element(selector: string): Element {
  const found = document.querySelector(selector);
  if (!found) {
    throw new Error(`expected ${selector} to be mounted`);
  }
  return found;
}

/** The field over a title that can be typed into, as both screens hold it. */
function renderField(initial = "") {
  const onNext = vi.fn<() => void>();
  const [title, setTitle] = createSignal(initial);
  render(() => (
    <div class="workspace workspace--detail">
      <div class="detail-pane">
        <div class="detail-head">
          <TitleField
            label="タイトル"
            placeholder="タイトル"
            value={title()}
            onInput={setTitle}
            onNext={onNext}
          />
        </div>
      </div>
    </div>
  ));
  return { onNext, title, field: screen.getByRole<HTMLTextAreaElement>("textbox") };
}

describe("TitleField", () => {
  beforeAll(async () => {
    await import("../index.css");
    await import("../styles/workspace.css");
  });

  afterEach(cleanup);

  // The field was one line and cut a long title off, while the heading it becomes was read whole
  it.each([
    ["a phone", 390],
    ["a wide window", 1280],
  ])("is as tall as the heading it becomes on %s", async (_name, width) => {
    await page.viewport(width, 800);
    const { field } = renderField(LONG);
    const written = field.getBoundingClientRect();
    const { textWrap } = getComputedStyle(field);
    const pad = Number.parseFloat(getComputedStyle(field).paddingTop) * 2;
    expect(field.scrollHeight).toBeLessThanOrEqual(field.clientHeight);

    element(".detail-head").innerHTML = `<h1 class="note-title-view">${LONG}</h1>`;
    const heading = element(".note-title-view");
    const read = heading.getBoundingClientRect();

    expect(getComputedStyle(heading).textWrap).toBe(textWrap);
    expect(read.height).toBeGreaterThan(50);
    expect(Math.abs(written.height - pad - read.height)).toBeLessThan(1);
  });

  it("grows as it is typed into, and leaves the body its room past four lines", async () => {
    await page.viewport(390, 800);
    const { field } = renderField();
    const oneLine = field.getBoundingClientRect().height;

    await userEvent.type(field, LONG);
    const grown = field.getBoundingClientRect().height;
    await userEvent.type(field, LONG.repeat(3));

    expect(grown).toBeGreaterThan(oneLine * 1.5);
    expect(field.getBoundingClientRect().height).toBeLessThan(oneLine * 4.1);
  });

  it("goes on to the body on Enter, with no line put in", async () => {
    const { field, onNext, title } = renderField("会議メモ");
    field.focus();

    await userEvent.keyboard("{Enter}");

    expect(onNext).toHaveBeenCalledTimes(1);
    expect(title()).toBe("会議メモ");
  });

  it("goes on to the body when a phone's keyboard sends the break without a key", () => {
    const { field, onNext } = renderField("会議メモ");
    const broken = new InputEvent("beforeinput", {
      inputType: "insertLineBreak",
      bubbles: true,
      cancelable: true,
    });

    field.dispatchEvent(broken);

    expect(broken.defaultPrevented).toBe(true);
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it("joins pasted lines into the one title", () => {
    const { field, title } = renderField();

    fireEvent.input(field, { target: { value: "会議メモ\n  8 月 3 日\n" } });

    expect(title()).toBe("会議メモ 8 月 3 日 ");
    expect(field.value).toBe(title());
  });
});
