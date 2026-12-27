import { describe, it, expect } from "vitest";
import { deviceSegment, openedMeta } from "./scrawl-meta";
import type { DeviceContext } from "./parse-scrawl";

function context(overrides: Partial<DeviceContext> = {}): DeviceContext {
  return { os: "macos", arch: "aarch64", ...overrides };
}

describe("deviceSegment", () => {
  it("names the platform with the icon of its form factor", () => {
    expect(deviceSegment({ os: "macos" })).toStrictEqual({ icon: "laptop", label: "macos" });
    expect(deviceSegment({ os: "android" })).toStrictEqual({
      icon: "device-mobile",
      label: "android",
    });
  });

  it("says nothing when the platform is unknown", () => {
    expect(deviceSegment({ os: "" })).toBeNull();
    expect(deviceSegment(null)).toBeNull();
  });
});

describe("openedMeta", () => {
  // A row says nothing but the words written, so everything kept with them is said here
  it("says the time, the place and the way in first, then the phone's own state", () => {
    const full = context({
      os: "android",
      os_version: "15",
      network_type: "Mobile",
      battery: 49,
      location: { latitude: 35.6812, longitude: 139.7671 },
      s: "widget",
    });

    expect(openedMeta("12:34:56", full, () => "丸の内")).toBe(
      "12:34 · 丸の内 · ウィジェット · android 15 · モバイル回線 · 49%",
    );
  });

  it("still says the time of a record that kept nothing else", () => {
    expect(openedMeta("08:00:00", null)).toBe("08:00");
  });

  it("tells wired from wireless", () => {
    const opened = (network_type: DeviceContext["network_type"]) =>
      openedMeta("08:00:00", context({ network_type }));

    expect(opened("WiFi")).toBe("08:00 · macos · Wi-Fi");
    expect(opened("Ethernet")).toBe("08:00 · macos · 有線");
    expect(opened("Offline")).toBe("08:00 · macos · オフライン");
  });

  // What was recorded is the coordinate: it is what is said until a name for it is found
  it("says the coordinate, its hemispheres kept, while the place has no name", () => {
    const south = context({ location: { latitude: -33.8688, longitude: -70.6693 } });

    expect(openedMeta("08:00:00", south)).toBe("08:00 · -33.8688, -70.6693 · macos");
  });

  /** A line written by a version with a wider vocabulary can still be read. */
  it("passes an unknown way in through as written", () => {
    expect(openedMeta("08:00:00", context({ s: "future" }))).toBe("08:00 · future · macos");
  });
});
