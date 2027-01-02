import {
  createDeferred,
  createEffect,
  createMemo,
  createSignal,
  flush,
  lazy,
  Loading,
  Match,
  onCleanup,
  onSettled,
  refresh,
  Show,
  Switch,
  untrack,
} from "solid-js";
import type { JSX } from "@solidjs/web";
import { Portal } from "@solidjs/web";
import { useNavigate, useSearchParams } from "@solidjs/router";
import type { Editor } from "@milkdown/kit/core";
import EmptyPage from "../components/EmptyPage";
import FootMark, { FootSplit } from "../components/FootMark";
import FootSheet from "../components/FootSheet";
import LinkPeek from "../components/LinkPeek";
import MarkdownPreview from "../components/MarkdownPreview";
import type { MindmapViewProps } from "../components/MindmapView";
import NoteActions from "../components/NoteActions";
import type { NotePart } from "../components/NoteActions";
import NoteTitle from "../components/NoteTitle";
import PickRows from "../components/PickRows";
import RecordDays from "../components/RecordDays";
import TagEditor from "../components/TagEditor";
import TitleField from "../components/TitleField";
import { createAside } from "../lib/aside";
import { createCodexHistory } from "../lib/codex-history";
import { isStaleSave, typedInvoke } from "../lib/commands";
import { resolveEditedTime } from "../lib/note-meta";
import { newestFirst } from "../lib/search-hits";
import { readUsedTags } from "../lib/used-tags";
import { refusedForGood } from "../lib/save-refusal";
import { createNoteBuffer } from "../lib/note-buffer";
import { isWriteKey, noteKeys } from "../lib/note-keys";
import { createNoteMetaEditor } from "../lib/note-meta-editor";
import { noteRows } from "../lib/note-rows";
import { createNoteSelection } from "../lib/note-selection";
import { createNoteSession } from "../lib/note-session";
import type { SaveStatus } from "../lib/note-session";
import { getDeviceSignals } from "../lib/client-context";
import { createDebouncedAccessor } from "../lib/debounce";
import { glyphs } from "../lib/glyphs";
import { mapCards } from "../lib/map-cards";
import { outlineToTree } from "../lib/mindmap";
import { noteTitlesOf } from "../lib/note-link";
import { sameEntries } from "../lib/same-entries";
import { examplesShown, extractExamples, setExamplesShown } from "../lib/template-examples";
import { useShell } from "../lib/shell";
import type { NoteState } from "../lib/shell";
import { neighborOf, stepNote, toNoteItems } from "../lib/items";
import type { NoteItem } from "../lib/items";
import { readNoteContent, viewToFrontmatter } from "../lib/note-view";
import type { NoteView } from "../lib/note-view";
import { splitTitle } from "../lib/note-title";
import { formatClock } from "../lib/day-labels";
import { t } from "../lib/i18n";
import { isTypingTarget, matchesShortcut } from "../lib/shortcuts";
import { versionAside } from "../lib/versions";
import { readBackup, writeBackup } from "../lib/edit-backup";
import { claimsSelectAll, selectContents } from "../lib/select-all";
import { tagAt } from "../lib/tag-press";
import { gapAt, placeCaret, placeCaretAfter, startsWriting, tapSpot } from "../lib/tap-to-write";
import { settleOpenedLine } from "../lib/opened-line";
import type { OpenedLine } from "../lib/opened-line";
import type { DropSpot, TapSpot } from "../lib/tap-to-write";
import { createSheetPress } from "../components/SheetPress";
import type { DropTarget, PickRow } from "../lib/pick";
import { plainWords } from "../lib/plain-line";
import { createKeyboardInset } from "../lib/keyboard-inset";
import { createWide, hasPointer } from "../lib/media";
import type { NoteLinkTarget } from "../lib/note-link-plugin";
import type { NoteKind, SearchHit } from "../lib/commands";
import { noteRoute } from "../lib/note-route";
import { ROUTES } from "../lib/routes";
import { inSideColumn } from "../lib/side-list";
import type { SideList } from "../lib/side-list";
import "../styles/workspace.css";

// Milkdown + ProseMirror is not needed until a note is written in. A note that is only read stays
// clear of that weight
const MilkdownEditor = lazy(() => import("../components/MilkdownEditor"));
const MarkdownToolbar = lazy(() => import("../components/MarkdownToolbar"));
const TableMark = lazy(() => import("../components/TableMark"));
const TableSheet = lazy(() => import("../components/TableSheet"));
// The map drags d3 along. It is not loaded until a note with its map laid alongside is opened
const MindmapView = lazy(() => import("../components/MindmapView"));

const UNDO_MS = 5000;
/** How long "saved" stays up. Past that it falls back to showing the save time. */
const SAVED_MS = 2000;
/** How long the map alongside takes to catch up with typing. It catches up before the save (1 s). */
const MAP_DEBOUNCE_MS = 300;
/** The empty table a note with no examples passes. Recreating it redraws the plugin every time. */
const NO_EXAMPLES: ReadonlyMap<string, string[]> = new Map();

/** The ID of a note: its filename without the `.md`. */
const stemOf = (item: NoteItem): string => item.filename.replace(/\.md$/u, "");

async function loadNotes(): Promise<NoteItem[]> {
  return toNoteItems(await typedInvoke("list_notes"));
}

/** The examples a template holds, by the heading they stand under. */
async function readExamples(name: string): Promise<ReadonlyMap<string, string[]>> {
  try {
    const detail = await typedInvoke("read_template", { filename: `${name}.md` });
    return extractExamples(detail.body);
  } catch {
    return NO_EXAMPLES;
  }
}

/**
 * The map laid to the right of the body. Rebuilding the diagram on every keystroke would keep the
 * branches jumping beside the writing, so it catches up once the hand stops.
 */
function NoteMap(
  props: { source: () => string } & Omit<MindmapViewProps, "roots" | "onOpen">,
): JSX.Element {
  const source = createDebouncedAccessor(props.source, MAP_DEBOUNCE_MS);
  return (
    <aside class="detail-map" aria-label={t().notes.map}>
      {/* A mindmap's root is the H1. Passing the body with the title taken off
          gives a diagram of branches with no root */}
      <Loading>
        <MindmapView
          roots={mapCards(outlineToTree(source()))}
          exportStem={props.exportStem}
          onReady={props.onReady}
          onError={props.onError}
        />
      </Loading>
    </aside>
  );
}

interface WorkspaceProps {
  /** Which surface. The same screen serves both `/notes` and `/codex`. */
  kind?: NoteKind;
}

export default function Workspace(props: WorkspaceProps): JSX.Element {
  const kind = (): NoteKind => props.kind ?? "note";
  const shell = useShell();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const today = new Date();

  const [saveStatus, setSaveStatus] = createSignal<SaveStatus>("idle");
  /** The time of the last save that succeeded. The number in "saved at 21:40". */
  const [savedAt, setSavedAt] = createSignal("");

  // The save state is said outside this screen (AppLayout), so it is passed through the shell.
  // Leaving resets it to idle: carried over, a screen nobody is
  // writing on would keep saying "saved at 21:40"
  createEffect(
    () => ({ status: saveStatus(), at: savedAt() }),
    (state) => {
      shell.setSaveState(state);
      return () => shell.setSaveState({ status: "idle", at: "" });
    },
  );
  const [hidden, setHidden] = createSignal<string[]>([]);
  /** The open note's title, body and mode as the screen holds them (`lib/note-buffer.ts`). */
  const buffer = createNoteBuffer();
  const {
    body: noteBody,
    setBody: setNoteBody,
    title: noteTitle,
    setTitle: setNoteTitle,
    view: noteView,
    setView: setNoteView,
    loadedId,
    epoch: bodyEpoch,
    full: fullBody,
  } = buffer;
  /** The title where it is read. The field it is typed in keeps its marks. */
  const titleWords = (): string => plainWords(noteTitle()) || t().notes.untitled;
  /** Whether the tags on the meta line (or the phone's panel) are being edited. */
  const [tagEditing, setTagEditing] = createSignal(false);
  /** What a touch device's toolbar acts on. undefined while no note is open. */
  const [markdownEditor, setMarkdownEditor] = createSignal<Editor | undefined>();
  let reportTyped: (() => void) | undefined;

  /** The notes as another screen left them, unless the one asked for is too new to be among them. */
  const keptNotes = (): NoteItem[] | undefined => {
    const file = untrack(() => searchParams.file);
    const kept = shell.kept.notes;
    return typeof file !== "string" || kept?.some((item) => item.filename === file)
      ? kept
      : undefined;
  };
  const notes = createDeferred<NoteItem[] | undefined>(loadNotes, { loadingValue: keptNotes() });
  createEffect(notes, (list) => {
    if (list) {
      shell.kept.notes = list;
    }
  });
  const refetchNotes = (): Promise<unknown> => refresh(notes);
  // It does not open until "new" is pressed, but starting the read at that moment draws an empty
  // menu once. There are only a few of them, so fetching them with the list costs nothing visible

  let detailBodyRef: HTMLDivElement | undefined;
  let detailPaneRef: HTMLDivElement | undefined;
  let peekRef: HTMLDivElement | undefined;
  /** The reading page drawn under the writing one while a finger slides writing away (61). */
  const [peekReading, setPeekReading] = createSignal(false);
  /** The note a `[[link]]` points at, raised over this one (88) while its sheet is up. */
  const [peekFile, setPeekFile] = createSignal<string | null>(null);
  /** The timer that drops "saved" down to showing the save time. */
  let savedTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * The sign that a save landed. Leaving the green "saved" up would light the edge of vision the
   * whole time someone is writing. Show it for 2 seconds, then let it settle into the time.
   */
  const markSaved = (): void => {
    clearTimeout(savedTimer);
    setSavedAt(formatClock(new Date()));
    setSaveStatus("saved");
    savedTimer = setTimeout(() => setSaveStatus("savedAt"), SAVED_MS);
  };

  const wide = createWide();

  // The list brings both stores in at once. Narrowing by surface happens here: rather than one IPC
  // call per surface, it is better to hold all of them so `?file=` knows where to send you
  const allItems = createMemo<NoteItem[]>(() => {
    const dropped = new Set(hidden());
    return (notes() ?? []).filter((item) => !dropped.has(item.id));
  });
  const visibleItems = createMemo<NoteItem[]>(() =>
    allItems().filter((item) => item.kind === kind()),
  );

  /**
   * Which surface the target of an entry that knows only an ID (`?file=`, `[[link]]`, a backlink)
   * lives on. It cannot be known before the list arrives, hence undefined.
   */
  const kindOf = (filename: string): NoteKind | undefined =>
    notes()?.find((item) => item.filename === filename)?.kind;

  /** What this surface opens on: the note asked for, or else the one it was left on. */
  const first = untrack(() =>
    typeof searchParams.file === "string" ? searchParams.file : shell.kept.read[kind()],
  );
  /** The note being looked at, and whether the body on screen is its (`lib/note-selection.ts`). */
  const { setSelectedId, selected, selectedKey, loaded } = createNoteSelection(
    visibleItems,
    loadedId,
    first,
  );

  /** The open Codex's versions and compare mode (`lib/codex-history.ts`). */
  const codexHistory = createCodexHistory({
    kind,
    selected: () => selected(),
    loaded: () => loaded(),
    body: () => fullBody(),
    refreshList: () => refetchNotes(),
    showToast: (text, undo, detail) => shell.showToast(text, undo, detail),
  });
  const {
    rows: versionRows,
    compared,
    status: versionStatus,
    marked,
    same: sameAsVersion,
    canCommit,
    refetchStatus: refetchVersionStatus,
    refresh: refreshVersions,
    compare: compareWith,
    leave: stopComparing,
  } = codexHistory;
  /** Whether the draft is held against a version: the page is then only read. */
  const comparing = (): boolean => compared() !== undefined;

  /**
   * Whether the note is open to write (ADR 0003). A record opens in the viewer and is written
   * only after Enter, e or a double click, so nothing is rewritten by accident and the
   * read-only lock has nothing left to guard (ADR 0004). The URL carries it, so back and
   * forward move between the two as well. `view: preview` in the frontmatter is left as written
   * and now means what every note does: it opens in the viewer.
   */
  const writing = createMemo<boolean>(() => searchParams.edit === "1");

  /** Whether the map is laid alongside. The same `view` key remembers it as `mindmap`. */
  const mapOpen = createMemo<boolean>(() => noteView() === "mindmap");
  /** A version is compared without the map. */
  const mapShown = (): boolean => mapOpen() && !comparing();
  /** Saves the map that is up as a picture. The map itself hands it out. */
  let saveMap: (() => void) | undefined;

  /**
   * Whether a phone is reading: then the title and its lines are the top of the scrolling page
   * rather than a block pinned over it, and scroll away as the text is read (4). Not with the
   * map up: a phone swaps the body for the map, and the title would go with it.
   */
  const headInBody = (): boolean => !wide() && !writing() && !mapShown();

  /**
   * The table that resolves `[[ID]]` to a title. The preview looks it up every time it draws.
   * It is not narrowed by surface: a note moved from Note to Codex is still pointed at by the same
   * ID, and opening it sends you to the other surface.
   *
   * The list is reread on every return to the window. A rebuilt table with the same titles is
   * dropped, so the preview does not draw the whole body again for nothing.
   */
  const noteTitles = createMemo(() => noteTitlesOf(allItems()), { equals: sameEntries });

  /** The candidates for `[[` completion. From both surfaces. A link to itself is not offered. */
  const linkTargets = (): NoteLinkTarget[] =>
    allItems()
      .filter((item) => item.id !== selected()?.id)
      .map((item) => ({ id: stemOf(item), title: item.title }));

  /**
   * A template's examples. Only a note born from a template looks them up.
   *
   * They are never written into the note's file, so they cannot be read from the body: the only
   * way is to read the template its origin (`template:`) names again. If that cannot be read,
   * nothing is shown: someone who deleted a template is not shown what they deleted.
   */
  const exampleTemplate = createMemo(() => (examplesShown() ? selected()?.template : undefined));
  const templateExamples = createAside(() => {
    const name = exampleTemplate();
    return name === undefined ? undefined : readExamples(name);
  });
  const examples = (): ReadonlyMap<string, string[]> => templateExamples() ?? NO_EXAMPLES;

  // The records that point at this note with [[ID]]. Derived by a scan each time it is opened
  const openedFile = createMemo(() => selected()?.filename);
  const backlinks = createAside(() => {
    const filename = openedFile();
    return filename === undefined ? undefined : typedInvoke("find_backlinks", { filename });
  });

  /** What is out under the line of the note: its details, its tags, what points here. */
  const [part, setPart] = createSignal<NotePart | null>(null);
  /** Lifts the sheet of a table over the keyboard it is being written with. */
  const keyboard = createKeyboardInset(() => shell.sheet() === "table");

  /** The frontmatter the line edits: own tags, created time (`lib/note-meta-editor.ts`). */
  const {
    meta: currentMeta,
    failed: metaFailed,
    save: saveMeta,
    restoreTag,
  } = createNoteMetaEditor({
    active: () => shell.sheet() === "note",
    selected: () => selected(),
    refreshList: () => refetchNotes(),
    showToast: (text) => shell.showToast(text),
  });

  /**
   * Tags used anywhere, most used first: the suggestions under the tag input. Counted in core
   * over every record, and only once the tags are pressed. Without them a tag
   * can still be typed in full.
   */
  const usedTags = createAside(() => (tagEditing() ? readUsedTags() : undefined));

  /**
   * Replaces the whole body on screen. The editor holds its own document as the truth, so anything
   * that comes through here rebuilds it (`bodyEpoch`). Sending the pieces separately would draw a
   * moment in the wrong mode, so title, body and mode are set at once.
   */
  const showBody = (id: string, title: string, body: string, view: NoteView): void => {
    // The 2 seconds of "saved" belong to the previous note. Carried over, a note that was not
    // saved would show "saved at 21:40"
    clearTimeout(savedTimer);
    buffer.show(id, title, body, view);
    setSaveStatus("idle");
  };

  /**
   * The mediation between the body on disk and the screen (`lib/note-session.ts`). Reading, the
   * revision, autosave and the backup taken on a refusal are all decided there. The screen holds
   * only how things are shown.
   */
  const session = createNoteSession({
    selected: () => selected(),
    loaded: () => loaded(),
    body: () => buffer.written().body,
    bodyEpoch: () => buffer.written().epoch,
    bodyHasFocus: () => Boolean(detailBodyRef?.contains(document.activeElement)),
    takeTyped: () => reportTyped?.(),
    store: localStorage,
    read: (filename) =>
      readNoteContent(
        () => typedInvoke("read_note", { filename }),
        () => typedInvoke("read_note_meta", { filename }),
      ),
    write: async (filename, body, revision) =>
      typedInvoke("update_draft", {
        filename,
        body,
        client: await getDeviceSignals(),
        revision,
      }),
    showBody,
    showView: setNoteView,
    refreshList: () => refetchNotes(),
    setStatus: (status) => {
      // A failure must outlive the 2 seconds of "saved" still counting down from the last save
      clearTimeout(savedTimer);
      setSaveStatus(status);
    },
    onSaved: () => {
      markSaved();
      // "+X B from version N" compares the newest version with the draft. Every write changes it
      if (kind() === "codex") {
        void refetchVersionStatus();
      }
    },
    showToast: (text) => shell.showToast(text),
  });

  // ---- read the selected note's body and view mode ----
  // What is followed is only "which note is being looked at". Following the item itself would
  // reread the body on every refetch of the list, swapping the body under an open editor
  createEffect(selectedKey, (key) => {
    const item = untrack(selected);
    shell.kept.read[kind()] = key;
    // Moving to another note folds the edit session. If the place to return to stayed the
    // previous note's body, the next save would crush another note's backup
    session.drop();
    // The version compared and the half-typed tag belong to the note that was open
    stopComparing();
    setTagEditing(false);
    if (!item) {
      showBody("", "", "", "editor");
      return;
    }
    // Until it arrives it is "nobody's body yet". Fold the previous note's editor and make the
    // title unwritable too. Standing it up once after the body arrives is lighter than standing
    // an empty editor first and rebuilding it with the body
    buffer.unload();
    // Opening another note is the person's intent. The pending save has already been flushed by
    // `settleEdit`, so it is fine to give way even with the cursor still in the body
    void session.reload(item, true);
  });

  /**
   * Remembers the view mode. `view` is a single key, so read-only and the map are never both
   * up: whichever was pressed later stays.
   */
  const setView = async (item: NoteItem, next: NoteView): Promise<void> => {
    const previous = noteView();
    // Switch without waiting for the write. The write can fail on a note with broken frontmatter,
    // and in that case only the display is put back
    setNoteView(next);
    shell.closeSheet();
    try {
      await typedInvoke("set_note_view", {
        filename: item.filename,
        view: viewToFrontmatter(next),
      });
      await refetchNotes();
    } catch {
      setNoteView(previous);
    }
  };

  /** Viewer → writing. Replaces the entry, so back leaves the note rather than the mode. */
  const startWriting = (): void => {
    if (selected() && !comparing()) {
      shell.closeSheet();
      setSearchParams({ edit: "1" }, { replace: true });
    }
  };

  /** Writing → viewer. The save is automatic, so there is no "save and close". */
  const stopWriting = (): void => {
    void session.settleEdit();
    setSearchParams({ edit: undefined }, { replace: true });
  };

  /** A note chosen in the column opens in the viewer, whichever note was being written. */
  const openInViewer = (): void => {
    if (writing()) {
      stopWriting();
    }
  };

  const toggleMap = (item: NoteItem): Promise<void> =>
    setView(item, mapOpen() ? "editor" : "mindmap");

  // Leaving the app writes the save still waiting on its debounce. On Android the process
  // may be gone before the timer fires
  onCleanup(shell.onLeave(() => session.settleEdit()));

  // A save still waiting is written on the way out. Not `onCleanup`: the save shows its state,
  // and nothing may be written from there
  onSettled(() => () => {
    clearTimeout(savedTimer);
    session.dispose();
  });

  // Refetch the data after a sync or a record made elsewhere. The first read happens by itself, so
  // without defer every note would be reread twice right after mount
  createEffect(
    () => shell.dataVersion(),
    () => {
      void refetchNotes();
      // Refetching the list alone leaves a note that stays open showing its old body. What came
      // down through sync is reread here. It only reads; it never writes back
      const item = untrack(selected);
      // Never touch it while someone is writing. Replacing the body destroys the cursor, the
      // selection, the scroll and the IME state (editor skill). The same holds while a save is
      // pending: what was typed is not on disk yet, so rereading would throw it away.
      // For both, the next Step (file watching) raises a toast and lets the person decide
      if (item && !untrack(() => session.isTyping())) {
        void session.reload(item);
      }
      // Versions grow through sync too. The filename is the same, so nothing asks for them
      // again by itself
      if (kind() === "codex") {
        refreshVersions();
      }
    },
    { defer: true },
  );

  /**
   * Looks at another note. The URL lets go of the one it named: that one asked for again (by a
   * search, by a widget) would otherwise be no change of it, and open nothing.
   */
  const lookAt = (id: string | null): void => {
    setSelectedId(id);
    if (searchParams.file !== undefined && searchParams.file !== id) {
      setSearchParams({ file: undefined }, { replace: true });
    }
  };

  /**
   * The one entry that replaces the selection. A tap in the column, a widget's `?file=`, creating a
   * new note, a template and a backlink all come through here. Writing "what to do if an edit is
   * under way" at each entry would let the one entry it was forgotten at carry the previous note's
   * body into the next note. However many entries appear, it stays written in one place.
   */
  async function switchTo(id: string): Promise<void> {
    await session.settleEdit();
    lookAt(id);
  }

  const select = (item: NoteItem): void => {
    shell.closeSheet();
    openInViewer();
    void switchTo(item.id);
  };

  /**
   * Opens the note an ID points at. If it lives on another surface, send there: selecting an id
   * that is not in this surface's list would only fall back to the first note.
   */
  const openFile = async (filename: string): Promise<void> => {
    const other = kindOf(filename);
    if (other && other !== kind()) {
      navigate(noteRoute(other, filename));
      return;
    }
    await switchTo(filename);
  };

  const openBacklink = (hit: SearchHit): void => {
    if (hit.kind !== "scrawl" && hit.filename) {
      void openFile(hit.filename);
    } else {
      navigate(`${ROUTES.SCRAWL}?day=${hit.date}`);
    }
  };

  // Only when arriving from a widget row with `?file=`, open that one note. It can arrive before
  // the list does, but the id is the filename itself, so it can be set in advance
  createEffect(
    () => searchParams.file,
    (file) => {
      if (typeof file === "string" && file) {
        void switchTo(file);
      }
    },
  );

  // A widget or a `[[link]]` knows only the ID and lands on `/notes?file=`. If the target is a
  // Codex, replace it with `/codex?file=` once the list arrives. The note does not live on this
  // surface, so leaving it in the history would not make it a place to go back to
  createEffect(
    () => {
      const { file } = searchParams;
      const home = typeof file === "string" && file ? kindOf(file) : undefined;
      return home && home !== kind() ? noteRoute(home, String(file)) : undefined;
    },
    (elsewhere) => {
      if (elsewhere) {
        navigate(elsewhere, { replace: true });
      }
    },
  );

  /** Puts the cursor in the body. A note just promoted is handed over ready to write in. */
  const focusBody = (): void => {
    detailBodyRef?.querySelector<HTMLElement>(".ProseMirror")?.focus();
  };

  /**
   * The title is the H1 at the top of the body itself. Every keystroke rides the same autosave as
   * the body.
   */
  const editTitle = (value: string): void => {
    if (!loaded()) {
      return;
    }
    session.ensure();
    setNoteTitle(value);
    session.schedule();
  };

  /**
   * Leaving the title field flushes the pending save and rereads the list once. The title shown
   * in a row is derived from the first line of the body, so without the reread only the list
   * would be left with the old title.
   */
  const commitTitle = async (): Promise<void> => {
    session.cancelPending();
    // AIDEV-NOTE: a fresh copy, not the one the timer held. The blur comes while this note is
    // still on screen, and the copy must carry the characters just typed into the title field
    await session.flush();
    await session.refreshListIfStale();
  };

  /**
   * Where the tap that opened the writing screen landed. `undefined` when the screen was opened
   * another way (Enter, e, "write", a new note): the caret then goes where the editor puts it.
   */
  let tapped: TapSpot | null | undefined;
  /**
   * Where a drop asked the writing screen about to open to start (7): a new line after that
   * block or item, or after the body's last for `null`, as Enter there would open it.
   * `undefined` when the screen was not opened by a drop.
   */
  let dropped: DropSpot | null | undefined;
  /**
   * The line a drop opened, still empty (`lib/opened-line.ts`). Until the body reads otherwise
   * nothing is saved; leaving the writing screen drops it with the editor, and the viewer reads
   * the body as it was.
   */
  let openedLine: OpenedLine | undefined;

  /** Writes from a dropped spot, or the body's end for `null`, on a line of its own (7). */
  const writeAt = (spot: DropSpot | null): void => {
    dropped = spot;
    startWriting();
  };

  /**
   * Where a carried "write" lands on the page being read (7): the gap between the two blocks it
   * is let go between, drawn as a line across the column. Off the page, or while the page is not
   * the viewer, nothing takes it.
   */
  const pageTargetAt = (x: number, y: number): DropTarget | null => {
    const body = detailBodyRef;
    const preview = body?.querySelector<HTMLElement>(":scope > .markdown-preview");
    if (!body || !preview || writing() || comparing() || !selected()) {
      return null;
    }
    const area = body.getBoundingClientRect();
    if (x < area.left || x > area.right || y < area.top || y > area.bottom) {
      return null;
    }
    const gap = gapAt(preview, y);
    if (!gap) {
      return null;
    }
    const column = preview.getBoundingClientRect();
    return {
      label: t().reach.dropInPage,
      line: { left: column.left, top: gap.y, width: column.width },
      drop: () => writeAt(gap.spot),
    };
  };

  /** "Make" let go on a row (7): that note, open to write on a fresh last line. */
  const appendTo = async (item: NoteItem): Promise<void> => {
    openInViewer();
    // Settled first: the line must open in this note's editor, not the one being left
    await switchTo(item.id);
    writeAt(null);
  };

  /**
   * The foot's "write" (7): tapped it writes; pressed and slid, it is carried into the page and
   * let go between two blocks to write from there.
   */
  const write = createSheetPress({
    rows: () => [],
    label: () => t().viewer.write,
    holdMs: 0,
    carry: () => ({ label: t().reach.carryWrite, targetAt: pageTargetAt }),
  });

  const onBodyClick = (e: MouseEvent): void => {
    const target = e.target instanceof Element ? e.target : null;
    const noteLink = target?.closest("a.note-link");
    if (noteLink instanceof HTMLElement && noteLink.dataset.file) {
      // Raised over this note, not opened in its place (88): read it, then open or put it away
      setPeekFile(noteLink.dataset.file);
      shell.openSheet("link");
      return;
    }
    const tag = writing() ? undefined : tagAt(e);
    if (tag) {
      shell.findTag(tag);
      return;
    }
    // One tap on the page writes, at the spot it landed (R3). What answers a tap itself (links,
    // checkboxes, code copy, diagrams) keeps it; a drag that selected text stays a selection.
    // A phone's head scrolls inside the page, but its title and lines are not the text
    if (
      !writing() &&
      !comparing() &&
      target &&
      !target.closest(".detail-head") &&
      startsWriting(e)
    ) {
      const preview = detailBodyRef?.querySelector(".markdown-preview");
      tapped = preview ? tapSpot(preview, e.clientX, e.clientY, target) : null;
      startWriting();
    }
  };

  /**
   * Swaps the "body before the edit" left on this device with the current body. Being a swap,
   * pressing again puts it back: what it returns to is always exactly one step.
   *
   * On a note that cannot be written to disk, the swap is dropped and the backup is only shown on
   * screen. The reasons a backup exists (a corrupt record, a deleted note, a file that cannot be
   * read as text) are the same reasons a write is refused, so showing it only when the write
   * succeeded would leave the backup sitting there with no way anywhere to get it out. On screen,
   * a person can select it and copy it.
   */
  const revertEdit = async (item: NoteItem): Promise<void> => {
    const backup = readBackup(localStorage, item.filename);
    const current = fullBody();
    // Before it arrives, the body on screen is the previous note's. It must not become the backup.
    // While comparing, the body on screen is a version's
    if (!loaded() || comparing() || backup === null || backup === current) {
      return;
    }
    // Same rule as the autosave (`flush`): a write with no revision would land on a body nobody
    // here has read. Nothing on screen has changed yet, so the pending save is left to run
    const read = session.revisionOf(item.filename);
    if (read === undefined) {
      shell.showToast(t().notes.revertFailed);
      return;
    }
    // Drop the pending save. The body now on screen is about to become the backup, so there is no
    // point going to disk to write the same thing again
    session.cancelPending();
    let written = true;
    try {
      const revision = await typedInvoke("update_draft", {
        filename: item.filename,
        body: backup,
        client: await getDeviceSignals(),
        revision: read,
      });
      session.setRevision(item.filename, revision);
    } catch (error) {
      // On a note writable after a reread (Stale, a temporary failure), end without showing it.
      // Disk and screen would silently diverge, and the next save crushes the body with the backup
      if (!refusedForGood(error)) {
        shell.showToast(t().notes.revertFailed);
        return;
      }
      written = false;
    }
    if (written) {
      // After the swap, the current "place to return to" is the body from before it. When the
      // write failed there is no swap: the backup is still the only copy of those characters,
      // and every press can bring out the same thing
      writeBackup(localStorage, item.filename, current);
    }
    // Reopen as a session that has finished taking the backup
    session.reopenAt(item.filename, backup);
    const titled = splitTitle(backup);
    // Rebuild the editor itself. Inserting would not put the reverted body on screen
    showBody(item.id, titled.title, titled.body, noteView());
    shell.closeSheet();
    if (written) {
      // A row's title is derived from the body's first line; with no write it has not changed.
      // On a deleted note the whole row goes here, and the backup just shown drops off the screen
      await refetchNotes();
    }
    shell.showToast(written ? t().notes.reverted : t().notes.shownFromBackup);
  };

  /** Commits the current draft as a version (`codexHistory.commit`). */
  const commitVersion = async (item: NoteItem): Promise<void> => {
    if (kind() !== "codex" || !loaded()) {
      return;
    }
    shell.closeSheet();
    // The body on disk is committed. Unless the in-flight save lands, the last typing misses it
    await session.settleWrites();
    await codexHistory.commit(item);
  };

  /**
   * ⌘⇧H, and the word on the note's line: the versions to compare with, or the way out of
   * comparing with one. Versions are committed on other devices too, so they are read again each
   * time they are asked for.
   */
  const toggleHistory = (): void => {
    if (kind() !== "codex") {
      return;
    }
    if (shell.sheet() === "versions") {
      shell.closeSheet();
      return;
    }
    if (comparing()) {
      stopComparing();
      return;
    }
    openInViewer();
    refreshVersions();
    shell.openSheet("versions");
  };

  /**
   * Holds the draft against a version. The body on disk is what is compared, and "restore" also
   * commits the body on disk as "before the restore": begun while keystrokes exist only on screen,
   * it would lose them into neither.
   */
  const compareVersion = async (id: string): Promise<void> => {
    shell.closeSheet();
    await session.settleWrites();
    compareWith(id);
  };

  /**
   * Brings out what can be done with the note, under its title. ⌘⇧I brings the details with it. A
   * phone scrolls the title away with the text, so the page goes back up to it.
   */
  const openActions = (out: NotePart | null = null): void => {
    openInViewer();
    stopComparing();
    setTagEditing(false);
    setPart(out);
    shell.openSheet("note");
    if (headInBody()) {
      detailBodyRef?.scrollTo({ top: 0 });
    }
  };

  /** With no tag yet there is nothing to read among them, only one to add. */
  const showPart = (next: NotePart | null): void => {
    setPart(next);
    setTagEditing(next === "tags" && selected()?.tags.length === 0);
  };

  /** A stroke to the left on a row (25): the note is taken up as a press on it would, and asked. */
  const askRow = async (item: NoteItem): Promise<void> => {
    openInViewer();
    await switchTo(item.id);
    openActions();
  };

  /** A press on the title, ⌘. and a push up on the foot. Nothing interrupts the writing hand. */
  const toggleActions = (): void => {
    if (shell.sheet() === "note") {
      shell.closeSheet();
    } else if (!writing()) {
      openActions();
    }
  };

  /**
   * Makes a version's body the draft. core commits "before the restore" first, so the restore
   * itself can be undone from the history too. The write goes through the same check as
   * `update_draft`, so if it was rewritten outside after the read, it gives way by the same path.
   */
  const restoreVersion = async (item: NoteItem, id: string): Promise<void> => {
    if (!loaded()) {
      return;
    }
    // The revision from when the body on screen was read. Where to fall back if the reread misses.
    // Without one the restore would write over a draft nobody here has read, so it is not sent
    const read = session.revisionOf(item.filename);
    if (read === undefined) {
      shell.showToast(t().codex.restoreFailed);
      return;
    }
    // Drop the pending save. What is restored is the body on disk; keystrokes on screen do not go
    // into the "before the restore" version, but they were settled before the comparing began
    session.cancelPending();
    try {
      const revision = await typedInvoke("restore_note_version", {
        filename: item.filename,
        id,
        client: await getDeviceSignals(),
        revision: read,
      });
      session.setRevision(item.filename, revision);
    } catch (error) {
      if (isStaleSave(error)) {
        await session.yieldToOutsideEdit(session.snapshotFor(item), error);
      } else {
        shell.showToast(t().codex.restoreFailed);
      }
      return;
    }
    // The restored body is on disk. Rereading makes the screen show it too
    session.drop();
    stopComparing();
    const shown = await session.reload(item, true);
    if (!shown) {
      // The reread did not reach the screen. The restored body is on disk, but the screen still
      // shows the body from before the restore. Leaving the revision alone at the post-restore one
      // would let the next keystroke's save slip past core's check and silently crush the version
      // just restored.
      // Put the revision back to "the one from when the body on screen was read" and keep the pair
      // intact. The next save is refused as Stale, what was typed is set aside as a backup, and the
      // reread runs once more (`yieldToOutsideEdit`).
      // AIDEV-NOTE: stopping the edit (dropping `loadedId`) was rejected. Riding the existing Stale path, which sets aside what was typed, loses less
      session.setRevision(item.filename, read);
    }
    await refetchNotes();
    refreshVersions();
    shell.showToast(shown ? t().codex.restored : t().codex.restoredNotShown);
  };

  /** The note the cursor was last handed to. Once per opening, not on every reload. */
  let focusedFor: string | undefined;

  // Entering the writing screen (a promotion, a new note, Enter in the viewer) hands the note
  // over ready to write in as soon as the body arrives
  createEffect(
    () => {
      const id = selected()?.id;
      return {
        writes: writing(),
        // The id once its body is on screen
        id: id === loadedId() ? id : undefined,
        // When the body arrives there is still nowhere to put it. The editor is loaded lazily and
        // ProseMirror's DOM appears only after create. It is rebuilt together with the body
        // (`bodyEpoch`), so what is visible here is only the editor of the current body
        ready: markdownEditor(),
      };
    },
    ({ writes, id, ready }) => {
      if (!writes) {
        focusedFor = undefined;
        openedLine = undefined;
        return;
      }
      if (id === undefined || focusedFor === id || !ready) {
        return;
      }
      focusedFor = id;
      const editor = detailBodyRef?.querySelector<HTMLElement>(".ProseMirror");
      if (editor && dropped !== undefined) {
        // A drop asked for a line of its own there (7). The editor's module is already loaded (it
        // is on screen), so this import costs nothing; static, it would pull ProseMirror into the
        // chunk a note is only read with
        placeCaretAfter(editor, dropped);
        void (async () => {
          const { openLineAtCaret } = await import("../lib/open-line");
          requestAnimationFrame(() => {
            // The editor reports the change only after its debounce, so the line is known as
            // empty before the first report of it arrives
            const empty = openLineAtCaret(ready);
            openedLine = empty === undefined ? undefined : { id, empty };
          });
        })();
      } else if (editor && tapped !== undefined) {
        placeCaret(editor, tapped);
      } else {
        focusBody();
      }
      tapped = undefined;
      dropped = undefined;
    },
  );

  // ⌘A in the writing screen selects the body, with the caret brought back if a press on the
  // strip or the margin took it out (`lib/select-all.ts`). In the editor and the title field
  // the key never reaches here as ours: those select their own text. The viewer's ⌘A is the
  // page's own; workspace.css leaves the controls around the note out of it
  onSettled(() => {
    const onSelectAll = (e: KeyboardEvent): void => {
      const editor = detailBodyRef?.querySelector<HTMLElement>(".ProseMirror");
      if (!writing() || !editor || !claimsSelectAll(e)) {
        return;
      }
      e.preventDefault();
      editor.focus();
      selectContents(editor);
    };
    globalThis.addEventListener("keydown", onSelectAll);
    return () => globalThis.removeEventListener("keydown", onSelectAll);
  });

  const revertable = createMemo<boolean>(() => {
    const item = selected();
    if (!item) {
      return false;
    }
    const backup = readBackup(localStorage, item.filename);
    return backup !== null && backup !== fullBody();
  });

  /**
   * Whether "back to before this edit" would do something now. While comparing, the body on
   * screen is a version's, not the draft.
   */
  const canRevert = (): boolean => revertable() && !comparing();

  /**
   * How far the draft has moved since the newest version, for the commit to carry on itself
   * (92). Nothing before the first version: there is no "since" to measure from.
   */
  const commitDelta = (): string | undefined => {
    const status = versionStatus();
    return status && status.count > 0 && status.dirty
      ? t().codex.sizeDelta(status.bytes_delta)
      : undefined;
  };

  // Said and asked outside the page too (the rows under a held ⌘). Leaving the surface clears it,
  // the way the save state is cleared
  const noteState = createMemo((): NoteState | null => {
    const item = selected();
    if (!item || !loaded()) {
      return null;
    }
    return {
      kind: kind(),
      writing: writing(),
      comparing: comparing(),
      map: mapShown(),
      examples: item.template === undefined ? undefined : examplesShown(),
      canCommit: canCommit(),
      commitDelta: commitDelta(),
      canRevert: canRevert(),
      commit: () => {
        void commitVersion(item);
      },
      revert: () => {
        void revertEdit(item);
      },
      write: startWriting,
      done: stopWriting,
      toggleMap: () => {
        void toggleMap(item);
      },
      saveMap: () => saveMap?.(),
      toggleExamples: () => {
        setExamplesShown(!examplesShown());
      },
      toggleActions,
      toggleHistory,
    };
  });
  createEffect(noteState, (state) => {
    shell.setNoteState(state);
    return () => shell.setNoteState(null);
  });

  /**
   * The keys that act on the open note. They are taken here because the target is "the one note
   * now selected": AppLayout's table holds only what means the same on every screen.
   *
   * The keys here are chosen not to collide with Milkdown (#211). Even so, the editor is
   * given precedence (`defaultPrevented`) so that when the editor takes more keys later, this
   * does not snatch keystrokes away in the middle of writing.
   *
   * Cmd-Up and Cmd-Down (to the start and end of the document) are the browser's default behavior,
   * and nobody calls preventDefault. Here they are told apart by whether the cursor is inside text.
   */
  onSettled(() => {
    // The rows tried in order (lib/note-keys.ts)
    const keys = noteKeys({
      toggleActions,
      toggleMap,
      revertEdit,
      openDetails: () => openActions("details"),
      commitVersion,
      toggleHistory,
      isCodex: () => kind() === "codex",
    });
    const onKeyDown = (e: KeyboardEvent): void => {
      const item = selected();
      // The column over the note has keys of its own
      const listed = shell.sheet() === "list" || shell.sheet() === "search";
      if (!item || e.defaultPrevented || listed || inSideColumn(e.target)) {
        return;
      }
      if (isWriteKey(e, writing())) {
        e.preventDefault();
        startWriting();
        return;
      }
      const typing = isTypingTarget(e.target);
      // The column reads newest first from the top: ⌘↓ is the next one, drawn below
      const step = matchesShortcut(e, "notePrev") ? -1 : Number(matchesShortcut(e, "noteNext"));
      if (step !== 0) {
        if (typing) {
          return;
        }
        const next = stepNote(visibleItems(), item.id, step);
        if (next) {
          e.preventDefault();
          void switchTo(next);
        }
        return;
      }
      for (const key of keys) {
        if (matchesShortcut(e, key.shortcut) && (key.when?.() ?? true)) {
          e.preventDefault();
          void key.run(item);
          return;
        }
      }
    };
    globalThis.addEventListener("keydown", onKeyDown);
    return () => globalThis.removeEventListener("keydown", onKeyDown);
  });

  /** One step out: what is compared, or the writing. A note that is only read is not a step in. */
  const back = (): void => {
    if (comparing()) {
      stopComparing();
    } else {
      stopWriting();
    }
  };
  createEffect(
    () => comparing() || writing(),
    (within) => {
      if (!within) {
        return;
      }
      shell.setLevel(back);
      return () => shell.setLevel(null);
    },
  );

  /**
   * What a stroke to the right slides on a phone (61): the writing page, with the same note to be
   * read under it. Let go short of a third and it springs back; nothing has moved.
   */
  createEffect(
    () => writing() && !wide(),
    (slides) => {
      if (!slides) {
        return;
      }
      shell.setBackStage(() => {
        const page = detailPaneRef;
        if (!page) {
          return null;
        }
        setPeekReading(true);
        // The page to slide away from has to stand before it is handed over
        flush();
        return {
          page,
          under: peekRef,
          done: (commit) => {
            setPeekReading(false);
            if (commit) {
              stopWriting();
            }
          },
        };
      });
      return () => shell.setBackStage(null);
    },
  );

  /** What the column at the left lists here (`lib/side-list.ts`). */
  const sideList = (): SideList => ({
    rows: visibleItems().map((item) => ({
      id: item.id,
      label: item.title,
      here: item.id === selected()?.id,
      open: () => select(item),
      ask: () => {
        void askRow(item);
      },
      append: () => {
        void appendTo(item);
      },
    })),
  });
  onSettled(() => {
    shell.setList(sideList);
    return () => shell.setList(null);
  });

  /**
   * Moves a Note into Codex's store. Neither the ID nor the body changes, only the surface, and
   * the page goes there with it. There is no way back, so it is not an Undo; the held press takes
   * that role (96).
   */
  const promoteToCodex = async (item: NoteItem): Promise<void> => {
    shell.closeSheet();
    await session.settleWrites();
    try {
      await typedInvoke("promote_note_to_codex", { filename: item.filename });
    } catch {
      // Nothing moved, so it stays on the note it was pressed on
      shell.showToast(t().codex.promoteFailed);
      return;
    }
    const wasOpen = selected()?.id === item.id;
    // Scrawl's origin chips are derived from the list too. The link survives the change of
    // surface, so make that side reread as well
    shell.refreshData();
    shell.showToast(t().codex.promoted);
    if (wasOpen) {
      // Read there from what is kept, it must not still be a Note: it would be sent back here
      shell.kept.notes = shell.kept.notes?.map((one) =>
        one.id === item.id ? { ...one, kind: "codex" } : one,
      );
      navigate(noteRoute("codex", item.filename), { replace: true });
    }
  };

  // ---- delete + Undo (a tombstone for 5 s, the real delete after that) ----
  const remove = async (item: NoteItem): Promise<void> => {
    // Fold the edit before choosing the neighbor. Same reasoning as switchTo
    await session.settleEdit();
    // Decide the neighbor before hiding. selected falls back to the first for an id gone from the
    // list, so doing nothing would throw you to the newest on every delete. A neighbor is where
    // you already were
    const neighbor = neighborOf(visibleItems(), item.id);
    shell.closeSheet();
    openInViewer();
    setHidden((ids) => [...ids, item.id]);
    lookAt(neighbor);

    const commit = setTimeout(() => {
      void (async () => {
        try {
          await typedInvoke("delete_note", { filename: item.filename });
        } catch {
          // Kept hidden, a note still on disk would read as deleted until the next start, so
          // its row comes back. The list is read again first: a Codex loses its body before its
          // versions, so the refusal can come with the file already gone. The selection stays
          // where the person has gone since
          await refetchNotes();
          setHidden((ids) => ids.filter((id) => id !== item.id));
          shell.showToast(t().notes.deleteFailed(item.title));
          return;
        }
        await refetchNotes();
        setHidden((ids) => ids.filter((id) => id !== item.id));
        // Scrawl's origin chips are derived from the note list. This refetch does not reach
        // another view if the person moves there during the Undo grace, so bump the version to
        // make that list reread too
        shell.refreshData();
      })();
    }, UNDO_MS);

    shell.showToast(t().notes.deleted, () => {
      clearTimeout(commit);
      setHidden((ids) => ids.filter((id) => id !== item.id));
      // An undo is the move back to "before the delete": the note is on the page again
      lookAt(item.id);
    });
  };

  /** The note's tags, from the mark that stands for them: nothing on the page says them. */
  const tagEditor = (item: () => NoteItem): JSX.Element => (
    <TagEditor
      tags={item().tags}
      own={currentMeta()?.tags}
      known={usedTags() ?? []}
      editing={tagEditing()}
      onEditingChange={setTagEditing}
      onChange={(tags) => {
        void saveMeta(item(), { tags });
      }}
      onRemoved={(tag, at) => {
        const { filename } = item();
        shell.showToast(t().meta.tagRemoved(tag), () => {
          void restoreTag(filename, tag, at);
        });
      }}
      onFind={shell.findTag}
    />
  );

  /** The note's own name for what can be done with it: "this Note" or "this Codex". */
  const noteLabel = (): string => (kind() === "codex" ? t().codex.panel : t().notes.panel);

  /** The records that point here, from the mark that stands for them. */
  const pointing = (): JSX.Element => (
    <RecordDays
      hits={newestFirst(backlinks() ?? [])}
      noteTitles={noteTitles()}
      onOpen={(hit) => {
        shell.closeSheet();
        openBacklink(hit);
      }}
    />
  );

  const noteActions = (item: () => NoteItem, note: () => NoteState): JSX.Element => (
    <NoteActions
      label={noteLabel()}
      item={item()}
      rows={noteRows({
        note: note(),
        paper: () => shell.setPaper(true),
        promote: () => {
          void promoteToCodex(item());
        },
        remove: () => {
          void remove(item());
        },
      })}
      part={part()}
      onPart={showPart}
      tags={() => tagEditor(item)}
      pointing={backlinks()?.length ? pointing : undefined}
      meta={currentMeta()}
      metaError={metaFailed()}
      onEditTime={(value) => {
        const meta = currentMeta();
        const time = meta ? resolveEditedTime(meta.time, value) : undefined;
        if (time !== undefined && time !== meta?.time) {
          void saveMeta(item(), { time });
        }
      }}
      onClose={shell.closeSheet}
    />
  );

  /** The versions, each to be compared with. The one being compared is said to be. */
  const versionPicks = (): PickRow[] =>
    versionRows().map((row) => ({
      id: row.version.id,
      label: t().codex.versionN(row.number),
      aside: versionAside(row.version, today),
      here: row.version.id === compared()?.version.id,
      run: () => {
        void compareVersion(row.version.id);
      },
    }));
  const versionSheet = (item: () => NoteItem): JSX.Element => (
    <FootSheet
      label={t().codex.history}
      words={
        canCommit()
          ? [
              {
                id: "commit",
                label: t().codex.commit,
                aside: commitDelta(),
                run: () => {
                  void commitVersion(item());
                },
              },
            ]
          : []
      }
      onClose={shell.closeSheet}
    >
      <Show
        when={versionRows().length > 0}
        fallback={<p class="sheet-line">{t().codex.noVersionsHint}</p>}
      >
        <div class="versions">
          <PickRows rows={versionPicks()} />
        </div>
      </Show>
    </FootSheet>
  );

  return (
    <div class="workspace">
      <Show when={notes() && visibleItems().length === 0}>
        <EmptyPage
          words={kind() === "codex" ? t().codex.empty : t().notes.empty}
          hint={kind() === "codex" ? t().codex.emptyHint : t().notes.emptyHint}
        />
      </Show>

      {/* The page to be read, under the one being written while a finger slides it away (61) */}
      <Show when={peekReading() && selected()}>
        <div class="detail-peek" ref={peekRef} aria-hidden="true">
          <h1 class="note-title-view">{titleWords()}</h1>
          <MarkdownPreview source={noteBody()} noteTitles={noteTitles()} glyphs={glyphs()} />
        </div>
      </Show>

      <div
        class={[
          "detail-pane",
          {
            // While a version is compared the map is not drawn. Keeping only the width would narrow
            // the page by a map that has no title row, so it would stop lining up with the body column
            "detail-pane--map": mapShown(),
          },
        ]}
        ref={detailPaneRef}
      >
        <Show when={selected()}>
          {(item) => {
            /** The title, and a wide window's meta line: one block drawn in one of two places. */
            const head = (): JSX.Element => (
              <div class="detail-head">
                {/* The title is the H1 at the top of the body itself. What is typed here is
                    written back into the body as a `# heading` (`note-title.ts`), so the editor
                    and the preview do not hold the title line. The viewer reads it as a heading */}
                <Show when={writing()}>
                  <TitleField
                    placeholder={t().notes.titlePlaceholder}
                    label={t().notes.titlePlaceholder}
                    value={noteTitle()}
                    // It does not move until the body arrives (the previous note's title is up)
                    readonly={!loaded()}
                    onInput={editTitle}
                    onChange={() => {
                      void commitTitle();
                    }}
                    onNext={focusBody}
                  />
                </Show>

                <Show when={!writing()}>
                  <NoteTitle
                    words={titleWords()}
                    label={noteLabel()}
                    open={shell.sheet() === "note"}
                    onPress={toggleActions}
                  />
                  <Show when={shell.sheet() === "note" && noteState()}>
                    {(note) => noteActions(item, note)}
                  </Show>
                </Show>

                {/* A save that went well is not said on a phone. One that failed is, here, since
                    the writing screen has no word at its foot to carry the mark; a wide window
                    keeps its word there */}
                <Show when={!wide() && saveStatus() === "failed"}>
                  <p class="detail-save-failed" role="alert">
                    {t().status.saveFailed}
                  </p>
                </Show>
              </div>
            );
            return (
              <>
                {/* A phone reading a note scrolls the head away with the body (4): the large
                    title opens the page and then gives the screen to the text. Writing, or on a
                    wide window, it stands over the body */}
                <Show when={!headInBody()}>{head()}</Show>
                <div class={["detail-panes", { "detail-panes--map": mapShown() }]}>
                  {/* For biome-ignore/eslint: what is caught here is only a note link with no
                    href. Writing actions are taken by the editor itself */}
                  <div
                    class="detail-body"
                    data-view={comparing() ? "history" : noteView()}
                    ref={detailBodyRef}
                    role="presentation"
                    onClick={onBodyClick}
                    // A tap is about to want the editor: start fetching its chunk on the press,
                    // so the caret lands while the tap still counts as the user's (the phone's
                    // keyboard opens only for a focus close to a gesture)
                    onPointerDown={() => {
                      if (!writing()) {
                        void import("../components/MilkdownEditor");
                      }
                    }}
                  >
                    <Show when={headInBody()}>{head()}</Show>
                    {/* While a version is compared the body turns read-only and the difference from
                      it becomes gutter marks. The editor is folded away:
                      left open below, the restored body and the old document would both exist */}
                    <Show when={comparing()}>
                      <MarkdownPreview
                        source={marked()?.source ?? noteBody()}
                        marks={marked()?.marks ?? []}
                        noteTitles={noteTitles()}
                        glyphs={glyphs()}
                        exportStem={stemOf(item())}
                        onError={(message) => shell.showToast(message)}
                      />
                    </Show>
                    <Show when={!comparing()}>
                      <Show
                        when={writing()}
                        fallback={
                          <MarkdownPreview
                            source={noteBody()}
                            noteTitles={noteTitles()}
                            glyphs={glyphs()}
                            exportStem={stemOf(item())}
                            onError={(message) => shell.showToast(message)}
                          />
                        }
                      >
                        {/* The editor holds its own document as the truth, so it is rebuilt when
                        the body is replaced. Inserting destroys the cursor and the IME.
                        It is not stood up until the body arrives: characters typed into an
                        editor stood up with the previous note's body go to the next note */}
                        <Show when={loaded() && bodyEpoch()} keyed>
                          {(epoch) => (
                            <Loading>
                              <MilkdownEditor
                                placeholder={t().notes.bodyPlaceholder}
                                noteLinks={linkTargets}
                                glyphs={glyphs}
                                examples={examples}
                                defaultValue={noteBody()}
                                onChange={(markdown) => {
                                  // The last report of an editor whose body was replaced since
                                  if (!loaded() || epoch !== buffer.written().epoch) {
                                    return;
                                  }
                                  // A dropped line nothing has been typed on is not an edit yet
                                  // (7): the body and its save wait for the first word
                                  const settled = settleOpenedLine(
                                    openedLine,
                                    selected()?.id,
                                    markdown,
                                  );
                                  openedLine = settled.line;
                                  if (settled.skip) {
                                    return;
                                  }
                                  session.ensure();
                                  setNoteBody(markdown);
                                  session.schedule();
                                }}
                                onEditorReady={(editor, report) => {
                                  setMarkdownEditor(editor);
                                  reportTyped = report;
                                }}
                              />
                            </Loading>
                          )}
                        </Show>
                      </Show>
                    </Show>
                  </div>

                  {/* The map does not replace the body; it is laid beside it. Below 1100px there
                    is no width to lay it out, so only there it swaps with the body (in CSS) */}
                  {/* When the body was replaced whole (`bodyEpoch`), redraw without waiting.
                    Made to wait, the previous note's diagram stays for a beat */}
                  <Show when={mapShown() && bodyEpoch()} keyed>
                    <NoteMap
                      source={fullBody}
                      exportStem={stemOf(item())}
                      onReady={(save) => {
                        saveMap = save;
                      }}
                      onError={(message) => shell.showToast(message)}
                    />
                  </Show>
                </div>

                {/* What the open note can be asked, after the word that says where you are
                    (FootLine). A wide window says them once the pointer comes to that row. A
                    version compared is a state, so it stays in sight there with its way out */}
                <Show when={!writing() && shell.placesSlot()}>
                  {(slot) => (
                    <Portal mount={slot()}>
                      <Show
                        when={compared()}
                        fallback={
                          <>
                            <FootSplit class="foot-near" />
                            <FootMark
                              icon="pencil-simple"
                              label={t().viewer.write}
                              class="foot-near sheet-trigger"
                              data-no-gesture
                              {...write.handlers}
                              onClick={() => {
                                if (write.shouldClick()) {
                                  startWriting();
                                }
                              }}
                            />
                          </>
                        }
                      >
                        {(row) => (
                          <>
                            <FootSplit />
                            <button
                              type="button"
                              class="foot-word"
                              aria-expanded={shell.sheet() === "versions" ? "true" : "false"}
                              onClick={() => shell.openSheet("versions")}
                            >
                              {t().codex.comparing(row().number)}
                            </button>
                            {/* No mark on the page says that nothing differs, so the row does */}
                            <Show
                              when={sameAsVersion()}
                              fallback={
                                <button
                                  type="button"
                                  class="foot-word"
                                  onClick={() => {
                                    void restoreVersion(item(), row().version.id);
                                  }}
                                >
                                  {t().codex.restoreShort}
                                </button>
                              }
                            >
                              <span class="foot-word foot-word--said">{t().codex.sameShort}</span>
                            </Show>
                            <button type="button" class="foot-word" onClick={stopComparing}>
                              {t().codex.stopComparing}
                            </button>
                          </>
                        )}
                      </Show>
                      {write.view()}
                    </Portal>
                  )}
                </Show>
              </>
            );
          }}
        </Show>
      </div>

      {/* What is called up of the open note, each on the sheet the foot rises into */}
      <Show when={selected()}>
        {(item) => (
          <Switch>
            <Match when={shell.sheet() === "versions" && kind() === "codex"}>
              {versionSheet(item)}
            </Match>
            <Match when={shell.sheet() === "link" && peekFile()} keyed>
              {(file) => (
                <LinkPeek
                  filename={file}
                  title={allItems().find((note) => note.filename === file)?.title}
                  noteTitles={noteTitles()}
                  onOpen={() => {
                    shell.closeSheet();
                    void openFile(file);
                  }}
                  onClose={shell.closeSheet}
                />
              )}
            </Match>
          </Switch>
        )}
      </Show>

      {/* Under a finger the notation is a bar over the keyboard. With a keyboard of keys it is
          typed (`/` lists what no hand remembers), so the foot has only the way out of the writing,
          and the table the caret is in. Both are lazy: drawn unconditionally they would load the
          whole editor just from reading a note */}
      <Show when={hasPointer() && writing() && shell.placesSlot()}>
        {(slot) => (
          <Portal mount={slot()}>
            <FootSplit class="foot-near" />
            <FootMark
              icon="check"
              label={t().viewer.done}
              class="foot-near"
              onClick={stopWriting}
            />
            <Show when={markdownEditor()}>
              {(editor) => (
                <Loading>
                  <TableMark editor={editor()} onPress={() => shell.openSheet("table")} />
                </Loading>
              )}
            </Show>
          </Portal>
        )}
      </Show>
      <Show when={markdownEditor()}>
        {(editor) => (
          <Loading>
            <Show when={!hasPointer()}>
              <MarkdownToolbar
                editor={editor()}
                onDone={stopWriting}
                onTable={() => shell.openSheet("table")}
              />
            </Show>
            <Show when={shell.sheet() === "table"}>
              <TableSheet editor={editor()} lift={keyboard()} onClose={shell.closeSheet} />
            </Show>
          </Loading>
        )}
      </Show>
    </div>
  );
}
