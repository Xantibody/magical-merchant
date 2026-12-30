import { createMemo, For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { noteLinkFile, splitNoteLinks } from "../lib/note-link";
import { matchInLabel } from "../lib/snippet-highlight";
import type { SnippetParts } from "../lib/snippet-highlight";
import { splitTagged } from "../lib/tags";
import GlyphText from "./GlyphText";

interface TagTextProps {
  text: string;
  /** What each `[[ID]]` is called. A link it does not name stays as it was written. */
  noteTitles?: ReadonlyMap<string, string>;
  /** The words are read rather than pressed whole, so a link in them is a stop for Tab of its own. */
  linksPressed?: boolean;
  /** Where in `text` the word looked for stands: it is drawn with a line under it. */
  found?: { start: number; end: number };
}

/** A stretch of the text as it is read: plain words, or a link under the title it points at. */
interface Piece {
  words: string;
  /** The Note a link points at. */
  file?: string;
  /** `words` around what was looked for, when it reaches in here. */
  found?: SnippetParts;
}

function piecesOf(props: TagTextProps): Piece[] {
  const { text, found, noteTitles } = props;
  const word = found && text.slice(found.start, found.end);
  let end = 0;
  return splitNoteLinks(text).map((part) => {
    const start = end;
    end += part.text.length;
    const reached = found !== undefined && found.start < end && found.end > start;
    const title = part.id === null ? undefined : noteTitles?.get(part.id);
    if (part.id === null || !title) {
      const from = Math.max((found?.start ?? 0) - start, 0);
      const to = Math.min((found?.end ?? 0) - start, part.text.length);
      return {
        words: part.text,
        found: reached
          ? {
              before: part.text.slice(0, from),
              match: part.text.slice(from, to),
              after: part.text.slice(to),
            }
          : undefined,
      };
    }
    const words = part.alias ?? title;
    return {
      words,
      file: noteLinkFile(part.id),
      // It can have been found by what is not on screen (the ID, a word it is not read as): then
      // the link is what was found
      found: reached
        ? (matchInLabel(words, word ?? "") ?? { before: "", match: words, after: "" })
        : undefined,
    };
  });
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

/** A tag or a shortcode the word cuts through stays text: the stored text is what was searched. */
function Words(props: { piece: Piece }): JSX.Element {
  return (
    <Show when={props.piece.found} fallback={<Tagged text={props.piece.words} />}>
      {(found) => (
        <>
          <Tagged text={found().before} />
          <mark>
            <GlyphText text={found().match} />
          </mark>
          <Tagged text={found().after} />
        </>
      )}
    </Show>
  );
}

/** A link's own words: a title is drawn as it is in a list, whatever stands in it. */
function LinkWords(props: { piece: Piece }): JSX.Element {
  return (
    <Show when={props.piece.found} fallback={props.piece.words}>
      {(found) => (
        <>
          {found().before}
          <mark>{found().match}</mark>
          {found().after}
        </>
      )}
    </Show>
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
  const pieces = createMemo(() => piecesOf(props));
  return (
    <For each={pieces()}>
      {(piece) => (
        <Show when={piece.file} fallback={<Words piece={piece} />}>
          {(file) => (
            <span
              class="note-link"
              data-file={file()}
              role={props.linksPressed ? "link" : undefined}
              tabindex={props.linksPressed ? 0 : undefined}
            >
              <LinkWords piece={piece} />
            </span>
          )}
        </Show>
      )}
    </For>
  );
}
