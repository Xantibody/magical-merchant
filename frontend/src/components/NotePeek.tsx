import { Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import FootSheet from "./FootSheet";
import MarkdownPreview from "./MarkdownPreview";
import { glyphs } from "../lib/glyphs";
import { t } from "../lib/i18n";
import type { PickRow } from "../lib/pick";

interface NotePeekProps {
  title: string;
  /** The body, without its title line. */
  source: string;
  noteTitles: ReadonlyMap<string, string>;
  /** Said in place of the body when there is no such note. */
  missing?: string;
  /** What the row at the foot offers after "close". */
  words?: PickRow[];
  onClose: () => void;
}

/**
 * A note raised over the page to be read and put away, drawn as it will be when it is opened: the
 * one a link points at (`LinkPeek.tsx`).
 */
export default function NotePeek(props: NotePeekProps): JSX.Element {
  const title = (): string => props.title || t().notes.untitled;
  return (
    <FootSheet label={title()} full words={props.words} onClose={() => props.onClose()}>
      <article class="note-peek">
        <h2 class="note-peek-title">{title()}</h2>
        <Show
          when={props.missing}
          fallback={
            <MarkdownPreview
              source={props.source}
              noteTitles={props.noteTitles}
              glyphs={glyphs()}
            />
          }
        >
          {(missing) => <p class="sheet-line">{missing()}</p>}
        </Show>
      </article>
    </FootSheet>
  );
}
