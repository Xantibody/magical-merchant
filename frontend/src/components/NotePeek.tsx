import { For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import FootSheet from "./FootSheet";
import MarkdownPreview from "./MarkdownPreview";
import { glyphs } from "../lib/glyphs";
import { t } from "../lib/i18n";
import type { PickRow } from "../lib/pick";
import { plainWords } from "../lib/plain-line";
import { useShell } from "../lib/shell";
import { tagAt } from "../lib/tag-press";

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
  const shell = useShell();
  const title = (): string => plainWords(props.title) || t().notes.untitled;
  return (
    <FootSheet label={title()} full words={props.words} onClose={() => props.onClose()}>
      <div
        class="note-peek"
        role="presentation"
        onClick={(e) => {
          const tag = tagAt(e);
          if (tag) {
            shell.findTag(tag);
          }
        }}
      >
        <h2 class="note-peek-title">{title()}</h2>
        <Show when={props.tags?.length}>
          <p class="sheet-words note-peek-tags">
            <For each={props.tags}>
              {(tag) => (
                <button type="button" class="sheet-word" onClick={() => shell.findTag(tag)}>
                  #{tag}
                </button>
              )}
            </For>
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
      </div>
    </FootSheet>
  );
}
