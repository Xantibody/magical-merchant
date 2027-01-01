import { createSignal, For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { FootAction } from "./FootActions";
import FootMark from "./FootMark";
import Under from "./Under";
import type { NoteMeta } from "../lib/commands";
import { formatDayLine } from "../lib/day-labels";
import { t } from "../lib/i18n";
import type { NoteItem } from "../lib/items";
import { formatRecordedAt, surroundings, toDatetimeLocal } from "../lib/note-meta";
import { runAs } from "../lib/pick";
import type { PickRow } from "../lib/pick";

/** What of the note is out under its line, one at a time. */
export type NotePart = "details" | "tags" | "pointing";

interface NoteActionsProps {
  /** What the line is, for a screen reader: "this Note" or "this Codex". */
  label: string;
  item: NoteItem;
  /** What can be done with it (`lib/note-rows.ts`). */
  rows: PickRow[];
  part: NotePart | null;
  onPart: (part: NotePart | null) => void;
  /** A function, so the editor is built once where it is placed. */
  tags: () => JSX.Element;
  /** The records that point here. Absent while there is none. */
  pointing?: () => JSX.Element;
  /** The frontmatter, once it is read. */
  meta?: NoteMeta;
  metaError: boolean;
  /** A new created time, as the datetime-local input gave it. */
  onEditTime: (value: string) => void;
  onClose: () => void;
}

/** Where and with what it was written, in one line. Nobody looks a single value of it up. */
function environment(meta: NoteMeta): string {
  return surroundings(meta.context, meta.source).join(" · ");
}

/**
 * The created time. It is the one record a person may move, so it reads as text and becomes
 * an input only when pressed: an input standing there all the time says "fill me in".
 */
function CreatedRow(props: { time: string; onEdit: (value: string) => void }): JSX.Element {
  const [editing, setEditing] = createSignal(false);
  return (
    <Show
      when={editing()}
      fallback={
        <button type="button" class="pick-row" onClick={() => setEditing(true)}>
          {t().meta.created} <span class="pick-row-aside">{formatRecordedAt(props.time)}</span>
        </button>
      }
    >
      <label class="pick-row">
        {t().meta.created}
        <input
          type="datetime-local"
          class="sheet-field"
          value={toDatetimeLocal(props.time)}
          ref={(el) => queueMicrotask(() => el.focus())}
          onChange={(e) => props.onEdit(e.currentTarget.value)}
          onBlur={() => setEditing(false)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              // The line's own way out comes next. This press only puts the text back
              e.preventDefault();
              e.stopPropagation();
              setEditing(false);
            }
          }}
        />
      </label>
    </Show>
  );
}

/** When it was made and rewritten, and where and with what. */
function Details(props: Pick<NoteActionsProps, "meta" | "metaError" | "onEditTime">): JSX.Element {
  return (
    <>
      <Show when={props.metaError}>
        <p class="sheet-line">{t().meta.unreadable}</p>
      </Show>
      <Show when={props.meta}>
        {(meta) => (
          <>
            <CreatedRow time={meta().time} onEdit={props.onEditTime} />
            {/* When it was rewritten is a record, and one that can be moved by hand is none */}
            <Show when={meta().updated}>
              {(updated) => (
                <p class="sheet-line">
                  {t().meta.updated} {formatRecordedAt(updated())}
                </p>
              )}
            </Show>
            <Show when={environment(meta())}>{(words) => <p class="sheet-line">{words()}</p>}</Show>
          </>
        )}
      </Show>
    </>
  );
}

/**
 * What a press on the title of an open note brings out right under it: when it was made, what can
 * be done with it as marks where a picture says it, and the rest in words. It is built as what
 * stands under a record of Scrawl (`ScrawlActions`). What takes room of its own (the details, the
 * tags, what points here) comes out under that line, from the word or the mark that stands for it.
 */
export default function NoteActions(props: NoteActionsProps): JSX.Element {
  const today = new Date();
  const time = (): string =>
    [props.item.date && formatDayLine(props.item.date, today), props.item.time]
      .filter(Boolean)
      .join(" ");

  const shown = (part: NotePart): "true" | "false" => (props.part === part ? "true" : "false");
  const turn = (part: NotePart): void => props.onPart(props.part === part ? null : part);

  // It folds first: what a press does is seen on the page
  const rows = (): PickRow[] =>
    props.rows.map((row) =>
      runAs(row, () => {
        props.onClose();
        row.run();
      }),
    );

  return (
    <Under label={props.label}>
      <div class="under-row">
        <button
          type="button"
          class="foot-word"
          aria-label={[time(), t().notes.details].filter(Boolean).join(" ")}
          aria-expanded={shown("details")}
          onClick={() => turn("details")}
        >
          {time() || t().notes.details}
        </button>
        <FootMark
          icon="tag"
          label={t().common.tags}
          aria-expanded={shown("tags")}
          onClick={() => turn("tags")}
        />
        <Show when={props.pointing}>
          <FootMark
            icon="arrow-bend-up-left"
            label={t().viewer.pointedFrom}
            aria-expanded={shown("pointing")}
            onClick={() => turn("pointing")}
          />
        </Show>
        <For each={rows().filter((row) => row.icon)} keyed={(row) => row.id}>
          {(row) => <FootAction row={row()} />}
        </For>
        {/* They go on below together where there is no room for them after the marks */}
        <div class="under-words">
          <For each={rows().filter((row) => !row.icon)} keyed={(row) => row.id}>
            {(row) => <FootAction row={row()} />}
          </For>
        </div>
      </div>
      <Show when={props.part === "details"}>
        <div class="under-part">
          <Details meta={props.meta} metaError={props.metaError} onEditTime={props.onEditTime} />
        </div>
      </Show>
      <Show when={props.part === "tags"}>{props.tags()}</Show>
      <Show when={props.part === "pointing" && props.pointing}>
        {(pointing) => <div class="under-part">{pointing()()}</div>}
      </Show>
    </Under>
  );
}
