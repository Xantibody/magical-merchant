import { describe, it, expect } from "vitest";
import { faultWords, stateTone, syncLine } from "./state-words";

describe("stateTone", () => {
  it("is ok when everything landed", () => {
    expect(stateTone("idle", "idle")).toBe("ok");
    expect(stateTone("savedAt", "success")).toBe("ok");
  });

  it("is busy while either a save or a sync is under way", () => {
    expect(stateTone("saving", "success")).toBe("busy");
    expect(stateTone("savedAt", "syncing")).toBe("busy");
  });

  // A failure is the only tone that asks for anything, so it wins over work in flight
  it("fails on a failed save or sync, even with the other still running", () => {
    expect(stateTone("failed", "syncing")).toBe("failed");
    expect(stateTone("saving", "error")).toBe("failed");
  });

  // Being out of reach passes on its own, and what was written is safe on this device
  it("is busy while the server is out of reach", () => {
    expect(stateTone("savedAt", "offline")).toBe("busy");
    expect(stateTone("failed", "offline")).toBe("failed");
  });

  // Set up, then stopped: the user asked for sync and is not getting it
  it("fails when the sync key does not work", () => {
    expect(stateTone("idle", "no-key")).toBe("failed");
  });

  // A device that never asked for sync has nothing wrong, and a mark that is always there says nothing
  it("stays ok on a device never set up", () => {
    expect(stateTone("savedAt", "needs-setup")).toBe("ok");
  });
});

describe("syncLine", () => {
  it("names the sync in words, as the details do", () => {
    expect(syncLine("success")).toBe("すべて同期済み");
    expect(syncLine("idle")).toBe("すべて同期済み");
    expect(syncLine("syncing")).toBe("同期中…");
    expect(syncLine("error")).toBe("同期に失敗しました");
    expect(syncLine("no-key")).toBe("同期の鍵が使えません");
    expect(syncLine("offline")).toBe("オフライン");
  });

  // This device keeps everything to itself: no line to show
  it("says nothing on a device never set up", () => {
    expect(syncLine("needs-setup")).toBe("");
  });
});

// All a phone says of the state: what needs nothing from anyone is not said at all
describe("faultWords", () => {
  it("says nothing while all is well or on its way", () => {
    expect(faultWords("savedAt", "success")).toBe("");
    expect(faultWords("saving", "syncing")).toBe("");
    expect(faultWords("idle", "needs-setup")).toBe("");
  });

  // It passes without the user, and what was written is safe on this device
  it("says nothing while the server is out of reach", () => {
    expect(faultWords("savedAt", "offline")).toBe("");
  });

  it("names the half that failed, the save first", () => {
    expect(faultWords("savedAt", "error")).toBe("同期に失敗しました");
    expect(faultWords("idle", "no-key")).toBe("同期の鍵が使えません");
    expect(faultWords("failed", "error")).toBe("保存できませんでした");
  });
});
