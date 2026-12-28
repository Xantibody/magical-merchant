import { networkLabel, sourceLabel } from "./parse-scrawl";
import type { DeviceContext } from "./parse-scrawl";

/** Looks up the place name for a coordinate. undefined while it is not resolved yet. */
export type PlaceLookup = (location: { latitude: number; longitude: number }) => string | undefined;

/** 4 decimal places is about 11 m. The raw record, shown only when no place name resolved. */
const COORDINATE_DIGITS = 4;

/**
 * The recorded place. Shows the place name when it is known, the coordinates until then.
 *
 * What the record keeps is the coordinates; the place name is only a readable paraphrase. Writing
 * it back into the end-of-line JSON would make where you were depend on the geocoder's luck.
 */
function placeLabel(ctx: DeviceContext, nameOf?: PlaceLookup): string | undefined {
  if (!ctx.location) {
    return undefined;
  }
  const { latitude, longitude } = ctx.location;
  return (
    nameOf?.(ctx.location) ??
    `${latitude.toFixed(COORDINATE_DIGITS)}, ${longitude.toFixed(COORDINATE_DIGITS)}`
  );
}

/** `12:34:56` is how it is kept; a person reads the minutes. */
const CLOCK_LENGTH = 5;

/**
 * Everything a record kept besides its words, in one line for a list that shows none of it
 * until the record is pressed. What tells records apart when reading back comes first (when,
 * where, how it came in); the state the phone was in follows.
 */
export function openedMeta(
  time: string,
  context: DeviceContext | null,
  nameOf?: PlaceLookup,
): string {
  const kept = context
    ? [
        placeLabel(context, nameOf),
        context.s && sourceLabel(context.s),
        context.os_version ? `${context.os} ${context.os_version}` : context.os,
        context.network_type && networkLabel(context.network_type),
        context.battery !== undefined && `${context.battery}%`,
      ]
    : [];
  return [time.slice(0, CLOCK_LENGTH), ...kept].filter(Boolean).join(" · ");
}
