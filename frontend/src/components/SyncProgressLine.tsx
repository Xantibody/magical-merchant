import { Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { t } from "../lib/i18n";
import type { SyncProgress } from "../lib/sync-status";

/**
 * How far a long sync has come, at the top edge of the window: a thin line and the same in
 * words. No other place says that a sync is under way unless it is asked, and for a sync of a
 * second that is enough; a device that was away for months reads for longer than that, and has to
 * say so by itself.
 * Nothing under it is blocked, so the page is written on as usual.
 */
export default function SyncProgressLine(props: { progress: SyncProgress | null }): JSX.Element {
  return (
    <Show when={props.progress}>
      {(read) => {
        const words = (): string => t().sync.reading(read().done, read().total);
        return (
          <div
            class="sync-progress"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={read().total}
            aria-valuenow={read().done}
            aria-valuetext={words()}
            aria-label={t().header.sync}
          >
            <span
              class="sync-progress-line"
              style={{ transform: `scaleX(${read().done / read().total})` }}
            />
            <span class="sync-progress-words" aria-hidden="true">
              {words()}
            </span>
          </div>
        );
      }}
    </Show>
  );
}
