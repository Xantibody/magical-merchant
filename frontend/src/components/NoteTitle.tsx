import type { JSX } from "@solidjs/web";

interface NoteTitleProps {
  words: string;
  /** What the press brings out, for a screen reader: "this Note" or "this Codex". */
  label: string;
  /** It was pressed: what can be done with the note stands under it (`NoteActions`). */
  open: boolean;
  /** Asks about the note, and once that is out puts it away again. */
  onPress: () => void;
}

/**
 * The title of a note that is read. A press on it asks about the note, as a press on a record of
 * Scrawl asks about the record. It stays words: they can be dragged over and copied, which a
 * button's cannot, so the button the keyboard opens it by lies over them, unseen.
 */
export default function NoteTitle(props: NoteTitleProps): JSX.Element {
  return (
    <div class="note-title">
      <button
        type="button"
        class="under-opener"
        aria-label={props.label}
        aria-expanded={props.open ? "true" : "false"}
        onClick={() => props.onPress()}
      />
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/click-events-have-key-events */}
      <h1
        class="note-title-view"
        onClick={() => {
          // A drag that selected some of it is a copy in progress
          if (globalThis.getSelection()?.isCollapsed !== false) {
            props.onPress();
          }
        }}
      >
        {props.words}
      </h1>
    </div>
  );
}
