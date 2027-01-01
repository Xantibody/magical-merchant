import { Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import TagText from "./TagText";
import type { ScrawlItem } from "../lib/items";
import { createLongPress } from "../lib/long-press";
import { onRowStroke } from "../lib/palm-gestures";
import { tagAt } from "../lib/tag-press";
import { t } from "../lib/i18n";

/** The file a link in the record points at, when the press was on one. */
function linkAt(e: Event): string | undefined {
  return e.target instanceof Element
    ? e.target.closest<HTMLElement>(".note-link")?.dataset.file
    : undefined;
}

interface ScrawlEntryProps {
  item: ScrawlItem;
  /** What a `[[ID]]` in the record is called. */
  noteTitles: ReadonlyMap<string, string>;
  /** Just left from the input line: it rises into its place, so the eye finds where it landed. */
  fresh?: boolean;
  selecting: boolean;
  selected: boolean;
  /** It was pressed: what can be done with it stands under it (`ScrawlActions`). */
  open: boolean;
  /** Asks about it, and once it is open puts that away again. */
  onOpen: () => void;
  onToggle: () => void;
  /** Just sent from the field: for a few seconds it can be taken back (36). */
  onTakeBack?: () => void;
  /** A link in the record was pressed: the file it points at. */
  onOpenLink: (filename: string) => void;
  /** A tag in it was pressed. */
  onFindTag: (tag: string) => void;
  /** What stands under the words while it is open. */
  children?: JSX.Element;
}

/**
 * One line of Scrawl: the words alone. What was kept with them and what can be done with them
 * comes out right under them, on a tap, a held finger or a stroke to the left.
 */
export default function ScrawlEntry(props: ScrawlEntryProps): JSX.Element {
  // Where a tap would open a link, a held finger still asks about the record
  const press = createLongPress(() => props.onOpen());

  /**
   * A tap asks about the record, and on a link or a tag it is theirs. A long press has its own
   * click to swallow, and a mouse drag that selected some of the text is a copy in progress, not a
   * tap.
   */
  const tap = (e: MouseEvent): void => {
    if (!press.shouldClick()) {
      return;
    }
    if (globalThis.getSelection()?.isCollapsed === false) {
      return;
    }
    const link = linkAt(e);
    if (link) {
      props.onOpenLink(link);
      return;
    }
    const tag = tagAt(e);
    if (tag) {
      props.onFindTag(tag);
      return;
    }
    props.onOpen();
  };

  /** Enter on a link the keyboard reached. The rest of the words take no focus. */
  const enter = (e: KeyboardEvent): void => {
    const link = e.key === "Enter" ? linkAt(e) : undefined;
    if (link) {
      e.preventDefault();
      props.onOpenLink(link);
    }
  };

  const wordsId = (): string => `words-${props.item.id}`;

  return (
    <article
      class={["entry", { "entry--fresh": props.fresh === true, "entry--open": props.open }]}
      data-entry={props.item.id}
      data-swipe={props.selecting ? undefined : ""}
      ref={onRowStroke(() => props.onOpen())}
    >
      <Show when={props.selecting}>
        {/* The body is clickable only in select mode. A press toggles the selection */}
        <button
          type="button"
          class="record entry-select"
          aria-pressed={props.selected ? "true" : "false"}
          onClick={() => props.onToggle()}
        >
          <span class="record-words">
            <TagText text={props.item.text} noteTitles={props.noteTitles} />
          </span>
        </button>
      </Show>

      <Show when={!props.selecting}>
        {/* A record is never rewritten. The body is only read; making it a button would make
            something to read look like something to press, and hide the links in it from a reader,
            so the button the keyboard opens it by lies over it, unseen */}
        <button
          type="button"
          class="under-opener"
          aria-label={t().scrawl.panel}
          aria-describedby={wordsId()}
          aria-expanded={props.open ? "true" : "false"}
          onClick={() => props.onOpen()}
        />
        {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
        <p
          id={wordsId()}
          class="record entry-text long-press"
          onClick={tap}
          onKeyDown={enter}
          onPointerDown={(e) => press.onPointerDown(e)}
          onPointerUp={() => press.onPointerUp()}
          onPointerMove={(e) => press.onPointerMove(e)}
          onPointerCancel={() => press.onPointerCancel()}
          onContextMenu={(e) => press.onContextMenu(e)}
        >
          <TagText text={props.item.text} noteTitles={props.noteTitles} linksPressed />
        </p>
        {props.children}
        {/* The line just sent says how to take it back, on itself, for a few seconds */}
        <Show when={props.onTakeBack}>
          <button type="button" class="entry-take-back" onClick={() => props.onTakeBack?.()}>
            {t().palm.takeBack}
          </button>
        </Show>
      </Show>
    </article>
  );
}
