import { createMemo, Match, Show, Switch } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useNavigate } from "@solidjs/router";
import Icon from "./Icon";
import type { IconName } from "./Icon";
import { t } from "../lib/i18n";
import { formatRelativeTime } from "../lib/sync";
import type { SyncState } from "../lib/sync";
import { settingsPage } from "../lib/routes";

interface SyncPopoverProps {
  sync: SyncState;
  onClose: () => void;
  /** What sits above the sync details: the save and the open note. */
  children?: JSX.Element;
  /** The last row of the details: the way around without a key (`StatusLinks`). */
  foot?: JSX.Element;
}

/**
 * The six states that decide the look and wording. The detailed sync breakdown stays out.
 * `local` is a device never set up (quiet, local only); `no-key` is one that was connected
 * and has no key that works, which is a stop the user asked not to have; `offline` is one
 * that cannot reach the bucket for now.
 */
type Face = "synced" | "syncing" | "local" | "offline" | "no-key" | "failed";

const FACE_ICONS: Record<Face, IconName> = {
  synced: "cloud-check",
  syncing: "cloud-arrow-up",
  local: "cloud-slash",
  offline: "cloud-slash",
  "no-key": "cloud-warning",
  failed: "cloud-warning",
};

function faceTitle(face: Face): string {
  const labels = t().sync;
  return {
    synced: labels.synced,
    syncing: labels.syncing,
    local: labels.notSyncing,
    offline: labels.offline,
    "no-key": labels.noKey,
    failed: labels.failed,
  }[face];
}

export default function SyncPopover(props: SyncPopoverProps): JSX.Element {
  const navigate = useNavigate();

  const face = createMemo<Face>(() => {
    switch (props.sync.status()) {
      case "syncing": {
        return "syncing";
      }
      case "error": {
        return "failed";
      }
      case "needs-setup": {
        return "local";
      }
      case "offline": {
        return "offline";
      }
      case "no-key": {
        return "no-key";
      }
      default: {
        return "synced";
      }
    }
  });

  const title = (): string => {
    const read = props.sync.progress();
    return read ? t().sync.reading(read.done, read.total) : faceTitle(face());
  };

  /** The last round did not get through, so there is a reason to show and a retry to offer. */
  const stopped = (): boolean => face() === "failed" || face() === "offline";

  const openSyncSettings = (): void => {
    props.onClose();
    navigate(settingsPage("sync"));
  };

  return (
    <div class="popover sync-popover" data-face={face()}>
      {props.children}

      <div class="sync-popover-head">
        <Icon name={FACE_ICONS[face()]} size={16} />
        <span class="sync-popover-title">{title()}</span>
      </div>

      <Show when={face() === "local"}>
        <p class="sync-popover-body">{t().sync.localOnly}</p>
      </Show>
      <Show when={face() === "no-key"}>
        <p class="sync-popover-body">{t().sync.noKeyBody}</p>
      </Show>

      <Show when={face() === "offline"}>
        <p class="sync-popover-body">{t().sync.offlineBody}</p>
      </Show>

      {/* The reason for the failure is not reworded: the returned text is shown as it is */}
      <Show when={stopped() && props.sync.message()}>
        {(message) => <pre class="sync-popover-error">{message()}</pre>}
      </Show>

      <Show when={props.sync.lastSyncedAt()}>
        {(at) => (
          <p class="sync-popover-detail">
            {t().sync.lastSync(formatRelativeTime(at(), new Date()))}
          </p>
        )}
      </Show>

      <Show when={face() !== "local"}>
        <label class="sync-popover-toggle">
          <span>{t().sync.autoSync}</span>
          <input
            type="checkbox"
            checked={props.sync.autoSync()}
            disabled={props.sync.timingFixed()}
            onChange={(e) => {
              void props.sync.setAutoSync(e.currentTarget.checked);
            }}
          />
          <span class="switch" aria-hidden="true" />
        </label>
        <label class="sync-popover-toggle">
          <span>{t().sync.syncOnStart}</span>
          <input
            type="checkbox"
            checked={props.sync.syncOnStart()}
            disabled={props.sync.timingFixed()}
            onChange={(e) => {
              void props.sync.setSyncOnStart(e.currentTarget.checked);
            }}
          />
          <span class="switch" aria-hidden="true" />
        </label>
        <Show when={props.sync.timingFixed()}>
          <p class="sync-popover-body">{t().sync.timingFixed}</p>
        </Show>
        <Show when={props.sync.timingError()}>
          {(reason) => <p class="sync-popover-body">{reason()}</p>}
        </Show>
      </Show>

      <div class="sync-popover-actions">
        <Switch
          fallback={
            <button
              type="button"
              class={stopped() ? "button-secondary" : "link-button"}
              onClick={() => {
                props.onClose();
                void props.sync.syncNow();
              }}
            >
              {stopped() ? t().common.retry : t().sync.now}
            </button>
          }
        >
          <Match when={face() === "local"}>
            <button type="button" class="link-button" onClick={openSyncSettings}>
              {t().sync.openSettings}
            </button>
          </Match>
          <Match when={face() === "no-key"}>
            <button type="button" class="button-secondary" onClick={openSyncSettings}>
              {t().sync.reconnect}
            </button>
          </Match>
        </Switch>
      </div>

      <Show when={props.foot}>
        <div class="sync-popover-foot">{props.foot}</div>
      </Show>
    </div>
  );
}
