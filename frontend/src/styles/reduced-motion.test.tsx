import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { cleanup, render, screen, waitFor } from "@solidjs/testing-library";
import { createSignal, Show } from "solid-js";
import FootSheet from "../components/FootSheet";
import Popover from "../components/Popover";

function element(root: ParentNode, selector: string): HTMLElement {
  const found = root.querySelector<HTMLElement>(selector);
  if (!found) {
    throw new Error(`expected ${selector} to be mounted`);
  }
  return found;
}

async function motion(value: "reduce" | "no-preference"): Promise<void> {
  await cdp().send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value }],
  });
  expect(matchMedia("(prefers-reduced-motion: reduce)").matches).toBe(value === "reduce");
}

describe("reduced motion in the browser", () => {
  beforeAll(async () => {
    await import("../index.css");
    await page.viewport(1280, 800);
  });

  afterEach(async () => {
    cleanup();
    document.body.innerHTML = "";
    await motion("no-preference");
  });

  it("stops animations and transitions", async () => {
    await motion("no-preference");
    const { container } = render(() => (
      <>
        <div class="foot-sheet">Search</div>
        <span class="foot-near" />
      </>
    ));
    const sheet = element(container, ".foot-sheet");
    const near = element(container, ".foot-near");
    const moving = [
      () => getComputedStyle(sheet).animationDuration,
      () => getComputedStyle(near).transitionDuration,
    ];
    for (const duration of moving) {
      expect(
        duration()
          .split(",")
          .some((part) => Number.parseFloat(part) > 0),
      ).toBe(true);
    }

    await motion("reduce");

    for (const duration of moving) {
      expect(
        duration()
          .split(",")
          .every((part) => Number.parseFloat(part) === 0),
      ).toBe(true);
    }
  });

  // The entrance animation must not be what a sheet waits on: it would rise and never go
  it("raises a sheet at once, and puts it away", async () => {
    await motion("reduce");
    const [open, setOpen] = createSignal(false);
    render(() => (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          Open
        </button>
        <Show when={open()}>
          <FootSheet label="Places" onClose={() => setOpen(false)} />
        </Show>
      </>
    ));
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    const sheet = await screen.findByRole("dialog", { name: "Places" });
    expect(getComputedStyle(sheet).animationDuration).toBe("0s");

    await userEvent.click(screen.getByRole("button", { name: "閉じる" }));

    await waitFor(() => expect(screen.queryByRole("dialog", { hidden: true })).toBeNull());
  });

  it("unmounts a popover on an outside press and opens it again", async () => {
    await motion("reduce");
    const [open, setOpen] = createSignal(false);
    render(() => (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          Open
        </button>
        <button type="button">Outside</button>
        <Popover open={open()} onClose={() => setOpen(false)} label="Sync">
          <div class="popover">Sync status</div>
        </Popover>
      </>
    ));
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    await screen.findByRole("dialog", { name: "Sync" });
    await userEvent.click(screen.getByRole("button", { name: "Outside" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { hidden: true })).toBeNull());
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    await screen.findByRole("dialog", { name: "Sync" });
  });
});
