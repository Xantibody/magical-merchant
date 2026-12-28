/**
 * What a template would make today.
 *
 * The real resolution is done by core (`domain/templates/variables.rs`), on creation. What lives
 * here is a copy that shows a template as it is being written, before it is saved. The file that
 * gets saved never passes through these functions.
 */

import { locale as currentLocale, t } from "./i18n";
import type { Locale } from "./i18n";
import { dropExamples } from "./template-examples";

const WEEKDAYS: Record<Locale, string[]> = {
  ja: ["日", "月", "火", "水", "木", "金", "土"],
  en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
};

const pad = (n: number): string => String(n).padStart(2, "0");

/** The same tokens as core's `format_stamp`. */
export function formatStamp(date: Date, pattern: string): string {
  return pattern
    .replaceAll("YYYY", String(date.getFullYear()))
    .replaceAll("MM", pad(date.getMonth() + 1))
    .replaceAll("DD", pad(date.getDate()))
    .replaceAll("HH", pad(date.getHours()))
    .replaceAll("mm", pad(date.getMinutes()))
    .replaceAll("ss", pad(date.getSeconds()));
}

const DEFAULT_DATE = "YYYY-MM-DD";
const DEFAULT_TIME = "HH:mm";

/** A `{{prev}}` token, spaces allowed inside the braces as core allows them. */
const PREV = /\{\{\s*prev\s*\}\}/u;

const PLACEHOLDER = /\{\{(?<inner>[^}]*)\}\}/gu;

/**
 * Resolves the variables of one line. An unknown variable is left as written: a
 * person who misspelled it would only notice that it "vanished", which core avoids
 * for the same reason.
 */
export function resolveLine(line: string, now: Date, locale: Locale, prev = ""): string {
  return line.replaceAll(PLACEHOLDER, (raw, inner: string) => {
    const at = inner.indexOf(":");
    const name = (at === -1 ? inner : inner.slice(0, at)).trim();
    const arg = at === -1 ? "" : inner.slice(at + 1).trim();

    if (name === "date") {
      return formatStamp(now, arg || DEFAULT_DATE);
    }
    if (name === "time") {
      return formatStamp(now, arg || DEFAULT_TIME);
    }
    if (name === "weekday") {
      return WEEKDAYS[locale][now.getDay()] ?? "";
    }
    if (name === "prev") {
      return prev;
    }
    return raw;
  });
}

/**
 * The whole body, title line included, as core writes it: the example blocks go, and without a
 * previous note so does every line that would link to it. `prev` is the `[[ID]]` link to the
 * note last made from this template.
 */
export function resolveBody(body: string, now: Date, locale: Locale, prev?: string): string {
  return dropExamples(body)
    .split("\n")
    .filter((line) => prev !== undefined || !PREV.test(line))
    .map((line) => resolveLine(line, now, locale, prev))
    .join("\n");
}

/** Splits text into variable and non-variable runs, for highlighting. */
export interface TextRun {
  text: string;
  variable: boolean;
}

export function splitVariables(text: string): TextRun[] {
  const runs: TextRun[] = [];
  let at = 0;
  for (const match of text.matchAll(/\{\{[^}]*\}\}/gu)) {
    const start = match.index;
    if (start > at) {
      runs.push({ text: text.slice(at, start), variable: false });
    }
    runs.push({ text: match[0], variable: true });
    at = start + match[0].length;
  }
  if (at < text.length) {
    runs.push({ text: text.slice(at), variable: false });
  }
  return runs;
}

export interface TemplateVar {
  /** The string inserted at the cursor. */
  token: string;
  /** Its name. A function so it redraws after a language switch. */
  label: () => string;
  /** What it becomes: today's value, or what happens to its line. */
  hint: () => string;
}

const today = (token: string) => (): string => resolveLine(token, new Date(), currentLocale());

/** The month, for a tag that groups the notes of one, and the day. */
const MONTH = "{{date:YYYY-MM}}";
const DAY = "{{date}}";

/** The variables a template's tag is offered before the tags already in use. */
export const TEMPLATE_TAGS: readonly string[] = [MONTH, DAY];

/** The variables core resolves, in the order they are offered. */
export const TEMPLATE_VARS: readonly TemplateVar[] = [
  { token: DAY, label: () => t().templates.varDate, hint: today(DAY) },
  { token: MONTH, label: () => t().templates.varMonth, hint: today(MONTH) },
  { token: "{{time}}", label: () => t().templates.varTime, hint: today("{{time}}") },
  { token: "{{weekday}}", label: () => t().templates.varWeekday, hint: today("{{weekday}}") },
  {
    token: "{{prev}}",
    label: () => t().templates.varPrev,
    hint: () => t().templates.varPrevHint,
  },
  // The only variable that never becomes a value. It marks the line below it as
  // "an example that is not written into the note"; its job is dropping the line,
  // not resolving (`core/src/domain/templates/variables.rs`)
  {
    token: "{{eg}}",
    label: () => t().templates.varExample,
    hint: () => t().templates.varExampleHint,
  },
];
