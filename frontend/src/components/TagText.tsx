import { For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { noteLinkFile, splitNoteLinks } from "../lib/note-link";
import type { NoteLinkSegment } from "../lib/note-link";
import { splitTagged } from "../lib/tags";
import GlyphText from "./GlyphText";

interface TagTextProps {
  text: string;
  /** What each `[[ID]]` is called. A link it does not name stays as it was written. */
  noteTitles?: ReadonlyMap<string, string>;
  /** The words are read rather than pressed whole, so a link in them is a stop for Tab of its own. */
  linksPressed?: boolean;
}

function Tagged(props: { text: string }): JSX.Element {
  return (
    <GlyphText
      text={props.text}
      plain={(text) => (
        <For each={splitTagged(text)}>
          {(part) => (part.tag ? <span class="tag-inline">{part.text}</span> : part.text)}
        </For>
      )}
    />
  );
}

/**
 * Print the body as it is, colour only the `#tag` words, replace `:name:` with the registered
 * image, and read `[[ID]]` as the title of the Note it points at.
 *
 * Listing them apart from the body prints the same word twice and takes space. Shown
 * where they were written, what the tag was put on is read along with it.
 *
 * Glyphs are cut first because the `#` test does not treat `:` as a word break: written
 * run together as `:236p:#fgc`, it still reads as both an image and a tag.
 */
export default function TagText(props: TagTextProps): JSX.Element {
  const titleOf = (part: NoteLinkSegment): string | undefined =>
    part.id === null ? undefined : props.noteTitles?.get(part.id);
  return (
    <For each={splitNoteLinks(props.text)}>
      {(part) => (
        <Show when={titleOf(part)} fallback={<Tagged text={part.text} />}>
          {(title) => (
            <span
              class="note-link"
              data-file={noteLinkFile(part.id ?? "")}
              role={props.linksPressed ? "link" : undefined}
              tabindex={props.linksPressed ? 0 : undefined}
            >
              {part.alias ?? title()}
            </span>
          )}
        </Show>
      )}
    </For>
  );
}
