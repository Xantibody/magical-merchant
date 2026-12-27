import { createMemo, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useNavigate } from "@solidjs/router";
import PickRows from "./PickRows";
import { t } from "../lib/i18n";
import type { PickRow } from "../lib/pick";
import { CONNECTION_ROUTE } from "../lib/routes";
import { formatRelativeTime } from "../lib/sync";
import type { SyncState, SyncStatus } from "../lib/sync";

interface SyncDetailsProps {
  sync: SyncState;
  onClose: () => void;
}

/**
 * What the sync says of itself. `needs-setup` is a device never set up (quiet, local only);
 * `no-key` is one that was connected and has no key that works, which is a stop the user asked
 * not to have; `offline` is one that cannot reach the bucket for now.
 */
function titleOf(status: SyncStatus): string {
  const labels = t().sync;
  switch (status) {
    case "syncing": {
      return labels.syncing;
    }
    case "error": {
      return labels.failed;
    }
    case "needs-setup": {
      return labels.notSyncing;
    }
    case "offline": {
      return labels.offline;
    }
    case "no-key": {
      return labels.noKey;
    }
    default: {
      return labels.synced;
    }
  }
}

/** What happens next, for the states that need saying so. */
function bodyOf(status: SyncStatus): string {
  const labels = t().sync;
  switch (status) {
    case "needs-setup": {
      return labels.localOnly;
    }
    case "no-key": {
      return labels.noKeyBody;
    }
    case "offline": {
      return labels.offlineBody;
    }
    default: {
      return "";
    }
  }
}

export default function SyncDetails(props: SyncDetailsProps): JSX.Element {
  const navigate = useNavigate();
  const status = (): SyncStatus => props.sync.status();

  const title = (): string => {
    const read = props.sync.progress();
    return read ? t().sync.reading(read.done, read.total) : titleOf(status());
  };

  /** The last round did not get through, so there is a reason to show and a retry to offer. */
  const stopped = (): boolean => status() === "error" || status() === "offline";

  const openConnection = (): void => {
    props.onClose();
    navigate(CONNECTION_ROUTE);
  };

  const rows = createMemo((): PickRow[] => {
    if (status() === "needs-setup") {
      return [{ id: "bucket", label: t().settings.connect, run: openConnection }];
    }
    const { sync } = props;
    return [
      {
        id: "auto",
        label: t().sync.autoSync,
        on: sync.autoSync(),
        disabled: sync.timingFixed(),
        run: () => {
          void sync.setAutoSync(!sync.autoSync());
        },
      },
      {
        id: "start",
        label: t().sync.syncOnStart,
        on: sync.syncOnStart(),
        disabled: sync.timingFixed(),
        run: () => {
          void sync.setSyncOnStart(!sync.syncOnStart());
        },
      },
      status() === "no-key"
        ? { id: "bucket", label: t().sync.reconnect, run: openConnection }
        : {
            id: "now",
            label: stopped() ? t().common.retry : t().sync.now,
            run: () => {
              props.onClose();
              void sync.syncNow();
            },
          },
      ...(status() === "no-key"
        ? []
        : [{ id: "bucket", label: t().settings.bucket, run: openConnection }]),
    ];
  });

  return (
    <>
      <p
        class="sheet-line"
        data-tone={status() === "error" || status() === "no-key" ? "danger" : undefined}
      >
        {title()}
      </p>
      <Show when={bodyOf(status())}>{(body) => <p class="sheet-line">{body()}</p>}</Show>
      {/* The reason for the failure is not reworded: the returned text is shown as it is */}
      <Show when={stopped() && props.sync.message()}>
        {(message) => <pre class="sheet-line sheet-reason">{message()}</pre>}
      </Show>
      <Show when={props.sync.lastSyncedAt()}>
        {(at) => (
          <p class="sheet-line">{t().sync.lastSync(formatRelativeTime(at(), new Date()))}</p>
        )}
      </Show>
      <PickRows rows={rows()} />
      <Show when={props.sync.timingFixed()}>
        <p class="sheet-line">{t().sync.timingFixed}</p>
      </Show>
      <Show when={props.sync.timingError()}>
        {(reason) => (
          <p class="sheet-line" data-tone="danger">
            {reason()}
          </p>
        )}
      </Show>
    </>
  );
}
