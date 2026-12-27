import { createMemo, createSignal, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import FootSheet from "./FootSheet";
import PickRows from "./PickRows";
import type { NoteKind, NoteMeta } from "../lib/commands";
import { t } from "../lib/i18n";
import { contextRows, formatRecordedAt, toDatetimeLocal } from "../lib/note-meta";
import { runAs } from "../lib/pick";
import type { PickRow } from "../lib/pick";

interface NoteSheetProps {
  kind: NoteKind;
  /** What the note can be asked (`lib/note-rows.ts`). */
  rows: PickRow[];
  /** A function, so the editor is built once where it is placed. */
  tags: () => JSX.Element;
  detailsOpen: boolean;
  onToggleDetails: () => void;
  /** The frontmatter, once it is read. */
  meta?: NoteMeta;
  metaError: boolean;
  /** A new created time, as the datetime-local input gave it. */
  onEditTime: (value: string) => void;
  /** How far an on-screen keyboard reaches into the window. */
  lift: number;
  onClose: () => void;
}

/** Where and with what it was written, in one line. Nobody looks a single value of it up. */
function environment(meta: NoteMeta): string {
  return contextRows(meta.context, meta.source)
    .map((row) => row.value)
    .join(" · ");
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
              // The sheet's own way out comes next. This press only puts the text back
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

/**
 * What an open note is besides its words, and what can be done with it: the tags, when and where
 * it was written, and the rows. It is called up by the … at the foot, ⌘. or a push up on that row,
 * and nothing of it is on the page otherwise.
 */
export default function NoteSheet(props: NoteSheetProps): JSX.Element {
  // The sheet goes first: what a row does is seen on the page
  const rows = createMemo(() =>
    props.rows.map((row) =>
      runAs(row, () => {
        props.onClose();
        row.run();
      }),
    ),
  );
  return (
    <FootSheet
      label={props.kind === "codex" ? t().codex.panel : t().notes.panel}
      lift={props.lift}
      onClose={() => props.onClose()}
    >
      {props.tags()}
      <button
        type="button"
        class="pick-row"
        aria-expanded={props.detailsOpen ? "true" : "false"}
        onClick={() => props.onToggleDetails()}
      >
        {t().notes.details}
      </button>
      <Show when={props.detailsOpen && props.metaError}>
        <p class="sheet-line">{t().meta.unreadable}</p>
      </Show>
      <Show when={props.detailsOpen && props.meta}>
        {(meta) => (
          <div class="sheet-details">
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
          </div>
        )}
      </Show>
      <PickRows rows={rows()} />
    </FootSheet>
  );
}
