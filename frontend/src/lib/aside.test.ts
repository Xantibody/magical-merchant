import { afterEach, describe, expect, it, vi } from "vitest";
import { createRoot, createSignal, flush, refresh } from "solid-js";
import { landed } from "../test-landing";
import { createAside } from "./aside";

describe("createAside", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("is undefined until it is read", async () => {
    const [aside, dispose] = createRoot((d) => [createAside(() => Promise.resolve("first")), d]);

    expect(aside()).toBeUndefined();
    await landed();

    expect(aside()).toBe("first");
    dispose();
  });

  // What is on the page stands while it is read again, so nothing blinks
  it("keeps the last value while it is read again", async () => {
    let answer = Promise.resolve("first");
    const [aside, dispose] = createRoot((d) => [createAside(() => answer), d]);
    await landed();
    const again = Promise.withResolvers<string>();
    answer = again.promise;

    void refresh(aside);
    await landed();
    expect(aside()).toBe("first");

    again.resolve("second");
    await landed();
    expect(aside()).toBe("second");
    dispose();
  });

  it("drops the value at once when there is nothing to read", async () => {
    const [answer, setAnswer] = createSignal<{ read: Promise<string> | undefined }>({
      read: Promise.resolve("a"),
    });
    const [aside, dispose] = createRoot((d) => [createAside(() => answer().read), d]);
    await landed();
    expect(aside()).toBe("a");

    setAnswer({ read: undefined });
    flush();

    expect(aside()).toBeUndefined();
    dispose();
  });

  // The page is worth reading without it, so the failure stays out of the page
  it("is undefined after a read that failed, and can be read again", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    const read = vi.fn<() => Promise<string>>();
    read.mockRejectedValueOnce(new Error("disk gone")).mockResolvedValueOnce("back");
    const [aside, dispose] = createRoot((d) => [createAside(read), d]);
    await landed();

    expect(aside()).toBeUndefined();
    expect(said).toHaveBeenCalledTimes(1);

    void refresh(aside);
    await landed();
    expect(aside()).toBe("back");
    dispose();
  });
});
