import { isPreservedEmptyLine } from "./preserved-empty-line";

/**
 * The marks around words, in pairs or halves: an excerpt may cut one off. Beside a `/` two stars
 * are a glob.
 */
const INLINE_MARKS = /(?<!\/)\*\*(?!\/)|~~|`/gu;

const LINK = /!?\[(?<words>[^[\]]*)\]\((?:[^()\s]|\\[()])+\)/gu;

/** What the editor writes before a character that Markdown would read. */
const ESCAPE = /\\(?=[!-/:-@[-`{-~])/gu;

const FENCE = /^\s*(?:`{3,}|~{3,})/u;

/** The words between the marks of Markdown, for a place that draws none. */
export function plainWords(text: string): string {
  return text.replaceAll(LINK, "$<words>").replaceAll(INLINE_MARKS, "").replaceAll(ESCAPE, "");
}

/** A line as the words it shows: neither the marks around them nor the one it begins with. */
export function plainLine(line: string): string {
  return plainWords(line.replace(/^\s*(?:[-*+]\s+(?:\[[ x]\]\s+)?|>\s*|#{1,6}\s+)/iu, "")).trim();
}

/**
 * What a record without a heading is called: its first line, as the words it shows. A fence is not
 * a line of it, and the one after a fence is code, which has no marks of Markdown.
 */
export function titleLine(text: string): string {
  let inCode = false;
  // Milkdown saves an empty line as a <br /> line. The title skips those too
  for (const line of text.split("\n")) {
    if (FENCE.test(line)) {
      inCode = !inCode;
    } else if (line.trim() && !isPreservedEmptyLine(line)) {
      return inCode ? line.trim() : plainLine(line);
    }
  }
  return "";
}
