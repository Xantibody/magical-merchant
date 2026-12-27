import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createRoot } from "solid-js";
import { mockIPC, mockWindows, clearMocks } from "@tauri-apps/api/mocks";
import { t } from "./i18n";
import { emit } from "@tauri-apps/api/event";
import { EVENTS } from "./events";
import {
  AUTO_SYNC_DEBOUNCE_MS,
  PROGRESS_AFTER_MS,
  RESUME_SYNC_INTERVAL_MS,
  createSyncState,
  syncAlertText,
} from "./sync";
import { typedInvoke } from "./commands";
import type { SyncConfig } from "./commands";
import type { SyncResultPayload } from "./sync-status";

// The reason mockIPC is used instead of vi.mock is written in commands.test.ts

/** Tauri's internal API has no public type. Only the parts the tests touch are shaped here */
interface TauriInternals {
  __TAURI_INTERNALS__: { transformCallback: () => number };
  __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => void };
}
const tauri = globalThis as unknown as TauriInternals;

/** The part of the settings that says a bucket was connected. */
const CONNECTED = { bucket_url: "https://r2.example/notes", region: "auto", key_id: "key-id" };

describe("syncAlertText", () => {
  // The toast names what stopped; the reason stays one press away, in the status details
  it("names each way a sync can stop", () => {
    expect(syncAlertText("error")).toBe(t().sync.failed);
    expect(syncAlertText("no-key")).toBe(t().sync.noKey);
    expect(syncAlertText("needs-setup")).toBe(t().sync.notConfigured);
  });
});

let handlers: Record<string, () => unknown>;
let calls: string[];
/** Events listened to, in order. `createSyncState` starts its first round after the last one */
let listened: string[];

function mockCommands(): void {
  mockWindows("main");
  listened = [];
  mockIPC((cmd, args) => {
    if (cmd === "plugin:event|listen") {
      listened.push((args as { event: string }).event);
      return 1;
    }
    if (cmd === "plugin:event|unlisten") {
      return null;
    }
    const handler = handlers[cmd];
    if (!handler) {
      throw new Error(`unexpected command ${cmd}`);
    }
    calls.push(cmd);
    return handler();
  });
  tauri.__TAURI_INTERNALS__.transformCallback = () => 1;
  tauri.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
}

/**
 * `onSettled` runs after the createRoot callback has returned, and its body is asynchronous.
 * How many turns it takes to settle is not counted; the caller waits with `vi.waitFor`.
 */
function mount(onSynced: () => void = () => {}): {
  state: ReturnType<typeof createSyncState>;
  dispose: () => void;
} {
  let state!: ReturnType<typeof createSyncState>;
  const dispose = createRoot((d) => {
    state = createSyncState(onSynced);
    return d;
  });
  return { state, dispose };
}

/** The round that is running ends with nothing to report. Only with `shouldMockEvents` */
const finishRound = (): Promise<void> =>
  emit(EVENTS.SYNC_COMPLETE, {
    uploaded: 0,
    downloaded: 0,
    deleted_remote: 0,
    deleted_local: 0,
    conflicts: 0,
    errors: [],
  });

/** The round that is running ends in a failure. Only with `shouldMockEvents` */
const failRound = (): Promise<void> =>
  emit(EVENTS.SYNC_ERROR, { kind: "other", message: "The server did not answer" });

/** Something was written. Any mutating command marks the device as holding something unsent */
const save = (): Promise<void> =>
  typedInvoke("update_note_meta", { filename: "20260101_000000.md", time: "", tags: [] });

describe("createSyncState readiness", () => {
  beforeEach(() => {
    calls = [];
    handlers = {
      get_sync_config: () => ({ bucket_url: "", region: "", key_id: "", auto_sync: false }),
      has_sync_key: () => false,
    };
    mockCommands();
  });

  afterEach(() => {
    clearMocks();
  });

  it("treats a missing config as not set up", async () => {
    const { state, dispose } = mount();

    await vi.waitFor(() => {
      expect(state.message()).toBe(t().sync.notConfigured);
    });
    expect(state.status()).toBe("needs-setup");
    dispose();
  });

  // Sync used to go through another server. A device set up for that one has no bucket, and
  // the switches are how it still shows that its user wants to sync: they cannot be on for a
  // device that never was. Left quiet, it would stop syncing without a word
  it("tells a device that was asked to sync and has no bucket", async () => {
    handlers.get_sync_config = () => ({
      bucket_url: "",
      region: "",
      key_id: "",
      auto_sync: true,
      sync_on_start: true,
    });

    const { state, dispose } = mount();

    await vi.waitFor(() => {
      expect(state.alertVersion()).toBe(1);
    });
    expect(state.status()).toBe("needs-setup");

    // Once a launch is enough. Every return on desktop is a focus change
    state.resume();
    await vi.waitFor(() => {
      expect(calls.filter((c) => c === "get_sync_config")).toHaveLength(2);
    });
    expect(state.alertVersion()).toBe(1);
    dispose();
  });

  // A backup or a config written by Nix brings the settings and not the key. That is not
  // "local only": the user asked for sync, and needs-setup's quiet face would hide that it
  // stopped
  it("tells a connected device without its key apart from one never set up", async () => {
    handlers.get_sync_config = () => ({ ...CONNECTED, auto_sync: true });

    const { state, dispose } = mount();

    await vi.waitFor(() => {
      expect(state.status()).toBe("no-key");
    });
    expect(state.message()).toBe(t().sync.noKey);
    // Found out at launch: the popover opens, as it would for a sync that failed
    expect(state.alertVersion()).toBe(1);
    dispose();
  });

  // Showing a damaged config as "not set up" makes the user type it again in Settings, and
  // that save overwrites the file that could not be read
  it("reports a damaged config instead of asking for setup", async () => {
    handlers.get_sync_config = () => {
      // The real IPC passes core's SyncError through as it is too. It is not an Error
      // oxlint-disable-next-line no-throw-literal
      throw { kind: "configCorrupt", message: "Could not read sync-config.json" };
    };

    const { state, dispose } = mount();

    await vi.waitFor(() => {
      expect(state.message()).toBe(t().sync.configCorrupt);
    });
    expect(state.status()).toBe("error");
    dispose();
  });

  // The device was given a connection, and nothing in the app's own settings is missing
  it("reports a connection file that cannot be read instead of asking for setup", async () => {
    handlers.get_sync_config = () => {
      // oxlint-disable-next-line no-throw-literal
      throw { kind: "connectionFileUnread", message: "Could not read the connection file" };
    };

    const { state, dispose } = mount();

    await vi.waitFor(() => {
      expect(state.message()).toBe(t().sync.reasons.connectionFileUnread);
    });
    expect(state.status()).toBe("error");
    dispose();
  });
});

describe("createSyncState auto sync after a busy result", () => {
  beforeEach(() => {
    calls = [];
    handlers = {
      get_sync_config: () => ({ ...CONNECTED, auto_sync: true }),
      has_sync_key: () => true,
      sync_start: () => {
        // Another process was holding the same data directory. This is not a fault
        // oxlint-disable-next-line no-throw-literal
        throw { kind: "busy", message: "Sync already in progress" };
      },
    };
    mockCommands();
  });

  afterEach(() => {
    clearMocks();
    vi.useRealTimers();
  });

  /// busy only means "not right now", and dropping it there leaves what was saved unsent
  /// until the next manual sync
  it("retries once after a busy result", async () => {
    const { state, dispose } = mount();
    await vi.waitFor(() => {
      expect(state.status()).toBe("idle");
    });
    vi.useFakeTimers();

    await state.syncNow();

    expect(state.status()).toBe("idle");
    await vi.advanceTimersByTimeAsync(AUTO_SYNC_DEBOUNCE_MS);
    expect(calls.filter((c) => c === "sync_start")).toHaveLength(2);
    dispose();
  });

  /// The other side can be stopped while still holding the lock. The retry is cut off after one
  it("does not retry again when the retry is busy too", async () => {
    const { state, dispose } = mount();
    await vi.waitFor(() => {
      expect(state.status()).toBe("idle");
    });
    vi.useFakeTimers();

    await state.syncNow();
    await vi.advanceTimersByTimeAsync(AUTO_SYNC_DEBOUNCE_MS);
    await vi.advanceTimersByTimeAsync(AUTO_SYNC_DEBOUNCE_MS);

    expect(calls.filter((c) => c === "sync_start")).toHaveLength(2);
    dispose();
  });
});

describe("createSyncState sync on start", () => {
  let config: SyncConfig;

  beforeEach(() => {
    calls = [];
    config = { ...CONNECTED, auto_sync: false, sync_on_start: true };
    handlers = {
      get_sync_config: () => config,
      has_sync_key: () => true,
      sync_start: () => null,
    };
    mockCommands();
  });

  afterEach(() => {
    clearMocks();
  });

  const syncStarts = (): number => calls.filter((c) => c === "sync_start").length;

  // A second device that opens on a stale tree would have the user write over it
  it("syncs once when the app starts", async () => {
    const { dispose } = mount();

    await vi.waitFor(() => {
      expect(syncStarts()).toBe(1);
    });
    dispose();
  });

  it("does not sync on start while the setting is off", async () => {
    config.sync_on_start = false;
    const { dispose } = mount();

    await vi.waitFor(() => {
      expect(listened).toContain(EVENTS.SYNC_CONNECTION_CHANGED);
    });
    expect(syncStarts()).toBe(0);
    dispose();
  });

  // Without the key a sync can only fail, and the failure would alert a second time
  it("does not sync on start without the key", async () => {
    handlers.has_sync_key = () => false;
    const { state, dispose } = mount();

    await vi.waitFor(() => {
      expect(listened).toContain(EVENTS.SYNC_CONNECTION_CHANGED);
    });
    expect(state.status()).toBe("no-key");
    expect(syncStarts()).toBe(0);
    dispose();
  });
});

describe("createSyncState sync on return", () => {
  beforeEach(() => {
    calls = [];
    handlers = {
      get_sync_config: () => ({
        ...CONNECTED,
        auto_sync: false,
        sync_on_start: true,
      }),
      has_sync_key: () => true,
      sync_start: () => null,
    };
    mockWindows("main");
    // The round has to end (sync-complete) before another can start, so events are real here
    mockIPC(
      (cmd) => {
        const handler = handlers[cmd];
        if (!handler) {
          throw new Error(`unexpected command ${cmd}`);
        }
        calls.push(cmd);
        return handler();
      },
      { shouldMockEvents: true },
    );
  });

  afterEach(() => {
    clearMocks();
    vi.useRealTimers();
  });

  const syncStarts = (): number => calls.filter((c) => c === "sync_start").length;

  /**
   * Takes over the clock, mounts and lets the start-up sync finish. The fake clock still runs
   * with real time here, so the tests stay well clear of the interval's edge.
   */
  async function mountSynced(): Promise<ReturnType<typeof mount>> {
    vi.useFakeTimers({ toFake: ["Date"] });
    const mounted = mount();
    await vi.waitFor(() => {
      expect(syncStarts()).toBe(1);
    });
    await emit(EVENTS.SYNC_COMPLETE, {
      uploaded: 0,
      downloaded: 0,
      deleted_remote: 0,
      deleted_local: 0,
      conflicts: 0,
      errors: [],
    });
    expect(mounted.state.status()).toBe("success");
    return mounted;
  }

  // Android keeps the process alive, so "start" is mostly a return from the background
  it("syncs again when the app comes back after a while", async () => {
    const { state, dispose } = await mountSynced();

    vi.setSystemTime(Date.now() + RESUME_SYNC_INTERVAL_MS + 1000);
    state.resume();

    await vi.waitFor(() => {
      expect(syncStarts()).toBe(2);
    });
    dispose();
  });

  // Desktop reports every focus change, which can be seconds apart
  it("does not sync again when the app comes back right away", async () => {
    const { state, dispose } = await mountSynced();

    vi.setSystemTime(Date.now() + RESUME_SYNC_INTERVAL_MS / 2);
    state.resume();

    // The return looks at the login first. Only once that is done can "no sync" mean anything
    await vi.waitFor(() => {
      expect(calls.filter((c) => c === "has_sync_key")).toHaveLength(2);
    });
    expect(syncStarts()).toBe(1);
    dispose();
  });
});

describe("createSyncState a key lost while away", () => {
  let config: SyncConfig;

  beforeEach(() => {
    calls = [];
    config = { ...CONNECTED, auto_sync: true, sync_on_start: false };
    handlers = {
      get_sync_config: () => config,
      has_sync_key: () => true,
      sync_start: () => null,
    };
    mockCommands();
  });

  afterEach(() => {
    clearMocks();
  });

  const keyChecks = (): number => calls.filter((c) => c === "has_sync_key").length;

  async function mountConnected(): Promise<ReturnType<typeof mount>> {
    const mounted = mount();
    await vi.waitFor(() => {
      expect(keyChecks()).toBe(1);
    });
    expect(mounted.state.status()).toBe("idle");
    return mounted;
  }

  // The keyring is outside the app and can be emptied while it is away. Coming back is the
  // moment to look
  it("notices on return that the key is gone and says so once", async () => {
    const { state, dispose } = await mountConnected();
    handlers.has_sync_key = () => false;

    state.resume();

    await vi.waitFor(() => {
      expect(state.status()).toBe("no-key");
    });
    expect(state.alertVersion()).toBe(1);

    // Every return on desktop is a focus change. The mark at the foot stays; the toast does not
    state.resume();
    await vi.waitFor(() => {
      expect(keyChecks()).toBe(3);
    });
    expect(state.alertVersion()).toBe(1);
    dispose();
  });

  it("goes back to idle when the key is there again", async () => {
    const { state, dispose } = await mountConnected();
    handlers.has_sync_key = () => false;
    state.resume();
    await vi.waitFor(() => {
      expect(state.status()).toBe("no-key");
    });

    handlers.has_sync_key = () => true;
    state.resume();

    await vi.waitFor(() => {
      expect(state.status()).toBe("idle");
    });
    dispose();
  });

  // Someone who turned both switches off syncs by hand, and will meet the refusal there
  it("stays quiet when the user asked for no automatic sync", async () => {
    config.auto_sync = false;
    const { state, dispose } = await mountConnected();
    handlers.has_sync_key = () => false;

    state.resume();

    await vi.waitFor(() => {
      expect(state.status()).toBe("no-key");
    });
    expect(state.alertVersion()).toBe(0);
    dispose();
  });
});

describe("createSyncState another connection", () => {
  beforeEach(() => {
    calls = [];
    handlers = {
      get_sync_config: () => ({ ...CONNECTED, auto_sync: false, sync_on_start: false }),
      has_sync_key: () => true,
      sync_start: () => null,
    };
    mockWindows("main");
    mockIPC(
      (cmd) => {
        calls.push(cmd);
        return handlers[cmd]?.();
      },
      { shouldMockEvents: true },
    );
  });

  afterEach(() => {
    clearMocks();
  });

  const syncStarts = (): number => calls.filter((c) => c === "sync_start").length;

  async function mountReady(): Promise<ReturnType<typeof mount>> {
    const mounted = mount();
    await vi.waitFor(() => {
      expect(calls).toContain("has_sync_key");
    });
    return mounted;
  }

  // Whoever connects a bucket wants to see it work, whatever the switches say
  it("syncs at once when a bucket was connected", async () => {
    handlers.get_sync_config = () => ({ bucket_url: "", region: "", key_id: "" });
    const { state, dispose } = mount();
    await vi.waitFor(() => {
      expect(state.status()).toBe("needs-setup");
    });

    handlers.get_sync_config = () => ({ ...CONNECTED, auto_sync: false, sync_on_start: false });
    await vi.waitFor(async () => {
      await emit(EVENTS.SYNC_CONNECTION_CHANGED);
      expect(syncStarts()).toBe(1);
    });
    expect(state.status()).toBe("syncing");
    dispose();
  });

  it("falls quiet when the bucket was left", async () => {
    const { state, dispose } = await mountReady();

    handlers.get_sync_config = () => ({ bucket_url: "", region: "", key_id: "" });
    await vi.waitFor(async () => {
      await emit(EVENTS.SYNC_CONNECTION_CHANGED);
      expect(state.status()).toBe("needs-setup");
    });

    expect(state.alertVersion()).toBe(0);
    expect(syncStarts()).toBe(0);
    dispose();
  });

  // The key is on the device, only the bucket no longer takes it (revoked). Looking at the
  // device again finds nothing wrong, and lifting the block there would fail and alert on
  // every return
  it("keeps a key the bucket refused as unusable until the connection changes", async () => {
    handlers.get_sync_config = () => ({ ...CONNECTED, auto_sync: true, sync_on_start: false });
    const { state, dispose } = await mountReady();
    await vi.waitFor(async () => {
      await emit(EVENTS.SYNC_ERROR, { kind: "notAuthenticated", message: "refused" });
      expect(state.status()).toBe("no-key");
    });
    expect(state.alertVersion()).toBe(1);

    const looked = calls.filter((c) => c === "has_sync_key").length;
    state.resume();
    await vi.waitFor(() => {
      expect(calls.filter((c) => c === "has_sync_key").length).toBeGreaterThan(looked);
    });
    await Promise.resolve();
    expect(state.status()).toBe("no-key");
    expect(state.alertVersion()).toBe(1);

    await emit(EVENTS.SYNC_CONNECTION_CHANGED);
    await vi.waitFor(() => {
      expect(state.status()).toBe("syncing");
    });
    dispose();
  });
});

describe("createSyncState how far a long sync has come", () => {
  beforeEach(() => {
    calls = [];
    handlers = {
      get_sync_config: () => ({ ...CONNECTED, auto_sync: false, sync_on_start: false }),
      has_sync_key: () => true,
      sync_start: () => null,
    };
    mockWindows("main");
    mockIPC(
      (cmd) => {
        calls.push(cmd);
        return handlers[cmd]?.();
      },
      { shouldMockEvents: true },
    );
  });

  afterEach(() => {
    clearMocks();
    vi.useRealTimers();
  });

  async function startRound(): Promise<ReturnType<typeof mount>> {
    const mounted = mount();
    await vi.waitFor(() => {
      expect(calls).toContain("has_sync_key");
    });
    vi.useFakeTimers();
    await vi.advanceTimersByTimeAsync(0);
    await mounted.state.syncNow();
    return mounted;
  }

  // Most syncs are over before anyone could read a number. One that flashes by is noise
  it("says nothing of a sync that is over in a second", async () => {
    const { state, dispose } = await startRound();

    await emit(EVENTS.SYNC_PROGRESS, { done: 1, total: 300 });
    await vi.advanceTimersByTimeAsync(PROGRESS_AFTER_MS - 1);
    expect(state.progress()).toBeNull();

    await finishRound();
    await vi.advanceTimersByTimeAsync(PROGRESS_AFTER_MS);
    expect(state.progress()).toBeNull();
    dispose();
  });

  it("tells the numbers of one that takes longer, until it ends", async () => {
    const { state, dispose } = await startRound();

    await emit(EVENTS.SYNC_PROGRESS, { done: 40, total: 300 });
    await vi.advanceTimersByTimeAsync(PROGRESS_AFTER_MS);
    expect(state.progress()).toStrictEqual({ done: 40, total: 300 });
    await emit(EVENTS.SYNC_PROGRESS, { done: 120, total: 300 });
    expect(state.progress()).toStrictEqual({ done: 120, total: 300 });

    await finishRound();
    expect(state.progress()).toBeNull();
    dispose();
  });

  // The next round has read nothing yet, and the numbers of the one before are not its own
  it("starts the next round without the numbers of a failed one", async () => {
    const { state, dispose } = await startRound();
    await emit(EVENTS.SYNC_PROGRESS, { done: 40, total: 300 });
    await failRound();

    await state.syncNow();
    await vi.advanceTimersByTimeAsync(PROGRESS_AFTER_MS);

    expect(state.progress()).toBeNull();
    dispose();
  });
});

describe("createSyncState a sync asked for during a sync", () => {
  beforeEach(() => {
    calls = [];
    handlers = {
      get_sync_config: () => ({
        ...CONNECTED,
        auto_sync: true,
        // The start-up round is the running round here. Waiting for it is also how the
        // test knows the listeners are in place
        sync_on_start: true,
      }),
      has_sync_key: () => true,
      sync_start: () => null,
    };
    mockWindows("main");
    mockIPC(
      (cmd) => {
        const handler = handlers[cmd];
        if (!handler) {
          throw new Error(`unexpected command ${cmd}`);
        }
        calls.push(cmd);
        return handler();
      },
      { shouldMockEvents: true },
    );
  });

  afterEach(() => {
    clearMocks();
  });

  const syncStarts = (): number => calls.filter((c) => c === "sync_start").length;

  // A save that lands while a round is running used to be dropped: `syncNow` returned
  // and nothing came back for it until the next save or return. Leaving the app is the
  // case that hurts, since there is no next save
  it("runs one more round after the running one, for what came in meanwhile", async () => {
    const { state, dispose } = mount();
    await vi.waitFor(() => {
      expect(syncStarts()).toBe(1);
    });
    expect(state.status()).toBe("syncing");

    void state.syncNow();
    void state.syncNow();
    expect(syncStarts()).toBe(1);

    await finishRound();

    // Several asks fold into one rerun
    await vi.waitFor(() => {
      expect(syncStarts()).toBe(2);
    });
    await finishRound();
    expect(syncStarts()).toBe(2);
    dispose();
  });
});

describe("createSyncState a round that fails", () => {
  beforeEach(() => {
    calls = [];
    handlers = {
      get_sync_config: () => ({
        ...CONNECTED,
        auto_sync: true,
        // The start-up round is the one that fails
        sync_on_start: true,
      }),
      has_sync_key: () => true,
      // The command resolves however the round ends. Only the event says how
      sync_start: () => null,
    };
    mockWindows("main");
    mockIPC(
      (cmd) => {
        const handler = handlers[cmd];
        if (!handler) {
          throw new Error(`unexpected command ${cmd}`);
        }
        calls.push(cmd);
        return handler();
      },
      { shouldMockEvents: true },
    );
  });

  afterEach(() => {
    clearMocks();
  });

  const syncStarts = (): number => calls.filter((c) => c === "sync_start").length;

  // Told by the event and by the rejection as well, the failure raised two toasts
  it("raises the alert once", async () => {
    const { state, dispose } = mount();
    await vi.waitFor(() => {
      expect(syncStarts()).toBe(1);
    });

    await failRound();

    await vi.waitFor(() => {
      expect(state.status()).toBe("error");
    });
    expect(state.alertVersion()).toBe(1);
    dispose();
  });

  // On a train every save would raise a toast about something nobody can act on
  it("raises no alert when the server is out of reach", async () => {
    const { state, dispose } = mount();
    await vi.waitFor(() => {
      expect(syncStarts()).toBe(1);
    });

    await emit(EVENTS.SYNC_ERROR, { kind: "network", message: "Network error: dns" });

    await vi.waitFor(() => {
      expect(state.status()).toBe("offline");
    });
    expect(state.alertVersion()).toBe(0);
    dispose();
  });

  // A second telling that landed after the rerun had started marked the rerun as failed, and the
  // next ask then went to Rust while the rerun still held its guard
  it("leaves the rerun asked for meanwhile running", async () => {
    const { state, dispose } = mount();
    await vi.waitFor(() => {
      expect(syncStarts()).toBe(1);
    });
    void state.syncNow();

    await failRound();

    await vi.waitFor(() => {
      expect(syncStarts()).toBe(2);
    });
    expect(state.status()).toBe("syncing");
    void state.syncNow();
    expect(syncStarts()).toBe(2);
    dispose();
  });
});

describe("createSyncState when to sync", () => {
  let refusal: { kind: string } | null;

  beforeEach(() => {
    calls = [];
    refusal = null;
    handlers = {
      get_sync_config: () => ({ ...CONNECTED, auto_sync: false, sync_on_start: true }),
      has_sync_key: () => true,
      sync_start: () => null,
      save_sync_timing: () => {
        if (refusal) {
          throw Object.assign(new Error("core's words"), refusal);
        }
        return null;
      },
    };
    mockCommands();
  });

  afterEach(() => {
    clearMocks();
  });

  it("knows when the two switches are decided in a file it may not write", async () => {
    handlers.is_sync_config_editable = () => false;

    const { state, dispose } = mount();

    expect(state.timingFixed()).toBe(false);
    await vi.waitFor(() => {
      expect(state.timingFixed()).toBe(true);
    });
    dispose();
  });

  // The disk can be full. A switch that springs back without a word reads as a press that
  // was not felt
  it("says why a switch did not stay, until one does", async () => {
    const { state, dispose } = mount();
    await vi.waitFor(() => {
      expect(state.syncOnStart()).toBe(true);
    });
    refusal = { kind: "settingsFixed" };

    await state.setAutoSync(true);
    expect(state.autoSync()).toBe(false);
    expect(state.timingError()).toBe(t().sync.reasons.settingsFixed);

    await state.setSyncOnStart(false);
    expect(state.syncOnStart()).toBe(true);
    expect(state.timingError()).toBe(t().sync.reasons.settingsFixed);

    refusal = null;
    await state.setAutoSync(true);
    expect(state.autoSync()).toBe(true);
    expect(state.timingError()).toBe("");
    dispose();
  });
});

describe("createSyncState leaving the app", () => {
  let config: SyncConfig;

  beforeEach(() => {
    calls = [];
    config = { ...CONNECTED, auto_sync: true, sync_on_start: true };
    handlers = {
      get_sync_config: () => config,
      has_sync_key: () => true,
      sync_start: () => null,
      update_note_meta: () => null,
    };
    mockWindows("main");
    mockIPC(
      (cmd) => {
        const handler = handlers[cmd];
        if (!handler) {
          throw new Error(`unexpected command ${cmd}`);
        }
        calls.push(cmd);
        return handler();
      },
      { shouldMockEvents: true },
    );
  });

  afterEach(() => {
    clearMocks();
    localStorage.clear();
    vi.useRealTimers();
  });

  const syncStarts = (): number => calls.filter((c) => c === "sync_start").length;

  /** Mounts and lets the start-up round finish, so the listeners are in place and nothing is dirty */
  async function mountSettled(): Promise<ReturnType<typeof mount>> {
    const mounted = mount();
    await vi.waitFor(() => {
      expect(syncStarts()).toBe(1);
    });
    await finishRound();
    expect(mounted.state.status()).toBe("success");
    return mounted;
  }

  // The five-second timer after a save is a wait for the next keystroke. Leaving the app is
  // the end of the keystrokes, and on Android the process may be gone before the timer fires
  it("syncs at once when something was saved since the last round", async () => {
    const { state, dispose } = await mountSettled();
    vi.useFakeTimers();
    await save();

    state.leave();

    expect(syncStarts()).toBe(2);
    // The timer the save started does not add a third round
    await vi.advanceTimersByTimeAsync(AUTO_SYNC_DEBOUNCE_MS);
    expect(syncStarts()).toBe(2);
    dispose();
  });

  // Every switch of window on desktop is a leave. Without a save in between, nothing to send
  it("does nothing when nothing was saved", async () => {
    const { state, dispose } = await mountSettled();

    state.leave();

    expect(syncStarts()).toBe(1);
    dispose();
  });

  it("stays quiet while auto sync is off", async () => {
    config.auto_sync = false;
    const { state, dispose } = await mountSettled();
    await save();

    state.leave();

    expect(syncStarts()).toBe(1);
    dispose();
  });

  it("is clean again once the round that carried the save has finished", async () => {
    const { state, dispose } = await mountSettled();
    await save();
    state.leave();
    await finishRound();

    state.leave();

    expect(syncStarts()).toBe(2);
    dispose();
  });

  // The leave sync can be cut short by the OS. The return is the second chance, and the
  // once-a-minute rule is for returns with nothing to send
  it("syncs on return without waiting when something is still unsent", async () => {
    const { state, dispose } = await mountSettled();
    await save();

    state.resume();

    // The return looks at the login first, so the round starts a tick later
    await vi.waitFor(() => {
      expect(syncStarts()).toBe(2);
    });
    dispose();
  });

  // A round that failed sent nothing. Counting its start as the save's round left the save on
  // this device until the next one, for a user who asked for no sync on start
  it("sends on a later return what a failed round could not", async () => {
    const { state, dispose } = await mountSettled();
    config.sync_on_start = false;
    vi.useFakeTimers();
    await save();
    state.leave();
    await failRound();
    expect(syncStarts()).toBe(2);

    await vi.advanceTimersByTimeAsync(RESUME_SYNC_INTERVAL_MS);
    state.resume();
    await vi.advanceTimersByTimeAsync(0);

    expect(syncStarts()).toBe(3);
    dispose();
  });

  // The round ran, but the file it left behind may be the one that was saved
  it("does not take a round that left a file behind as having sent the save", async () => {
    const { state, dispose } = await mountSettled();
    config.sync_on_start = false;
    vi.useFakeTimers();
    await save();
    state.leave();
    await emit(EVENTS.SYNC_COMPLETE, {
      uploaded: 0,
      downloaded: 0,
      deleted_remote: 0,
      deleted_local: 0,
      conflicts: 0,
      errors: [{ kind: "unsafe_key", key: "../20260101_000000.md" }],
    });

    await vi.advanceTimersByTimeAsync(RESUME_SYNC_INTERVAL_MS);
    state.leave();

    expect(syncStarts()).toBe(3);
    dispose();
  });

  it("sends at once when the network is back", async () => {
    const { state, dispose } = await mountSettled();
    await save();
    state.leave();
    await failRound();
    expect(syncStarts()).toBe(2);

    globalThis.dispatchEvent(new Event("online"));

    expect(syncStarts()).toBe(3);
    dispose();
  });

  // The details promise it, and a device that only reads has no save to bring the round
  it("runs again the round that found no network, with nothing unsent", async () => {
    config.auto_sync = false;
    const { state, dispose } = await mountSettled();
    await state.syncNow();
    await emit(EVENTS.SYNC_ERROR, { kind: "network", message: "Network error: dns" });
    expect(state.status()).toBe("offline");

    globalThis.dispatchEvent(new Event("online"));

    expect(syncStarts()).toBe(3);
    dispose();
  });

  it("does nothing on a network that comes back with nothing to do", async () => {
    const { dispose } = await mountSettled();

    globalThis.dispatchEvent(new Event("online"));

    expect(syncStarts()).toBe(1);
    dispose();
  });

  // Android ends a process it has put away. What was written out of reach is then known to
  // nobody: the next launch has no save of its own to bring a round
  it("sends at the next launch what the last one could not", async () => {
    const { dispose } = await mountSettled();
    config.sync_on_start = false;
    await save();
    await failRound();
    dispose();
    calls = [];

    const next = mount();

    await vi.waitFor(() => {
      expect(syncStarts()).toBe(1);
    });
    next.dispose();
  });

  // The keyring can take its time at launch. A round started meanwhile would end before
  // anyone listens, and the state would read "syncing" from then on
  it("starts no round for a network that comes back before it can hear one end", async () => {
    localStorage.setItem("sync-unsent", "1");
    config.sync_on_start = false;
    const answer = Promise.withResolvers<boolean>();
    handlers.has_sync_key = () => answer.promise;
    const { state, dispose } = mount();
    await vi.waitFor(() => {
      expect(calls).toContain("has_sync_key");
    });

    globalThis.dispatchEvent(new Event("online"));
    expect(syncStarts()).toBe(0);

    answer.resolve(true);
    await vi.waitFor(() => {
      expect(syncStarts()).toBe(1);
    });
    await finishRound();
    expect(state.status()).toBe("success");
    dispose();
  });

  it("starts clean once everything was sent", async () => {
    const { state, dispose } = await mountSettled();
    config.sync_on_start = false;
    await save();
    state.leave();
    await finishRound();
    dispose();
    calls = [];

    vi.useFakeTimers();
    const next = mount();
    // The first round starts after the last listener is in place
    await vi.advanceTimersByTimeAsync(0);

    expect(calls).toContain("has_sync_key");
    expect(syncStarts()).toBe(0);
    next.dispose();
  });

  // Every switch of window on desktop is a leave and a return. Trying on each would ask a
  // server that is down every few seconds, with a toast every time
  it("does not hurry a save that a round has just failed to send", async () => {
    const { state, dispose } = await mountSettled();
    config.sync_on_start = false;
    await save();
    state.leave();
    await failRound();

    state.leave();
    state.resume();
    await vi.waitFor(() => {
      expect(calls.filter((c) => c === "has_sync_key")).toHaveLength(2);
    });

    expect(syncStarts()).toBe(2);
    dispose();
  });
});

describe("createSyncState refreshing the screens after a round", () => {
  beforeEach(() => {
    calls = [];
    handlers = {
      get_sync_config: () => ({
        ...CONNECTED,
        auto_sync: false,
        // The start-up round is the one whose result is looked at
        sync_on_start: true,
      }),
      has_sync_key: () => true,
      sync_start: () => null,
    };
    mockWindows("main");
    mockIPC(
      (cmd) => {
        const handler = handlers[cmd];
        if (!handler) {
          throw new Error(`unexpected command ${cmd}`);
        }
        calls.push(cmd);
        return handler();
      },
      { shouldMockEvents: true },
    );
  });

  afterEach(() => {
    clearMocks();
  });

  /** Mounts, lets the start-up round end with `result`, and counts the refreshes it asked for */
  async function refreshesAfter(result: Partial<SyncResultPayload>): Promise<number> {
    calls = [];
    let refreshes = 0;
    const { dispose } = mount(() => {
      refreshes += 1;
    });
    await vi.waitFor(() => {
      expect(calls).toContain("sync_start");
    });
    await emit(EVENTS.SYNC_COMPLETE, {
      uploaded: 0,
      downloaded: 0,
      deleted_remote: 0,
      deleted_local: 0,
      conflicts: 0,
      errors: [],
      ...result,
    });
    dispose();
    return refreshes;
  }

  it("refreshes after a round that wrote here", async () => {
    await expect(refreshesAfter({ downloaded: 1 })).resolves.toBe(1);
    await expect(refreshesAfter({ deleted_local: 1 })).resolves.toBe(1);
  });

  // With auto sync on, every capture brings a round five seconds later that only sends it. A
  // refresh rereads every day file and every note, and redraws whatever shows them
  it("leaves the screens alone after a round that left data/ as it was", async () => {
    await expect(refreshesAfter({})).resolves.toBe(0);
    await expect(refreshesAfter({ uploaded: 2, deleted_remote: 1 })).resolves.toBe(0);
    // Local wins a conflict. The other side's copy goes to conflicts/, which no screen reads
    await expect(refreshesAfter({ uploaded: 1, conflicts: 1 })).resolves.toBe(0);
  });

  // One file that could not be written does not undo the ones that were
  it("refreshes after a round that wrote here and also reported a failure", async () => {
    const refreshes = await refreshesAfter({
      downloaded: 3,
      errors: [{ kind: "write_failed", key: "notes/a.md", detail: "disk full" }],
    });

    expect(refreshes).toBe(1);
  });
});
