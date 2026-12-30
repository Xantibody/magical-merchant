import { For } from "solid-js";
import type { JSX } from "@solidjs/web";
import Icon from "./Icon";
import RecordRow from "./RecordRow";
import TagText from "./TagText";
import ThingSheet from "./ThingSheet";
import { t } from "../lib/i18n";
import type { NoteItem, ScrawlItem } from "../lib/items";
import type { PickRow } from "../lib/pick";
import { places } from "../lib/places";
import { kindWord } from "../lib/routes";
import { openedMeta } from "../lib/scrawl-meta";
import { tagAt } from "../lib/tag-press";

interface ScrawlSheetProps {
  item: ScrawlItem;
  /** The Notes grown from it. */
  notes: NoteItem[];
  /** What a `[[ID]]` in the record is called. */
  noteTitles: ReadonlyMap<string, string>;
  onCopy: () => void;
  onPromote: () => void;
  /** Starts choosing several, this one first. */
  onSelect: () => void;
  /** Deletes this record, once a press has been held (96). */
  onDelete: () => void;
  onOpenNote: (note: NoteItem) => void;
  onUnlinkNote: (note: NoteItem) => void;
  /** A tag among its words was pressed. */
  onFindTag: (tag: string) => void;
  onClose: () => void;
}

/**
 * What a line of Scrawl is besides its words, and what can be done with it: the time, the place,
 * the way in and the device's state, the Notes grown from it, and then copy, a Note, choosing
 * several and delete. A record has no page of its own and is never rewritten, so a press on it
 * calls this up.
 */
export default function ScrawlSheet(props: ScrawlSheetProps): JSX.Element {
  const rows = (): PickRow[] => [
    {
      id: "copy",
      label: t().common.copy,
      icon: "copy",
      does: "keeps",
      run: () => props.onCopy(),
    },
    { id: "promote", label: t().scrawl.promote, does: "turns", run: () => props.onPromote() },
    {
      id: "select",
      label: t().scrawl.select,
      icon: "check-circle",
      does: "changes",
      run: () => props.onSelect(),
    },
    {
      id: "delete",
      label: t().common.delete,
      icon: "trash",
      does: "changes",
      tone: "danger",
      hold: t().palm.holdDelete,
      run: () => props.onDelete(),
    },
  ];

  return (
    <ThingSheet
      label={t().scrawl.panel}
      title={
        <span
          role="presentation"
          onClick={(e) => {
            const tag = tagAt(e);
            if (tag) {
              props.onFindTag(tag);
            }
          }}
        >
          <TagText text={props.item.text} noteTitles={props.noteTitles} />
        </span>
      }
      facts={
        <p class="sheet-line">{openedMeta(props.item.time, props.item.context, places.nameOf)}</p>
      }
      rows={rows()}
      onClose={() => props.onClose()}
    >
      {/* A press on one opens it, as wherever a Note is listed. The × lets the two go: the line and
          the Note both stay as they are */}
      <For each={props.notes} keyed={(note) => note.id}>
        {(note) => (
          <div class="sheet-grown">
            <RecordRow
              side={kindWord(note().kind)}
              onOpen={() => {
                props.onClose();
                props.onOpenNote(note());
              }}
            >
              {note().title}
            </RecordRow>
            <button
              type="button"
              class="sheet-own-remove"
              aria-label={t().scrawl.unlink(note().title)}
              title={t().scrawl.unlink(note().title)}
              onClick={() => props.onUnlinkNote(note())}
            >
              <Icon name="x" size={14} aria-hidden="true" />
            </button>
          </div>
        )}
      </For>
    </ThingSheet>
  );
}
