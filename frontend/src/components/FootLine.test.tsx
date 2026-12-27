import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@solidjs/testing-library";
import { createSignal, flush, Show } from "solid-js";
import FootLine from "./FootLine";
import type { FootLineProps } from "./FootLine";
import { ringChoices } from "../lib/ring";
import type { RingChoice } from "../lib/ring";

/** A choice whose work is not under test. */
function none(): void {
  // What the app wires to it (AppLayout) is tested there
}

function choices(jot: () => void): RingChoice[] {
  return ringChoices({ jot, note: none, codex: none, template: none });
}

function mount(change: Partial<FootLineProps> = {}): { onPress: () => void } {
  const onPress = vi.fn<() => void>();
  render(() => <FootLine word="Note" out={false} choices={[]} onPress={onPress} {...change} />);
  return { onPress };
}

const word = (): HTMLElement => {
  const found = document.querySelector<HTMLElement>(".foot-word");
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

describe("FootLine", () => {
  afterEach(cleanup);

  // One word where three places, a count, a search and a state used to stand
  it("says where you are in one word, and is pressed for the rest", () => {
    const { onPress } = mount();

    expect(document.querySelector(".foot-line")?.textContent).toBe("Note");
    expect(document.querySelector(".foot-line .icon")).toBeNull();
    fireEvent.click(word());

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("points back while it is the way out of a level", () => {
    mount({ out: true });

    expect(word().textContent).toBe("‹ Note");
    expect(screen.queryByRole("button", { name: "戻る · Note" })).toBe(word());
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
  it("opens the ring when the word is held, and the press is not also a tap", async () => {
    const jot = vi.fn<() => void>();
    const { onPress } = mount({ choices: choices(jot) });
    const box = word().getBoundingClientRect();
    const at = { clientX: box.left + 4, clientY: box.top + 4, pointerId: 3, button: 0 };

    fireEvent.pointerDown(word(), at);
    await pause(420);
    fireEvent.pointerUp(word(), at);
    fireEvent.click(word());
    fireEvent.click(screen.getByRole("menuitem", { name: "Scrawl に 1 行" }));

    expect(jot).toHaveBeenCalledTimes(1);
    expect(onPress).not.toHaveBeenCalled();
  });

  // A phone's word opens no board, so a screen reader is not told of one that is closed
  it("says whether its board stands only where it has one", () => {
    const [open, setOpen] = createSignal<boolean | undefined>();
    render(() => <FootLine word="Note" out={false} choices={[]} onPress={none} open={open()} />);
    expect(word().hasAttribute("aria-expanded")).toBe(false);

    setOpen(false);
    flush();
    expect(word().getAttribute("aria-expanded")).toBe("false");

    setOpen(true);
    flush();
    expect(word().getAttribute("aria-expanded")).toBe("true");
  });

  // Scrawl's field is carried into the slot; one left behind would take it to a line gone
  it("hands its slot over and takes it back when it goes", () => {
    const slots: (HTMLElement | undefined)[] = [];
    const [shown, setShown] = createSignal(true);
    render(() => (
      <Show when={shown()}>
        <FootLine
          word="Scrawl"
          out={false}
          choices={[]}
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
