import { describe, it, expect, vi } from "vitest";
import { footPlaces } from "./foot-places";
import type { FootPlaceDeps } from "./foot-places";
import { ROUTES } from "./routes";

function deps(change: Partial<FootPlaceDeps> = {}): FootPlaceDeps {
  return {
    at: ROUTES.SCRAWL,
    go: vi.fn<FootPlaceDeps["go"]>(),
    toDate: vi.fn<FootPlaceDeps["toDate"]>(),
    openFault: vi.fn<FootPlaceDeps["openFault"]>(),
    ...change,
  };
}

describe("footPlaces", () => {
  // Read from the bottom up: the thumb is there, and the surfaces are where it goes most
  it("lists every place, the three surfaces nearest the thumb", () => {
    expect(footPlaces(deps()).map((place) => place.label)).toStrictEqual([
      "設定",
      "テンプレート",
      "日付へ",
      "絞る",
      "Codex",
      "Note",
      "Scrawl",
    ]);
  });

  it("marks the one you are on", () => {
    const here = footPlaces(deps({ at: ROUTES.NOTES })).filter((place) => place.here);

    expect(here.map((place) => place.label)).toStrictEqual(["Note"]);
  });

  it("goes where its row says", () => {
    const go = vi.fn<FootPlaceDeps["go"]>();
    const toDate = vi.fn<FootPlaceDeps["toDate"]>();
    const places = footPlaces(deps({ go, toDate }));

    places.find((place) => place.label === "Codex")?.run();
    places.find((place) => place.label === "日付へ")?.run();

    expect(go).toHaveBeenCalledExactlyOnceWith(ROUTES.CODEX);
    expect(toDate).toHaveBeenCalledTimes(1);
  });

  // Farthest from the thumb, so the places keep the height they always have
  it("says a failure on a row of its own, over the places", () => {
    const openFault = vi.fn<FootPlaceDeps["openFault"]>();
    const [first, ...rest] = footPlaces(deps({ fault: "同期できていません", openFault }));
    first?.run();

    expect(first).toMatchObject({ label: "同期できていません", fault: true });
    expect(rest).toHaveLength(7);
    expect(openFault).toHaveBeenCalledTimes(1);
  });
});
