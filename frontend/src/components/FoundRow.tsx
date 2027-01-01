import { createMemo, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import SideButton from "./SideButton";
import TagText from "./TagText";
import type { SearchHit } from "../lib/commands";
import { HIT_ROUTES, MODE_LABELS } from "../lib/routes";
import { hitWords } from "../lib/search-hits";
import { leadIn, matchInLabel, splitSnippet } from "../lib/snippet-highlight";
import type { SnippetParts } from "../lib/snippet-highlight";

interface FoundRowProps {
  hit: SearchHit;
  /** The word it was found by, underlined where it stands. */
  word: string;
  /** What a `[[ID]]` in a record is called. */
  noteTitles: ReadonlyMap<string, string>;
  /** The one Enter opens. */
  first: boolean;
  onOpen: () => void;
}

/** The text whole, with a line under the word: cut there, a link it stands in would not be one. */
function Marked(props: {
  parts: SnippetParts;
  noteTitles: ReadonlyMap<string, string>;
}): JSX.Element {
  const start = (): number => props.parts.before.length;
  return (
    <TagText
      text={props.parts.before + props.parts.match + props.parts.after}
      found={{ start: start(), end: start() + props.parts.match.length }}
      noteTitles={props.noteTitles}
    />
  );
}

/** What a search found, one row to a record, with the surface it is on at the right. */
export default function FoundRow(props: FoundRowProps): JSX.Element {
  const words = (): string => hitWords(props.hit);
  const inWords = createMemo(() => {
    const parts = matchInLabel(words(), props.word);
    // Further on than that, the "…" of the row would stand before it
    return parts && leadIn(parts.before) === parts.before ? parts : null;
  });
  /** Found further on in it, the row would otherwise not say why it is there. */
  const below = (): JSX.Element => {
    const parts =
      props.word && !inWords()
        ? splitSnippet(props.hit.snippet, props.hit.match_start, props.hit.match_len)
        : null;
    return parts ? (
      <Marked parts={{ ...parts, before: leadIn(parts.before) }} noteTitles={props.noteTitles} />
    ) : undefined;
  };
  return (
    <SideButton
      here={props.first}
      side={MODE_LABELS[HIT_ROUTES[props.hit.kind]]}
      onPress={props.onOpen}
      below={below()}
    >
      <Show when={inWords()} fallback={<TagText text={words()} noteTitles={props.noteTitles} />}>
        {(parts) => <Marked parts={parts()} noteTitles={props.noteTitles} />}
      </Show>
    </SideButton>
  );
}
