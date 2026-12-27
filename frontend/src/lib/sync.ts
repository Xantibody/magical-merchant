import { createSignal, onSettled } from "solid-js";
import type { Accessor } from "solid-js";
import { listen } from "@tauri-apps/api/event";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { onLocalMutation, typedInvoke } from "./commands";
import { EVENTS } from "./events";
import { t } from "./i18n";
import {
  describeSyncError,
  describeSyncResult,
  syncErrorKind,
  syncErrorText,
  unreadSettingsText,
  wroteHere,
} from "./sync-status";
import type { SyncProgress, SyncResultPayload } from "./sync-status";

export type SyncStatus =
  | "idle"
  | "syncing"
  | "success"
  | "error"
  | "offline"
  | "needs-setup"
  | "no-key";

/** Gather up a burst of autosaves (1s debounce) before syncing. */
export const AUTO_SYNC_DEBOUNCE_MS = 5000;

/**
 * The least time between two syncs started by coming back to the app. Desktop reports every
 * focus change, and switching windows every few seconds must not become a sync each time.
 */
export const RESUME_SYNC_INTERVAL_MS = 60_000;

/** A sync is only worth a count on the screen once it has lasted this long. */
export const PROGRESS_AFTER_MS = 1000;

export interface SyncState {
  status: Accessor<SyncStatus>;
  message: Accessor<string>;
  /** How far the running sync has come, once it has lasted long enough to be worth saying. */
  progress: Accessor<SyncProgress | null>;
  lastSyncedAt: Accessor<Date | null>;
  autoSync: Accessor<boolean>;
  setAutoSync: (on: boolean) => Promise<void>;
  syncNow: () => Promise<void>;
  syncOnStart: Accessor<boolean>;
  setSyncOnStart: (on: boolean) => Promise<void>;
  /** Why the last switch of the two did not stay. Empty once one does. */
  timingError: Accessor<string>;
  /** The two are decided in a file the app may not write, as on a device Nix sets up. */
  timingFixed: Accessor<boolean>;
  /** The app came back to the foreground. Syncs when the setting asks for it. */
  resume: () => void;
  /** The user is leaving the app. Syncs at once if something was saved since the last round. */
  leave: () => void;
  /** Goes up each time a round stops in a way the user has to hear about. */
  alertVersion: Accessor<number>;
}

/** What the toast says when a round stops. The reason itself stays in the status details. */
export function syncAlertText(status: SyncStatus): string {
  if (status === "no-key") {
    return t().sync.noKey;
  }
  return status === "needs-setup" ? t().sync.notConfigured : t().sync.failed;
}

/** "2 minutes ago". Seconds only flicker right after a sync, so they are not shown. */
export function formatRelativeTime(from: Date, now: Date): string {
  const minutes = Math.floor((now.getTime() - from.getTime()) / 60_000);
  if (minutes < 1) {
    return t().sync.justNow;
  }
  if (minutes < 60) {
    return t().sync.minutesAgo(minutes);
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return t().sync.hoursAgo(hours);
  }
  return t().sync.daysAgo(Math.floor(hours / 24));
}

/**
 * Kept on this device while it holds something no round has sent. The mark in memory dies with
 * the process, and Android ends one it has put away, so the next launch reads it from here.
 */
const UNSENT_KEY = "sync-unsent";

function wasUnsent(): boolean {
  try {
    return localStorage.getItem(UNSENT_KEY) !== null;
  } catch {
    // A device where localStorage is unavailable starts as it would without the mark
    return false;
  }
}

function rememberUnsent(unsent: boolean): void {
  try {
    if (unsent) {
      localStorage.setItem(UNSENT_KEY, "1");
    } else {
      localStorage.removeItem(UNSENT_KEY);
    }
  } catch {
    // Quota exceeded, or unavailable. The mark in memory still serves this launch
  }
}

/** What decides whether a round runs. */
interface Decided {
  status: SyncStatus;
  autoSync: boolean;
  syncOnStart: boolean;
}

export function createSyncState(onSynced: () => void): SyncState {
  const atFirst: Decided = { status: "idle", autoSync: false, syncOnStart: false };
  const [shown, show] = createSignal(atFirst);
  const [message, setMessage] = createSignal("");
  const [lastSyncedAt, setLastSyncedAt] = createSignal<Date | null>(null);
  const [alertVersion, setAlertVersion] = createSignal(0);

  // What a round is decided on. The signal is for the screen: a read right after a write still
  // gives the old value, and one event can end a round and start the next in the same breath
  let now = atFirst;
  const decide = (part: Partial<Decided>): void => {
    now = { ...now, ...part };
    show(now);
  };
  const setStatus = (status: SyncStatus): void => decide({ status });

  const unlisteners: UnlistenFn[] = [];

  /** Not set up, or set up without a key that works: a round could only fail. */
  const cannotSync = (): boolean => now.status === "needs-setup" || now.status === "no-key";

  /**
   * The bucket refused the key this device holds. Only another connection mends that: looking
   * at the device again finds the key where it was.
   */
  let keyRefused = false;

  /** Whether this launch has already said that a device asked to sync has nothing to sync with. */
  let toldNoBucket = false;

  /**
   * No key that works: found out at launch, on a return, or from a round the bucket refused.
   * The alert fires once per episode, on the way in. Every return on desktop is a focus
   * change, and repeating it on each would be nagging; the mark at the foot stays in between.
   * A device with both switches off syncs by hand and meets the refusal there, so it is not told
   */
  const enterNoKey = (text: string): void => {
    const fresh = now.status !== "no-key";
    setStatus("no-key");
    setMessage(text);
    if (fresh && (now.autoSync || now.syncOnStart)) {
      setAlertVersion((v) => v + 1);
    }
  };

  const checkReadiness = async (): Promise<void> => {
    try {
      const config = await typedInvoke("get_sync_config");
      decide({ autoSync: config.auto_sync, syncOnStart: config.sync_on_start });
      if (!config.bucket_url) {
        setStatus("needs-setup");
        setMessage(t().sync.notConfigured);
        // Leaving a bucket turns both off, so one that is on asked for sync and gets none:
        // the device was set up when sync still went through another server
        if ((config.auto_sync || config.sync_on_start) && !toldNoBucket) {
          toldNoBucket = true;
          setAlertVersion((v) => v + 1);
        }
        return;
      }
      if (!(await typedInvoke("has_sync_key"))) {
        enterNoKey(t().sync.noKey);
        return;
      }
      // Ready. What the last round said (success, error) stays on show; only a block is lifted
      if (cannotSync() && !keyRefused) {
        setStatus("idle");
        setMessage("");
      }
    } catch (error) {
      const unread = unreadSettingsText(error);
      if (unread) {
        setStatus("error");
        setMessage(unread);
        return;
      }
      setStatus("needs-setup");
      setMessage(t().sync.notConfigured);
    }
  };

  // When the last round started, whatever started it. `resume` counts its interval from here
  let lastStartedAt = Number.NEGATIVE_INFINITY;
  // When something was last written on this device. What an earlier launch left unsent counts
  // as written now
  let dirtiedAt = wasUnsent() ? Date.now() : Number.NEGATIVE_INFINITY;
  // The start of the round that has what was written before it: the one running, or the last
  // that succeeded. A round that fails gives the place back to the one before it
  let carriedAt = Number.NEGATIVE_INFINITY;
  let carriedBefore = Number.NEGATIVE_INFINITY;
  const unsent = (): boolean => dirtiedAt > carriedAt;
  // Whether a leave or a return sends what is unsent now. A fresh save goes at once. One that a
  // round has already failed to send waits out the interval: every switch of window on desktop
  // is a leave and a return, and a server that is down would be asked, and told of, each time
  const sendDue = (): boolean =>
    unsent() &&
    (dirtiedAt > lastStartedAt || Date.now() - lastStartedAt >= RESUME_SYNC_INTERVAL_MS);

  // A busy retry happens only once per round. The other side can be stuck holding the lock,
  // and retrying unconditionally would keep hammering it forever
  let busyRetried = false;

  const applyError = (err: unknown): void => {
    carriedAt = carriedBefore;
    const ui = describeSyncError(err);
    if (ui.status === "no-key") {
      keyRefused = true;
      enterNoKey(ui.message);
      return;
    }
    setStatus(ui.status);
    setMessage(ui.message);

    // Another process was simply mid-sync. Dropping it here would leave what was saved
    // unsent until the next manual sync
    if (syncErrorKind(err) === "busy") {
      if (!busyRetried) {
        busyRetried = true;
        // applyError, scheduleAutoSync, syncNow and applyError form a ring, so one of them
        // has to be called from before its definition
        // oxlint-disable-next-line no-use-before-define
        scheduleAutoSync();
      }
      return;
    }

    // No alert for a result that only returns to idle
    if (ui.status === "error" || ui.status === "needs-setup") {
      setAlertVersion((v) => v + 1);
    }
  };

  // The count is kept from the first report on and shown only once the round has lasted
  const [read, setRead] = createSignal<SyncProgress | null>(null);
  const [lasting, setLasting] = createSignal(false);
  let lastingTimer: ReturnType<typeof setTimeout> | undefined;
  const progress = (): SyncProgress | null => (lasting() ? read() : null);

  const forgetProgress = (): void => {
    clearTimeout(lastingTimer);
    setLasting(false);
    setRead(null);
  };

  // A sync asked for while one is running. Dropping it lost whatever was saved during the
  // round until the next save or return, and leaving the app has no next save. Several
  // asks fold into one more round, run when the current one ends
  let rerunRequested = false;

  const roundEnded = (): void => {
    forgetProgress();
    if (rerunRequested) {
      rerunRequested = false;
      // syncNow and roundEnded call each other, so one is named before it is defined
      // oxlint-disable-next-line no-use-before-define
      void syncNow();
    }
  };

  const syncNow = async (): Promise<void> => {
    if (now.status === "syncing") {
      rerunRequested = true;
      return;
    }
    lastStartedAt = Date.now();
    carriedBefore = carriedAt;
    carriedAt = lastStartedAt;
    setStatus("syncing");
    setMessage(t().sync.syncing);
    lastingTimer = setTimeout(() => setLasting(true), PROGRESS_AFTER_MS);
    try {
      await typedInvoke("sync_start");
      // A round that ran, failed or not, is applied through the sync-complete / sync-error events
    } catch (error) {
      // No round ran (a round was already running in Rust), so no event will follow
      applyError(error);
      roundEnded();
    }
  };

  let autoSyncTimer: ReturnType<typeof setTimeout> | undefined;
  const scheduleAutoSync = (): void => {
    if (!now.autoSync || cannotSync()) {
      return;
    }
    if (autoSyncTimer) {
      clearTimeout(autoSyncTimer);
    }
    autoSyncTimer = setTimeout(() => {
      void syncNow();
    }, AUTO_SYNC_DEBOUNCE_MS);
  };

  /**
   * The sync a start or a return brings: for what is still unsent, since the leave sync can be
   * cut short by the OS or fail, and the return is its second chance; otherwise when the
   * setting asks for it and not too soon.
   */
  const syncIfAsked = (): void => {
    if (cannotSync()) {
      return;
    }
    if (sendDue() && now.autoSync) {
      void syncNow();
      return;
    }
    if (!now.syncOnStart) {
      return;
    }
    if (Date.now() - lastStartedAt < RESUME_SYNC_INTERVAL_MS) {
      return;
    }
    void syncNow();
  };

  const resume = (): void => {
    void (async () => {
      // The settings and the keyring can change while the app is away. Nothing else looks at
      // them until a round fails, so the return is where they are looked at: two local calls,
      // no network, and no interval, unlike the sync. A round in flight proved them a moment ago
      if (now.status !== "syncing") {
        await checkReadiness();
      }
      syncIfAsked();
    })();
  };

  // The timer after a save waits for the next keystroke. Leaving the app is the end of the
  // keystrokes, and on Android the process may be gone before the timer fires. Every switch
  // of window on desktop is a leave too, so it does nothing when nothing was saved
  const leave = (): void => {
    if (!now.autoSync || cannotSync() || !sendDue()) {
      return;
    }
    if (autoSyncTimer) {
      clearTimeout(autoSyncTimer);
      autoSyncTimer = undefined;
    }
    void syncNow();
  };

  // The network is back. No interval here: it is news about the one thing the last round lacked.
  // An offline round is run again even with nothing unsent, since somebody asked for it
  const online = (): void => {
    if (cannotSync()) {
      return;
    }
    if (now.status === "offline" || (unsent() && now.autoSync)) {
      void syncNow();
    }
  };

  const [timingFixed, setTimingFixed] = createSignal(false);
  const checkTiming = async (): Promise<void> => {
    try {
      setTimingFixed(!(await typedInvoke("is_sync_config_editable")));
    } catch {
      // The switches stay as they are, and a press that cannot be saved says why
    }
  };

  const start = async (): Promise<void> => {
    void checkTiming();
    await checkReadiness();

    unlisteners.push(
      onLocalMutation(() => {
        dirtiedAt = Date.now();
        rememberUnsent(true);
        scheduleAutoSync();
      }),
      await listen<SyncResultPayload>(EVENTS.SYNC_COMPLETE, (e) => {
        const ui = describeSyncResult(e.payload);
        setStatus(ui.status);
        setMessage(ui.message);
        keyRefused = false;
        if (ui.status === "success") {
          // A round finished, so hitting busy again may retry once more
          busyRetried = false;
          setLastSyncedAt(new Date());
          // A save that landed during the round is newer than its start and stays unsent
          rememberUnsent(unsent());
        } else {
          // Some file did not make it, so the save may be the one left behind
          carriedAt = carriedBefore;
          setAlertVersion((v) => v + 1);
        }
        // A refresh rereads every record on screen, and auto sync brings a send-only round after
        // every save. A round with a failed file still wrote the others. The engine's repairs
        // under the lock go uncounted. They run before the rounds, on what was there at start or
        // what an earlier run brought down, so their result shows at the next refresh. A stale
        // screen cannot overwrite a body meanwhile, since every write carries the revision it read
        if (wroteHere(e.payload)) {
          onSynced();
        }
        roundEnded();
      }),
      await listen<unknown>(EVENTS.SYNC_ERROR, (e) => {
        applyError(e.payload);
        roundEnded();
      }),
      await listen<SyncProgress>(EVENTS.SYNC_PROGRESS, (e) => {
        setRead(e.payload);
      }),
      // Whoever connects a bucket wants to see it work, whatever the two switches say
      await listen(EVENTS.SYNC_CONNECTION_CHANGED, () => {
        void (async () => {
          keyRefused = false;
          await checkReadiness();
          if (!cannotSync()) {
            await syncNow();
          }
        })();
      }),
    );
    // Only now: a round started before the listeners are in place could end unheard
    globalThis.addEventListener("online", online);
    syncIfAsked();
  };

  onSettled(() => {
    void start();
    return () => {
      globalThis.removeEventListener("online", online);
      clearTimeout(lastingTimer);
      if (autoSyncTimer) {
        clearTimeout(autoSyncTimer);
      }
      for (const unlisten of unlisteners) {
        unlisten();
      }
    };
  });

  const [timingError, setTimingError] = createSignal("");
  const saveTiming = async (putBack: () => void): Promise<void> => {
    const { autoSync, syncOnStart } = now;
    try {
      await typedInvoke("save_sync_timing", { autoSync, syncOnStart });
      setTimingError("");
    } catch (error) {
      // If it cannot be saved, put the on-screen state back too
      putBack();
      setTimingError(syncErrorText(error));
    }
  };

  const setAutoSync = (on: boolean): Promise<void> => {
    decide({ autoSync: on });
    return saveTiming(() => decide({ autoSync: !on }));
  };

  const setSyncOnStart = (on: boolean): Promise<void> => {
    decide({ syncOnStart: on });
    return saveTiming(() => decide({ syncOnStart: !on }));
  };

  return {
    status: () => shown().status,
    message,
    progress,
    lastSyncedAt,
    autoSync: () => shown().autoSync,
    setAutoSync,
    syncNow,
    syncOnStart: () => shown().syncOnStart,
    setSyncOnStart,
    timingError,
    timingFixed,
    resume,
    leave,
    alertVersion,
  };
}
