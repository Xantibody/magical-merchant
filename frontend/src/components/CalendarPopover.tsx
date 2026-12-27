import { createSignal, createMemo, For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import Icon from "./Icon";
import {
  buildMonthGrid,
  formatMonthTitle,
  shiftMonth,
  weekdayLabels,
  summarizeDay,
} from "../lib/calendar";
import type { DaySummary } from "../lib/calendar";
import { toIsoDate } from "../lib/day-labels";
import { t } from "../lib/i18n";
import { getNetworkIcon } from "../lib/parse-scrawl";
import type { DeviceContext } from "../lib/parse-scrawl";

interface CalendarPopoverProps {
  /** Days that have records (`YYYY-MM-DD`). Shown in bold. */
  recordedDates: string[];
  /** The contexts of the selected day. Used for the summary. */
  contextsFor: (iso: string) => (DeviceContext | null)[];
  onPick: (iso: string) => void;
}

export default function CalendarPopover(props: CalendarPopoverProps): JSX.Element {
  const today = new Date();
  const [year, setYear] = createSignal(today.getFullYear());
  const [month, setMonth] = createSignal(today.getMonth());
  const [picked, setPicked] = createSignal(toIsoDate(today));

  const todayIso = toIsoDate(today);
  const recorded = createMemo(() => new Set(props.recordedDates));
  const grid = createMemo(() => buildMonthGrid(year(), month()));
  const summary = createMemo<DaySummary>(() => summarizeDay(props.contextsFor(picked())));

  const step = (delta: number): void => {
    const [nextYear, nextMonth] = shiftMonth(year(), month(), delta);
    setYear(nextYear);
    setMonth(nextMonth);
  };

  const pickedLabel = createMemo(() => {
    const [, m, d] = picked().split("-");
    return t().calendar.monthDay(Number(m), Number(d));
  });

  return (
    <div class="popover calendar-popover">
      <div class="calendar-header">
        <button
          type="button"
          class="icon-button"
          aria-label={t().calendar.prevMonth}
          onClick={() => step(-1)}
        >
          <Icon name="caret-left" size={14} />
        </button>
        <span class="calendar-title">{formatMonthTitle(year(), month())}</span>
        <button
          type="button"
          class="icon-button"
          aria-label={t().calendar.nextMonth}
          onClick={() => step(1)}
        >
          <Icon name="caret-right" size={14} />
        </button>
      </div>

      <div class="calendar-grid">
        <For each={weekdayLabels()}>{(label) => <span class="calendar-weekday">{label}</span>}</For>
        <For each={grid()}>
          {(cell) => (
            <button
              type="button"
              class={[
                "calendar-day",
                {
                  "calendar-day--outside": !cell.inMonth,
                  "calendar-day--recorded": recorded().has(cell.iso),
                  "calendar-day--today": cell.iso === todayIso,
                  "calendar-day--picked": cell.iso === picked(),
                },
              ]}
              onClick={() => {
                setPicked(cell.iso);
                props.onPick(cell.iso);
              }}
            >
              {cell.day}
            </button>
          )}
        </For>
      </div>

      <div class="calendar-summary">
        <span class="calendar-summary-title">
          {pickedLabel()} — {t().scrawl.entryCount(summary().count)}
        </span>
        <Show when={summary().count > 0}>
          <span class="calendar-summary-row">
            <Show when={summary().located}>
              <span class="calendar-summary-item">
                <Icon name="map-pin" size={13} />
                {summary().located}
              </span>
            </Show>
            <For each={summary().networks}>
              {(network) => (
                <Show when={getNetworkIcon({ network_type: network.label } as DeviceContext)}>
                  {(icon) => (
                    <span class="calendar-summary-item">
                      <Icon name={icon()} size={13} />
                      {network.count}
                    </span>
                  )}
                </Show>
              )}
            </For>
            <For each={summary().devices}>
              {(device) => (
                <span class="calendar-summary-item">
                  <Icon name={device.label === "android" ? "device-mobile" : "laptop"} size={13} />
                  {device.count}
                </span>
              )}
            </For>
          </span>
        </Show>
      </div>
    </div>
  );
}
