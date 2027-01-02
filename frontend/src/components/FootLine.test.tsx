import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@solidjs/testing-library";
import { createSignal, flush, Show } from "solid-js";
import FootLine from "./FootLine";
import type { FootLineProps } from "./FootLine";

/** Work that is not under test. */
function none(): void {
  // What the app wires to it (AppLayout) is tested there
}

function mount(change: Partial<FootLineProps> = {}): { onPress: () => void } {
  const onPress = vi.fn<() => void>();
  render(() => <FootLine word="Note" called={false} onPress={onPress} {...change} />);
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

describe("FootLine", () => {
  afterEach(cleanup);

  // The page over it is a chunk of its own, and comes a beat after the line. A toast stands over the
  // height the line was measured at, and one measured at the top was out of the window for good
  it("stands at the foot before there is a page over it", async () => {
    await import("../index.css");
    render(() => (
      <div class="app">
        <main class="app-main">
          <FootLine word="Note" called={false} onPress={none} />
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
    render(() => <FootLine word="Note" called={called()} onPress={none} />);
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

  // A slow press is still a press: what came up for a held one was in the way of the column
  it("does for a press that is held what it does for a tap", async () => {
    const { onPress } = mount();

    await press(word(), 420);

    expect(onPress).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  // Scrawl's field is carried into the slot; one left behind would take it to a line gone
  it("hands its slot over and takes it back when it goes", () => {
    const slots: (HTMLElement | undefined)[] = [];
    const [shown, setShown] = createSignal(true);
    render(() => (
      <Show when={shown()}>
        <FootLine word="Scrawl" called={false} onPress={none} slot={(slot) => slots.push(slot)} />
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
