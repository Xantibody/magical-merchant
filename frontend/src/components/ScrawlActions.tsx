import { createSignal, For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { FootAction } from "./FootActions";
import Icon from "./Icon";
import RecordRow from "./RecordRow";
import Under from "./Under";
import { t } from "../lib/i18n";
import type { NoteItem, ScrawlItem } from "../lib/items";
import { runAs } from "../lib/pick";
import type { PickRow } from "../lib/pick";
import { places } from "../lib/places";
import { kindWord } from "../lib/routes";
import { keptWith, shortTime } from "../lib/scrawl-meta";

interface ScrawlActionsProps {
  item: ScrawlItem;
  /** The Notes grown from it. */
  notes: NoteItem[];
  onCopy: () => void;
  onPromote: () => void;
  /** Starts choosing several, this one first. */
  onSelect: () => void;
  /** Deletes this record, once a press has been held (96). */
  onDelete: () => void;
  onOpenNote: (note: NoteItem) => void;
  onUnlinkNote: (note: NoteItem) => void;
  onClose: () => void;
}

/**
 * What a press on a line of Scrawl brings out under it: when it was written, what can be done with
 * it, and the Notes grown from it. A record has no page of its own and is never rewritten, so this
 * is all there is to it. Where it was and what wrote it are a press on the time away.
 */
export default function ScrawlActions(props: ScrawlActionsProps): JSX.Element {
  const [unfolded, setUnfolded] = createSignal(false);
  const time = (): string => shortTime(props.item.time);
  const kept = (): string => keptWith(props.item.context, places.nameOf);

  // It folds first: what a press does is seen on the page
  const rows = (): PickRow[] =>
    [
      { id: "copy", label: t().common.copy, icon: "copy", run: () => props.onCopy() } as const,
      {
        id: "select",
        label: t().scrawl.select,
        icon: "check-circle",
        run: () => props.onSelect(),
      } as const,
      {
        id: "delete",
        label: t().common.delete,
        icon: "trash",
        tone: "danger",
        hold: t().palm.holdDelete,
        run: () => props.onDelete(),
      } as const,
      { id: "promote", label: t().scrawl.promote, run: () => props.onPromote() },
    ].map((row) =>
      runAs(row, () => {
        props.onClose();
        row.run();
      }),
    );

  return (
    <Under label={t().scrawl.panel}>
      <div class="under-row">
        <Show when={kept()} fallback={<span class="foot-word foot-word--said">{time()}</span>}>
          <button
            type="button"
            class="foot-word"
            aria-label={`${time()} ${t().notes.details}`}
            aria-expanded={unfolded() ? "true" : "false"}
            onClick={() => setUnfolded((open) => !open)}
          >
            {time()}
          </button>
        </Show>
        <For each={rows()} keyed={(row) => row.id}>
          {(row) => <FootAction row={row()} />}
        </For>
      </div>
      <Show when={unfolded()}>
        <p class="sheet-line">{kept()}</p>
      </Show>
      {/* A press on one opens it, as wherever a Note is listed. The × lets the two go: the line and
          the Note both stay as they are */}
      <For each={props.notes} keyed={(note) => note.id}>
        {(note) => (
          <div class="under-grown">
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
    </Under>
  );
}
