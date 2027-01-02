import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import FootMark from "./FootMark";
import FoundRow from "./FoundRow";
import Icon from "./Icon";
import SearchNarrow from "./SearchNarrow";
import { createSheetPress } from "./SheetPress";
import SideButton from "./SideButton";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarInput,
  SidebarMenu,
} from "./ui/sidebar";
import { createAside } from "../lib/aside";
import { typedInvoke } from "../lib/commands";
import type { SearchHit } from "../lib/commands";
import { t } from "../lib/i18n";
import { isImeComposing } from "../lib/ime";
import { toNoteItems } from "../lib/items";
import type { NoteItem } from "../lib/items";
import { createWide } from "../lib/media";
import { createNarrowBoard } from "../lib/narrow-board";
import { noteTitlesOf } from "../lib/note-link";
import { noteRoute } from "../lib/note-route";
import { runAs } from "../lib/pick";
import type { DropTarget, PickRow } from "../lib/pick";
import { createRecordSearch } from "../lib/record-search";
import { SEARCH_CAP } from "../lib/search-condition";
import { hitId } from "../lib/search-hits";
import type { FoundNote } from "../lib/search-hits";
import { useShell } from "../lib/shell";
import { SHORTCUT_LIST_KEY, typesCharacter } from "../lib/shortcuts";
import type { SideRow } from "../lib/side-list";

/** It stands before words of 14px. */
const GLASS_PX = 16;

export interface SideColumnProps {
  /** Asked for, rather than only looked at by a pointer at the edge: it stands until it is put away. */
  asked: boolean;
  /** Asked for to search: the keys are its field's. */
  searching: boolean;
  /** The surfaces, and over them what failed. */
  places: PickRow[];
  /** Everything that can be made from here (`lib/make-rows.ts`). */
  make: PickRow[];
  onSettings: () => void;
  /** One of the Notes, while the screen on show has no files of its own. */
  onNote: (route: string) => void;
  onHit: (hit: SearchHit) => void;
  /** The Notes and Codexes a tag gathered, to be seen on one map. */
  onMap: (notes: FoundNote[], tags: string[]) => void;
  onClose: () => void;
  /** How far an on-screen keyboard reaches into the window (`lib/keyboard-inset.ts`). */
  lift?: number;
}

const ROW = "[data-slot='sidebar-content'] [data-slot='sidebar-menu-button']";

/**
 * The column at the left: everything the app has, and the one way from any of it to another. What
 * the screen on show has is listed by name, a word typed over it lists what it finds in the same
 * place, and under it are the surfaces.
 *
 * It stands over the page, which stays as it is under it. A phone draws the same one.
 */
export default function SideColumn(props: SideColumnProps): JSX.Element {
  const shell = useShell();
  const wide = createWide();
  let rootRef: HTMLElement | undefined;
  let inputRef: HTMLInputElement | undefined;

  /** The field has the caret, or one of the words under it the keys. */
  const [asking, setAsking] = createSignal(false);
  const search = createRecordSearch({
    tag: shell.searchTag,
    offers: asking,
    // A phone's keyboard makes room for what was found
    onChoice: () => {
      if (!wide()) {
        inputRef?.blur();
      }
    },
  });

  const narrow = createNarrowBoard(search.narrowing);

  /** The Notes, unless the screen on show has just read them. */
  const read = createAside<NoteItem[]>(() =>
    shell.list() && shell.kept.notes
      ? undefined
      : (async () => toNoteItems(await typedInvoke("list_notes")))(),
  );
  const notes = (): NoteItem[] => read() ?? shell.kept.notes ?? [];
  const noteTitles = createMemo(() => noteTitlesOf(notes()));

  const rows = createMemo<SideRow[]>(
    () =>
      shell.list()?.().rows ??
      notes()
        .filter((note) => note.kind === "note")
        .map((note) => ({
          id: note.id,
          label: note.title,
          here: false,
          open: () => props.onNote(noteRoute("note", note.filename)),
        })),
  );

  /** What had the keys before, and whether something was opened: they belong to that then. */
  const had = document.activeElement;
  let opened = false;
  const opening = (open: () => void) => (): void => {
    opened = true;
    props.onClose();
    open();
  };

  onSettled(() => {
    rootRef
      ?.querySelector("[data-slot='sidebar-content'] [aria-current]")
      ?.scrollIntoView({ block: "nearest" });
    return () => {
      const lost = document.activeElement;
      const dropped = lost === null || lost === document.body || rootRef?.contains(lost);
      if (dropped && !opened && had instanceof HTMLElement && had.isConnected) {
        had.focus({ preventScroll: true });
      }
    };
  });

  // The keys go to what was asked for. Inside the keydown that asked, so its character lands in the
  // field. A tag has asked already: a phone's keyboard would only cover what it found
  createEffect(
    () => ({ asked: props.asked, field: props.searching && (wide() || !shell.searchTag()) }),
    ({ asked, field }) => {
      if (field) {
        inputRef?.focus();
      } else if (asked && !rootRef?.contains(document.activeElement)) {
        rootRef?.focus({ preventScroll: true });
      }
    },
  );

  /** The field, then the rows as drawn: the arrows walk the keys through them. */
  const step = (by: 1 | -1): void => {
    const drawn = [...(rootRef?.querySelectorAll<HTMLElement>(ROW) ?? [])];
    const at = drawn.indexOf(document.activeElement as HTMLElement);
    if (at === -1 && document.activeElement !== inputRef) {
      // The first press only shows where they are
      (drawn.find((row) => row.ariaCurrent) ?? drawn[0])?.focus();
      return;
    }
    (drawn[Math.min(at + by, drawn.length - 1)] ?? inputRef)?.focus();
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    if (isImeComposing(e) || narrow.keys(e)) {
      return;
    }
    const inField = e.target === inputRef;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      step(e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "Enter" && inField) {
      e.preventDefault();
      // Before the results land, the first row is not what Enter was aimed at
      const [first] = search.found();
      if (search.asked() && search.settled() && first) {
        opening(() => props.onHit(first))();
      }
    } else if (e.key === "Backspace" && inField && !search.text()) {
      search.dropLastTag();
    } else if (!inField && typesCharacter(e) && e.key !== SHORTCUT_LIST_KEY) {
      // The key is left alone: its own character is the first one in the field
      inputRef?.focus();
    }
  };

  const seeMap = (): void => {
    // Before the results land, what is drawn was found by another tag
    if (search.settled()) {
      opening(() => props.onMap(search.gathered(), search.foundBy()))();
    }
  };

  const making = (): PickRow[] =>
    [...(shell.list()?.().make ?? []), ...props.make].map((row) => runAs(row, opening(row.run)));
  /** Where a carried "make" lands: on a row, that note opens to write on a new line at its end. */
  const rowAt = (x: number, y: number): DropTarget | null => {
    const drawn = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-id]");
    const row = drawn ? rows().find((one) => one.id === drawn.dataset.id) : undefined;
    const append = row?.append;
    if (!drawn || !row || !append) {
      return null;
    }
    const { left, top, width, height } = drawn.getBoundingClientRect();
    return {
      label: t().reach.dropOnNote(row.label),
      box: { left, top, width, height },
      drop: opening(append),
    };
  };
  const make = createSheetPress({
    rows: making,
    label: () => t().make.word,
    holdMs: 0,
    carry: () => ({ label: t().reach.carryMake, targetAt: rowAt }),
  });

  const found = (): JSX.Element => (
    <>
      <SidebarMenu aria-label={t().search.label}>
        <For each={search.found()} keyed={hitId}>
          {(hit, at) => (
            <FoundRow
              hit={hit()}
              word={search.word()}
              noteTitles={noteTitles()}
              first={asking() && at() === 0}
              onOpen={opening(() => props.onHit(hit()))}
            />
          )}
        </For>
      </SidebarMenu>
      <Show when={search.found().length >= SEARCH_CAP}>
        <p class="side-line">{t().search.capped(SEARCH_CAP)}</p>
      </Show>
      <Show
        when={search.failed()}
        fallback={
          <Show when={search.settled() && search.found().length === 0}>
            <p class="side-line">{t().search.empty}</p>
          </Show>
        }
      >
        {(reason) => (
          <p class="side-line" role="alert" data-tone="danger">
            {t().search.failed(reason())}
          </p>
        )}
      </Show>
    </>
  );

  return (
    <>
      <Show when={props.asked}>
        {/* A press beside it only puts it away */}
        <div
          class="side-veil"
          aria-hidden="true"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => props.onClose()}
        />
      </Show>
      <Sidebar
        class="side-column"
        style={{ "--keyboard-lift": `${props.lift ?? 0}px` }}
        aria-label={t().library.list}
        tabindex={-1}
        ref={(el) => {
          rootRef = el;
        }}
        onKeyDown={onKeyDown}
      >
        <SidebarHeader
          onFocusIn={() => setAsking(true)}
          onFocusOut={(e) => {
            const next = e.relatedTarget;
            const stays = next instanceof Node && e.currentTarget.contains(next);
            setAsking(stays);
            if (!stays) {
              narrow.close();
            }
          }}
        >
          <div class="side-field">
            {/* The glass says what it is before its word is read */}
            <Icon name="magnifying-glass" size={GLASS_PX} aria-hidden="true" />
            <SidebarInput
              ref={(el) => {
                inputRef = el;
              }}
              type="search"
              aria-label={t().search.label}
              placeholder={t().search.label}
              value={search.text()}
              onInput={(e) => {
                narrow.close();
                search.type(e.currentTarget.value);
              }}
            />
          </div>
          <Show when={asking() || search.asked()}>
            <SearchNarrow words={search.narrowing()} board={narrow} />
          </Show>
          {/* Over the rows and not one of them: Enter and the arrows are for what was found */}
          <Show when={search.gathered().length > 0}>
            <SidebarMenu>
              <SideButton onPress={seeMap}>{t().search.map}</SideButton>
            </SidebarMenu>
          </Show>
        </SidebarHeader>

        <SidebarContent>
          <Show when={!search.asked()} fallback={found()}>
            <SidebarMenu>
              <For each={rows()} keyed={(row) => row.id}>
                {(row) => (
                  <SideButton
                    id={row().id}
                    here={row().here}
                    current={row().here}
                    side={row().side}
                    onPress={opening(() => row().open())}
                    onAsk={row().ask && opening(() => row().ask?.())}
                  >
                    {row().label}
                  </SideButton>
                )}
              </For>
            </SidebarMenu>
          </Show>
        </SidebarContent>

        {/* Over a phone's keyboard the room there is belongs to what is found */}
        <Show when={wide() || !asking()}>
          <SidebarFooter>
            <SidebarMenu aria-label={t().library.places}>
              <For each={props.places} keyed={(place) => place.id}>
                {(place) => (
                  <SideButton
                    here={place().here}
                    current={place().here}
                    tone={place().tone}
                    onPress={() => {
                      // What it lists next is not what was asked of the last one
                      search.clear();
                      place().run();
                    }}
                  >
                    {place().label}
                  </SideButton>
                )}
              </For>
            </SidebarMenu>
            <div class="side-foot">
              <FootMark
                icon="plus"
                label={t().make.word}
                class="sheet-trigger"
                aria-haspopup="dialog"
                data-no-gesture
                {...make.handlers}
                onClick={(e) => {
                  // The press itself raised the sheet; the click after it is not a second thing. A
                  // keyboard's click had no press before it
                  if (make.shouldClick()) {
                    make.stand(e.currentTarget);
                  }
                }}
              />
              <FootMark
                icon="gear-six"
                label={t().header.settings}
                onClick={() => props.onSettings()}
              />
            </div>
          </SidebarFooter>
        </Show>
      </Sidebar>
      {make.view()}
    </>
  );
}
