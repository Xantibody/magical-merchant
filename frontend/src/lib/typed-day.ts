/**
 * A day typed as numbers. A date is asked for the way it is said, `8/3` or `0803`, so the search
 * field reads those as days and no calendar has to be paged through.
 *
 * Pure functions; the date comes in as an argument, as in `search-condition.ts`.
 */

import { toIsoDate } from "./day-labels";

export interface DayRange {
  from: string;
  to: string;
}

/** A day of the month, with or without its year: 2026/8/3, 8-3, or with the Japanese marks. */
const WITH_MARKS = /^(?:(?<year>\d{4})[/.\-年])?(?<month>\d{1,2})[/.\-月](?<date>\d{1,2})日?$/u;
/** The digits alone: 803, 0803, 20260803. Three digits are one of the month and two of the day. */
const DIGITS = /^(?<year>\d{4})?(?<month>\d{1,2})(?<date>\d{2})$/u;
/** A month: 2026/8, 2026-08, 202608, or its number with the mark. A bare 8 is too short. */
const MONTH =
  /^(?:(?<year>\d{4})(?:[/.\-年](?<month>\d{1,2})月?|(?<packed>\d{2}))|(?<alone>\d{1,2})月)$/u;

/** How far back a day with no year may lie: a leap day skips at most eight years. */
const YEARS_BACK = 8;

function dayOf(year: number, month: number, date: number): Date | null {
  const found = new Date(year, month - 1, date);
  // The Date constructor rolls 2/30 over into March; such a day is not one
  return found.getMonth() === month - 1 && found.getDate() === date ? found : null;
}

/** The latest one not in the future: what was written is behind us. */
function latest(today: Date, inYear: (year: number) => Date | null): Date | null {
  for (let back = 0; back <= YEARS_BACK; back += 1) {
    const found = inYear(today.getFullYear() - back);
    if (found && found <= today) {
      return found;
    }
  }
  return null;
}

function typedMonth(typed: string, today: Date): DayRange | null {
  const { year, month, packed, alone } = MONTH.exec(typed)?.groups ?? {};
  const wanted = Number(month ?? packed ?? alone);
  const first = year
    ? dayOf(Number(year), wanted, 1)
    : latest(today, (one) => dayOf(one, wanted, 1));
  if (!first) {
    return null;
  }
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0);
  return { from: toIsoDate(first), to: toIsoDate(last) };
}

/** The days `typed` names when it is a date and nothing else, or `null` when it is a word. */
export function typedDays(typed: string, today: Date): DayRange | null {
  // The full-width digits and slash of a Japanese keyboard are the same day
  const plain = typed.normalize("NFKC").trim();
  const { year, month, date } = (WITH_MARKS.exec(plain) ?? DIGITS.exec(plain))?.groups ?? {};
  const found = year
    ? dayOf(Number(year), Number(month), Number(date))
    : latest(today, (one) => dayOf(one, Number(month), Number(date)));
  if (found) {
    const iso = toIsoDate(found);
    return { from: iso, to: iso };
  }
  return typedMonth(plain, today);
}
