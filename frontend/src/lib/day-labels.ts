import { t } from "./i18n";

/** Reads `YYYY-MM-DD` as a local date, not UTC. */
export function parseIsoDate(iso: string): Date | null {
  const match = /^(?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2})$/u.exec(iso);
  if (!match) {
    return null;
  }
  const { year, month, day } = match.groups ?? {};
  return new Date(Number(year), Number(month) - 1, Number(day));
}

export function toIsoDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Difference in calendar days. The time of day is ignored. */
export function daysBetween(from: Date, to: Date): number {
  const a = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  const b = new Date(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

/** Heading of a day group. Returns the heading word and the date placed under it separately. */
export function formatDayHeading(iso: string, today: Date): { label: string; date: string } {
  const date = parseIsoDate(iso);
  if (!date) {
    return { label: iso, date: "" };
  }
  const day = t().day.monthDay(date.getMonth() + 1, date.getDate());
  const weekday = t().day.weekdays[date.getDay()];
  const diff = daysBetween(date, today);

  if (diff === 0) {
    return { label: t().day.today, date: `${day} ${weekday}` };
  }
  if (diff === 1) {
    return { label: t().day.yesterday, date: `${day} ${weekday}` };
  }
  // From here on "N days ago" needs counting to understand. Promote the date to the heading.
  return { label: day, date: weekday };
}

/**
 * A day in one short line, for a phone's list where the day is all that is said besides the
 * words: today and yesterday by name, any other by its date. The year is said only when it is
 * not this one.
 */
export function formatDayLine(iso: string, today: Date): string {
  const date = parseIsoDate(iso);
  if (!date) {
    return iso;
  }
  const diff = daysBetween(date, today);
  if (diff === 0) {
    return t().day.today;
  }
  if (diff === 1) {
    return t().day.yesterday;
  }
  const year = date.getFullYear();
  return t().day.shortDate(
    date.getMonth() + 1,
    date.getDate(),
    date.getDay(),
    year === today.getFullYear() ? undefined : year,
  );
}

/** The month a note was made in, the heading a phone's list groups by. The year as above. */
export function formatMonthLine(iso: string, today: Date): string {
  const date = parseIsoDate(iso);
  if (!date) {
    return t().day.noDate;
  }
  const year = date.getFullYear();
  return year === today.getFullYear()
    ? t().day.month(date.getMonth())
    : t().calendar.monthTitle(year, date.getMonth());
}

/** Clock reading. "21:40" */
export function formatClock(date: Date): string {
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${hours}:${minutes}`;
}

/** Short date on the second line of lists and search results. "08/04" */
export function formatMonthDay(iso: string): string {
  return iso.slice(5).replace("-", "/");
}

/** The Monday a day's week starts on. "2026-08-10" */
export function weekStart(today: Date): string {
  // getDay(): Sunday is 0. Map it to a Monday start
  const sinceMonday = (today.getDay() + 6) % 7;
  return toIsoDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() - sinceMonday));
}

/** The same date a year back. A 29 February lands on 1 March, which is what Date does with it. */
export function yearAgoDate(today: Date): string {
  return toIsoDate(new Date(today.getFullYear() - 1, today.getMonth(), today.getDate()));
}
