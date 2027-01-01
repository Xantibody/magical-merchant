import { describe, expect, it } from "vitest";
import { keepIn, lineRoom } from "./line-room";

const seen = { top: 0, bottom: 600, left: 0, right: 800 };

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

  // A selection made upwards ends at its top, and the hand is there
  it("stand on it where that side was asked for, and has the room", () => {
    const line = { top: 200, bottom: 220 };

    expect(lineRoom(line, seen, 40, true)).toStrictEqual({ up: true, height: 200 });
    expect(lineRoom({ top: 10, bottom: 30 }, seen, 40, true)).toStrictEqual({
      up: false,
      height: 570,
    });
  });

  it("keep to what is seen across it", () => {
    expect([300, -20, 750].map((left) => keepIn(left, 100, seen))).toStrictEqual([300, 0, 700]);
  });
});
