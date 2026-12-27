import type { Version } from "./commands";
import { formatDayLine } from "./day-labels";
import { t } from "./i18n";

/**
 * The message of the version core commits just before a restore. It is a fixed spelling
 * written into the file, so it is translated only when it is displayed.
 */
const BEFORE_RESTORE = "before restore";

export interface VersionRow {
  version: Version;
  /** The version number. The oldest version is 1. */
  number: number;
}

/** Numbers versions held newest first. */
export function numberVersions(versions: readonly Version[]): VersionRow[] {
  return versions.map((version, index) => ({ version, number: versions.length - index }));
}

/**
 * What is said after "version 3": when it was committed, in the words a day has everywhere, and
 * the one line it carries if it has one. The time is sliced as the local time where it was written
 * (the same as `note-meta.ts`).
 */
export function versionAside(version: Version, today: Date): string {
  const day = formatDayLine(version.time.slice(0, 10), today);
  const message = version.message === BEFORE_RESTORE ? t().codex.beforeRestore : version.message;
  return [day, version.time.slice(11, 16), message].filter(Boolean).join(" ");
}

/** The number of whole days from `time` to `now`. 0 means today. */
export function daysSince(time: string, now: Date): number {
  const then = new Date(time).getTime();
  if (Number.isNaN(then)) {
    return 0;
  }
  return Math.max(0, Math.floor((now.getTime() - then) / 86_400_000));
}
