import {
  createDeferred,
  createEffect,
  createMemo,
  createSignal,
  flush,
  For,
  isPending,
  lazy,
  Loading,
  refresh,
  Show,
  untrack,
} from "solid-js";
import { Portal } from "@solidjs/web";
import type { JSX } from "@solidjs/web";
import CaptureBar from "../components/CaptureBar";
import RecordHeading from "../components/RecordHeading";
import RecordRow from "../components/RecordRow";
import ScrawlEntry from "../components/ScrawlEntry";
import ScrawlScrubber from "../components/ScrawlScrubber";
import ScrawlActions from "../components/ScrawlActions";
import FootActions from "../components/FootActions";
import FootMark, { FootSplit } from "../components/FootMark";
import { useNavigate, useSearchParams } from "@solidjs/router";
import { typedInvoke } from "../lib/commands";
import { getClientContext } from "../lib/client-context";
import { useShell } from "../lib/shell";
import { formatDayLine, toIsoDate } from "../lib/day-labels";
import { locale, t } from "../lib/i18n";
import {
  keepUnchangedItems,
  notesByOrigin,
  originKeyOf,
  planBulkDelete,
  replaceDayItems,
  toNoteItems,
  toScrawlItems,
} from "../lib/items";
import type { NoteItem, ScrawlDays, ScrawlItem } from "../lib/items";
import { noteTitlesOf } from "../lib/note-link";
import { places } from "../lib/places";
import { sameEntries } from "../lib/same-entries";
import { noteRoute, writeRoute } from "../lib/note-route";
import { kindWord } from "../lib/routes";
import { scrawlDays } from "../lib/scrawl-days";
import type { ScrawlRow } from "../lib/scrawl-days";
import { countTags, parseTags } from "../lib/tags";

// It brings the Markdown renderer, which the first paint does without
const LinkPeek = lazy(() => import("../components/LinkPeek"));

/** Days loaded into the list from the start. A day jumped to is added as needed. */
const RECENT_DAYS = 14;

/** How long a record counts as just left: it rises into its place meanwhile. */
const FRESH_MS = 1500;

/** How long the line just sent can be taken back (36), like a sent mail's undo. */
const TAKE_BACK_MS = 5000;

/**
 * Returns the recent days and the full date list as one value.
 *
 * One call, not the date list and then a call per day: this is the first screen, and each
 * of those ran on the main thread one after another.
 */
async function loadScrawl(extraDates: string[]): Promise<ScrawlDays> {
  const { dates, days } = await typedInvoke("read_scrawl_days", {
    recent: RECENT_DAYS,
    extra: extraDates,
  });
  return { items: days.flatMap((day) => toScrawlItems(day.date, day.entries)), dates };
}

/** The journal is worth reading without its Notes, so a list that cannot be read is an empty one. */
async function loadNotes(): Promise<NoteItem[]> {
  try {
    return toNoteItems(await typedInvoke("list_notes"));
  } catch (error) {
    console.error(error);
    return [];
  }
}

export default function Scrawl(): JSX.Element {
  const shell = useShell();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const today = new Date();

  const [extraDates, setExtraDates] = createSignal<string[]>([]);
  /** The day asked for that is about to be shown. Cleared once it is on screen. */
  const [jumpTo, setJumpTo] = createSignal<string | null>(null);
  /** Select mode. Only while in it can an entry body be selected by clicking. */
  const [selecting, setSelecting] = createSignal(false);
  const [selected, setSelected] = createSignal<ReadonlySet<string>>(new Set());
  /** A delete in progress. The lock that keeps a double press from deleting the same row twice. */
  const [deleting, setDeleting] = createSignal(false);
  /** The record just left. Its dot stays green for a moment. */
  const [freshId, setFreshId] = createSignal<string | null>(null);
  /**
   * The record that was pressed, as it was read then. Not its id, which is a place in the day: a
   * reread could put its neighbour there, and what was asked of this one would be done to that.
   */
  const [asked, setAsked] = createSignal<ScrawlItem | null>(null);
  /** The Note a record's link points at, while its sheet is up. */
  const [peekFile, setPeekFile] = createSignal<string | null>(null);
  /** The line just sent, while it can still be taken back (36). */
  const [takeBackId, setTakeBackId] = createSignal<string | null>(null);
  /** A line taken back goes back into the field, to be fixed and sent again. */
  const [refill, setRefill] = createSignal<{ text: string } | null>(null);
  let scrollRef: HTMLDivElement | undefined;
  /** Folds the selection states at once. Leaving works the same from anywhere. */
  const exitSelecting = (): void => {
    setSelecting(false);
    setSelected(new Set<string>());
  };
  /**
   * Folds the selection before the list is reread. A selection points at a row by
   * `date#index`, so if a reread adds a row earlier in the same day, that index
   * points at the neighbouring record. Reselecting is a few more taps; a wrong
   * deletion cannot be undone.
   */
  const dropSelectionForReload = (): void => {
    if (!untrack(selecting)) {
      return;
    }
    exitSelecting();
    shell.showToast(untrack(t).scrawl.selectionCleared);
  };

  const onDisk = createDeferred<ScrawlDays | undefined>(() => loadScrawl(extraDates()), {
    loadingValue: shell.kept.scrawl,
  });
  /** What the disk held when it was last read, with the days written to since put in. */
  const [scrawl, setScrawl] = createSignal(() => onDisk());
  const notes = createDeferred<NoteItem[] | undefined>(loadNotes, {
    loadingValue: shell.kept.notes,
  });
  /**
   * The two reads, once both are here. The page is drawn from the pair: a Note cutting in
   * between records already on screen pushes every day below it down.
   */
  const read = createMemo<{ days: ScrawlDays; notes: NoteItem[] } | undefined>((previous) => {
    const inDays = scrawl();
    const beside = notes();
    return inDays && beside ? { days: inDays, notes: beside } : previous;
  });
  createEffect(read, (now) => {
    if (now) {
      shell.kept.scrawl = now.days;
      shell.kept.notes = now.notes;
    }
  });

  // The first read has happened by itself. Without defer, the same full read would run
  // once more right after mount, doubling the IPC at startup
  createEffect(
    () => shell.dataVersion(),
    () => {
      // Fold the selection before the rows are replaced
      dropSelectionForReload();
      void refresh(onDisk);
      void refresh(notes);
    },
    { defer: true },
  );

  // A new `dataVersion` is not the only trigger for a reread. The read depends on extraDates,
  // so a jump to a day that was not loaded is enough to reread the whole list.
  // The fold sits on the source, not inside the function that adds days, so a new
  // caller cannot leave a gap
  createEffect(extraDates, () => dropSelectionForReload(), { defer: true });

  // Both a one-day reread and a full one parse every line anew; the lines that read the
  // same keep their objects here, so their rows are not rebuilt
  const entries = createMemo<ScrawlItem[]>((previous = []) =>
    keepUnchangedItems(previous, read()?.days.items ?? []),
  );
  // A place name is not part of the record, so the list does not wait for it. Rows
  // are laid out with coordinates first and swap to names as each one is resolved.
  // In another language they have other names, so a change of it asks again
  createEffect(
    () => ({ items: entries(), language: locale() }),
    ({ items }) => {
      void places.load(items.map((item) => item.context));
    },
  );
  const knownTags = createMemo(() => countTags(entries().map((item) => item.text)));

  const days = createMemo(() => scrawlDays(entries(), read()?.notes ?? [], toIsoDate(today)));

  // Today's section is drawn apart from the past days: it is always there, with its heading,
  // the way into select mode and the empty state, even before it has a row. It follows the
  // newest day, so a capture past midnight still lands in it
  const currentDay = createMemo(() => {
    const newest = days()[0]?.date ?? "";
    const opened = toIsoDate(today);
    return newest > opened ? newest : opened;
  });
  const rowsByDate = createMemo(() => new Map(days().map((day) => [day.date, day.rows])));
  const rowsOf = (date: string): ScrawlRow[] => rowsByDate().get(date) ?? [];
  const currentRows = createMemo(() => rowsOf(currentDay()));
  // The past days are listed by date, not by day object: scrawlDays makes new day objects on
  // every call, and `<For>` matching those by reference rebuilt every section for one capture
  const pastDates = createMemo(() =>
    days()
      .map((day) => day.date)
      .filter((date) => date !== currentDay()),
  );

  // Entry datetime -> notes. A chip sits right under its origin entry
  const originNotes = createMemo(() => notesByOrigin(read()?.notes ?? []));
  const notesFor = (item: ScrawlItem): NoteItem[] => originNotes().get(originKeyOf(item)) ?? [];

  /** Kept when a reread changes no title, so the rows with a link are not drawn again. */
  const noteTitles = createMemo(() => noteTitlesOf(read()?.notes ?? []), { equals: sameEntries });

  const jumpToDay = (iso: string): void => {
    setExtraDates((dates) => (dates.includes(iso) ? dates : [...dates, iso]));
    setJumpTo(iso);
  };

  // Landing from a search (?day=): add the data if older than the last 14 days,
  // then scroll to that day's heading
  createEffect(
    () => searchParams.day,
    (day) => {
      if (typeof day !== "string" || !day) {
        return;
      }
      jumpToDay(day);
      setSearchParams({ day: undefined }, { replace: true });
    },
  );

  /**
   * Adding a date rereads the data, so the rows are rebuilt; scrolling right away
   * is undone by the redraw, which returns to the top. Move only after loading ends.
   */
  createEffect(
    () => (onDisk() === undefined || isPending(() => onDisk()) ? null : jumpTo()),
    (iso) => {
      if (!iso) {
        return;
      }
      document.querySelector(`[data-day="${iso}"]`)?.scrollIntoView({ block: "start" });
      setJumpTo(null);
    },
  );

  /** Rereads only the day written to. Rereading every day pays one IPC per day for a single save. */
  const reloadDay = async (date: string): Promise<ScrawlItem[]> => {
    const items = toScrawlItems(date, await typedInvoke("read_scrawl_by_date", { date }));
    setScrawl((prev) => ({
      items: replaceDayItems(prev?.items ?? [], date, items),
      dates: prev?.dates ?? [],
    }));
    return items;
  };

  const capture = async (text: string): Promise<void> => {
    await typedInvoke("save_quick_capture", { text, client: await getClientContext() });
    const items = await reloadDay(toIsoDate(new Date()));
    // A capture appends to the day's file, so the one just left has the highest index
    const [left] = items.toSorted((a, b) => b.index - a.index);
    if (left) {
      setFreshId(left.id);
      setTimeout(() => setFreshId((id) => (id === left.id ? null : id)), FRESH_MS);
      setTakeBackId(left.id);
      setTimeout(() => setTakeBackId((id) => (id === left.id ? null : id)), TAKE_BACK_MS);
      // Where the eye is: the field stays put, so the list brings the new row to it. On a phone
      // the newest is at the top while the field is at the foot, a scroll away
      requestAnimationFrame(() => {
        document.querySelector(`[data-entry="${left.id}"]`)?.scrollIntoView({ block: "nearest" });
      });
    }
  };

  /**
   * Takes the line just sent back out of the day (36) and puts it into the field again. Core
   * checks the line is still the one read (`raw`), so a file that moved meanwhile refuses.
   */
  const takeBack = async (item: ScrawlItem): Promise<void> => {
    setTakeBackId(null);
    try {
      await typedInvoke("delete_scrawl_entry", {
        date: item.date,
        index: item.index,
        raw: item.raw,
      });
    } catch {
      shell.showToast(t().palm.takeBackFailed);
      return;
    }
    await reloadDay(item.date);
    setRefill({ text: item.text });
    shell.showToast(t().palm.takenBack);
  };

  /** Creates a note from `body` and opens it to write. */
  const openNewNote = async (body: string, origin?: string): Promise<void> => {
    const path = await typedInvoke("create_draft", {
      body,
      tags: parseTags(body),
      origin,
      client: await getClientContext(),
    });
    const filename = path.split("/").at(-1);
    if (!filename) {
      return;
    }
    shell.refreshData();
    navigate(writeRoute("note", filename));
  };

  /**
   * ⌘Enter on the input line: the line becomes the new Note's title. A refusal is left to
   * throw: the line keeps what was typed and says so itself (`CaptureBar`'s `onError`).
   */
  const writeNote = (text: string): Promise<void> => openNewNote(`# ${text}\n\n`);

  /** The ways in with no typed line to keep, so a refusal only needs saying. */
  const openNewNoteOrToast = async (body: string, origin?: string): Promise<void> => {
    try {
      await openNewNote(body, origin);
    } catch {
      shell.showToast(t().notes.createFailed);
    }
  };

  /**
   * Promotes an entry into a note. Nothing is written to the entry's file: only the
   * note's frontmatter `origin` links the two, and the chip is derived from it every time.
   */
  const promote = (item: ScrawlItem): Promise<void> =>
    openNewNoteOrToast(item.text, `${item.date}T${item.time}`);

  const openNote = (note: NoteItem): void => {
    navigate(noteRoute(note.kind, note.filename));
  };

  /** Only a Note the list holds is drawn as a link, so one pressed is always found here. */
  const linked = (): NoteItem | undefined =>
    read()?.notes.find((note) => note.filename === peekFile());

  /** Read over the journal first, as a link in a Note is (88). */
  const openLink = (filename: string): void => {
    setPeekFile(filename);
    shell.openSheet("link");
  };

  /**
   * Unlinks a note from its origin entry. Only the record of the link goes; the
   * note itself is untouched. Restoring is just writing the same value back, so
   * like deletion it is handled by Undo, not by a confirmation.
   */
  const unlinkNote = async (note: NoteItem): Promise<void> => {
    const { origin } = note;
    if (!origin) {
      return;
    }
    try {
      await typedInvoke("set_note_origin", { filename: note.filename, origin: null });
    } catch {
      shell.showToast(t().scrawl.unlinkFailed);
      return;
    }
    await refresh(notes);
    shell.showToast(t().scrawl.unlinked, () => {
      void (async () => {
        try {
          await typedInvoke("set_note_origin", { filename: note.filename, origin });
        } catch {
          shell.showToast(t().scrawl.relinkFailed);
          return;
        }
        await refresh(notes);
      })();
    });
  };

  // ---- Bulk delete (select -> hold -> run) ----
  const toggleSelected = (id: string): void => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  /**
   * Deletes `targets` one line at a time, rereads every day touched and says how it went. The
   * select bar and a single entry's action row both come here, so the Stale guard and the
   * reread are one path.
   */
  const deleteEntries = async (targets: ScrawlItem[]): Promise<void> => {
    // A double press must not delete the same index twice
    if (deleting()) {
      return;
    }
    setDeleting(true);
    try {
      const plan = planBulkDelete(targets);
      let deleted = 0;
      try {
        // An index in the same day changes meaning once an earlier delete shifts the rows up, so delete in order, not in parallel
        for (const target of plan) {
          // oxlint-disable-next-line no-await-in-loop
          await typedInvoke("delete_scrawl_entry", {
            date: target.date,
            index: target.index,
            raw: target.raw,
          });
          deleted += 1;
        }
      } catch {
        // Stop at the first refusal. It says the file moved after the screen read it, so the
        // later targets of that day were planned against rows that are gone. Those of other days
        // stop too: the toast and the dropped selection ask for one fresh pick over all of them
      }
      // Reread every day it touched, refused or not: a line already gone has to leave the screen,
      // and the selection's indices no longer point where they did. A day that cannot be reread
      // keeps its old rows, and core's `raw` check refuses to delete any of them again
      await Promise.allSettled(
        [...new Set(plan.map((target) => target.date))].map((date) => reloadDay(date)),
      );
      exitSelecting();
      shell.showToast(
        deleted === plan.length
          ? t().scrawl.deleted(deleted)
          : t().scrawl.deleteFailed(plan.length - deleted),
      );
    } finally {
      setDeleting(false);
    }
  };

  /** Copies a record's text as written, tags included; the clipboard is the way out of a read-only record. */
  const copy = async (item: ScrawlItem): Promise<void> => {
    try {
      await navigator.clipboard.writeText(item.text);
      shell.showToast(t().common.copied);
    } catch {
      shell.showToast(t().common.copyFailed);
    }
  };

  /** The pressed record among the rows as they are now. A reread that moved it made it anew. */
  const open = createMemo<ScrawlItem | undefined>(() => {
    const pressed = shell.sheet() === "entry" ? asked() : null;
    if (!pressed || entries().includes(pressed)) {
      return pressed ?? undefined;
    }
    return entries().find((item) => item.date === pressed.date && item.raw === pressed.raw);
  });
  // Deleted elsewhere, it takes with it what stood under it
  createEffect(
    () => shell.sheet() === "entry" && !open(),
    (gone) => {
      if (gone) {
        shell.closeSheet();
      }
    },
  );

  /** Puts away what stands under the open record, with `row` staying where it is on the screen. */
  const foldOver = (row: Element | null): void => {
    const before = row?.getBoundingClientRect().top ?? 0;
    shell.closeSheet();
    flush();
    if (scrollRef && row) {
      scrollRef.scrollTop += row.getBoundingClientRect().top - before;
    }
  };
  /**
   * A press on a record brings out what can be done with it, and on the same one again puts that
   * away. The row pressed stays under the finger, whatever folds over it.
   */
  const ask = (item: ScrawlItem): void => {
    const pressed = open();
    if (pressed) {
      foldOver(document.querySelector(`[data-entry="${item.id}"]`));
    }
    if (pressed !== item) {
      setAsked(item);
      shell.openSheet("entry");
    }
  };
  /** A press on the page itself asks for nothing, so what was brought out goes. */
  const pressPage = (e: MouseEvent): void => {
    if (open() && e.target instanceof Element && !e.target.closest(".entry")) {
      shell.closeSheet();
    }
  };

  const runDelete = (): Promise<void> => {
    const ids = selected();
    return deleteEntries(entries().filter((item) => ids.has(item.id)));
  };

  const renderRow = (row: ScrawlRow): JSX.Element =>
    row.kind === "scrawl" ? (
      <ScrawlEntry
        item={row.item}
        noteTitles={noteTitles()}
        fresh={freshId() === row.item.id}
        selecting={selecting()}
        selected={selected().has(row.item.id)}
        open={open() === row.item}
        onOpen={() => ask(row.item)}
        onToggle={() => toggleSelected(row.item.id)}
        onTakeBack={
          takeBackId() === row.item.id
            ? () => {
                void takeBack(row.item);
              }
            : undefined
        }
        onOpenLink={openLink}
        onFindTag={shell.findTag}
      >
        <Show when={open() === row.item}>
          <ScrawlActions
            item={row.item}
            notes={notesFor(row.item)}
            onCopy={() => {
              void copy(row.item);
            }}
            onPromote={() => {
              void promote(row.item);
            }}
            onSelect={() => {
              setSelecting(true);
              toggleSelected(row.item.id);
            }}
            onDelete={() => {
              void deleteEntries([row.item]);
            }}
            onOpenNote={openNote}
            onUnlinkNote={(note) => {
              void unlinkNote(note);
            }}
            onClose={shell.closeSheet}
          />
        </Show>
      </ScrawlEntry>
    ) : (
      <RecordRow side={kindWord(row.note.kind)} onOpen={() => openNote(row.note)}>
        {row.note.title}
      </RecordRow>
    );

  // The select bar stands where the foot's line is, so the line steps away meanwhile
  createEffect(selecting, (choosing) => {
    if (!choosing) {
      return;
    }
    shell.setPlacesAway(true);
    return () => shell.setPlacesAway(false);
  });

  // Esc leaves select mode
  createEffect(selecting, (on) => {
    if (!on) {
      return;
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "Escape") {
        return;
      }
      e.preventDefault();
      exitSelecting();
    };
    globalThis.addEventListener("keydown", onKey);
    return () => globalThis.removeEventListener("keydown", onKey);
  });

  return (
    <div class={["scrawl", { "scrawl--selecting": selecting() }]}>
      {/* Newest first, as a feed reads: today at the top under the page's name, older days
          below. The field stays at the foot under the thumb, so a line just sent appears at
          the top and the list goes up to meet it (capture) */}
      <div class="scrawl-scroll" ref={scrollRef} role="presentation" onClick={pressPage}>
        <div class="scrawl-column">
          <section class="day-group day-group--current" data-day={currentDay()}>
            {/* A day with nothing under it says nothing: today is named once it holds a line */}
            <Show when={currentRows().length > 0}>
              <RecordHeading words={formatDayLine(currentDay(), today)} />
            </Show>
            {/* Not yet read is not empty: until then the page says nothing */}
            <Show when={read() && days().length === 0}>
              <p class="scrawl-empty">{t().scrawl.emptyToday}</p>
            </Show>
            <For each={currentRows()}>{renderRow}</For>
          </section>

          <For each={pastDates()}>
            {(date) => (
              <section class="day-group" data-day={date}>
                <RecordHeading words={formatDayLine(date, today)} />
                <For each={rowsOf(date)}>{renderRow}</For>
              </section>
            )}
          </For>
        </div>
      </div>

      {/* New lines are written on the shell's own line, beside the word that names this screen.
          The line is AppLayout's so the word keeps its place between screens; the field stays
          this screen's, carried there by a Portal. Tags, the search and the way back to the
          newest are all asked for from that word */}
      <Show when={!selecting() && shell.placesSlot()} keyed>
        {(slot) => (
          <Portal mount={slot}>
            <CaptureBar
              knownTags={knownTags()}
              refill={refill()}
              onSend={capture}
              onPromote={writeNote}
              onError={() => shell.showToast(t().capture.saveFailed)}
              onSearch={() => shell.openSheet("search")}
              onNewNote={() => {
                void openNewNoteOrToast("");
              }}
            />
          </Portal>
        )}
      </Show>

      <ScrawlScrubber dates={scrawl()?.dates ?? []} scroller={() => scrollRef} onJump={jumpToDay} />

      <Show when={selecting()}>
        <div class="foot-line foot-row" role="toolbar" aria-label={t().scrawl.bulkDelete}>
          <FootMark
            icon="x"
            class="foot-mark--out"
            label={t().common.close}
            onClick={exitSelecting}
          />
          {/* Counting means nothing while nothing is selected: what to do is said instead */}
          <Show
            when={selected().size > 0}
            fallback={
              <>
                <FootSplit />
                <span class="foot-said">{t().scrawl.selectHint}</span>
              </>
            }
          >
            {/* Held, not confirmed (96): a delete of several that cannot be taken back is
                a press that lasts, in the same spot, not a second bar asking */}
            <FootActions
              rows={[
                {
                  id: "delete",
                  label: t().scrawl.deleteCount(selected().size),
                  aside: t().scrawl.count(selected().size),
                  icon: "trash",
                  tone: "danger",
                  hold: t().palm.holdDelete,
                  disabled: deleting(),
                  run: () => {
                    void runDelete();
                  },
                },
              ]}
            />
          </Show>
        </div>
      </Show>

      <Show when={shell.sheet() === "link" && linked()}>
        {(note) => (
          <Loading>
            <LinkPeek
              filename={note().filename}
              title={note().title}
              noteTitles={noteTitles()}
              onOpen={() => {
                shell.closeSheet();
                openNote(note());
              }}
              onClose={shell.closeSheet}
            />
          </Loading>
        )}
      </Show>
    </div>
  );
}
