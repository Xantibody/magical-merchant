import { onTestFinished, vi } from "vitest";

const ANSWERS: Readonly<Record<string, boolean>> = {
  "(hover: hover)": false,
  "(hover: none)": true,
};

/** A device touched with a finger, for one test: nothing rests on it, and it has no keys. */
export function onTouch(): void {
  const real = globalThis.matchMedia.bind(globalThis);
  const asked = vi.spyOn(globalThis, "matchMedia").mockImplementation((query) => {
    const media = real(query);
    const matches = ANSWERS[query] ?? media.matches;
    Object.defineProperty(media, "matches", { get: () => matches });
    return media;
  });
  onTestFinished(() => asked.mockRestore());
}
