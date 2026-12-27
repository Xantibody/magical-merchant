import { For, onSettled, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import HoldButton from "./HoldButton";
import ListPane from "./ListPane";
import { closeSwipedRows, createArmed } from "../lib/palm-gestures";
import type { NoteKind } from "../lib/commands";
import { t } from "../lib/i18n";
import { itemTitle, stepNote } from "../lib/items";
import type { ItemGroup, NoteItem } from "../lib/items";
import type { DropTarget } from "../lib/pick";
import { useShell } from "../lib/shell";

interface NoteListProps {
  /** Which surface: it decides what a new one is and what stands behind a row. */
  kind: NoteKind;
  groups: ItemGroup[];
  /** The surface's notes in list order. Up and Down step through them. */
  items: NoteItem[];
  /** The note being looked at. Undefined while there is none. */
  selectedId: string | undefined;
  /** Called up over the page (a wide window) rather than a page of its own: it takes the keys. */
  called?: boolean;
  onSelect: (item: NoteItem) => void;
  /**
   * Up or Down moved to the neighboring row. The focus has already moved; the selection follows
   * here, without the press waiting for the save.
   */
  onStep: (id: string) => void;
  /** Behind a row (25): open it to write, grow a Note into a Codex (held), or delete it (held). */
  onWriteRow: (item: NoteItem) => void;
  onPromoteRow: (item: NoteItem) => void;
  onDeleteRow: (item: NoteItem) => void;
  /** "Make" carried onto a row and let go (7): that note, open to write on a new last line. */
  onAppendRow: (item: NoteItem) => void;
}

/** What a surface with nothing on it yet says. */
export function EmptyNotes(props: { kind: NoteKind }): JSX.Element {
  const words = (): { empty: string; emptyHint: string } =>
    props.kind === "codex" ? t().codex : t().notes;
  return (
    <div class="notes-empty">
      <p class="notes-empty-title">{words().empty}</p>
      <p class="notes-empty-body">{words().emptyHint}</p>
    </div>
  );
}

/**
 * The list of Note and Codex: a page of its own on a phone, called up over the note on a wide
 * window. It
 * reads as Scrawl does, newest first from the top. The rows are their titles under the month they
 * were made in and nothing more: the day, the tags and the version count are kept, and said by the
 * note's panel. What is pressed stays at the foot (`FootLine`). What a press does to the selection
 * is the surface's, so it hands that back.
 */
export default function NoteList(props: NoteListProps): JSX.Element {
  const shell = useShell();

  /** Where a carried "make" lands (7): on a row, that note opens to write on a new line at its end. */
  const rowTarget = (x: number, y: number): DropTarget | null => {
    const row = document.elementFromPoint(x, y)?.closest<HTMLElement>(".list-row[data-id]");
    const item = row ? props.items.find((one) => one.id === row.dataset.id) : undefined;
    if (!row || !item) {
      return null;
    }
    const box = row.getBoundingClientRect();
    return {
      label: t().reach.dropOnNote(item.title),
      box: { left: box.left, top: box.top, width: box.width, height: box.height },
      drop: () => props.onAppendRow(item),
    };
  };

  // The word that is carried is the shell's, and the rows it lands on are here
  onSettled(() => {
    shell.setDropAt(rowTarget);
    return () => shell.setDropAt(null);
  });

  return (
    <ListPane
      called={props.called}
      // Down is the older one, since the list reads newest first
      next={(step) => stepNote(props.items, props.selectedId, step)}
      onStep={props.onStep}
    >
      <Show when={props.groups.length} fallback={<EmptyNotes kind={props.kind} />}>
        {/* Reread on every return to the window and every sync, into new objects each time.
              Followed by what they are, the rows stand: the focus on one, a stroke that opened it */}
        <For each={props.groups} keyed={(group) => group.label}>
          {(group) => (
            <>
              <div class="list-group-label">{group().label}</div>
              <For each={group().items} keyed={(item) => item.id}>
                {(item) => {
                  const [armed, armRef] = createArmed();
                  return (
                    <div class="swipe-row list-swipe" data-swipe ref={armRef}>
                      {/* Behind the row (25): write it now, then the two that cannot be
                            taken back, each a held press (96). Mounted only for the row a stroke
                            has picked. Hidden from the keys and the reader: the same actions
                            stand in the note's panel, which both can reach */}
                      <Show when={armed()}>
                        <div class="swipe-actions" data-swipe-actions aria-hidden="true">
                          <button
                            type="button"
                            class="swipe-action"
                            tabindex={-1}
                            onClick={() => {
                              closeSwipedRows();
                              props.onWriteRow(item() as NoteItem);
                            }}
                          >
                            {t().viewer.write}
                          </button>
                          <HoldButton
                            label={props.kind === "note" ? t().palm.rowToCodex : t().common.delete}
                            tabindex={-1}
                            hint={t().palm.holdShort}
                            danger={props.kind !== "note"}
                            onConfirm={() => {
                              closeSwipedRows();
                              if (props.kind === "note") {
                                props.onPromoteRow(item() as NoteItem);
                              } else {
                                props.onDeleteRow(item() as NoteItem);
                              }
                            }}
                          />
                        </div>
                      </Show>
                      <button
                        type="button"
                        class={[
                          "list-row swipe-face",
                          {
                            "list-row--selected": props.selectedId === item().id,
                          },
                        ]}
                        data-id={item().id}
                        onClick={() => props.onSelect(item() as NoteItem)}
                      >
                        <span class="list-row-title">{itemTitle(item())}</span>
                      </button>
                    </div>
                  );
                }}
              </For>
            </>
          )}
        </For>
      </Show>
    </ListPane>
  );
}
