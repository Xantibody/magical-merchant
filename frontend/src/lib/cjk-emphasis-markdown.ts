import type { MarkdownIt } from "markdown-it";
import { cjkMarkRun } from "./cjk-emphasis";

/**
 * The markdown-it plugin that lets a mark touch Japanese brackets and stops (`cjkMarkRun`).
 *
 * `_` stays as CommonMark has it: it never splits a word, and Japanese does not say where one ends.
 */
export function cjkEmphasisPlugin(md: MarkdownIt): void {
  md.inline.State = class extends md.inline.State {
    override scanDelims(start: number, canSplitWord: boolean) {
      const run = super.scanDelims(start, canSplitWord);
      if (!canSplitWord) {
        return run;
      }
      const end = start + run.length;
      // Two units to a side: a kanji may lie outside the BMP
      const before = /.$/su.exec(this.src.slice(Math.max(0, start - 2), start));
      const after = /^./su.exec(this.src.slice(end, end + 2));
      const { open, close } = cjkMarkRun(before?.[0] ?? "", after?.[0] ?? "");
      return { ...run, can_open: run.can_open || open, can_close: run.can_close || close };
    }
  };
}
