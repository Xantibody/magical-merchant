import { messages } from "./i18n";
import type { Messages } from "./i18n";

/** What a row is called in one language: the words drawn, and what else is typed for them. */
interface Called {
  name: string;
  typed: readonly string[];
}

/**
 * The whole line being one `/word`. The full-width slash is what a Japanese keyboard gives while
 * the IME is on. A space ends it, so a line that begins with a path stays a line.
 */
const SLASH_LINE = /^[/／](?<word>\S*)$/u;

/** What follows the `/`, in one width and one case. Undefined where the line is no such word. */
export function slashWord(line: string): string | undefined {
  return SLASH_LINE.exec(line)?.groups?.word.normalize("NFKC").toLowerCase();
}

/**
 * A row's names in every language, whichever the screen is in: the hand types the word it knows,
 * and that is not always the one that is drawn.
 */
export function calledIn(read: (table: Messages) => Called): Called[] {
  return Object.values(messages).map((table) => read(table));
}

/**
 * Whether `word` is the start of what a row is called. A name in Japanese has no spaces to start
 * after, so there any part of it does.
 */
export function answers(word: string, called: readonly Called[]): boolean {
  const ascii = /^[!-~]*$/u.test(word);
  return called.some(
    ({ name, typed }) =>
      [...name.toLowerCase().split(" "), ...typed].some((one) => one.startsWith(word)) ||
      (!ascii && name.includes(word)),
  );
}

/**
 * The word that finds a row, where the name drawn is not the one a hand would type after a `/`: in
 * Japanese a table is found by `table`. Typing it on is what narrows the list.
 *
 * AIDEV-NOTE: the rows were numbered once, and a digit picked one. Nobody reads ten numbers to
 * save three letters, and a row's number changed with what was typed.
 */
export function wordFor(id: string, name: string): string | undefined {
  return answers(id, [{ name, typed: [] }]) ? undefined : id;
}
