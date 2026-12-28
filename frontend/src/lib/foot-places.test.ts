import { describe, it, expect, vi } from "vitest";
import { footPlaces } from "./foot-places";
import type { FootPlaceDeps } from "./foot-places";
import { ROUTES } from "./routes";
import { shortcutLabel } from "./shortcuts";

function deps(change: Partial<FootPlaceDeps> = {}): FootPlaceDeps {
  return {
    at: ROUTES.SCRAWL,
    go: vi.fn<FootPlaceDeps["go"]>(),
    keys: false,
    openFault: vi.fn<FootPlaceDeps["openFault"]>(),
    ...change,
  };
}

describe("footPlaces", () => {
  // Read from the bottom up: the thumb is there. Settings is not a place a record lives in, so it
  // does not stand among them
  it("lists the three surfaces and nothing else", () => {
    expect(footPlaces(deps()).map((place) => place.label)).toStrictEqual([
      "Codex",
      "Note",
      "Scrawl",
    ]);
  });

  it("marks the one you are on, and none on a screen that is not a place", () => {
    const here = (at: string): string[] =>
      footPlaces(deps({ at }))
        .filter((place) => place.here)
        .map((place) => place.label);

    expect(here(ROUTES.NOTES)).toStrictEqual(["Note"]);
    expect(here(ROUTES.SETTINGS)).toStrictEqual([]);
  });

  it("goes where its row says", () => {
    const go = vi.fn<FootPlaceDeps["go"]>();
    const places = footPlaces(deps({ go }));

    places.find((place) => place.label === "Codex")?.run();

    expect(go).toHaveBeenCalledExactlyOnceWith(ROUTES.CODEX);
  });

  it("says each place's key only when asked for them", () => {
    const asides = (keys: boolean): (string | undefined)[] =>
      footPlaces(deps({ keys })).map((place) => place.aside);

    expect(asides(false)).toStrictEqual([undefined, undefined, undefined]);
    expect(asides(true)).toStrictEqual([
      shortcutLabel("codex"),
      shortcutLabel("notes"),
      shortcutLabel("scrawl"),
    ]);
  });

  // Farthest from the thumb, so the places keep the height they always have
  it("says a failure on a row of its own, over the places", () => {
    const openFault = vi.fn<FootPlaceDeps["openFault"]>();
    const [first, ...rest] = footPlaces(deps({ fault: "同期できていません", openFault }));
    first?.run();

    expect(first).toMatchObject({ label: "同期できていません", tone: "danger" });
    expect(rest).toHaveLength(3);
    expect(openFault).toHaveBeenCalledTimes(1);
  });
});
