import { For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import HoldButton from "./HoldButton";
import RecordRow from "./RecordRow";
import TagText from "./TagText";
import { closeSwipedRows, createArmed } from "../lib/palm-gestures";
import type { NoteItem, ScrawlItem } from "../lib/items";
import { createLongPress } from "../lib/long-press";
import { openedMeta } from "../lib/scrawl-meta";
import { places } from "../lib/places";
import { kindWord } from "../lib/routes";
import { t } from "../lib/i18n";

interface GrownNoteProps {
  note: NoteItem;
  onOpen: (note: NoteItem) => void;
  onUnlink: (note: NoteItem) => void;
}

/**
 * The Note a record grew into, under that record once it is pressed, and the word that lets the
 * two go. A held finger and a mark under the pointer were the ways to unlink before: neither
 * could be found by looking.
 */
function GrownNote(props: GrownNoteProps): JSX.Element {
  return (
    <div class="entry-grown">
      <RecordRow side={kindWord(props.note.kind)} onOpen={() => props.onOpen(props.note)}>
        {props.note.title}
      </RecordRow>
      <button
        type="button"
        class="foot-word"
        aria-label={t().scrawl.unlink(props.note.title)}
        onClick={() => props.onUnlink(props.note)}
      >
        {t().scrawl.unlinkWord}
      </button>
    </div>
  );
}

/** The file a link in the record points at, when the press was on one. */
function linkAt(e: Event): string | undefined {
  return e.target instanceof Element
    ? e.target.closest<HTMLElement>(".note-link")?.dataset.file
    : undefined;
}

interface ScrawlEntryProps {
  item: ScrawlItem;
  /** Notes grown from this entry. They are listed under the body once the record is pressed. */
  notes: NoteItem[];
  /** What a `[[ID]]` in the record is called. */
  noteTitles: ReadonlyMap<string, string>;
  /** Just left from the input line: it rises into its place, so the eye finds where it landed. */
  fresh?: boolean;
  selecting: boolean;
  selected: boolean;
  /** Opened by a tap: what was kept with it and its actions show. One at a time (Scrawl). */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onToggle: () => void;
  /** Starts choosing several, this one first. */
  onSelect: () => void;
  onPromote: () => void;
  onCopy: () => void;
  /** Deletes this record once a press has been held (96); resolves once the list has been reread. */
  onDelete: () => Promise<void>;
  /** Just sent from the field: for a few seconds it can be taken back (36). */
  onTakeBack?: () => void;
  onOpenNote: (note: NoteItem) => void;
  /** A link in the record was pressed: the file it points at. */
  onOpenLink: (filename: string) => void;
  onUnlinkNote: (note: NoteItem) => void;
}

/**
 * One line of Scrawl: the words alone. What was kept with them (the time, the place, the way in,
 * the device's state, the Notes grown from them) is said once the record is pressed, over what
 * can be done with it.
 */
export default function ScrawlEntry(props: ScrawlEntryProps): JSX.Element {
  // A held finger still promotes, as before; a tap opens the record's actions
  const press = createLongPress(() => props.onPromote());

  /**
   * A tap opens or closes the record, and on a link it is the link's. A long press has its own
   * click to swallow, and a mouse drag that selected some of the text is a copy in progress, not
   * a tap.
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
    props.onOpenChange(!props.open);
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

  /** Whether a stroke has picked this row: only then is anything behind it (palm-gestures.ts). */
  const [armed, armRef] = createArmed();

  /** What sits behind the row for a stroke to the left (25): grow it, or let it go (held). */
  const behind = (): JSX.Element => (
    // Hidden from the keys and the reader: the record's own row of actions (a tap) holds the same
    <div class="swipe-actions" data-swipe-actions aria-hidden="true">
      <button
        type="button"
        class="swipe-action"
        tabindex={-1}
        onClick={() => {
          closeSwipedRows();
          props.onPromote();
        }}
      >
        {t().palm.rowToNote}
      </button>
      <HoldButton
        label={t().common.delete}
        hint={t().palm.holdShort}
        danger
        tabindex={-1}
        onConfirm={() => {
          closeSwipedRows();
          void props.onDelete();
        }}
      />
    </div>
  );

  return (
    <article class="swipe-row" data-swipe={props.selecting ? undefined : ""} ref={armRef}>
      {/* Mounted for the one row a stroke has picked, not for every line of every day */}
      <Show when={!props.selecting && armed()}>{behind()}</Show>
      <div
        class={[
          "entry swipe-face",
          {
            "entry--fresh": props.fresh === true,
          },
        ]}
        data-entry={props.item.id}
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
          {/* A record is never rewritten. The body is only read; a tap opens what it leads to
              (copy, a Note, delete) and a held finger still promotes. Making the body a button
              would make something to read look like something to press, and hide the links in it
              from a reader, so the button the keyboard opens it by lies over it, unseen */}
          <button
            type="button"
            class="entry-opener"
            aria-label={t().scrawl.actions}
            aria-describedby={wordsId()}
            aria-expanded={props.open ? "true" : "false"}
            onClick={() => props.onOpenChange(!props.open)}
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
          {/* The line just sent says how to take it back, on itself, for a few seconds */}
          <Show when={!props.open && props.onTakeBack}>
            <button type="button" class="entry-take-back" onClick={() => props.onTakeBack?.()}>
              {t().palm.takeBack}
            </button>
          </Show>
          <Show when={props.open}>
            <p class="entry-kept">
              {openedMeta(props.item.time, props.item.context, places.nameOf)}
            </p>
          </Show>

          {/* Notes grown from this entry. They are looked up by the origin timestamp, so
              they attach directly under the original record rather than per day */}
          <Show when={props.open && props.notes.length > 0}>
            <For each={props.notes}>
              {(note) => (
                <GrownNote note={note} onOpen={props.onOpenNote} onUnlink={props.onUnlinkNote} />
              )}
            </For>
          </Show>

          {/* A record is read, never rewritten: copy, grow it into a Note, or let it go */}
          <Show when={props.open}>
            <div class="entry-open" role="toolbar" aria-label={t().scrawl.actions}>
              <button type="button" class="foot-word" onClick={() => props.onCopy()}>
                {t().common.copy}
              </button>
              <button type="button" class="foot-word" onClick={() => props.onPromote()}>
                {t().scrawl.promote}
              </button>
              <button type="button" class="foot-word" onClick={() => props.onSelect()}>
                {t().scrawl.select}
              </button>
              {/* Held, not asked: the question and its answer are the same press (96) */}
              <HoldButton
                class="foot-word"
                label={t().common.delete}
                hint={t().palm.holdDelete}
                danger
                onConfirm={() => {
                  void props.onDelete();
                }}
              />
            </div>
          </Show>
        </Show>
      </div>
    </article>
  );
}
