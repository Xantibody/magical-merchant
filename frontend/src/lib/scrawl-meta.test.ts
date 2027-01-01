import { describe, it, expect } from "vitest";
import { keptWith, shortTime } from "./scrawl-meta";
import type { DeviceContext } from "./parse-scrawl";

function context(overrides: Partial<DeviceContext> = {}): DeviceContext {
  return { os: "macos", arch: "aarch64", ...overrides };
}

describe("shortTime", () => {
  it("leaves the seconds to the file", () => {
    expect(shortTime("12:34:56")).toBe("12:34");
  });
});

describe("keptWith", () => {
  // A row says nothing but the words written, so everything kept with them is said here
  it("says the place and the way in first, then the phone's own state", () => {
    const full = context({
      os: "android",
      os_version: "15",
      network_type: "Mobile",
      battery: 49,
      location: { latitude: 35.6812, longitude: 139.7671 },
      s: "widget",
    });

    expect(keptWith(full, () => "丸の内")).toBe(
      "丸の内 · ウィジェット · android 15 · モバイル回線 · 49%",
    );
  });

  it("is empty for a record that kept nothing", () => {
    expect(keptWith(null)).toBe("");
  });

  it("says nothing of a platform that was not known", () => {
    expect(keptWith(context({ os: "" }))).toBe("");
  });

  it("tells wired from wireless", () => {
    const opened = (network_type: DeviceContext["network_type"]) =>
      keptWith(context({ network_type }));

    expect(opened("WiFi")).toBe("macos · Wi-Fi");
    expect(opened("Ethernet")).toBe("macos · 有線");
    expect(opened("Offline")).toBe("macos · オフライン");
  });

  // What was recorded is the coordinate: it is what is said until a name for it is found
  it("says the coordinate, its hemispheres kept, while the place has no name", () => {
    const south = context({ location: { latitude: -33.8688, longitude: -70.6693 } });

    expect(keptWith(south)).toBe("-33.8688, -70.6693 · macos");
  });

  /** A line written by a version with a wider vocabulary can still be read. */
  it("passes an unknown way in through as written", () => {
    expect(keptWith(context({ s: "future" }))).toBe("future · macos");
  });
});
