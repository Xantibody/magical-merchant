/** A letter, a bracket or a stop of Japanese, Chinese or Korean, full-width forms included. */
const CJK =
  /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Hangul}\p{scx=Bopomofo}\u3000-\u303F\uFF00-\uFFEF]/u;

/** What a run of marks (`**`, `*`, `~~`) may do, by the characters on its two sides. */
interface MarkRun {
  open: boolean;
  close: boolean;
}

/**
 * What CommonMark forgets about a mark: beside a Japanese character it opens before anything but a
 * space, and closes after anything but one.
 *
 * CommonMark tells the two ends apart by the spaces between words, so `**「太字」**です` has no end
 * and its asterisks are read as asterisks. The viewer and the editor both add this to what they
 * already allow, so that a Note says the same in both. `before` and `after` are one character
 * each, empty at the ends of the text.
 */
export function cjkMarkRun(before: string, after: string): MarkRun {
  const cjk = CJK.test(before) || CJK.test(after);
  return { open: cjk && after.trim() !== "", close: cjk && before.trim() !== "" };
}
