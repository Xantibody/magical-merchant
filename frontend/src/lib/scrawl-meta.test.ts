import { describe, it, expect } from "vitest";
import { briefMeta, entryMeta, openedMeta } from "./scrawl-meta";
import type { DeviceContext } from "./parse-scrawl";

function context(overrides: Partial<DeviceContext> = {}): DeviceContext {
  return { os: "macos", arch: "aarch64", ...overrides };
}

describe("entryMeta", () => {
  it("names the platform with the icon of its form factor", () => {
    expect(entryMeta(context({ os: "macos" }))[0]).toStrictEqual({
      icon: "laptop",
      label: "macos",
    });
    expect(entryMeta(context({ os: "android" }))[0]).toStrictEqual({
      icon: "device-mobile",
      label: "android",
    });
  });

  it("appends the OS version when it is known", () => {
    expect(entryMeta(context({ os_version: "15.5" }))[0].label).toBe("macos 15.5");
  });

  it("tells wired from wireless", () => {
    expect(entryMeta(context({ network_type: "WiFi" }))[1]).toStrictEqual({
      icon: "wifi-high",
      label: "Wi-Fi",
    });
    expect(entryMeta(context({ network_type: "Ethernet" }))[1]).toStrictEqual({
      icon: "network",
      label: "有線",
    });
    expect(entryMeta(context({ network_type: "Mobile" }))[1]).toStrictEqual({
      icon: "cell-signal-full",
      label: "モバイル回線",
    });
    expect(entryMeta(context({ network_type: "Offline" }))[1]).toStrictEqual({
      icon: "wifi-slash",
      label: "オフライン",
    });
  });

  it("shows the battery level with an icon that matches it", () => {
    expect(entryMeta(context({ battery: 68 }))[1]).toStrictEqual({
      icon: "battery-high",
      label: "68%",
    });
    expect(entryMeta(context({ battery: 68, is_charging: true }))[1]).toStrictEqual({
      icon: "battery-charging",
      label: "68%",
    });
  });

  it("names the place when the coordinate has been resolved", () => {
    const meta = entryMeta(
      context({ location: { latitude: 35.6761403, longitude: 139.5465634 } }),
      () => "渋谷区",
    );

    expect(meta[1]).toStrictEqual({ icon: "map-pin", label: "渋谷区" });
  });

  it("shows where the entry was written", () => {
    expect(
      entryMeta(context({ location: { latitude: 35.6761403, longitude: 139.5465634 } }))[1],
    ).toStrictEqual({ icon: "map-pin", label: "35.6761, 139.5466" });
  });

  it("keeps the sign of the southern and western hemispheres", () => {
    expect(
      entryMeta(context({ location: { latitude: -33.8688, longitude: -70.6693 } }))[1].label,
    ).toBe("-33.8688, -70.6693");
  });

  it("leaves out what was not recorded", () => {
    expect(entryMeta(context())).toStrictEqual([{ icon: "laptop", label: "macos" }]);
  });

  it("keeps the order device, location, network, battery", () => {
    const meta = entryMeta(
      context({
        os: "android",
        location: { latitude: 35.6761403, longitude: 139.5465634 },
        network_type: "Mobile",
        battery: 30,
      }),
    ).map((s) => s.label);

    expect(meta).toStrictEqual(["android", "35.6761, 139.5466", "モバイル回線", "30%"]);
  });

  it("says nothing at all when there is no context", () => {
    expect(entryMeta(null)).toStrictEqual([]);
  });

  it("skips the device when the platform is unknown", () => {
    expect(entryMeta({ os: "", arch: "", battery: 50 })).toStrictEqual([
      { icon: "battery-high", label: "50%" },
    ]);
  });

  /** The entry point goes last: a record added later, so older lines keep their order. */
  it("names the tool that wrote the entry, last", () => {
    const meta = entryMeta(context({ battery: 30, s: "widget" }));

    expect(meta.at(-1)).toStrictEqual({ icon: "pencil", label: "ウィジェット" });
  });

  /** A line written before it named itself grows no such item. */
  it("leaves the tool out when the entry names none", () => {
    expect(entryMeta(context({ battery: 30 })).map((s) => s.label)).toStrictEqual(["macos", "30%"]);
  });

  /**
   * An unknown value is not flattened to "unknown". A line written by a version with a
   * wider vocabulary can still be read.
   */
  it("passes an unknown tool through as written", () => {
    expect(entryMeta(context({ s: "future" })).at(-1)).toStrictEqual({
      icon: "pencil",
      label: "future",
    });
  });
});

describe("openedMeta", () => {
  // A phone's row says nothing but the words written, so everything kept with them is said here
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
});

describe("briefMeta", () => {
  const full = context({
    os: "android",
    os_version: "15",
    network_type: "Mobile",
    battery: 49,
    location: { latitude: 35.6812, longitude: 139.7671 },
    s: "widget",
  });

  it("keeps the place and the way in, and leaves the phone's state to the opened record", () => {
    expect(briefMeta(full, () => "丸の内").map((segment) => segment.icon)).toStrictEqual([
      "map-pin",
      "pencil",
    ]);
  });

  // Nearly every record comes in through the app; saying so on each line says nothing
  it("does not name the app itself as the way in", () => {
    expect(briefMeta(context({ s: "app" }))).toStrictEqual([]);
  });

  it("says nothing for a record without a place or a way in", () => {
    expect(briefMeta(context({ network_type: "WiFi", battery: 80 }))).toStrictEqual([]);
    expect(briefMeta(null)).toStrictEqual([]);
  });
});
