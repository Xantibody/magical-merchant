import { describe, it, expect } from "vitest";
import { topLayer } from "./top-layer";
import type { OpenLayers } from "./top-layer";

const bare: OpenLayers = { sheet: false, jot: false, paper: false, level: false };

describe("topLayer", () => {
  // A sheet left standing for a tap is the topmost thing, even over the line it rose beside
  it("is a standing sheet first", () => {
    expect(topLayer({ sheet: true, jot: true, paper: true, level: true })).toBe("sheet");
  });

  it("is what floats before anything of the screen's", () => {
    expect(topLayer({ ...bare, jot: true, level: true })).toBe("jot");
  });

  it("is the page alone before the note it is of", () => {
    expect(topLayer({ ...bare, paper: true, level: true })).toBe("paper");
  });

  // The same as a stroke to the right: the writing gives way to the note read, not to another
  it("is the screen's own level once nothing is over it", () => {
    expect(topLayer({ ...bare, level: true })).toBe("level");
  });

  it("is none on a bare screen", () => {
    expect(topLayer(bare)).toBeNull();
  });
});
