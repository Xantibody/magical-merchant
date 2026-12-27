import { describe, expect, it } from "vitest";
import { lineRoom } from "./line-room";

const seen = { top: 0, bottom: 600 };

describe("the rows about a line being typed", () => {
  it("hang under it where they fit", () => {
    expect(lineRoom({ top: 100, bottom: 120 }, seen, 300)).toStrictEqual({
      up: false,
      height: 480,
    });
  });

  it("stand on it when the line is the last one over the keyboard", () => {
    expect(lineRoom({ top: 560, bottom: 580 }, seen, 300)).toStrictEqual({ up: true, height: 560 });
  });

  it("stay under it when neither side has room and under has more", () => {
    expect(lineRoom({ top: 200, bottom: 220 }, seen, 500)).toStrictEqual({
      up: false,
      height: 380,
    });
  });
});
