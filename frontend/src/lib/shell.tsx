import { createContext, createSignal, useContext, onCleanup } from "solid-js";
import type { Accessor } from "solid-js";
import type { JSX } from "@solidjs/web";
import { NO_FILTER } from "./browse";
import type { BrowseFilter } from "./browse";
import type { NoteKind } from "./commands";
import type { NoteItem, ScrawlDays } from "./items";
import type { PaletteScope } from "./search-scope";
import { createLeaveHandlers } from "./leave";
import type { LeaveHandlers } from "./leave";
import type { SaveStatus } from "./note-session";
import type { BackStage } from "./palm-gestures";
import type { DropAt } from "./pick";

/** The save state, for the mark and the details, and the time of the last successful save. */
interface SaveState {
  status: SaveStatus;
  /** A clock time such as "22:18". It means something only when `status` is `savedAt`. */
  at: string;
}

const IDLE_SAVE: SaveState = { status: "idle", at: "" };

/**
 * What is on in the open note, and what it can be asked: the rows on its own sheet
 * (`lib/note-rows.ts`), and the ones that come up while ⌘ is held (`lib/key-rows.ts`). The note
 * lives in Workspace and the held key in AppLayout, so they meet here the way the save state does.
 * `null` while no note is open.
 */
export interface NoteState {
  kind: NoteKind;
  /** Whether the writing screen is up. */
  writing: boolean;
  /** Whether the draft is held against a version: the page is then a version's, and only read. */
  comparing: boolean;
  map: boolean;
  /** Whether its template's examples are drawn. Absent for a note not made from a template. */
  examples?: boolean;
  /** Whether "commit a version" is worth offering: a Codex whose draft has moved on. */
  canCommit: boolean;
  /** How far it has moved since the newest version. Absent before the first. */
  commitDelta?: string;
  /** Whether "back to before this edit" would do anything right now. */
  canRevert: boolean;
  commit: () => void;
  revert: () => void;
  /** Reading → writing, and back. */
  write: () => void;
  done: () => void;
  toggleMap: () => void;
  toggleExamples: () => void;
  /** The note's own sheet, up or down. Nothing while it is being written. */
  toggleSheet: () => void;
  /** The versions, or the way out of comparing with one. Does nothing on a Note. */
  toggleHistory: () => void;
}

/** What the search field opens with. */
interface SearchSeed {
  tags?: string[];
}

/**
 * What the lists read last, held while another screen is up. Coming back draws it at once and
 * the reread lands over it: an empty page filling up on every visit read as a different screen
 * each time.
 */
interface Kept {
  scrawl?: ScrawlDays;
  notes?: NoteItem[];
}

/**
 * What the foot can be asked (`components/FootSheet.tsx`), one at a time. The first four are the
 * app's (AppLayout); the rest belong to the open note, and Workspace draws them.
 */
type SheetName =
  | "places"
  | "make"
  | "templates"
  | "sync"
  | "note"
  | "versions"
  | "backlinks"
  | "link";

interface Toast {
  message: string;
  /** When given, an undo action is offered. */
  undo?: () => void;
  /** A faint summary set beside the message, such as "+312 B since version 4, 7 days on". */
  detail?: string;
}

const TOAST_MS = 5000;

export interface Shell {
  /** The sheet risen from the foot, whoever called it. */
  sheet: Accessor<SheetName | null>;
  openSheet: (name: SheetName) => void;
  closeSheet: () => void;
  paletteOpen: Accessor<boolean>;
  /** The scope carried over when it was opened. Without one, everything is searched. */
  paletteScope: Accessor<PaletteScope | null>;
  openPalette: (scope?: PaletteScope) => void;
  closePalette: () => void;
  /** Non-null while the search field is open. A new seed starts it over. */
  searchSeed: Accessor<SearchSeed | null>;
  /** Without a seed, a field already open keeps what is in it. */
  openSearch: (seed?: SearchSeed) => void;
  closeSearch: () => void;
  /**
   * One level out. A screen with a level of its own under the route (a note opened from the
   * list, a Settings page) hands its "back" here, so the word at a phone's foot, the stroke to
   * the right and Android's back all take the same step. Null at the top of a surface, where
   * there is nothing further out.
   */
  headerBack: Accessor<(() => void) | null>;
  setHeaderBack: (back: (() => void) | null) => void;
  /**
   * The part of the line at a phone's foot that a surface fills with its own controls (Scrawl's
   * field). The line belongs to the shell so the word on it keeps its place between surfaces;
   * what goes beside it stays owned by the surface (a Portal). Undefined while no line is
   * mounted.
   */
  placesSlot: Accessor<HTMLElement | undefined>;
  setPlacesSlot: (slot?: HTMLElement) => void;
  /**
   * Where the foot's "make", carried off its sheet, lands on this screen (a list's rows). The
   * word is the shell's and the rows are the surface's.
   */
  dropAt: Accessor<DropAt | null>;
  setDropAt: (at: DropAt | null) => void;
  /** A surface sends the line away while a bar of its own stands there (Scrawl's select mode). */
  placesAway: Accessor<boolean>;
  setPlacesAway: (away: boolean) => void;
  /** The page alone, every bar gone (85). Two fingers tapped twice, or a row on the note's sheet. */
  paper: Accessor<boolean>;
  setPaper: (paper: boolean) => void;
  /**
   * What a stroke to the right slides away on a screen with a level below it. The screen hands
   * it over (Workspace: the note over its list, writing over reading); null at the top of a
   * surface, where the stroke does nothing.
   */
  backStage: Accessor<(() => BackStage | null) | null>;
  setBackStage: (stage: (() => BackStage | null) | null) => void;
  /**
   * Where a wide window's list is drawn: over the places, on the sheet they rise on, and there
   * only while that sheet is up. The list itself is the page's (Workspace), which fills it.
   */
  listSlot: Accessor<HTMLElement | undefined>;
  setListSlot: (el?: HTMLElement) => void;
  /** Whether the one-line window at the foot is up (68): a Scrawl line from anywhere. */
  quickJot: Accessor<boolean>;
  setQuickJot: (open: boolean) => void;
  noteState: Accessor<NoteState | null>;
  setNoteState: (bar: NoteState | null) => void;
  /**
   * Where the save landed. `Workspace` writes it and `AppLayout` says it (`lib/state-words.ts`),
   * so they meet here. Leaving the surface resets it to `idle`: carried over, a screen that
   * saved nothing would keep saying "saved at 22:18".
   */
  saveState: Accessor<SaveState>;
  setSaveState: (state: SaveState) => void;
  /**
   * The three axes of the Browse screen. Held inside the screen alone, it would have to be
   * narrowed again on every return, and the tags would not be visible from the `⌘K`
   * handling in AppLayout.
   */
  browseFilter: Accessor<BrowseFilter>;
  setBrowseFilter: (filter: BrowseFilter) => void;
  toast: Accessor<Toast | null>;
  showToast: (message: string, undo?: () => void, detail?: string) => void;
  dismissToast: () => void;
  kept: Kept;
  /** The signal to reread the data. When it increases, everything is fetched again. */
  dataVersion: Accessor<number>;
  refreshData: () => void;
  /**
   * The mirror of `refreshData`: the user is leaving the app (`lib/leave.ts`). A screen with
   * something pending registers what writes it; AppLayout runs them all, then syncs.
   */
  onLeave: LeaveHandlers["register"];
  leave: LeaveHandlers["run"];
}

const ShellContext = createContext<Shell>();

/** Throws outside `<ShellProvider>`: the context has no default. */
export function useShell(): Shell {
  return useContext(ShellContext);
}

export function ShellProvider(props: { children: JSX.Element }): JSX.Element {
  const leaveHandlers = createLeaveHandlers();
  const [sheet, setSheet] = createSignal<SheetName | null>(null);
  const [paletteOpen, setPaletteOpen] = createSignal(false);
  const [paletteScope, setPaletteScope] = createSignal<PaletteScope | null>(null);
  const [searchSeed, setSearchSeed] = createSignal<SearchSeed | null>(null);
  const [headerBack, setHeaderBack] = createSignal<(() => void) | null>(null);
  const [placesSlot, setPlacesSlot] = createSignal<HTMLElement | undefined>();
  const [dropAt, setDropAt] = createSignal<DropAt | null>(null);
  const [placesAway, setPlacesAway] = createSignal(false);
  const [paper, setPaper] = createSignal(false);
  const [backStage, setBackStage] = createSignal<(() => BackStage | null) | null>(null);
  const [listSlot, setListSlot] = createSignal<HTMLElement | undefined>();
  const [quickJot, setQuickJot] = createSignal(false);
  const [noteState, setNoteState] = createSignal<NoteState | null>(null);
  const [browseFilter, setBrowseFilter] = createSignal<BrowseFilter>(NO_FILTER);
  const [saveState, setSaveState] = createSignal<SaveState>(IDLE_SAVE);
  const [toast, setToast] = createSignal<Toast | null>(null);
  const [dataVersion, setDataVersion] = createSignal(0);

  let toastTimer: ReturnType<typeof setTimeout> | undefined;

  const clearToastTimer = (): void => {
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = undefined;
    }
  };
  onCleanup(clearToastTimer);

  const shell: Shell = {
    sheet,
    openSheet: setSheet,
    closeSheet: () => setSheet(null),
    paletteOpen,
    paletteScope,
    openPalette: (scope) => {
      setSheet(null);
      setPaletteScope(scope ?? null);
      setSearchSeed(null);
      setPaletteOpen(true);
    },
    closePalette: () => setPaletteOpen(false),
    searchSeed,
    openSearch: (seed) => {
      setSheet(null);
      setPaletteOpen(false);
      setSearchSeed((open) => seed ?? open ?? {});
    },
    closeSearch: () => setSearchSeed(null),
    headerBack,
    // A function is a valid signal value only when wrapped: the setter would call it otherwise
    setHeaderBack: (back) => setHeaderBack(() => back),
    placesSlot,
    setPlacesSlot,
    dropAt,
    // Wrapped, like `headerBack`
    setDropAt: (at) => setDropAt(() => at),
    placesAway,
    setPlacesAway,
    paper,
    setPaper,
    backStage,
    // Wrapped, like `headerBack`: the setter would call a bare function
    setBackStage: (stage) => setBackStage(() => stage),
    listSlot,
    setListSlot,
    quickJot,
    setQuickJot,
    noteState,
    setNoteState,
    saveState,
    setSaveState,
    browseFilter,
    setBrowseFilter,
    toast,
    showToast: (message, undo, detail) => {
      clearToastTimer();
      setToast({ message, undo, detail });
      toastTimer = setTimeout(() => setToast(null), TOAST_MS);
    },
    dismissToast: () => {
      clearToastTimer();
      setToast(null);
    },
    kept: {},
    dataVersion,
    refreshData: () => setDataVersion((v) => v + 1),
    onLeave: leaveHandlers.register,
    leave: leaveHandlers.run,
  };

  return <ShellContext value={shell}>{props.children}</ShellContext>;
}
