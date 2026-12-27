import { For, Show } from "solid-js";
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
  /** Said under the title, for a note whose tags are part of what is being asked. */
  tags?: string[];
  /** Said in place of the body when there is no such note. */
  missing?: string;
  /** What the row at the foot offers after "close". */
  words?: PickRow[];
  onClose: () => void;
}

/**
 * A note raised over the page to be read and put away: the one a link points at (`LinkPeek.tsx`),
 * or the one a template would make today. It is drawn as it will be when it is opened.
 */
export default function NotePeek(props: NotePeekProps): JSX.Element {
  const title = (): string => props.title || t().notes.untitled;
  return (
    <FootSheet label={title()} full words={props.words} onClose={() => props.onClose()}>
      <article class="note-peek">
        <h2 class="note-peek-title">{title()}</h2>
        <Show when={props.tags?.length}>
          <p class="sheet-words note-peek-tags">
            <For each={props.tags}>{(tag) => <span>#{tag}</span>}</For>
          </p>
        </Show>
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
