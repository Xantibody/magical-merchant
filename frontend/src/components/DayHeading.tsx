import type { JSX } from "@solidjs/web";
import { formatDayLine } from "../lib/day-labels";

/** The day over its records, wherever records are listed: one short line, and nothing counted. */
export default function DayHeading(props: { date: string; today: Date }): JSX.Element {
  return (
    <header class="day-heading">
      <h2 class="day-heading-label">{formatDayLine(props.date, props.today)}</h2>
    </header>
  );
}
