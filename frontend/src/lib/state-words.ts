import { t } from "./i18n";
import type { SaveStatus } from "./note-session";
import type { SyncStatus } from "./sync";

/** How things stand: everything landed, something is on its way, or something failed. */
type StateTone = "ok" | "busy" | "failed";

/**
 * Folds the save and the sync into one of three tones. A failure wins over work in flight,
 * because it is the only one that asks for anything. `needs-setup` is not a failure:
 * a device that never asked for sync would otherwise be said to fail forever. Neither is `offline`: it
 * passes without the user, and until then the sync is still to come.
 */
export function stateTone(save: SaveStatus, sync: SyncStatus): StateTone {
  if (save === "failed" || sync === "error" || sync === "no-key") {
    return "failed";
  }
  if (save === "saving" || sync === "syncing" || sync === "offline") {
    return "busy";
  }
  return "ok";
}

/** The sync half of the status in words. Empty where there is nothing to say yet. */
export function syncLine(sync: SyncStatus): string {
  switch (sync) {
    case "syncing": {
      return t().sync.syncing;
    }
    case "error": {
      return t().sync.failed;
    }
    case "offline": {
      return t().sync.offline;
    }
    case "no-key": {
      return t().sync.noKey;
    }
    case "needs-setup": {
      // This device keeps everything to itself: no sync to speak of
      return "";
    }
    default: {
      // success, and idle (set up, nothing in flight): the details say the same
      return t().sync.synced;
    }
  }
}

/** The save half, for the details. */
export function saveLine(status: SaveStatus, at: string): string {
  switch (status) {
    case "saving": {
      return t().common.saving;
    }
    case "failed": {
      return t().status.saveFailed;
    }
    case "saved":
    case "savedAt": {
      return t().notes.savedAt(at);
    }
    default: {
      return "";
    }
  }
}

/**
 * What failed, in words, or an empty string. It is all the page itself says of the state
 * (`FootLine`): while everything is kept there is nothing to do, so nothing is drawn. The save
 * comes first, because words that did not land are lost sooner than words that did not travel.
 */
export function faultWords(save: SaveStatus, sync: SyncStatus): string {
  if (stateTone(save, sync) !== "failed") {
    return "";
  }
  return save === "failed" ? t().status.saveFailed : syncLine(sync);
}

/**
 * The whole state in one line, for the last row of a wide window's board. The time is the save's:
 * it is the half that changes while you write.
 */
export function stateWords(save: { status: SaveStatus; at: string }, sync: SyncStatus): string {
  const tone = stateTone(save.status, sync);
  if (tone === "failed") {
    return faultWords(save.status, sync);
  }
  if (tone === "busy") {
    return sync === "offline" ? t().sync.offline : t().status.busy;
  }
  const kept = sync === "needs-setup" ? t().common.saved : t().status.ok;
  const landed = save.status === "savedAt" || save.status === "saved";
  return landed ? `${kept} ${save.at}` : kept;
}
