import type { MilkdownPlugin } from "@milkdown/kit/ctx";
import { remarkCjkFriendlyPlugin } from "@milkdown/kit/preset/commonmark";
import { $remark } from "@milkdown/kit/utils";
import { cjkMarkRun } from "./cjk-emphasis";

const TILDE = 126;

// micromark is not a direct dependency, so the part of its tokenizer read here is written out
interface Run {
  _open?: boolean;
  _close?: boolean;
}
interface Tokenizing {
  previous: number | null;
  events: ["enter" | "exit", Run, unknown][];
}
type Step = (code: number | null) => unknown;
interface Construct {
  tokenize: (this: Tokenizing, effects: unknown, ok: Step, nok: Step) => Step;
}
interface MarkdownExtension {
  text?: Partial<Record<number, Construct | Construct[]>>;
}

/** A character code as the tokenizer hands it: null is the end, and the negative ones are spaces. */
const letter = (code: number | null): string =>
  code === null || code < 0 ? "" : String.fromCodePoint(code);

/** `~~` as GFM reads it, and also where it touches Japanese brackets and stops. */
function besideCjk(construct: Construct): Construct {
  return {
    ...construct,
    tokenize(effects, ok, nok) {
      const before = letter(this.previous);
      return construct.tokenize.call(
        this,
        effects,
        (code) => {
          const run = this.events.at(-1)?.[1];
          if (run) {
            const { _open: opens, _close: closes } = run;
            const { open, close } = cjkMarkRun(before, letter(code));
            Object.assign(run, { _open: opens || open, _close: closes || close });
          }
          return ok(code);
        },
        nok,
      );
    },
  };
}

/** Milkdown's own plugin for this stops at `*` and `_`. */
const remarkCjkStrikethrough = $remark(
  "cjkStrikethrough",
  () =>
    function cjkStrikethrough() {
      const { micromarkExtensions = [] } = this.data() as {
        micromarkExtensions?: MarkdownExtension[];
      };
      for (const { text } of micromarkExtensions) {
        const constructs = text?.[TILDE];
        if (text && constructs) {
          text[TILDE] = [constructs].flat().map((construct) => besideCjk(construct));
        }
      }
    },
);

/**
 * Bold, italics and strikethrough that touch Japanese brackets and stops, read as the viewer
 * reads them (`cjk-emphasis-markdown.ts`) and written back without turning the letters beside
 * them into `&#x306F;`. It goes after gfm, whose `~~` it widens.
 */
export const cjkEmphasisPlugins: MilkdownPlugin[] = [
  remarkCjkFriendlyPlugin,
  remarkCjkStrikethrough,
].flat();
