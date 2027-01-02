import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@solidjs/testing-library";
import { createSignal, flush, Show } from "solid-js";
import FootLine from "./FootLine";
import type { FootLineProps } from "./FootLine";
import { makeRows } from "../lib/make-rows";
import type { PickRow } from "../lib/pick";

/** Work that is not under test. */
function none(): void {
  // What the app wires to it (AppLayout) is tested there
}

function rows(jot: () => void): PickRow[] {
  return makeRows({ jot, note: none, codex: none, template: none });
}

function mount(change: Partial<FootLineProps> = {}): { onPress: () => void } {
  const onPress = vi.fn<() => void>();
  render(() => <FootLine word="Note" called={false} make={[]} onPress={onPress} {...change} />);
  return { onPress };
}

const word = (): HTMLElement => {
  const found = document.querySelector<HTMLElement>(".foot-place");
  if (!found) {
    throw new Error("the foot's word is not mounted");
  }
  return found;
};

function pause(ms: number): Promise<void> {
  // oxlint-disable-next-line promise/avoid-new
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** A press on `el` that never moves. */
async function press(el: HTMLElement, ms: number): Promise<void> {
  const box = el.getBoundingClientRect();
  const at = { clientX: box.left + 4, clientY: box.top + 4, pointerId: 3, button: 0 };
  fireEvent.pointerDown(el, at);
  await pause(ms);
  fireEvent.pointerUp(el, at);
  fireEvent.click(el);
}

/** A row of the sheet, pressed anew as a finger would. */
function pick(name: string): void {
  const row = screen.getByRole("button", { name });
  fireEvent.pointerDown(row);
  fireEvent.click(row);
}

describe("FootLine", () => {
  afterEach(cleanup);

  // The page over it is a chunk of its own, and comes a beat after the line. A toast stands over the
  // height the line was measured at, and one measured at the top was out of the window for good
  it("stands at the foot before there is a page over it", async () => {
    await import("../index.css");
    render(() => (
      <div class="app">
        <main class="app-main">
          <FootLine word="Note" called={false} make={[]} onPress={none} />
        </main>
      </div>
    ));
    const line = document.querySelector<HTMLElement>(".foot-line");

    await expect
      .poll(() => document.documentElement.style.getPropertyValue("--dock-top"))
      .toBe(`${line?.offsetHeight}px`);
    expect(line?.getBoundingClientRect().bottom).toBe(innerHeight);
  });

  // One word where three places, a count, a search and a state used to stand
  it("says where you are in one word, and is pressed for the rest", () => {
    const { onPress } = mount();

    expect(document.querySelector(".foot-line")?.textContent).toBe("Note");
    fireEvent.click(word());

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  // The ‹ points at the side the column comes from
  it("says whether what it calls is up", () => {
    const [called, setCalled] = createSignal(false);
    render(() => <FootLine word="Note" called={called()} make={[]} onPress={none} />);
    expect(word().querySelector(".icon")).not.toBeNull();
    expect(word().ariaExpanded).toBe("false");

    setCalled(true);
    flush();

    expect(word().ariaExpanded).toBe("true");
  });

  // Saved and synced is how it should be, so it is not said; a failure is the one mark here
  it("carries a mark only for a failure, and says it to a reader", () => {
    mount();
    expect(document.querySelector(".foot-fault")).toBeNull();
    cleanup();

    mount({ fault: "同期できていません" });

    expect(document.querySelector(".foot-fault")).not.toBeNull();
    expect(word().getAttribute("aria-label")).toContain("同期できていません");
  });

  // The cheapest thing a thumb can do anywhere still starts a record (68)
  it("lists what can be made when the word is held, and the press is not also a tap", async () => {
    const jot = vi.fn<() => void>();
    const { onPress } = mount({ make: rows(jot) });

    await press(word(), 420);
    pick("Scrawl に 1 行");

    expect(jot).toHaveBeenCalledTimes(1);
    expect(onPress).not.toHaveBeenCalled();
  });

  // Scrawl's field is carried into the slot; one left behind would take it to a line gone
  it("hands its slot over and takes it back when it goes", () => {
    const slots: (HTMLElement | undefined)[] = [];
    const [shown, setShown] = createSignal(true);
    render(() => (
      <Show when={shown()}>
        <FootLine
          word="Scrawl"
          called={false}
          make={[]}
          onPress={none}
          slot={(slot) => slots.push(slot)}
        />
      </Show>
    ));
    flush();

    setShown(false);
    flush();

    expect(slots).toHaveLength(2);
    expect(slots[0]?.classList.contains("foot-slot")).toBe(true);
    expect(slots[1]).toBeUndefined();
  });
});
