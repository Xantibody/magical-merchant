import { describe, it, expect, beforeEach, afterEach, onTestFinished, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within } from "@solidjs/testing-library";
import { mockIPC, mockWindows, clearMocks } from "@tauri-apps/api/mocks";
import { page, userEvent } from "vitest/browser";
import { useLocation, useNavigate } from "@solidjs/router";
import { createEffect, flush, onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { Editor } from "@milkdown/kit/core";
import type { SearchHit, TagUsage } from "../lib/commands";
import { formatDayLine } from "../lib/day-labels";
import { withHanging } from "../lib/map-cards";
import type { MapCard } from "../lib/map-cards";
import { ShellProvider, useShell } from "../lib/shell";
import type { Shell } from "../lib/shell";
import type { SideRow } from "../lib/side-list";
import { setExamplesShown } from "../lib/template-examples";
import { TestRouter } from "../test-router";
import FootSlot from "../test/foot-slot";
import { onTouch } from "../test/touch";
import Workspace from "./Workspace";

// The real Milkdown drags in all of ProseMirror. What matters here is only the decision of
// what gets written into which note, so it is replaced by a board that carries just the
// fact that an editor is open and an entry point for typing. `.ProseMirror` and
// contenteditable match the real thing, because the check for "is the body being written
// right now" reads where the caret is. It also comes up one beat late like the real one:
// at the moment of mount there is no ProseMirror and no `onEditorReady`, and a caret placed
// without waiting for them lands on nothing
let typeInEditor: ((markdown: string) => void) | undefined;
vi.mock(import("../components/MilkdownEditor"), () => ({
  default: (props: {
    defaultValue?: string;
    onChange?: (markdown: string) => void;
    onEditorReady?: (editor?: Editor) => void;
    noteLinks?: () => { id: string }[];
    examples?: () => ReadonlyMap<string, string[]>;
  }): JSX.Element => {
    typeInEditor = props.onChange;
    const el = document.createElement("div");
    el.dataset.testid = "editor-body";
    el.textContent = props.defaultValue ?? "";
    // The real editor looks `[[` completions up while typing. The board just lists the IDs
    el.dataset.noteLinks = (props.noteLinks?.() ?? []).map((t) => t.id).join(",");
    // The real editor draws a template's examples faint under their headings. The board says
    // how many headings it was handed examples for
    createEffect(
      () => props.examples?.().size ?? 0,
      (count) => {
        el.dataset.examples = String(count);
      },
    );
    const ready = setTimeout(() => {
      el.className = "ProseMirror";
      el.contentEditable = "true";
      props.onEditorReady?.({} as Editor);
    }, 0);
    // It is rebuilt when the body is swapped. Reporting "gone" on teardown matches the real one
    onSettled(() => () => {
      clearTimeout(ready);
      props.onEditorReady?.();
    });
    return el;
  },
}));

// It reads where the caret is off a real editor (TableMark.test.tsx)
vi.mock(import("../components/TableMark"), () => ({
  default: (): JSX.Element => document.createElement("span"),
}));

// The row of tools that appears once the editor is up. Only the way out of the writing matters here
vi.mock(import("../components/MarkdownToolbar"), () => ({
  default: (props: { onDone: () => void }): JSX.Element => {
    const done = document.createElement("button");
    done.type = "button";
    done.textContent = "完了";
    done.dataset.testid = "writing-bar";
    done.addEventListener("click", () => props.onDone());
    return done;
  },
}));

/** What each map that was saved as a picture is called. */
const savedMaps: string[] = [];

// The cards are measured and laid out. All that matters here is whether the map is alongside and
// when it redraws
vi.mock(import("../components/MindmapView"), () => ({
  default: (props: {
    roots: MapCard[];
    exportStem: string;
    onReady?: (save: () => void) => void;
  }): JSX.Element => {
    const el = document.createElement("div");
    el.dataset.testid = "mindmap";
    onSettled(() => props.onReady?.(() => savedMaps.push(props.exportStem)));
    createEffect(
      () => props.roots.flatMap((root) => withHanging(root)),
      (cards) => {
        el.textContent = cards.map((card) => card.title).join("\n");
      },
    );
    return el;
  },
}));

// The real one drives ProseMirror's keymaps, which the board above does not have. A drop's new
// line is stood in for by the board's text plus one empty line, the body as the editor would
// report it with the line still empty. The count is how a test sees that a drop opened one
let openedLines: number;
vi.mock(import("../lib/open-line"), () => ({
  openLineAtCaret: (): string => {
    openedLines += 1;
    return `${document.querySelector("[data-testid='editor-body']")?.textContent ?? ""}\n\n`;
  },
}));

/** The autosave debounce. Kept in step with `Workspace.tsx`. */
const SAVE_DEBOUNCE_MS = 1000;

const FILE_A = "20260903_120000.md";
const FILE_B = "20260903_130000.md";
const TITLE_A = "会議メモ";
const TEXT_A = "ここまで書いた";
const BODY_A = `# ${TITLE_A}\n\n${TEXT_A}`;
/** A version written by another device. Treated as having come down through sync. */
const BODY_A_SYNCED = "# 会議メモ (同期後)\n\n他の端末で足された行";
const TITLE_B = "買い物";
const BODY_B = `# ${TITLE_B}\n\n牛乳`;

/** What is on disk: filename to full text. Stands in for a change made from outside mid-test. */
let disk: Map<string, string>;
/**
 * The part of the frontmatter the list and detail read. A note without it keeps the defaults.
 * `bodyTags` are the body's `#tag`s: the list merges them in, the frontmatter does not have them.
 */
let meta: Map<string, { tags?: string[]; bodyTags?: string[]; view?: string; template?: string }>;
/** Every tag in use, as core counts it. What the suggestions read. */
let usedTags: TagUsage[];
/** Which directory it lives in. A note with no entry is a Note. */
let kinds: Map<string, "note" | "codex">;
/** Codex versions, newest first. Each carries its body, and the diff is made from these. */
let versions: Map<string, { id: string; message: string | null; body: string }[]>;
/** The commands called and their arguments. This is how we see what was written to which note. */
let calls: { cmd: string; args: Record<string, unknown> }[];
/** A gate that holds `read_note`. Reproduces acting before the answer arrives. */
let readGate: Promise<void> | undefined;
let openGate: (() => void) | undefined;
/** What happens while `update_draft` is in flight. Reproduces typing mid round trip. */
let duringSave: (() => void) | undefined;
/** A gate that holds `update_draft`. Reproduces a device whose writes are slow. */
let writeGate: Promise<void> | undefined;
let openWriteGate: (() => void) | undefined;
/** A note whose leading frontmatter cannot be read. core refuses to write to it. */
let brokenMeta: Set<string>;
/**
 * A note whose contents do not read as text, that is invalid UTF-8. It is a byte sequence
 * left behind by sync or an outside tool, and core refuses at the read step: both the
 * write and the reread that follows.
 */
let notText: Set<string>;
/** Makes `read_note` fail. Reproduces a device whose disk is temporarily unreadable. */
let readFails: boolean;
/** Commands that refuse outright, before touching anything. Reproduces one action core says no to. */
let refused: Set<string>;
/**
 * Makes `read_note` hand back the body without its revision. No path in the app puts a note on
 * screen without one today; this stands in for whichever path someday would.
 */
let readsWithoutRevision: boolean;
/** What core's backlink scan finds for each note: the records whose body points at it. */
let backlinkHits: Map<string, SearchHit[]>;
/** Makes `create_from_template` refuse the way core does, as a `CommandError`. */
let templateRefused: boolean;

/** The one template on this device. The ring's template sheet lists it. */
const TEMPLATE = { filename: "日報.md", name: "日報", tags: [], preview: "# 日報" };
/** The note a template makes, and what core writes into it. */
const FILE_T = "20260904_090000.md";
const TITLE_T = "日報";
const BODY_T = `# ${TITLE_T}\n\n今日やったこと`;

/** The body's revision. The test checks "write with the revision you read" the way core does. */
const revisionOf = (body: string): string => `rev:${body}`;

/** Stands in for the read of the list, to hold it back. */
let listNotes: (() => Promise<unknown>) | undefined;

const countOf = (command: string): number => calls.filter((c) => c.cmd === command).length;

/** Picks out only the writes to that note. Used to see that none landed on the next note. */
const writesTo = (filename: string): Record<string, unknown>[] =>
  calls.filter((c) => c.cmd === "update_draft" && c.args.filename === filename).map((c) => c.args);

/** One row of the list. The time is derived from the filename, which is the ID. */
const summaryOf = (filename: string): Record<string, unknown> => ({
  kind: kinds.get(filename) ?? "note",
  path: `/data/${kinds.get(filename) ?? "notes"}/${filename}`,
  filename,
  time:
    `${filename.slice(0, 4)}-${filename.slice(4, 6)}-${filename.slice(6, 8)}` +
    `T${filename.slice(9, 11)}:${filename.slice(11, 13)}:${filename.slice(13, 15)}+09:00`,
  tags: [...(meta.get(filename)?.tags ?? []), ...(meta.get(filename)?.bodyTags ?? [])],
  preview: disk.get(filename) ?? "",
  // core drops a key that was not written. This matches the shape where the list reader
  // sees undefined
  ...(meta.get(filename)?.view ? { view: meta.get(filename)?.view } : {}),
  // Only a note born from a template names it
  ...(meta.get(filename)?.template ? { template: meta.get(filename)?.template } : {}),
  // Only a Codex row carries the version count and whether it has moved on
  ...(kinds.get(filename) === "codex"
    ? {
        version_count: (versions.get(filename) ?? []).length,
        dirty: (versions.get(filename)?.[0]?.body ?? disk.get(filename)) !== disk.get(filename),
      }
    : {}),
});

const WRITE_COMMANDS = ["update_draft", "create_draft", "set_note_view", "delete_note"];

/** The shape of the `CommandError` Tauri returns. The frontend reads only `kind`. */
const saveError = (kind: string, message: string): Error =>
  Object.assign(new Error(message), { kind });

const HANDLERS: Record<string, (args: Record<string, unknown>) => unknown> = {
  list_notes: () =>
    listNotes ? listNotes() : [...disk.keys()].map((filename) => summaryOf(filename)),
  list_templates: () => [TEMPLATE],
  // The template as written, examples and all. A note made from it never holds them
  read_template: () => ({
    body: `# ${TITLE_T}\n\n## やったこと\n{{eg: 資料を作った}}\n`,
    tags: [],
  }),
  create_from_template: () => {
    if (templateRefused) {
      throw saveError("missing", `template not found: ${TEMPLATE.filename}`);
    }
    disk.set(FILE_T, BODY_T);
    return { filename: FILE_T };
  },
  find_backlinks: ({ filename }) => backlinkHits.get(String(filename)) ?? [],
  read_note: async ({ filename }) => {
    await readGate;
    // A file that does not read as text is refused at the read step. Reopening loads no body
    if (readFails || notText.has(String(filename))) {
      throw new Error(`could not read: ${String(filename)}`);
    }
    const body = disk.get(String(filename));
    if (body === undefined) {
      throw new Error(`note not found: ${String(filename)}`);
    }
    return readsWithoutRevision ? { body } : { body, revision: revisionOf(body) };
  },
  read_note_meta: ({ filename }) => ({
    time: summaryOf(String(filename)).time,
    tags: meta.get(String(filename))?.tags ?? [],
    ...(meta.get(String(filename))?.view ? { view: meta.get(String(filename))?.view } : {}),
  }),
  update_note_meta: ({ filename, tags }) => {
    const name = String(filename);
    meta.set(name, { ...meta.get(name), tags: tags as string[] });
  },
  // The tag suggestions read core's count as it comes
  count_tags: () => usedTags,
  // The new note's ID, the bare filename, as core returns it
  create_draft: () => {
    disk.set(FILE_B, "");
    return FILE_B;
  },
  update_draft: async ({ filename, body, revision }) => {
    duringSave?.();
    await writeGate;
    const name = String(filename);
    const current = disk.get(name);
    // core does not recreate a note. A save to a note that is gone is refused at the lookup
    if (current === undefined) {
      throw saveError("missing", `Not found: ${name}`);
    }
    // core does not write to a file whose contents cannot be read. A reread does not fix it
    if (notText.has(name)) {
      throw saveError("notText", `Not text: ${name} is not valid UTF-8`);
    }
    // core refuses rather than inventing frontmatter and writing. A reread does not fix it
    if (brokenMeta.has(name)) {
      throw saveError("broken", `Parse error: ${name}`);
    }
    // The same check core makes. If someone rewrote it after the read, nothing goes over it
    if (typeof revision === "string" && revision !== revisionOf(current)) {
      throw saveError("stale", `Stale: ${name} changed since it was read`);
    }
    disk.set(name, String(body));
    return revisionOf(String(body));
  },
  delete_note: ({ filename }) => {
    disk.delete(String(filename));
  },
  promote_note_to_codex: ({ filename }) => {
    kinds.set(String(filename), "codex");
  },
  commit_note_version: ({ filename, message }) => {
    const name = String(filename);
    const body = disk.get(name) ?? "";
    const version = {
      id: `v${countOf("commit_note_version")}`,
      message: (message as string | null) ?? null,
      body,
    };
    versions.set(name, [version, ...(versions.get(name) ?? [])]);
    return {
      id: version.id,
      time: "2026-09-17T14:03:00+09:00",
      message: version.message,
      bytes: body.length,
    };
  },
  list_note_versions: ({ filename }) =>
    (versions.get(String(filename)) ?? []).map((v) => ({
      id: v.id,
      time: "2026-09-17T14:03:00+09:00",
      message: v.message,
      bytes: v.body.length,
    })),
  // Only the shape of core's unified diff is imitated. No lines are matched up
  diff_note_versions: ({ filename, from }) => {
    const name = String(filename);
    const version = versions.get(name)?.find((v) => v.id === from);
    const draft = disk.get(name) ?? "";
    if (!version || version.body === draft) {
      return "";
    }
    return [
      `--- ${String(from)}`,
      "+++ draft",
      "@@ -1 +1 @@",
      ...version.body.split("\n").map((line) => `-${line}`),
      ...draft.split("\n").map((line) => `+${line}`),
      "",
    ].join("\n");
  },
  restore_note_version: ({ filename, id, revision }) => {
    const name = String(filename);
    const current = disk.get(name) ?? "";
    if (typeof revision === "string" && revision !== revisionOf(current)) {
      throw saveError("stale", `Stale: ${name} changed since it was read`);
    }
    const version = versions.get(name)?.find((v) => v.id === id);
    if (!version) {
      throw saveError("missing", `version not found: ${String(id)}`);
    }
    versions.set(name, [
      { id: "before", message: "before restore", body: current },
      ...(versions.get(name) ?? []),
    ]);
    disk.set(name, version.body);
    return revisionOf(version.body);
  },
  note_version_status: ({ filename }) => {
    const own = versions.get(String(filename)) ?? [];
    const draft = disk.get(String(filename)) ?? "";
    return {
      count: own.length,
      dirty: own.length > 0 && own[0]?.body !== draft,
      bytes_delta: own[0] ? draft.length - own[0].body.length : 0,
    };
  },
  delete_note_version: ({ filename, id }) => {
    const name = String(filename);
    versions.set(
      name,
      (versions.get(name) ?? []).filter((v) => v.id !== id),
    );
  },
  set_note_view: ({ filename, view }) => {
    const name = String(filename);
    const entry = { ...meta.get(name) };
    if (typeof view === "string") {
      entry.view = view;
    } else {
      delete entry.view;
    }
    meta.set(name, entry);
    return null;
  },
};

let shell: Shell | undefined;
let navigateTo: ((to: string) => void) | undefined;
/** Where the router stands now. What a move to another surface or to Scrawl is read from. */
let here: { pathname: string; search: string } | undefined;

function CaptureShell(): JSX.Element {
  shell = useShell();
  return null;
}

/** Records the router's pathname and search as they change. */
function LocationProbe(): JSX.Element {
  const location = useLocation();
  createEffect(
    () => ({ pathname: location.pathname, search: location.search }),
    (now) => {
      here = now;
    },
  );
  return null;
}

/** Borrows `navigate` from inside the router so the widget's `?file=` can be fed in. */
function WorkspaceRoute(): JSX.Element {
  const navigate = useNavigate();
  navigateTo = (to) => navigate(to);
  return (
    <>
      <LocationProbe />
      <Workspace />
    </>
  );
}

/** The Codex surface of the same view. What sits at `/codex` has the same shape as in `App.tsx`. */
function CodexRoute(): JSX.Element {
  const navigate = useNavigate();
  navigateTo = (to) => navigate(to);
  return (
    <>
      <LocationProbe />
      <Workspace kind="codex" />
    </>
  );
}

/** Renders the surface as it is come to, with nothing asked for. */
function renderWorkspace(): void {
  render(() => (
    <ShellProvider>
      <CaptureShell />
      <FootSlot />
      <TestRouter screens={{ "/": WorkspaceRoute, "/codex": CodexRoute }} />
    </ShellProvider>
  ));
}

/** What the column at the left would list: the rows this screen hands the shell. */
const listed = (): SideRow[] => shell?.list()?.().rows ?? [];
const listedTitles = (): string[] => listed().map((row) => row.label);

/** A note's row, once the list has it. */
const rowOf = (title: string): Promise<SideRow> =>
  waitFor(() => {
    const row = listed().find((one) => one.label === title);
    expect(row).toBeDefined();
    return row as SideRow;
  });

/** Chooses a note as a press on its row does. */
async function openRow(title: string): Promise<void> {
  const row = await rowOf(title);
  row.open();
}

/** The body editor. It does not become contenteditable until it has fully come up. */
function editorBody(): HTMLElement {
  return screen.getByTestId("editor-body");
}

/**
 * A record opens in the viewer (ADR 0003). Presses its write button once the body has arrived,
 * which is the one step between opening a note and the editor.
 */
async function startWriting(): Promise<void> {
  fireEvent.click(await screen.findByRole("button", { name: /^書く/u }));
}

/** Gets as far as note A being open. */
async function openNoteA(): Promise<void> {
  renderWorkspace();
  await openRow(TITLE_A);
  await startWriting();
  // Until the body arrives and its editor has fully come up. The editor stands up after the
  // body arrives, so wait for the text to be on screen and contenteditable to be set
  await waitFor(() => {
    expect(screen.getByText(TEXT_A)).toBeDefined();
    expect(editorBody().isContentEditable).toBe(true);
  });
}

/** The title as the viewer reads it: a heading, not a field. */
function viewerTitle(): string | null | undefined {
  return document.querySelector(".note-title-view")?.textContent;
}

/** Gets as far as note A being open in the viewer, without the editor. */
async function viewNoteA(): Promise<void> {
  renderWorkspace();
  await openRow(TITLE_A);
  await screen.findByText(TEXT_A);
}

function titleInput(): HTMLTextAreaElement {
  return screen.getByPlaceholderText<HTMLTextAreaElement>("タイトル");
}

/** The note's title on either screen: the viewer's heading, or the writing screen's field. */
function shownTitle(): string {
  return (
    document.querySelector(".note-title-view")?.textContent ??
    document.querySelector<HTMLTextAreaElement>(".note-title-input")?.value ??
    ""
  );
}

const writingShown = (): boolean => document.querySelector(".note-title-input") !== null;

/** Whether the open Codex has moved on since its newest version, as the shell is told. */
const canCommit = (): boolean | undefined => shell?.noteState()?.canCommit;

/** A pause for seeing something not happen. `waitFor` waits until it does, so it is no use. */
function sleep(ms: number): Promise<void> {
  // oxlint-disable-next-line promise/avoid-new
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Puts the caret in the body. The editor is there from the moment the note opens, so this is
 * not "start writing" but only "put the writer's hand there".
 */
async function startEditingBody(): Promise<void> {
  fireEvent.keyDown(titleInput(), { key: "Enter" });
  await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("editor-body")));
}

/** What the foot says after the word of the place: what can be done with the note being read. */
const footWords = (): (string | null)[] =>
  [...document.querySelectorAll(".foot-slot button")].map(
    (word) => word.getAttribute("aria-label") ?? word.textContent,
  );
const footButton = (name: string): HTMLElement =>
  within(document.querySelector(".foot-slot") as HTMLElement).getByRole("button", { name });

/** What can be done with the open note, while it stands under its title. */
function noteLine(): HTMLElement | null {
  return screen.queryByRole("group", { name: /^この (?:Note|Codex)$/u });
}

/** The title, as the keyboard presses it: what brings that out. */
function titleButton(): HTMLElement {
  return screen.getByRole("button", { name: /^この (?:Note|Codex)$/u });
}

/** What the line under the title says, each button by its name. */
const lineWords = (): (string | null)[] =>
  within(noteLine() as HTMLElement)
    .getAllByRole("button")
    .map((button) => button.getAttribute("aria-label") ?? button.textContent);

/** Brings that line out by the title, unless it is out already. The viewer has the way in. */
async function callLine(): Promise<HTMLElement> {
  if (document.querySelector(".note-title-input")) {
    // The writing row stands up with the editor
    fireEvent.click(await screen.findByRole("button", { name: "完了" }));
    await screen.findByRole("button", { name: /^この (?:Note|Codex)$/u });
  }
  if (!noteLine()) {
    fireEvent.click(titleButton());
  }
  return waitFor(() => {
    const sheet = noteLine();
    expect(sheet).not.toBeNull();
    return sheet as HTMLElement;
  });
}

/** Holds a held-to-confirm button down until it has gone through. */
async function holdDown(button: HTMLElement): Promise<void> {
  fireEvent(button, new PointerEvent("pointerdown", { pointerType: "mouse", bubbles: true }));
  await sleep(950);
  fireEvent(button, new PointerEvent("pointerup", { pointerType: "mouse", bubbles: true }));
}

/** Presses a word or a mark of the note's line. What follows its name is not asked about. */
async function pressRow(name: string): Promise<void> {
  const sheet = await callLine();
  const row = within(sheet).getByRole("button", { name: new RegExp(`^${name}`, "u") });
  // The two that cannot be taken back are held, not clicked (96)
  if (row.classList.contains("hold-button")) {
    await holdDown(row);
    return;
  }
  fireEvent.click(row);
}

/** The versions, while they are up to be chosen from. */
const versionSheet = (): HTMLElement | null => screen.queryByRole("dialog", { name: "履歴" });

/** Calls the versions up from the note's line. */
async function openVersions(): Promise<HTMLElement> {
  await pressRow("履歴");
  return screen.findByRole("dialog", { name: "履歴" });
}

/** Holds the draft against version `n`. */
async function compareWith(n: number): Promise<void> {
  const sheet = await openVersions();
  fireEvent.click(await within(sheet).findByRole("button", { name: new RegExp(`^版 ${n} `, "u") }));
  await screen.findByRole("button", { name: `版 ${n} と比較中` });
}

/**
 * Brings the tags out under the title and asks for one more, then waits for the input. Nothing on
 * the page says a note's tags; they are read and edited here.
 */
async function startTagEditing(): Promise<HTMLInputElement> {
  const sheet = await callLine();
  fireEvent.click(within(sheet).getByRole("button", { name: "タグ" }));
  const add = await waitFor(() => {
    const found = within(sheet).queryByLabelText("タグを足す");
    expect(found).not.toBeNull();
    return found as HTMLElement;
  });
  // With no tag yet the field is there at once. Otherwise the + brings it
  fireEvent.click(add);
  const input = await screen.findByRole<HTMLInputElement>("textbox", { name: "タグを足す" });
  // Until the frontmatter is read, an edit could not know the tags it would write back
  await waitFor(() => expect(input.disabled).toBe(false));
  return input;
}

/** A linked note's sheet, while one is up. */
const peekShown = (): HTMLElement | null => screen.queryByRole("dialog", { name: TITLE_B });

const blockReads = (): void => {
  const gate = Promise.withResolvers<void>();
  readGate = gate.promise;
  openGate = gate.resolve;
};

const releaseReads = (): void => {
  openGate?.();
  readGate = undefined;
  openGate = undefined;
};

const blockWrites = (): void => {
  const gate = Promise.withResolvers<void>();
  writeGate = gate.promise;
  openWriteGate = gate.resolve;
};

const releaseWrites = (): void => {
  openWriteGate?.();
  writeGate = undefined;
  openWriteGate = undefined;
};

/** Resets the disk, the IPC and the viewport width to the starting state for one test. */
async function setupWorkspace(): Promise<void> {
  // The width where the list and the detail sit side by side
  await page.viewport(1280, 800);
  disk = new Map([[FILE_A, BODY_A]]);
  meta = new Map();
  usedTags = [];
  kinds = new Map();
  versions = new Map();
  brokenMeta = new Set();
  notText = new Set();
  readFails = false;
  refused = new Set();
  readsWithoutRevision = false;
  backlinkHits = new Map();
  templateRefused = false;
  listNotes = undefined;
  calls = [];
  shell = undefined;
  navigateTo = undefined;
  here = undefined;
  openedLines = 0;
  typeInEditor = undefined;
  duringSave = undefined;
  releaseReads();
  releaseWrites();
  localStorage.clear();
  mockWindows("main");
  mockIPC((cmd, args) => {
    const payload = (args ?? {}) as Record<string, unknown>;
    calls.push({ cmd, args: payload });
    if (refused.has(cmd)) {
      throw new Error(`refused: ${cmd}`);
    }
    const handler = HANDLERS[cmd];
    if (!handler) {
      throw new Error(`unexpected command ${cmd}`);
    }
    return handler(payload);
  });
}

function teardownWorkspace(): void {
  // Release the held reads and writes before tearing down. Leave no promise still waiting
  releaseReads();
  releaseWrites();
  cleanup();
  clearMocks();
  document.body.innerHTML = "";
}

describe("Workspace › 一覧の行", () => {
  beforeEach(setupWorkspace);
  afterEach(teardownWorkspace);

  // A row is what was written: its title. The day, the tags and a Codex's versions are kept, and
  // said by the note's own line
  it("says a title and nothing else, in list order, and which one is on the page", async () => {
    disk.set(FILE_B, BODY_B);
    meta.set(FILE_A, { tags: ["sf6", "vega"] });
    renderWorkspace();
    await rowOf(TITLE_A);

    expect(listed().map((row) => [row.label, row.side, row.here])).toStrictEqual([
      [TITLE_A, undefined, true],
      [TITLE_B, undefined, false],
    ]);

    await openRow(TITLE_B);

    await waitFor(() =>
      expect(listed().map((row) => [row.label, row.here])).toStrictEqual([
        [TITLE_A, false],
        [TITLE_B, true],
      ]),
    );
  });

  // The list filled up from blank on every visit, so each one looked like another screen
  it("has the list as it was last read, before it is read again", async () => {
    renderWorkspace();
    await rowOf(TITLE_A);
    const never = Promise.withResolvers<never>();
    listNotes = () => never.promise;

    navigateTo?.("/codex");
    await waitFor(() => expect(here?.pathname).toBe("/codex"));
    navigateTo?.("/");
    await waitFor(() => expect(here?.pathname).toBe("/"));

    expect(listedTitles()).toStrictEqual([TITLE_A]);
  });
});

describe("Workspace › ビューアと書く画面", () => {
  beforeEach(setupWorkspace);
  afterEach(teardownWorkspace);

  // The marks a thumb has over the keyboard are typed on one with keys: a list is `- `, and a `/`
  // lists the rest. All the foot has to say is how the writing ends
  it.each([
    ["a wide window", 1280, 800],
    ["a narrow one", 600, 800],
  ])("has the way out at the foot and no bar of marks in %s", async (_, width, height) => {
    await page.viewport(width, height);
    await openNoteA();
    await waitFor(() => expect(document.activeElement).toBe(editorBody()));

    const slot = document.querySelector<HTMLElement>(".foot-slot") as HTMLElement;
    expect(screen.queryByTestId("writing-bar")).toBeNull();
    const out = await within(slot).findByRole("button", { name: "完了" });
    // A check says it, beside the pencil that began it: no word is drawn
    expect(out.textContent).toBe("");
    fireEvent.click(out);

    await waitFor(() => expect(here?.search).not.toContain("edit=1"));
  });

  it("has the bar over the keyboard under a finger", async () => {
    onTouch();
    await page.viewport(390, 844);
    await openNoteA();

    await expect(screen.findByTestId("writing-bar")).resolves.toBeDefined();
    expect(document.querySelector(".foot-slot")?.textContent).toBe("");
  });

  // A record opens to be read (ADR 0003). Nothing can be rewritten by accident, so the editor
  // and the title field wait for Write
  it("opens a note in the viewer, with no editor and no title field", async () => {
    renderWorkspace();
    await openRow(TITLE_A);
    await screen.findByText(TEXT_A);

    expect(screen.queryByTestId("editor-body")).toBeNull();
    expect(screen.queryByPlaceholderText("タイトル")).toBeNull();
    expect(document.querySelector(".note-title-view")?.textContent).toBe(TITLE_A);
  });

  it("hands the note to the editor on 書く, with the caret in the body", async () => {
    await openNoteA();

    expect(screen.getByTestId("editor-body").textContent).toBe(TEXT_A);
    await waitFor(() => expect(document.activeElement).toBe(editorBody()));
  });

  it("enters the writing screen on Enter or e in the viewer", async () => {
    renderWorkspace();
    await openRow(TITLE_A);
    await screen.findByText(TEXT_A);

    fireEvent.keyDown(document.body, { key: "e" });

    await waitFor(() => expect(editorBody().isContentEditable).toBe(true));
  });

  // R3: one tap on the page writes, with the caret at the spot the tap landed on
  it("enters the writing screen on one tap in the page, the caret at the tapped text", async () => {
    await viewNoteA();
    const text = screen.getByText(TEXT_A);
    const box = text.getBoundingClientRect();

    fireEvent.click(text, { clientX: box.right - 1, clientY: box.top + box.height / 2 });

    await waitFor(() => expect(document.activeElement).toBe(editorBody()));
    const caret = globalThis.getSelection() as Selection;
    expect(editorBody().contains(caret.anchorNode)).toBe(true);
    // The right end of the line: the caret goes to the end of that text, not the body's start
    expect(caret.anchorOffset).toBeGreaterThan(0);
  });

  // A selection made by dragging is there to be copied, not a tap to write
  it("stays in the viewer when the click ends a selection", async () => {
    await viewNoteA();
    const text = screen.getByText(TEXT_A);
    globalThis.getSelection()?.selectAllChildren(text);

    fireEvent.click(text);

    expect(screen.queryByTestId("editor-body")).toBeNull();
    globalThis.getSelection()?.removeAllRanges();
  });

  // The viewer's ⌘A (and Android's "Select all") is the page's own. It took the list beside
  // the note, the strip and the meta line too, and a copy was mostly not the note
  it("leaves the controls around the note out of the page's select-all", async () => {
    renderWorkspace();
    await openRow(TITLE_A);
    await screen.findByText(TEXT_A);

    document.execCommand("selectAll");

    const text = String(getSelection());
    expect(text).toContain(TITLE_A);
    expect(text).toContain(TEXT_A);
    expect(text).not.toContain(TITLE_B);
    expect(text).not.toContain("新規");
  });

  // A press on the strip or the margin takes the caret out of the body. ⌘A then brings it
  // back and selects the body, which is what the writing screen is for
  it("selects the body on ⌘A in the writing screen when the caret left it", async () => {
    await openNoteA();
    await waitFor(() => expect(document.activeElement).toBe(editorBody()));
    const done = await screen.findByRole("button", { name: "完了" });
    done.focus();
    const event = new KeyboardEvent("keydown", {
      key: "a",
      metaKey: true,
      bubbles: true,
      cancelable: true,
    });

    done.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    await waitFor(() => expect(document.activeElement).toBe(editorBody()));
    expect(String(getSelection())).toBe(TEXT_A);
  });

  // The title field selects its own text; the key is not taken from it
  it("leaves ⌘A in the title field to the field", async () => {
    await openNoteA();
    const event = new KeyboardEvent("keydown", {
      key: "a",
      metaKey: true,
      bubbles: true,
      cancelable: true,
    });

    titleInput().dispatchEvent(event);

    expect(event.defaultPrevented).toBe(false);
  });

  // The save is automatic, so leaving is only a change of screen
  it("goes back to the viewer from the body, with what was written", async () => {
    await openNoteA();
    typeInEditor?.("書き足した本文");

    shell?.level()?.();

    await waitFor(() => expect(screen.queryByTestId("editor-body")).toBeNull());
    await expect(screen.findByText("書き足した本文")).resolves.toBeDefined();
  });

  // A press on the title, as a press on a record of Scrawl: what can be done stands right under it
  it("brings what can be done with the note out under its title, and puts it away again", async () => {
    meta.set(FILE_A, { tags: ["work"] });
    await viewNoteA();
    expect(footWords()).toStrictEqual(["書く"]);

    fireEvent.click(document.querySelector(".note-title-view") as HTMLElement);

    await waitFor(() => expect(noteLine()).not.toBeNull());
    expect(lineWords()).toStrictEqual([
      // How a day is written today: once its year is over, it says the year too
      `${formatDayLine("2026-09-03", new Date())} 12:00 詳細`,
      "タグ",
      "マップ",
      "削除 (押し続けて削除)",
      "紙だけ",
      "Codex にする (押し続けて Codex に)",
    ]);
    expect(document.querySelector(".detail-head")?.contains(noteLine())).toBe(true);

    fireEvent.click(document.querySelector(".note-title-view") as HTMLElement);
    await waitFor(() => expect(noteLine()).toBeNull());
  });

  it("brings the note's line out and puts it away from the keyboard", async () => {
    await viewNoteA();

    fireEvent.keyDown(globalThis, { key: ".", metaKey: true });
    await waitFor(() => expect(noteLine()).not.toBeNull());
    expect(titleButton().getAttribute("aria-expanded")).toBe("true");

    fireEvent.keyDown(globalThis, { key: ".", metaKey: true });
    await waitFor(() => expect(noteLine()).toBeNull());
  });

  // Called by a key, nothing on the page holds the keys. Tab has to go on from there, and with the
  // line away again a plain e writes as before
  it("goes on from ⌘. into what it brought out, and leaves the keys as they were", async () => {
    await viewNoteA();

    fireEvent.keyDown(globalThis, { key: ".", metaKey: true });
    await waitFor(() => expect(noteLine()).not.toBeNull());
    await userEvent.keyboard("{Tab}");
    expect(document.activeElement?.getAttribute("aria-label")).toMatch(/12:00 詳細$/u);

    fireEvent.keyDown(globalThis, { key: ".", metaKey: true });
    await waitFor(() => expect(noteLine()).toBeNull());
    fireEvent.keyDown(document.activeElement as Element, { key: "e" });
    await waitFor(() => expect(writingShown()).toBe(true));
  });

  // The title is words to be read: a drag over them is a copy in progress
  it("leaves the title alone when the press selected some of it", async () => {
    await viewNoteA();
    const title = document.querySelector(".note-title-view") as HTMLElement;
    globalThis.getSelection()?.selectAllChildren(title);

    fireEvent.click(title);

    await sleep(50);
    expect(noteLine()).toBeNull();
    globalThis.getSelection()?.removeAllRanges();
  });

  // One at a time: what was out goes in as the next comes
  it("brings the details and the tags out under the line, one at a time", async () => {
    meta.set(FILE_A, { tags: ["work"] });
    await viewNoteA();
    const line = await callLine();

    fireEvent.click(within(line).getByRole("button", { name: /詳細$/u }));
    await within(line).findByRole("button", { name: /^作成/u });

    fireEvent.click(within(line).getByRole("button", { name: "タグ" }));
    await within(line).findByRole("button", { name: "#work" });
    expect(within(line).queryByRole("button", { name: /^作成/u })).toBeNull();

    fireEvent.click(within(line).getByRole("button", { name: "タグ" }));
    await waitFor(() => expect(within(line).queryByRole("button", { name: "#work" })).toBeNull());
  });

  it("is ready for the first tag of a note that has none", async () => {
    await viewNoteA();
    const line = await callLine();

    fireEvent.click(within(line).getByRole("button", { name: "タグ" }));

    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "タグを足す" })),
    );
  });

  // Writing is not interrupted (ADR 0012): neither the title nor the key calls it
  it("has no way to the line from the writing screen", async () => {
    await openNoteA();

    expect(screen.queryByRole("button", { name: "この Note" })).toBeNull();
    fireEvent.keyDown(globalThis, { key: ".", metaKey: true });
    await sleep(50);
    expect(noteLine()).toBeNull();
  });

  // A row that could not be pressed yet would only have to say why
  it("says nothing of going back before there is an earlier body to go back to", async () => {
    await viewNoteA();

    const sheet = await callLine();

    expect(within(sheet).getByRole("button", { name: "マップ" })).toBeDefined();
    expect(within(sheet).queryByRole("button", { name: /^編集前に戻す/u })).toBeNull();
  });

  // A promoted record is handed over ready to type into the moment it opens. At the point
  // the body arrives the editor is not up yet, so a caret placed there lands on nothing
  it("puts the caret in a promoted note once its editor is up", async () => {
    renderWorkspace();
    await rowOf(TITLE_A);

    navigateTo?.(`/?file=${FILE_A}&edit=1`);

    await waitFor(() => expect(document.activeElement).toBe(editorBody()));
    expect(editorBody().textContent).toBe(TEXT_A);
  });

  // Replacing it would make the body being written disappear while the map is looked at
  it("lays the map beside the note instead of over it", async () => {
    await openNoteA();

    await pressRow("マップ");

    await waitFor(() => expect(screen.getByTestId("mindmap")).toBeDefined());
    expect(screen.getByText(TEXT_A)).toBeDefined();
  });

  it("saves the map that is up as a picture, from the line under the title", async () => {
    savedMaps.length = 0;
    await openNoteA();
    await pressRow("マップ");
    await screen.findByTestId("mindmap");

    await pressRow("マップを画像で保存");

    expect(savedMaps).toStrictEqual(["20260903_120000"]);
  });

  // Rebuilding the map alongside on every keystroke keeps the branches jumping next to the
  // writing. Let it catch up once the hand stops
  it("redraws the map once the typing pauses, not on every keystroke", async () => {
    await openNoteA();
    await pressRow("マップ");
    await screen.findByTestId("mindmap");

    typeInEditor?.("- 打ちかけ");
    typeInEditor?.("- 打ちかけの枝");

    expect(screen.getByTestId("mindmap").textContent).not.toContain("打ちかけ");
    await waitFor(() =>
      expect(screen.getByTestId("mindmap").textContent).toContain("打ちかけの枝"),
    );
  });

  // Waiting on opening the next note would leave the previous note's map up for one beat
  it("draws the next note's map right away", async () => {
    disk.set(FILE_B, BODY_B);
    meta.set(FILE_B, { view: "mindmap" });
    await openNoteA();
    await pressRow("マップ");
    await screen.findByTestId("mindmap");

    await openRow(TITLE_B);

    await waitFor(() => expect(shownTitle()).toBe(TITLE_B));
    expect(screen.getByTestId("mindmap").textContent).toContain(TITLE_B);
  });
});

describe("Workspace › ノートに効くキー", () => {
  beforeEach(setupWorkspace);
  afterEach(teardownWorkspace);

  // The list reads as Scrawl does, newest first from the top: the next note in list order is
  // the one below
  it("steps to the next note below on ⌘↓ from outside the text", async () => {
    disk.set(FILE_B, BODY_B);
    await openNoteA();

    fireEvent.keyDown(globalThis, { key: "ArrowDown", metaKey: true });

    await waitFor(() => expect(titleInput().value).toBe(TITLE_B));
  });

  // Typed over the column, an e is the first letter of a search
  it.each(["list", "search"] as const)("takes no key while the %s is up over it", async (name) => {
    disk.set(FILE_B, BODY_B);
    await viewNoteA();
    shell?.openSheet(name);
    flush();

    fireEvent.keyDown(document.body, { key: "e" });
    fireEvent.keyDown(document.body, { key: "ArrowDown", metaKey: true });
    fireEvent.keyDown(document.body, { key: "I", metaKey: true, shiftKey: true });

    await sleep(100);
    expect([viewerTitle(), noteLine(), here?.search]).toStrictEqual([TITLE_A, null, ""]);
  });

  // A plain arrow scrolls the page that is read
  it("takes no ↓ from the note that is read", async () => {
    disk.set(FILE_B, BODY_B);
    await viewNoteA();

    const left = fireEvent.keyDown(document.body, { key: "ArrowDown" });

    expect(left).toBe(true);
    expect(viewerTitle()).toBe(TITLE_A);
  });

  // In the body, `Down` moves the caret one line. An arrow pressed outside the list is not
  // taken away
  it("leaves a plain ↓ to the caret while the body is being written", async () => {
    disk.set(FILE_B, BODY_B);
    await openNoteA();
    await startEditingBody();

    fireEvent.keyDown(screen.getByTestId("editor-body"), { key: "ArrowDown" });

    await sleep(100);
    expect(titleInput().value).toBe(TITLE_A);
  });

  // `Up` pressed on the newest, at the top, has nowhere to go. It does not preventDefault
  // either, so it falls through to scrolling the page
  it("does nothing on ⌘↑ from the first in the list", async () => {
    disk.set(FILE_B, BODY_B);
    await viewNoteA();

    const consumed = !fireEvent.keyDown(document.body, { key: "ArrowUp", metaKey: true });

    expect(viewerTitle()).toBe(TITLE_A);
    expect(consumed).toBe(false);
  });

  // On macOS `Cmd Up` and `Cmd Down` jump to the start and the end of the document. That is
  // the browser default, so the editor does not preventDefault and the only way to tell them
  // apart is where the caret is
  it("leaves ⌘↑ and ⌘↓ to the caret while the body is being written", async () => {
    disk.set(FILE_B, BODY_B);
    await openNoteA();
    await startEditingBody();

    fireEvent.keyDown(screen.getByTestId("editor-body"), { key: "ArrowDown", metaKey: true });
    fireEvent.keyDown(screen.getByTestId("editor-body"), { key: "ArrowUp", metaKey: true });

    await sleep(100);
    expect(titleInput().value).toBe(TITLE_A);
  });

  // The editor is always open, so while a note is open the caret is nearly always in the
  // body. A key that does not work in the body may as well not exist (#211)
  it("calls the details up on ⌘⇧I while the caret is in the body", async () => {
    await openNoteA();
    await startEditingBody();

    fireEvent.keyDown(editorBody(), { key: "I", metaKey: true, shiftKey: true });

    const sheet = await callLine();
    // The record as written is read only now, when someone wants to see it
    await waitFor(() => expect(within(sheet).getByText("2026/09/03 12:00")).toBeDefined());
    expect(
      within(sheet)
        .getByRole("button", { name: /12:00 詳細$/u })
        .getAttribute("aria-expanded"),
    ).toBe("true");
  });

  // The created time is the one record a person may move. It keeps the offset it was written
  // with, and the tags are written back as they were
  it("moves the created time from the details", async () => {
    meta.set(FILE_A, { tags: ["work"] });
    await openNoteA();
    fireEvent.keyDown(globalThis, { key: "I", metaKey: true, shiftKey: true });
    const sheet = await callLine();

    fireEvent.click(await within(sheet).findByRole("button", { name: "作成 2026/09/03 12:00" }));
    const input = await within(sheet).findByLabelText<HTMLInputElement>("作成");
    fireEvent.change(input, { target: { value: "2026-09-01T08:30" } });

    await waitFor(() => expect(countOf("update_note_meta")).toBe(1));
    expect(calls.find((c) => c.cmd === "update_note_meta")?.args).toStrictEqual({
      filename: FILE_A,
      time: "2026-09-01T08:30:00+09:00",
      tags: ["work"],
    });
  });

  it("reverts on ⌘⇧R while the caret is in the body", async () => {
    const before = `# ${TITLE_A}\n\n前の本文`;
    localStorage.setItem(`note-backup:${FILE_A}`, before);
    await openNoteA();
    await startEditingBody();

    fireEvent.keyDown(editorBody(), { key: "R", metaKey: true, shiftKey: true });

    await waitFor(() => expect(disk.get(FILE_A)).toBe(before));
  });

  // `Cmd I` is Milkdown's italic. While writing, that is the right meaning, so it is not
  // picked up here
  it("leaves ⌘I to the editor's italic while the body is being written", async () => {
    await openNoteA();
    await startEditingBody();

    fireEvent.keyDown(editorBody(), { key: "i", metaKey: true });

    await sleep(100);
    expect(noteLine()).toBeNull();
  });

  // `Cmd Shift R` means nothing else in a text field. Even with the hand on the title,
  // pressing it reverts
  it("reverts on ⌘⇧R while the title is being typed", async () => {
    const before = `# ${TITLE_A}\n\n前の本文`;
    localStorage.setItem(`note-backup:${FILE_A}`, before);
    await openNoteA();
    titleInput().focus();

    fireEvent.keyDown(titleInput(), { key: "R", metaKey: true, shiftKey: true });

    await waitFor(() => expect(disk.get(FILE_A)).toBe(before));
  });
});

describe("Workspace › 保存の見え方", () => {
  beforeEach(setupWorkspace);
  afterEach(teardownWorkspace);

  /** Waits for the open note's save to reach `status`, as the shell hands it on. */
  async function saveReaches(status: string): Promise<void> {
    await waitFor(() => expect(shell?.saveState().status).toBe(status), { timeout: 3000 });
  }

  // On a phone what goes well is not said; a failure is, over the words being written, since
  // the writing screen has no foot to carry the mark
  it("says a save on a phone only when it failed", async () => {
    await page.viewport(390, 844);
    await openNoteA();
    fireEvent.input(titleInput(), { target: { value: "会議メモ 改" } });
    await saveReaches("saved");
    expect(document.querySelector(".detail-head")?.children).toHaveLength(1);

    brokenMeta.add(FILE_A);
    fireEvent.input(titleInput(), { target: { value: "会議メモ 改 2" } });
    await saveReaches("failed");

    expect(document.querySelector(".detail-save-failed")?.textContent).toBe("保存できませんでした");
  });

  /**
   * The save state is said outside this view, by `AppLayout`.
   * The hand-off goes through the shell, so this checks the landing
   * reached it.
   */
  it("hands the landing to the shell, which says it outside this view", async () => {
    await openNoteA();
    expect(shell?.saveState().status).toBe("idle");

    fireEvent.input(titleInput(), { target: { value: "会議メモ 改" } });

    await waitFor(() => expect(shell?.saveState().status).toBe("saved"), { timeout: 3000 });
    await waitFor(() => expect(shell?.saveState().status).toBe("savedAt"), { timeout: 4000 });
    expect(shell?.saveState().at).toMatch(/^\d\d:\d\d$/u);
  });

  // The 2 seconds of "saved" belong to that note. A "saved at 21:40" that lands after moving
  // to the next note claims a save on a note that was never saved
  it("does not carry the saved time onto the next note", async () => {
    disk.set(FILE_B, BODY_B);
    await openNoteA();
    fireEvent.input(titleInput(), { target: { value: "会議メモ 改" } });
    await saveReaches("saved");

    await openRow(TITLE_B);
    await waitFor(() => expect(shownTitle()).toBe(TITLE_B));

    await sleep(2500);
    expect(shell?.saveState().status).toBe("idle");
  });

  // On a device with slow writes, the previous note's save lands after moving to the next
  // one. Showing that signal makes the note just opened claim it was saved
  it("keeps a late save's tick off the note opened after it", async () => {
    disk.set(FILE_B, BODY_B);
    await openNoteA();
    blockWrites();
    fireEvent.input(titleInput(), { target: { value: "会議メモ 改" } });
    await saveReaches("saving");

    await openRow(TITLE_B);
    await waitFor(() => expect(shownTitle()).toBe(TITLE_B));
    releaseWrites();

    await waitFor(() => expect(disk.get(FILE_A)).toContain("会議メモ 改"));
    expect(shell?.saveState().status).toBe("idle");
  });
});

describe("Workspace › 外から書き換わったノートの読み直し", () => {
  beforeEach(setupWorkspace);
  afterEach(teardownWorkspace);

  // A change downloaded by sync reaches a note that is open to be read
  it("reloads the open note when dataVersion increases", async () => {
    await viewNoteA();
    expect(viewerTitle()).toBe(TITLE_A);

    disk.set(FILE_A, BODY_A_SYNCED);
    shell?.refreshData();

    await waitFor(() => expect(screen.getByText("他の端末で足された行")).toBeDefined());
    expect(viewerTitle()).toBe("会議メモ (同期後)");
    expect(countOf("read_note")).toBe(2);
    // A reread only reads. Writing back here would crush the other side's version with ours
    for (const command of WRITE_COMMANDS) {
      expect(countOf(command)).toBe(0);
    }
  });

  // dataVersion rises on every return to the window, and the list is reread each time. A
  // title table rebuilt with nothing changed in it would draw the whole body again, diagrams
  // included, and swap the figure out under the reader
  it("keeps the drawn diagram when the reread list has the same titles", async () => {
    disk.set(FILE_A, `${BODY_A}\n\n\`\`\`mermaid\nflowchart TD\n  A --> B\n\`\`\``);
    await viewNoteA();
    await waitFor(() => expect(document.querySelector(".mermaid-figure svg")).not.toBeNull(), {
      timeout: 5000,
    });
    const before = document.querySelector(".mermaid-figure svg");

    shell?.refreshData();

    await waitFor(() => {
      expect(countOf("list_notes")).toBe(2);
      expect(countOf("read_note")).toBe(2);
    });
    await sleep(500);
    expect(document.querySelector(".mermaid-figure svg")).toBe(before);
  });

  // Swapping the body while the editor is open destroys the caret, the selection and the IME
  it("leaves the body alone while the editor is open", async () => {
    await openNoteA();
    await startEditingBody();
    const readsBefore = countOf("read_note");

    disk.set(FILE_A, BODY_A_SYNCED);
    shell?.refreshData();

    // Wait until the list reread arrives, then check that the body alone is not reread
    await rowOf("会議メモ (同期後)");
    expect(countOf("read_note")).toBe(readsBefore);
    expect(screen.getByTestId("editor-body").textContent).toBe(TEXT_A);
    for (const command of WRITE_COMMANDS) {
      expect(countOf(command)).toBe(0);
    }
  });

  // If it stays "waiting to save" after an autosave has fired, the synced version never
  // reaches the screen again
  it("reloads the open note after an autosave has already fired", async () => {
    await openNoteA();
    fireEvent.input(titleInput(), { target: { value: "会議メモ 改" } });
    await waitFor(() => expect(countOf("update_draft")).toBe(1), { timeout: 3000 });
    // Entering the writing screen put the caret in the body; with it there the body is never
    // swapped under the writer. The hand has left it
    (document.activeElement as HTMLElement | null)?.blur();
    const readsBefore = countOf("read_note");

    disk.set(FILE_A, BODY_A_SYNCED);
    shell?.refreshData();

    await waitFor(() => expect(screen.getByText("他の端末で足された行")).toBeDefined());
    expect(countOf("read_note")).toBe(readsBefore + 1);
  });
});

describe("Workspace › 編集中に選択が差し替わる", () => {
  beforeEach(setupWorkspace);
  afterEach(teardownWorkspace);

  // The path where a widget row opens another note through `?file=` is the same
  it("keeps the typed body in its own note when ?file= opens another note", async () => {
    disk.set(FILE_B, BODY_B);
    await openNoteA();
    await startEditingBody();
    typeInEditor?.(`${TEXT_A}\n\nもう一行`);

    // A widget row opens it to be read, like every other way in
    navigateTo?.(`/?file=${FILE_B}`);
    await waitFor(() => expect(viewerTitle()).toBe(TITLE_B));

    cleanup();
    await waitFor(() => expect(countOf("update_draft")).toBe(1));
    expect(writesTo(FILE_B)).toStrictEqual([]);
    expect(disk.get(FILE_A)).toContain("もう一行");
    expect(disk.get(FILE_B)).toBe(BODY_B);
  });

  // A delete selects the next note. A waiting save still lands on the note it was typed into
  it("keeps the typed body in its own note when a delete moves the selection", async () => {
    disk.set(FILE_B, BODY_B);
    await openNoteA();
    await startEditingBody();
    typeInEditor?.(`${TEXT_A}\n\nもう一行`);

    // Leaving the writing screen for the note's line flushes the waiting save
    blockReads();
    await pressRow("削除");

    // What was typed lands on the note being deleted. Nothing is written to the next note
    await waitFor(() => expect(disk.get(FILE_A)).toContain("もう一行"), { timeout: 3000 });
    expect(writesTo(FILE_B)).toStrictEqual([]);

    // The real delete 5 seconds later outlives the test. Undo it the same way the UI does
    await waitFor(() => expect(shell?.toast()?.undo).toBeInstanceOf(Function));
    shell?.toast()?.undo?.();
  });

  // Until the next note's body arrives, the previous note's editor and title stay on screen.
  // Typing there would write "the previous note's body plus what was typed" into the next
  // note, and for a note opened for the first time there is no revision either, so core
  // cannot stop it
  it("does not write what is typed while the next note is still loading", async () => {
    disk.set(FILE_B, BODY_B);
    await openNoteA();

    const readsBefore = countOf("read_note");
    blockReads();
    // A deep link is what moves the selection under a writing hand: the list opens the viewer
    navigateTo?.(`/?file=${FILE_B}&edit=1`);
    // The selection has moved, but the body is still A's
    await waitFor(() => expect(countOf("read_note")).toBe(readsBefore + 1));
    typeInEditor?.(`${TEXT_A}\n\n届く前に打った行`);
    fireEvent.input(titleInput(), { target: { value: "届く前に打った題" } });
    releaseReads();

    await waitFor(() => expect(editorBody().textContent).toBe("牛乳"));
    await sleep(1500);
    expect(writesTo(FILE_B)).toStrictEqual([]);
    expect(disk.get(FILE_B)).toBe(BODY_B);
    expect(titleInput().value).toBe(TITLE_B);
  });

  // When the autosave already landed, there is no waiting save left on leaving. The row's
  // title has changed all the same, so without a reread the list stays stale
  it("refreshes the list on leaving a note whose autosave already landed", async () => {
    disk.set(FILE_B, BODY_B);
    await openNoteA();
    fireEvent.input(titleInput(), { target: { value: "会議メモ 改" } });
    await waitFor(() => expect(shell?.saveState().status).toBe("saved"), { timeout: 3000 });
    expect(listedTitles()).not.toContain("会議メモ 改");

    await openRow(TITLE_B);

    await expect(rowOf("会議メモ 改")).resolves.toBeDefined();
  });

  // Tapping and starting to write while the reread triggered by regaining focus is in flight
  // leaves the pre-read body on screen. Unless the revision sent with the save matches that
  // body, the other side's version is crushed on the pretence of having read it
  it("saves with the revision it actually read when a refresh lands mid-edit", async () => {
    await openNoteA();

    blockReads();
    disk.set(FILE_A, BODY_A_SYNCED);
    shell?.refreshData();
    await startEditingBody();
    typeInEditor?.(`${TEXT_A}\n\nこの端末で足した行`);
    releaseReads();

    await waitFor(() => expect(countOf("update_draft")).toBe(1), { timeout: 3000 });
    expect(writesTo(FILE_A)[0]?.revision).toBe(revisionOf(BODY_A));
    // The revision that was read gets it refused, so the other side's line survives
    expect(disk.get(FILE_A)).toBe(BODY_A_SYNCED);
  });

  // What a Stale backs up is the body on screen now, not the copy that flew off. Characters
  // typed during the round trip are not kept anywhere yet
  it("backs up the draft as it stands when the save is refused as stale", async () => {
    await openNoteA();
    await startEditingBody();
    typeInEditor?.(`${TEXT_A}\n\n一回目`);
    disk.set(FILE_A, BODY_A_SYNCED);
    duringSave = () => {
      duringSave = undefined;
      typeInEditor?.(`${TEXT_A}\n\n二回目`);
    };

    await waitFor(() => expect(screen.getByText("他の端末で足された行")).toBeDefined(), {
      timeout: 3000,
    });
    expect(localStorage.getItem(`note-backup:${FILE_A}`)).toContain("二回目");
  });

  // If a save queued before the backup and reread comes out afterwards, the old draft gets
  // through carrying the revision of the reread version
  it("drops a save that was queued before the stale reload", async () => {
    await openNoteA();
    await startEditingBody();
    typeInEditor?.(`${TEXT_A}\n\n一回目`);
    disk.set(FILE_A, BODY_A_SYNCED);
    duringSave = () => {
      duringSave = undefined;
      typeInEditor?.(`${TEXT_A}\n\n二回目`);
      // Queue one more save behind the one in flight
      fireEvent.change(titleInput(), { target: { value: TITLE_A } });
    };

    await waitFor(() => expect(screen.getByText("他の端末で足された行")).toBeDefined(), {
      timeout: 3000,
    });
    // A save after the reread goes through. By the time it lands, check that the old queued
    // draft was not written; if it had been, the count would be 3
    fireEvent.input(titleInput(), { target: { value: "読み直したあとの題" } });
    await waitFor(() => expect(disk.get(FILE_A)).toContain("読み直したあとの題"), {
      timeout: 3000,
    });
    expect(countOf("update_draft")).toBe(2);
    expect(disk.get(FILE_A)).toBe("# 読み直したあとの題\n\n他の端末で足された行");
  });

  // Even when the reread fails, the body on screen is not swapped. Standing up an empty
  // editor looks like an empty note, and the next keystroke goes to write a body of a few
  // characters to disk
  it("keeps the draft on screen when a refresh read fails mid-edit", async () => {
    await openNoteA();

    blockReads();
    readFails = true;
    shell?.refreshData();
    await startEditingBody();
    typeInEditor?.(`${TEXT_A}\n\n読めなかったあとの行`);
    releaseReads();

    await waitFor(() => expect(countOf("update_draft")).toBe(1), { timeout: 3000 });
    // The editor was not rebuilt. A rebuild would empty the body that was being typed
    expect(screen.getByText(TEXT_A)).toBeDefined();
    // The revision also stays the one that was read. Nothing could move it, since the reread failed
    expect(writesTo(FILE_A)[0]?.revision).toBe(revisionOf(BODY_A));
    expect(disk.get(FILE_A)).toContain("読めなかったあとの行");
  });

  // Nothing is written to a note that could not be read. A save with no revision walks
  // straight past core's check, so the few characters typed become the whole file
  it("writes nothing to a note whose body could not be read", async () => {
    readFails = true;
    renderWorkspace();
    await openRow(TITLE_A);
    await waitFor(() => expect(countOf("read_note")).toBe(1));
    // Until the read has been refused. This is where we see whether an empty editor stands up
    await sleep(50);

    // A body that could not be read is not put in the editor. Doing so looks like an empty note
    expect(screen.queryByTestId("editor-body")).toBeNull();
    typeInEditor?.("数文字");
    await sleep(SAVE_DEBOUNCE_MS + 500);

    expect(countOf("update_draft")).toBe(0);
    expect(disk.get(FILE_A)).toBe(BODY_A);
  });

  // core refuses every write to a note whose frontmatter is broken. A reread does not fix it,
  // so without backing up what was typed, every keystroke is silently thrown away
  it("backs up the draft and says so when the note's frontmatter cannot be read", async () => {
    brokenMeta.add(FILE_A);
    await openNoteA();
    await startEditingBody();
    typeInEditor?.(`${TEXT_A}\n\n壊れたノートに足した行`);

    await waitFor(() => expect(countOf("update_draft")).toBe(1), { timeout: 3000 });
    await waitFor(() => expect(shell?.toast()?.message).toMatch(/保存できません/u));
    expect(localStorage.getItem(`note-backup:${FILE_A}`)).toContain("壊れたノートに足した行");
    // A refused write changes nothing
    expect(disk.get(FILE_A)).toBe(BODY_A);
  });

  // What is backed up on a refusal is, as with Stale, the body on screen now and not the
  // copy that flew off. Characters typed during the round trip are in neither the file nor
  // the backup, and they are gone if the warning is read and the note simply closed
  it("backs up the draft as it stands when the save is refused as broken", async () => {
    brokenMeta.add(FILE_A);
    await openNoteA();
    await startEditingBody();
    typeInEditor?.(`${TEXT_A}\n\n一回目`);
    duringSave = () => {
      duringSave = undefined;
      typeInEditor?.(`${TEXT_A}\n\n二回目`);
    };

    await waitFor(() => expect(shell?.toast()?.message).toMatch(/保存できません/u), {
      timeout: 3000,
    });
    // Checked before the next debounce arrives. If this were the first round, whoever closes
    // the note loses the second
    expect(countOf("update_draft")).toBe(1);
    expect(localStorage.getItem(`note-backup:${FILE_A}`)).toContain("二回目");
  });

  // The body on screen now is not necessarily the one it was typed into. Moving A to B to A
  // during the round trip puts the selection back on A while the body on screen is still B's,
  // because A's reread has not arrived. Backing up what is on screen there would make A's
  // backup B's body, and the refused keystrokes would survive nowhere
  it("keeps the refused note's own draft when the selection went away and back", async () => {
    disk.set(FILE_B, BODY_B);
    brokenMeta.add(FILE_A);
    await openNoteA();
    await startEditingBody();
    typeInEditor?.(`${TEXT_A}\n\n一回目`);

    // Stop it right where the save took off. The scheduled save is already gone, so a later
    // change of selection will not wait for the save in flight
    blockWrites();
    await waitFor(() => expect(countOf("update_draft")).toBe(1), { timeout: 3000 });

    await openRow(TITLE_B);
    await waitFor(() => expect(shownTitle()).toBe(TITLE_B));
    // Back to A, but the body does not arrive. Only the selection is A; on screen is B's body
    blockReads();
    await openRow(TITLE_A);
    await waitFor(() => expect(screen.getByText("牛乳")).toBeDefined());

    releaseWrites();
    await waitFor(() => expect(shell?.toast()?.message).toMatch(/保存できません/u), {
      timeout: 3000,
    });
    const backup = localStorage.getItem(`note-backup:${FILE_A}`);
    expect(backup).toContain("一回目");
    expect(backup).not.toContain("牛乳");
    // What is on screen is not A's typing. Name the note and say where the backup is
    expect(shell?.toast()?.message).toContain(TITLE_A);
  });

  // A note deleted after it was opened. core refuses on the grounds that this is not the
  // entry point for recreating a note, so, like broken frontmatter, a reread does not fix it.
  // Without a backup, what was typed is gone the moment the note is left
  it("backs up the draft and says so when the note is already gone", async () => {
    await openNoteA();
    await startEditingBody();
    // Between the keystroke and the save taking off, another screen or device deletes it
    duringSave = () => disk.delete(FILE_A);
    typeInEditor?.(`${TEXT_A}\n\n消えたノートに足した行`);

    await waitFor(() => expect(countOf("update_draft")).toBe(1), { timeout: 3000 });
    await waitFor(() => expect(shell?.toast()?.message).toMatch(/もう在りません/u));
    expect(localStorage.getItem(`note-backup:${FILE_A}`)).toContain("消えたノートに足した行");
    // A note that is gone loses its row as soon as the list is fetched again. There is no way
    // to reopen it and call the draft back with Revert either, so we do not say it can be
    // called back. Saying so would have people believe it and close the note
    expect(shell?.toast()?.message).not.toMatch(/戻す/u);
    expect(shell?.toast()?.message).toMatch(/写して/u);
  });

  // The open note was replaced by sync or an outside tool with a byte sequence that does not
  // read as text. core refuses the write at the read step, and silently dropping that as a
  // temporary failure leaves what was typed neither on disk nor in a backup, and the note can
  // be closed without any warning
  it("backs up the draft and says so when the note is no longer text", async () => {
    await openNoteA();
    await startEditingBody();
    // Between the keystroke and the save taking off, sync leaves an unreadable byte sequence
    duringSave = () => notText.add(FILE_A);
    typeInEditor?.(`${TEXT_A}\n\n読めなくなったノートに足した行`);

    await waitFor(() => expect(countOf("update_draft")).toBe(1), { timeout: 3000 });
    await waitFor(() => expect(shell?.toast()?.message).toMatch(/文字として読めない/u));
    expect(localStorage.getItem(`note-backup:${FILE_A}`)).toContain(
      "読めなくなったノートに足した行",
    );
    // Reopening cannot read the body either, so we do not say Revert can get it back
    expect(shell?.toast()?.message).not.toMatch(/戻す/u);
    expect(shell?.toast()?.message).toMatch(/写して/u);
    // A refused write changes nothing
    expect(disk.get(FILE_A)).toBe(BODY_A);
  });

  // "Copy it out while it is still on screen" only lands when the refused note is the one on
  // screen. If the selection moved on during the round trip, what is on screen is another
  // note's body and there is nothing to copy where it points. Name the note and say where
  // the backup is
  it("names the vanished note instead of pointing at the note now on screen", async () => {
    disk.set(FILE_B, BODY_B);
    await openNoteA();
    await startEditingBody();
    typeInEditor?.(`${TEXT_A}\n\n消えたノートに足した行`);

    // Stop it right where the save took off. The scheduled save is gone, so a later change
    // of selection does not wait for the save in flight
    blockWrites();
    await waitFor(() => expect(countOf("update_draft")).toBe(1), { timeout: 3000 });
    // During the round trip, another screen or device deletes A
    disk.delete(FILE_A);

    await openRow(TITLE_B);
    await waitFor(() => expect(shownTitle()).toBe(TITLE_B));
    releaseWrites();

    await waitFor(() => expect(shell?.toast()?.message).toMatch(/もう在りません/u), {
      timeout: 3000,
    });
    const message = shell?.toast()?.message;
    // Name which note this is about, so it is not read as being about the B on screen
    expect(message).toContain(TITLE_A);
    // Do not point at something that is neither on screen nor behind Revert
    expect(message).not.toMatch(/画面にあるうち|写して|戻す/u);
    // Do say the backup is on the device. Keeping it beats losing it
    expect(message).toMatch(/この端末に控え/u);
    expect(localStorage.getItem(`note-backup:${FILE_A}`)).toContain("消えたノートに足した行");
  });

  // Stale had the same hole. When the selection moved on during the round trip, A is never
  // reread, yet the message said "reloaded; you can call it back with Revert". What is on
  // screen is B, so it reads as B having been reread and B being reverted. Name A, and say it
  // takes reopening A first. The note is writable, so there is a way to get the draft back
  it("names the note changed elsewhere instead of pointing at the note now on screen", async () => {
    disk.set(FILE_B, BODY_B);
    await openNoteA();
    await startEditingBody();
    typeInEditor?.(`${TEXT_A}\n\n譲る前に打った行`);

    // Stop it right where the save took off. The scheduled save is gone, so a later change
    // of selection does not wait for the save in flight
    blockWrites();
    await waitFor(() => expect(countOf("update_draft")).toBe(1), { timeout: 3000 });
    // During the round trip, another screen or device rewrites A
    disk.set(FILE_A, BODY_A_SYNCED);

    await openRow(TITLE_B);
    await waitFor(() => expect(shownTitle()).toBe(TITLE_B));
    releaseWrites();

    await waitFor(() => expect(shell?.toast()?.message).toContain(TITLE_A), { timeout: 3000 });
    const message = shell?.toast()?.message;
    // A, no longer selected, was not reread. Claiming a reread is read as the B on screen
    // having been swapped
    expect(message).not.toMatch(/読み直しました/u);
    // The backup exists and the note is writable. After reopening, Revert can get it back
    expect(message).toMatch(/この端末に控え/u);
    expect(message).toMatch(/開き直/u);
    expect(message).toMatch(/戻す/u);
    // The screen stays on B. A is reread only when it is reopened
    expect(shownTitle()).toBe(TITLE_B);
    expect(localStorage.getItem(`note-backup:${FILE_A}`)).toContain("譲る前に打った行");
  });

  // What Stale says depends on whether a reread happened, yet it used to be decided from the
  // state before the reread. When the reread cannot read and turns back, the typed body is
  // still on screen while the message claims a reload, and the reader assumes what is shown
  // came from disk and stops copying it out
  it("does not claim a reload that the read never delivered", async () => {
    await openNoteA();
    await startEditingBody();
    typeInEditor?.(`${TEXT_A}\n\n譲る前に打った行`);
    duringSave = () => {
      duringSave = undefined;
      // Another device rewrites it, and on top of that this device's reread does not go through
      disk.set(FILE_A, BODY_A_SYNCED);
      readFails = true;
    };

    await waitFor(() => expect(shell?.toast()?.message).toMatch(/別の場所で書き換えられていた/u), {
      timeout: 3000,
    });
    // The editor was not rebuilt. What is on screen is still the typed body, and nothing from
    // disk is on it, so no reread can be claimed
    expect(screen.getByText(TEXT_A)).toBeDefined();
    expect(screen.queryByText("他の端末で足された行")).toBeNull();
    expect(shell?.toast()?.message).not.toMatch(/読み直しました/u);
    // The backup exists. Say it can be copied out while it is still on screen
    expect(shell?.toast()?.message).toMatch(/この端末に控え/u);
    expect(shell?.toast()?.message).toMatch(/写して/u);
    expect(localStorage.getItem(`note-backup:${FILE_A}`)).toContain("譲る前に打った行");
  });

  // When the backup could not be kept and the reread failed as well. Saying the draft is lost
  // while the typed body is still on screen makes the reader give up and close it
  it("does not say the draft is gone while it is still on screen", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    onTestFinished(() => setItem.mockRestore());
    await openNoteA();
    await startEditingBody();
    typeInEditor?.(`${TEXT_A}\n\n控えられなかった行`);
    duringSave = () => {
      duringSave = undefined;
      disk.set(FILE_A, BODY_A_SYNCED);
      readFails = true;
    };

    await waitFor(() => expect(shell?.toast()?.message).toMatch(/写して/u), { timeout: 3000 });
    // The editor was not rebuilt. The typed body is still on screen, so we do not say it is lost
    expect(screen.getByText(TEXT_A)).toBeDefined();
    expect(screen.queryByText("他の端末で足された行")).toBeNull();
    expect(shell?.toast()?.message).not.toMatch(/失われました/u);
  });

  // Moving to the next note before the reread answers makes the reread be dropped. Wording it
  // from what was on screen before yielding claims a reload for that note while a different
  // note is on screen
  it("names the note it yielded when the screen moved on during the read", async () => {
    disk.set(FILE_B, BODY_B);
    await openNoteA();
    await startEditingBody();
    typeInEditor?.(`${TEXT_A}\n\n譲る前に打った行`);
    duringSave = () => {
      duringSave = undefined;
      disk.set(FILE_A, BODY_A_SYNCED);
      // Hold the reread that follows the yield
      blockReads();
    };

    // Where the reread took off: one on opening plus one after the yield
    await waitFor(() => expect(countOf("read_note")).toBe(2), { timeout: 3000 });
    await openRow(TITLE_B);
    releaseReads();
    await waitFor(() => expect(shownTitle()).toBe(TITLE_B));

    await waitFor(() => expect(shell?.toast()?.message).toContain(TITLE_A), { timeout: 3000 });
    // A's reread never reached the screen. Claiming it did is read as the B on screen having
    // been swapped
    expect(shell?.toast()?.message).not.toMatch(/読み直しました/u);
    expect(localStorage.getItem(`note-backup:${FILE_A}`)).toContain("譲る前に打った行");
  });

  // A device where the backup itself fails, with `localStorage` full or disabled. The save to
  // disk has already been refused, so promising here that Revert can call it back has the
  // reader believe it, close the note, and lose the only copy with it
  it("warns instead of promising Revert when the backup cannot be written", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    onTestFinished(() => setItem.mockRestore());
    brokenMeta.add(FILE_A);
    await openNoteA();
    await startEditingBody();
    typeInEditor?.(`${TEXT_A}\n\n退避できなかった行`);

    await waitFor(() => expect(countOf("update_draft")).toBe(1), { timeout: 3000 });
    await waitFor(() => expect(shell?.toast()?.message).toMatch(/失われます/u));
    // Do not say Revert while pointing at a copy that does not exist
    expect(shell?.toast()?.message).not.toMatch(/戻す/u);
    expect(localStorage.getItem(`note-backup:${FILE_A}`)).toBeNull();
  });

  // Without a backup, the editor must keep the only copy available to copy out.
  it("keeps the stale draft on screen when its backup cannot be written", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    onTestFinished(() => setItem.mockRestore());
    await openNoteA();
    await startEditingBody();
    const editor = screen.getByTestId("editor-body");
    const draft = `${TEXT_A}\n\n控えられなかった行`;
    // The lightweight editor mock forwards changes without editing its DOM.
    editor.textContent = draft;
    typeInEditor?.(draft);
    disk.set(FILE_A, BODY_A_SYNCED);

    await waitFor(() => expect(shell?.toast()?.message).toMatch(/失われます/u), {
      timeout: 3000,
    });
    expect(screen.getByTestId("editor-body")).toBe(editor);
    expect(editor.textContent).toBe(draft);
    expect(screen.queryByText("他の端末で足された行")).toBeNull();
    expect(disk.get(FILE_A)).toBe(BODY_A_SYNCED);
    expect(shell?.toast()?.message).not.toMatch(/戻す/u);
    expect(shell?.toast()?.message).toMatch(/写してください/u);
    expect(localStorage.getItem(`note-backup:${FILE_A}`)).toBeNull();
  });

  // A note with broken frontmatter refuses Revert's write for the same reason. Not showing the
  // backup on the grounds that it cannot be written leaves the backup in place with no way
  // anywhere to get it out
  it("shows the backup on screen when the note it belongs to cannot be written", async () => {
    const typed = `# ${TITLE_A}\n\n壊れたノートで打った行`;
    localStorage.setItem(`note-backup:${FILE_A}`, typed);
    brokenMeta.add(FILE_A);
    await openNoteA();

    await pressRow("編集前に戻す");

    // What was typed really comes back on screen. From here it can be selected and copied
    await waitFor(() => expect(screen.getByText("壊れたノートで打った行")).toBeDefined());
    expect(shell?.toast()?.message).toMatch(/ディスクには書けない/u);
    // A refused write changes nothing. The backup is still the only copy, so it is not replaced
    expect(disk.get(FILE_A)).toBe(BODY_A);
    expect(localStorage.getItem(`note-backup:${FILE_A}`)).toBe(typed);
  });

  // A note that no longer reads as text also refuses Revert's write. Not showing the backup on
  // the grounds that it cannot be written closes the last way to get it out while the note is
  // open: reopening cannot read the body at all, so there is no next chance
  it("shows the backup on screen when the note it belongs to is no longer text", async () => {
    const typed = `# ${TITLE_A}\n\n読めなくなる前に打った行`;
    localStorage.setItem(`note-backup:${FILE_A}`, typed);
    await openNoteA();
    // After opening, the file became an unreadable byte sequence. The body on screen is still there
    notText.add(FILE_A);

    await pressRow("編集前に戻す");

    await waitFor(() => expect(screen.getByText("読めなくなる前に打った行")).toBeDefined());
    expect(shell?.toast()?.message).toMatch(/ディスクには書けない/u);
    expect(disk.get(FILE_A)).toBe(BODY_A);
    expect(localStorage.getItem(`note-backup:${FILE_A}`)).toBe(typed);
  });

  // For a note that becomes writable after a reread, showing the backup on screen is not the
  // end of it. The screen and the disk would silently disagree, and the next save would crush
  // the other side's body with the backup
  it("still refuses to revert when the write is turned down as stale", async () => {
    localStorage.setItem(`note-backup:${FILE_A}`, `# ${TITLE_A}\n\n控えの行`);
    await openNoteA();
    // Between the read and the press, another device rewrote it
    disk.set(FILE_A, BODY_A_SYNCED);

    await pressRow("編集前に戻す");

    await waitFor(() => expect(shell?.toast()?.message).toBe("戻せませんでした"));
    expect(screen.queryByText("控えの行")).toBeNull();
    expect(disk.get(FILE_A)).toBe(BODY_A_SYNCED);
  });

  // A write with no revision passes core's check untouched and lands on whatever the disk holds
  // now, a body nobody on this screen has read. The revert sends nothing rather than that
  it("does not revert a note whose revision it does not hold", async () => {
    localStorage.setItem(`note-backup:${FILE_A}`, `# ${TITLE_A}\n\n控えの行`);
    readsWithoutRevision = true;
    await openNoteA();

    await pressRow("編集前に戻す");

    await waitFor(() => expect(shell?.toast()?.message).toBe("戻せませんでした"));
    expect(countOf("update_draft")).toBe(0);
    expect(screen.queryByText("控えの行")).toBeNull();
    expect(disk.get(FILE_A)).toBe(BODY_A);
  });

  // Restoring is a swap. If the next save pushes out the place to go back to that the revert
  // just created, pressing it again cannot go back
  it("keeps the reverted body reachable after the next save", async () => {
    const bodyOld = "# 会議メモ\n\nいちばん最初の本文";
    localStorage.setItem(`note-backup:${FILE_A}`, bodyOld);
    await openNoteA();

    await pressRow("編集前に戻す");
    await waitFor(() => expect(disk.get(FILE_A)).toBe(bodyOld));
    expect(localStorage.getItem(`note-backup:${FILE_A}`)).toBe(BODY_A);

    await startWriting();
    fireEvent.input(await screen.findByPlaceholderText("タイトル"), {
      target: { value: "別の題" },
    });
    await waitFor(() => expect(countOf("update_draft")).toBe(2), { timeout: 3000 });
    expect(localStorage.getItem(`note-backup:${FILE_A}`)).toBe(BODY_A);
  });
});

// Codex is another surface of the same view. Only the directory it lives in differs; once
// open, the writing shape is the same as a Note (#255)
describe("Workspace › Codex の面", () => {
  beforeEach(setupWorkspace);
  afterEach(teardownWorkspace);

  const FILE_C = "20260903_140000.md";
  const TITLE_C = "育てる文書";
  const BODY_C = `# ${TITLE_C}\n\n書き足していく`;

  const addCodex = (): void => {
    disk.set(FILE_C, BODY_C);
    kinds.set(FILE_C, "codex");
  };

  it("lists a Codex by its title alone", async () => {
    addCodex();
    versions.set(FILE_C, [{ id: "v1", message: null, body: BODY_C }]);
    renderWorkspace();
    navigateTo?.("/codex");

    const row = await rowOf(TITLE_C);

    expect(row.side).toBeUndefined();
  });

  it("lists only the notes of its own surface", async () => {
    addCodex();
    renderWorkspace();

    await rowOf(TITLE_A);
    expect(listedTitles()).toStrictEqual([TITLE_A]);

    navigateTo?.("/codex");
    await rowOf(TITLE_C);
    expect(listedTitles()).toStrictEqual([TITLE_C]);
  });

  // A widget or a `[[link]]` knows only the ID, so it arrives at `/notes`. If the target is a
  // Codex, it is forwarded to that surface
  it("forwards ?file= that points at a codex to the Codex surface", async () => {
    addCodex();
    renderWorkspace();
    await rowOf(TITLE_A);

    navigateTo?.(`/?file=${FILE_C}`);

    await rowOf(TITLE_C);
    expect(listedTitles()).toStrictEqual([TITLE_C]);
    await waitFor(() => expect(viewerTitle()).toBe(TITLE_C));
  });

  // 91: the note goes to Codex once the press has been held. What was being read stays on the
  // page, on the surface it is now on
  it("makes a codex once held, and goes there with it", async () => {
    disk.set(FILE_B, BODY_B);
    await viewNoteA();

    await pressRow("Codex にする");

    await waitFor(() => expect(kinds.get(FILE_A)).toBe("codex"));
    await waitFor(() => expect(here?.pathname).toBe("/codex"));
    await waitFor(() => expect(viewerTitle()).toBe(TITLE_A));
    await waitFor(() => expect(countOf("list_notes")).toBeGreaterThan(1));
    await sleep(100);
    expect([here?.pathname, listedTitles()]).toStrictEqual(["/codex", [TITLE_A]]);
  });

  // The action cannot be undone, so a press too short to count moves nothing
  it("moves nothing on a short press", async () => {
    await viewNoteA();
    const sheet = await callLine();
    const button = within(sheet).getByRole("button", { name: /^Codex にする/u });

    fireEvent(button, new PointerEvent("pointerdown", { pointerType: "mouse", bubbles: true }));
    await sleep(200);
    fireEvent(button, new PointerEvent("pointerup", { pointerType: "mouse", bubbles: true }));
    fireEvent.click(button);

    await sleep(300);
    expect(countOf("promote_note_to_codex")).toBe(0);
    expect(button.textContent).toContain("押し続けて Codex に");
  });

  // Promoting while the scheduled save has fired and the write is in flight sends that write
  // to the path from before the move, leaving only the old body in the Codex. Do not move the
  // file until the write has finished
  it("waits for an in-flight save before moving the file", async () => {
    await openNoteA();
    await startEditingBody();
    blockWrites();
    typeInEditor?.(`# ${TITLE_A}\n\n足した行`);
    await waitFor(() => expect(countOf("update_draft")).toBe(1), { timeout: 3000 });

    await pressRow("Codex にする");
    await sleep(100);
    expect(countOf("promote_note_to_codex")).toBe(0);

    releaseWrites();
    await waitFor(() => expect(countOf("promote_note_to_codex")).toBe(1));
    expect(calls.findIndex((c) => c.cmd === "promote_note_to_codex")).toBeGreaterThan(
      calls.findIndex((c) => c.cmd === "update_draft"),
    );
  });

  it("offers no way back from a codex", async () => {
    addCodex();
    renderWorkspace();
    navigateTo?.("/codex");
    await openRow(TITLE_C);
    await waitFor(() => expect(viewerTitle()).toBe(TITLE_C));

    const sheet = await callLine();

    within(sheet).getByRole("button", { name: /^マップ/u });
    expect(within(sheet).queryByRole("button", { name: /^Codex にする/u })).toBeNull();
  });
});

describe("Workspace › Codex の版", () => {
  beforeEach(setupWorkspace);
  afterEach(teardownWorkspace);

  const FILE_C = "20260903_140000.md";
  const FILE_D = "20260903_150000.md";
  const TITLE_C = "育てる文書";
  const TEXT_C = "書き足していく";
  const BODY_C = `# ${TITLE_C}\n\n${TEXT_C}`;
  const TITLE_D = "もう 1 本";

  /** Gets as far as one Codex being open. */
  async function openCodexC(): Promise<void> {
    disk.set(FILE_C, BODY_C);
    kinds.set(FILE_C, "codex");
    renderWorkspace();
    navigateTo?.("/codex");
    await openRow(TITLE_C);
    await startWriting();
    await waitFor(() => {
      expect(screen.getByText(TEXT_C)).toBeDefined();
      expect(editorBody().isContentEditable).toBe(true);
    });
  }

  // A version is a mark a person cuts. Neither a save nor moving to another note triggers one
  it("never commits a version on its own", async () => {
    disk.set(FILE_D, `# ${TITLE_D}\n\n本文`);
    kinds.set(FILE_D, "codex");
    await openCodexC();
    await waitFor(() => expect(canCommit()).toBe(true));

    await startEditingBody();
    typeInEditor?.(`# ${TITLE_C}\n\n${TEXT_C}\n\n足した行`);
    await waitFor(() => expect(writesTo(FILE_C)).toHaveLength(1), { timeout: 3000 });
    await openRow(TITLE_D);
    await waitFor(() => expect(shownTitle()).toBe(TITLE_D));

    expect(countOf("commit_note_version")).toBe(0);
    expect(versions.get(FILE_C)).toBeUndefined();
  });

  // The history compares the body on disk against the versions. Opening it with keystrokes that
  // exist only on screen makes Revert erase them, putting them neither into the before-restore
  // version nor into the draft
  it("flushes pending edits before showing history", async () => {
    await openCodexC();
    await waitFor(() => expect(canCommit()).toBe(true));

    await startEditingBody();
    typeInEditor?.(`# ${TITLE_C}\n\n${TEXT_C}\n\n足した行`);
    await openVersions();

    // By the time the versions are up, what was typed is already on disk
    await waitFor(() => expect(writesTo(FILE_C)).toHaveLength(1));
    expect(disk.get(FILE_C)).toContain("足した行");
  });

  // What is committed is the body on disk. Without waiting for a save that has fired and is in
  // flight, we claim to have committed a version that is missing the last keystroke
  it("waits for an in-flight save before committing", async () => {
    await openCodexC();
    await startEditingBody();
    blockWrites();
    typeInEditor?.(`# ${TITLE_C}\n\n${TEXT_C}\n\n足した行`);
    await waitFor(() => expect(countOf("update_draft")).toBe(1), { timeout: 3000 });

    await pressRow("版を刻む");
    await sleep(100);
    expect(countOf("commit_note_version")).toBe(0);

    releaseWrites();
    await waitFor(() => expect(countOf("commit_note_version")).toBe(1));
    expect(writesTo(FILE_C)).toHaveLength(1);
    expect(versions.get(FILE_C)?.[0]?.body).toContain("足した行");
  });

  // Versions are committed on other devices too. If a sync reread freshens the body and the
  // list while only the version count stays stale, it cannot be trusted
  it("refreshes the version status when data changes elsewhere", async () => {
    await openCodexC();
    await waitFor(() => expect(canCommit()).toBe(true));

    versions.set(FILE_C, [{ id: "v1", message: "別の端末で", body: BODY_C }]);
    shell?.refreshData();

    await waitFor(() => expect(canCommit()).toBe(false));
  });

  // Moving a Note to Codex keeps `[[ID]]` pointing at the same ID. With a resolution table
  // narrowed by surface, the link's title would vanish the moment it moved and it would drop
  // out of completion too
  it("resolves [[links]] and offers completion across both surfaces", async () => {
    disk.set(FILE_C, BODY_C);
    kinds.set(FILE_C, "codex");
    renderWorkspace();
    await openRow(TITLE_A);
    await startWriting();
    await waitFor(() => expect(editorBody().isContentEditable).toBe(true));

    expect(editorBody().dataset.noteLinks?.split(",")).toContain(FILE_C.replace(/\.md$/u, ""));
  });

  // No message is asked for. It commits the moment it is pressed, the toast summarises it, and
  // during the grace period it can be undone. The undo only deletes the version file; it does
  // not touch the body
  it("commits at once without a message and can be undone from the toast", async () => {
    await openCodexC();
    await waitFor(() => expect(canCommit()).toBe(true));

    fireEvent.keyDown(globalThis, { key: "K", metaKey: true, shiftKey: true });

    await waitFor(() => expect(countOf("commit_note_version")).toBe(1));
    expect(calls.find((c) => c.cmd === "commit_note_version")?.args).toStrictEqual({
      filename: FILE_C,
      message: null,
    });
    await waitFor(() => expect(canCommit()).toBe(false));
    expect(shell?.toast()?.message).toBe("版 1 を刻みました");
    expect(shell?.toast()?.detail).toBe(`${BODY_C.length} B`);

    shell?.toast()?.undo?.();

    await waitFor(() => expect(countOf("delete_note_version")).toBe(1));
    expect(calls.find((c) => c.cmd === "delete_note_version")?.args).toStrictEqual({
      filename: FILE_C,
      id: "v1",
    });
    await waitFor(() => expect(canCommit()).toBe(true));
    expect(disk.get(FILE_C)).toBe(BODY_C);
  });

  it("commits from the keyboard too", async () => {
    await openCodexC();

    fireEvent.keyDown(globalThis, { key: "k", metaKey: true, shiftKey: true });

    await waitFor(() => expect(countOf("commit_note_version")).toBe(1));
  });

  // Choosing a version does not remove the body. What differs from it becomes marks in the
  // body's gutter, the editor folds away and the body becomes read-only
  it("holds the draft against a version chosen from the history", async () => {
    versions.set(FILE_C, [
      { id: "v2", message: null, body: BODY_C },
      { id: "v1", message: null, body: `# ${TITLE_C}\n\n最初の一行` },
    ]);
    await openCodexC();

    await compareWith(1);

    expect(versionSheet()).toBeNull();
    expect(screen.queryByTestId("editor-body")).toBeNull();
    await waitFor(() => {
      expect(document.querySelectorAll(".diff-mark--del").length).toBeGreaterThan(0);
      expect(document.querySelectorAll(".diff-mark--add").length).toBeGreaterThan(0);
    });
    expect(calls.findLast((c) => c.cmd === "diff_note_versions")?.args).toStrictEqual({
      filename: FILE_C,
      from: "v1",
    });
    // A deleted line is one that exists only in the version. It is slotted into the draft body
    // so it can be read
    expect(screen.getByText("最初の一行")).toBeDefined();
    expect(screen.getByText(TEXT_C)).toBeDefined();
    // The page is a version's: it is read, compared with another, gone back to or left
    expect(footWords()).toStrictEqual(["版 1 と比較中", "戻す", "やめる"]);

    // One step back leaves it, and the viewer's body comes back
    shell?.level()?.();
    await waitFor(() => expect(footWords()).toStrictEqual(["書く"]));
    expect(document.querySelector(".diff-mark")).toBeNull();
    expect(screen.queryByText("最初の一行")).toBeNull();
  });

  // No mark says that nothing differs, and going back to the same words would do nothing
  it("says a version holds the same words instead of offering to go back to it", async () => {
    versions.set(FILE_C, [{ id: "v1", message: null, body: BODY_C }]);
    await openCodexC();

    await compareWith(1);

    await waitFor(() =>
      expect(document.querySelector(".foot-word--said")?.textContent).toBe("同じ内容"),
    );
    expect(footWords()).toStrictEqual(["版 1 と比較中", "やめる"]);
    expect(document.querySelector(".diff-mark")).toBeNull();
  });

  it("moves to another version from the one being compared, and leaves from the foot", async () => {
    versions.set(FILE_C, [
      { id: "v2", message: null, body: `# ${TITLE_C}\n\n次の一行` },
      { id: "v1", message: null, body: `# ${TITLE_C}\n\n最初の一行` },
    ]);
    await openCodexC();
    await compareWith(1);

    fireEvent.click(footButton("版 1 と比較中"));
    const sheet = await screen.findByRole("dialog", { name: "履歴" });

    expect(
      within(sheet)
        .getAllByRole("button", { name: /^版 \d/u })
        .map((row) => row.getAttribute("aria-current")),
    ).toStrictEqual([null, "page"]);

    fireEvent.click(within(sheet).getByRole("button", { name: /^版 2 /u }));
    await screen.findByText("次の一行");
    fireEvent.click(footButton("やめる"));

    await waitFor(() => expect(footWords()).toStrictEqual(["書く"]));
  });

  // Another device may have committed since the list was read
  it("reads the versions again each time they are called up", async () => {
    versions.set(FILE_C, [{ id: "v1", message: null, body: BODY_C }]);
    await openCodexC();
    await waitFor(() => expect(canCommit()).toBe(false));

    versions.set(FILE_C, [
      { id: "v2", message: null, body: BODY_C },
      { id: "v1", message: null, body: BODY_C },
    ]);
    const sheet = await openVersions();

    await expect(within(sheet).findByRole("button", { name: /^版 2 /u })).resolves.toBeDefined();
  });

  // With no version, the next move, committing one, is right there
  it("offers the first version where there is none to compare with", async () => {
    await openCodexC();

    const sheet = await openVersions();

    expect(
      within(sheet).getByText("まだ版がありません。いまの本文が最初の版になります。"),
    ).toBeDefined();
    fireEvent.click(within(sheet).getByRole("button", { name: "版を刻む" }));
    await waitFor(() => expect(countOf("commit_note_version")).toBe(1));
    expect(versionSheet()).toBeNull();
  });

  it("has no history on a Note", async () => {
    await viewNoteA();

    const sheet = await callLine();
    expect(within(sheet).queryByRole("button", { name: "履歴" })).toBeNull();
    fireEvent.click(titleButton());

    fireEvent.keyDown(globalThis, { key: "H", metaKey: true, shiftKey: true });
    await sleep(50);
    expect(versionSheet()).toBeNull();
  });

  // The rows a held ⌘ calls up print the key, so it must work, and put the versions away again
  it("calls the versions up and puts them away from ⌘⇧H", async () => {
    versions.set(FILE_C, [{ id: "v1", message: null, body: BODY_C }]);
    await openCodexC();

    fireEvent.keyDown(editorBody(), { key: "H", metaKey: true, shiftKey: true });
    await waitFor(() => expect(versionSheet()).not.toBeNull());

    fireEvent.keyDown(globalThis, { key: "H", metaKey: true, shiftKey: true });
    await waitFor(() => expect(versionSheet()).toBeNull());

    // Comparing, the same key is the way out
    await compareWith(1);
    fireEvent.keyDown(globalThis, { key: "H", metaKey: true, shiftKey: true });
    await waitFor(() => expect(footWords()).toStrictEqual(["書く"]));
  });

  it("restores a version with the revision it read and swaps the body in", async () => {
    const OLD_BODY = `# ${TITLE_C}\n\n最初の一行`;
    versions.set(FILE_C, [{ id: "v1", message: "最初の骨組み", body: OLD_BODY }]);
    await openCodexC();

    await compareWith(1);
    fireEvent.click(await screen.findByRole("button", { name: "戻す" }));

    await waitFor(() => expect(countOf("restore_note_version")).toBe(1));
    const args = calls.find((c) => c.cmd === "restore_note_version")?.args;
    expect(args?.filename).toBe(FILE_C);
    expect(args?.id).toBe("v1");
    // Writes with the revision read at the time. If it was rewritten elsewhere, core refuses
    expect(args?.revision).toBe(revisionOf(BODY_C));
    // The restored body is on screen, and nothing is compared any more
    await waitFor(() => expect(footWords()).toStrictEqual(["書く"]));
    await screen.findByText("最初の一行");
    // The pre-restore draft becomes the newest version, and the restored body differs from it
    await waitFor(() => expect(shell?.noteState()?.commitDelta).toMatch(/^−?\+?\d+ B$/u));
  });

  // The restore write can go through while the reread that follows never reaches the screen.
  // The screen then holds the pre-restore body while only the revision is the post-restore one,
  // and saving the next keystroke walks straight past core's check and silently crushes the
  // version just restored
  it("does not claim a restore the screen never received, nor overwrite it on the next save", async () => {
    const OLD_BODY = `# ${TITLE_C}\n\n最初の一行`;
    versions.set(FILE_C, [{ id: "v1", message: "最初の骨組み", body: OLD_BODY }]);
    await openCodexC();

    await compareWith(1);
    // The restore write goes through, but the reread that follows cannot read the disk
    readFails = true;
    fireEvent.click(await screen.findByRole("button", { name: "戻す" }));

    await waitFor(() => expect(countOf("restore_note_version")).toBe(1));
    expect(disk.get(FILE_C)).toBe(OLD_BODY);
    // Do not claim a restore. Say that it could not be put on screen
    await waitFor(() => expect(shell?.toast()?.message).toMatch(/画面に出せませんでした/u));
    expect(shell?.toast()?.message).not.toMatch(/戻す前の下書きは履歴にあります/u);
    // What is on screen is still the pre-restore body
    expect(screen.getByText(TEXT_C)).toBeDefined();

    // Even writing more into that body leaves the version just restored intact
    readFails = false;
    await startWriting();
    await waitFor(() => expect(editorBody().isContentEditable).toBe(true));
    await startEditingBody();
    typeInEditor?.(`${TEXT_C}\n\n足した行`);
    await waitFor(() => expect(writesTo(FILE_C)).toHaveLength(1), { timeout: 3000 });
    expect(disk.get(FILE_C)).toBe(OLD_BODY);
  });

  // Same reason as the revert: without the revision it read, the restore would write the version
  // over a draft nobody on this screen has seen
  it("does not restore over a draft whose revision it does not hold", async () => {
    readsWithoutRevision = true;
    versions.set(FILE_C, [{ id: "v1", message: null, body: `# ${TITLE_C}\n\n最初の一行` }]);
    await openCodexC();

    await compareWith(1);
    fireEvent.click(await screen.findByRole("button", { name: "戻す" }));

    await waitFor(() => expect(shell?.toast()?.message).toBe("戻せませんでした"));
    expect(countOf("restore_note_version")).toBe(0);
    expect(disk.get(FILE_C)).toBe(BODY_C);
  });

  // What is compared is a level further in than the note, which is as far out as there is
  it("gives a phone the same words, and one back leaves the comparing", async () => {
    await page.viewport(390, 844);
    versions.set(FILE_C, [{ id: "v1", message: null, body: `# ${TITLE_C}\n\n最初の一行` }]);
    await openCodexC();

    await compareWith(1);
    await waitFor(() => expect(footWords()).toStrictEqual(["版 1 と比較中", "戻す", "やめる"]));

    shell?.level()?.();
    await waitFor(() => expect(footWords()).toStrictEqual(["書く"]));
    expect([viewerTitle(), shell?.level()]).toStrictEqual([TITLE_C, null]);
  });
});

describe("Workspace › タグ", () => {
  beforeEach(setupWorkspace);
  afterEach(teardownWorkspace);

  // The suggestions count notes and entries together, a tag that starts with what was typed
  // comes first, and the created time is written back unmoved
  it("adds a used tag from the ones offered", async () => {
    meta.set(FILE_A, { tags: ["work"] });
    usedTags = [
      { tag: "idea", notes: 1, entries: 1 },
      { tag: "homework", notes: 1, entries: 0 },
      { tag: "ideal", notes: 0, entries: 1 },
      { tag: "work", notes: 1, entries: 0 },
    ];
    await openNoteA();

    const input = await startTagEditing();
    fireEvent.input(input, { target: { value: "ide" } });
    const list = await screen.findByRole("listbox", { name: "使ったことのあるタグ" });
    await waitFor(() =>
      expect(
        within(list)
          .getAllByRole("option")
          .map((row) => row.textContent),
      ).toStrictEqual(["#idea", "#ideal", "#ide を足す"]),
    );

    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => expect(countOf("update_note_meta")).toBe(1));
    expect(calls.find((c) => c.cmd === "update_note_meta")?.args).toStrictEqual({
      filename: FILE_A,
      time: "2026-09-03T12:00:00+09:00",
      tags: ["work", "idea"],
    });
    // The new tag joins the note's own, and the input stays for the next one
    await waitFor(() =>
      expect(
        within(noteLine() as HTMLElement).getByRole("button", { name: "#idea" }),
      ).toBeDefined(),
    );
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "タグを足す" }));
  });

  // The Enter that ends IME conversion belongs to the IME (#102)
  it("does not add a tag on the Enter that ends an IME conversion", async () => {
    await openNoteA();
    const input = await startTagEditing();
    fireEvent.input(input, { target: { value: "かいぎ" } });

    fireEvent.keyDown(input, { key: "Enter", isComposing: true });

    await sleep(100);
    expect(countOf("update_note_meta")).toBe(0);
  });

  // A body `#tag` lives in the body. It shows among the chips but has no ×: removing it here
  // would only be undone by the body on the next read
  it("offers to remove only the tags the frontmatter holds", async () => {
    meta.set(FILE_A, { tags: ["work"], bodyTags: ["idea"] });
    await openNoteA();

    await startTagEditing();

    expect(screen.getByRole("button", { name: "タグ work を外す" })).toBeDefined();
    expect(screen.queryByRole("button", { name: "タグ idea を外す" })).toBeNull();
  });

  // A held Backspace runs past the end of the text. Removing a tag is the ×'s alone (#331)
  it("leaves the tags alone on Backspace in the empty input", async () => {
    meta.set(FILE_A, { tags: ["work", "idea"] });
    await openNoteA();
    const input = await startTagEditing();

    fireEvent.keyDown(input, { key: "Backspace" });

    await sleep(100);
    expect(countOf("update_note_meta")).toBe(0);
    expect(screen.getByRole("button", { name: "タグ idea を外す" })).toBeDefined();
  });

  // With Backspace gone, Shift+Tab onto the × is the keyboard's only way to remove a tag
  it("reaches the last tag's × with Shift+Tab and removes it from the keyboard", async () => {
    meta.set(FILE_A, { tags: ["work", "idea"] });
    await openNoteA();
    const input = await startTagEditing();
    await waitFor(() => expect(document.activeElement).toBe(input));

    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");

    const remove = screen.getByRole("button", { name: "タグ idea を外す" });
    expect(document.activeElement).toBe(remove);

    await userEvent.keyboard("{Enter}");

    await waitFor(() => expect(countOf("update_note_meta")).toBe(1));
    expect(calls.find((c) => c.cmd === "update_note_meta")?.args.tags).toStrictEqual(["work"]);
    // The pressed × is gone with its chip. The caret goes back to the field, not to the page
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "タグを足す" })),
    );
  });

  // The toast outlives the selection, so the undo has to find its own note again
  it("undoes a removed tag on its own note, in its old place, after moving away", async () => {
    disk.set(FILE_B, BODY_B);
    meta.set(FILE_A, { tags: ["work", "idea"] });
    meta.set(FILE_B, { tags: ["shop"] });
    await openNoteA();
    await startTagEditing();

    fireEvent.click(screen.getByRole("button", { name: "タグ work を外す" }));

    await waitFor(() => expect(meta.get(FILE_A)?.tags).toStrictEqual(["idea"]));
    expect(shell?.toast()?.message).toContain("work");

    await openRow(TITLE_B);
    await waitFor(() => expect(shownTitle()).toBe(TITLE_B));
    shell?.toast()?.undo?.();

    await waitFor(() => expect(meta.get(FILE_A)?.tags).toStrictEqual(["work", "idea"]));
    expect(meta.get(FILE_B)?.tags).toStrictEqual(["shop"]);
  });

  // Esc peels one layer: the tag input first. The line around it stays out
  it("folds only the tag input on the first Escape", async () => {
    await viewNoteA();
    const input = await startTagEditing();

    fireEvent.keyDown(input, { key: "Escape" });

    await waitFor(() => expect(screen.queryByRole("textbox", { name: "タグを足す" })).toBeNull());
    expect(noteLine()).not.toBeNull();
  });

  // Choosing a record is opening it, wherever the hand was (ADR 0003)
  it("opens a note chosen from the list in the viewer, even from the writing screen", async () => {
    disk.set(FILE_B, BODY_B);
    await openNoteA();

    await openRow(TITLE_B);

    await waitFor(() => expect(shownTitle()).toBe(TITLE_B));
    expect(screen.queryByPlaceholderText("タイトル")).toBeNull();
  });

  // A press on a tag means one thing wherever it is read: what else carries it. Changing them is
  // the +'s, and the × beside each comes with it
  it("looks for the tag that is pressed under the title, and changes them by the + alone", async () => {
    meta.set(FILE_A, { tags: ["work"], bodyTags: ["idea"] });
    await viewNoteA();
    const sheet = await callLine();
    fireEvent.click(within(sheet).getByRole("button", { name: "タグ" }));
    const tag = await within(sheet).findByRole("button", { name: "#work" });
    expect(within(sheet).getByRole("button", { name: "#idea" })).toBeDefined();
    expect(screen.queryByRole("button", { name: "タグ work を外す" })).toBeNull();

    fireEvent.click(within(sheet).getByRole("button", { name: "タグを足す" }));
    await expect(screen.findByRole("button", { name: "タグ work を外す" })).resolves.toBeDefined();

    fireEvent.click(tag);
    await waitFor(() => expect(shell?.sheet()).toBe("search"));
    expect(shell?.searchTag()).toBe("work");
  });

  it("looks for a tag pressed in the body, instead of writing there", async () => {
    disk.set(FILE_A, `${BODY_A} #idea`);
    await viewNoteA();

    fireEvent.click(await screen.findByText("#idea"));

    await waitFor(() => expect(shell?.sheet()).toBe("search"));
    expect(shell?.searchTag()).toBe("idea");
    expect(screen.queryByTestId("editor-body")).toBeNull();
  });
});

describe("Workspace › 通らなかった操作", () => {
  beforeEach(setupWorkspace);
  afterEach(() => {
    vi.useRealTimers();
    teardownWorkspace();
  });

  // The row leaves the list the moment delete is pressed, and core is asked only once the undo
  // grace has run out. A refusal then leaves the note on disk: kept hidden, it would read as
  // deleted until the next start
  it("brings the row back and says so when the delete is refused", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    disk.set(FILE_B, BODY_B);
    refused.add("delete_note");
    await viewNoteA();

    await pressRow("削除");
    await waitFor(() => expect(listedTitles()).toStrictEqual([TITLE_B]));
    await vi.advanceTimersByTimeAsync(5000);

    await rowOf(TITLE_A);
    expect(shell?.toast()?.message).toBe(`「${TITLE_A}」を削除できませんでした`);
    expect(disk.get(FILE_A)).toBe(BODY_A);
  });

  // A Codex loses its body before its versions, so a delete can be refused with the file
  // already gone. A row brought back from memory would open onto nothing
  it("leaves the row out when the refused delete took the file anyway", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    disk.set(FILE_B, BODY_B);
    refused.add("delete_note");
    await viewNoteA();

    await pressRow("削除");
    await waitFor(() => expect(listedTitles()).toStrictEqual([TITLE_B]));
    disk.delete(FILE_A);
    await vi.advanceTimersByTimeAsync(5000);

    await waitFor(() =>
      expect(shell?.toast()?.message).toBe(`「${TITLE_A}」を削除できませんでした`),
    );
    expect(listedTitles()).toStrictEqual([TITLE_B]);
  });

  // The move cannot be undone, so it lands on Codex only once it went through
  it("stays on the note and says so when the move to Codex is refused", async () => {
    refused.add("promote_note_to_codex");
    await viewNoteA();

    await pressRow("Codex にする");

    await waitFor(() => expect(shell?.toast()?.message).toBe("Codex にできませんでした"));
    expect(kinds.get(FILE_A)).toBeUndefined();
    await rowOf(TITLE_A);
    expect(viewerTitle()).toBe(TITLE_A);
  });
});

describe("Workspace › リンク先の覗き見", () => {
  beforeEach(setupWorkspace);
  afterEach(teardownWorkspace);

  const ID_B = FILE_B.replace(/\.md$/u, "");

  /** Note A, its body pointing at note B, open in the viewer with the link drawn. */
  async function viewLinkingNote(): Promise<HTMLElement> {
    disk.set(FILE_A, `${BODY_A}\n\n[[${ID_B}]]`);
    disk.set(FILE_B, BODY_B);
    await viewNoteA();
    return waitFor(() => {
      const link = document.querySelector<HTMLElement>(`a.note-link[data-file="${FILE_B}"]`);
      expect(link).not.toBeNull();
      return link as HTMLElement;
    });
  }

  const readsOf = (filename: string): number =>
    calls.filter((c) => c.cmd === "read_note" && c.args.filename === filename).length;

  // 88: following a reference does not lose the place. The linked note is raised over this one,
  // which stays as it was
  it("raises the linked note over the one being read, without reopening it", async () => {
    const link = await viewLinkingNote();
    const readsBefore = readsOf(FILE_A);

    fireEvent.click(link);

    const sheet = await screen.findByRole("dialog", { name: TITLE_B });
    await waitFor(() => expect(within(sheet).getByText("牛乳")).toBeDefined());
    expect(viewerTitle()).toBe(TITLE_A);
    expect(readsOf(FILE_A)).toBe(readsBefore);
    // A press on a link is not the one tap that writes
    expect(screen.queryByTestId("editor-body")).toBeNull();
  });

  it("opens the linked note in place, and puts it away", async () => {
    fireEvent.click(await viewLinkingNote());
    const sheet = await screen.findByRole("dialog", { name: TITLE_B });

    fireEvent.click(within(sheet).getByRole("button", { name: "開く" }));

    await waitFor(() => expect(viewerTitle()).toBe(TITLE_B));
    expect(peekShown()).toBeNull();
  });

  it("looks for a tag pressed in the linked note", async () => {
    const link = await viewLinkingNote();
    disk.set(FILE_B, `${BODY_B}\n\n#shop`);
    fireEvent.click(link);

    fireEvent.click(await screen.findByText("#shop"));

    await waitFor(() => expect(shell?.sheet()).toBe("search"));
    expect(shell?.searchTag()).toBe("shop");
  });

  // A link knows only the ID. A target that lives on the other surface is opened there
  it("sends a linked Codex to the Codex surface", async () => {
    kinds.set(FILE_B, "codex");
    fireEvent.click(await viewLinkingNote());
    const sheet = await screen.findByRole("dialog", { name: TITLE_B });

    fireEvent.click(within(sheet).getByRole("button", { name: "開く" }));

    await waitFor(() => expect(here?.pathname).toBe("/codex"));
    expect(here?.search).toBe(`?file=${FILE_B}`);
    await waitFor(() => expect(viewerTitle()).toBe(TITLE_B));
  });
});

describe("Workspace › ここを指す記録", () => {
  beforeEach(setupWorkspace);
  afterEach(teardownWorkspace);

  const NOTE_HIT: SearchHit = {
    kind: "note",
    title: TITLE_B,
    snippet: `[[${FILE_A.replace(/\.md$/u, "")}]] を見て`,
    date: "2026-09-03",
    filename: FILE_B,
    index: null,
    tags: [],
  };
  const SCRAWL_HIT: SearchHit = {
    kind: "scrawl",
    title: "",
    snippet: "朝に書いた一行",
    date: "2026-09-01",
    filename: null,
    index: 0,
    tags: [],
  };

  /** The records pointing at note A, brought out under its title. */
  async function backlinksOfA(hits: SearchHit[]): Promise<HTMLElement> {
    disk.set(FILE_B, BODY_B);
    backlinkHits.set(FILE_A, hits);
    await viewNoteA();
    const sheet = await callLine();
    fireEvent.click(await within(sheet).findByRole("button", { name: "ここを指す記録" }));
    await waitFor(() => expect(sheet.querySelector(".record-day")).not.toBeNull());
    return sheet;
  }

  it("lists what points at the note under its days, a title or else its words", async () => {
    const sheet = await backlinksOfA([NOTE_HIT, SCRAWL_HIT]);

    expect(
      [...sheet.querySelectorAll(".record-day")].map((day) => [
        day.querySelector(".record-heading-label")?.textContent,
        day.querySelector(".record")?.textContent,
      ]),
    ).toStrictEqual([
      // How a day is written today: once its year is over, it says the year too
      [formatDayLine("2026-09-03", new Date()), `${TITLE_B} Note`],
      [formatDayLine("2026-09-01", new Date()), "朝に書いた一行"],
    ]);
    expect(calls.find((c) => c.cmd === "find_backlinks")?.args).toStrictEqual({
      filename: FILE_A,
    });
  });

  it("opens a Note that points here in place", async () => {
    const sheet = await backlinksOfA([NOTE_HIT]);

    fireEvent.click(sheet.querySelector(".record") as HTMLElement);

    await waitFor(() => expect(viewerTitle()).toBe(TITLE_B));
    expect(noteLine()).toBeNull();
  });

  // A Scrawl entry has no note of its own to open: its day on Scrawl is where it lives
  it("goes to the day on Scrawl for an entry that points here", async () => {
    const sheet = await backlinksOfA([SCRAWL_HIT]);

    fireEvent.click(sheet.querySelector(".record") as HTMLElement);

    await waitFor(() => expect(here?.search).toBe("?day=2026-09-01"));
    expect(here?.pathname).toBe("/");
  });

  it("says nothing of them when nothing points here", async () => {
    await viewNoteA();
    await waitFor(() => expect(countOf("find_backlinks")).toBe(1));

    const sheet = await callLine();

    expect(within(sheet).queryByRole("button", { name: "ここを指す記録" })).toBeNull();
  });
});

/** A point on screen, as the pointer events carry it. */
interface ScreenPoint {
  x: number;
  y: number;
}

function middleOf(el: Element): ScreenPoint {
  const box = el.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

/** Presses `control` and slides to `to` without letting go: the carried thing hovers there. */
function carryTo(control: HTMLElement, to: ScreenPoint, pointerType: string): void {
  const from = middleOf(control);
  fireEvent.pointerDown(control, { pointerType, button: 0, clientX: from.x, clientY: from.y });
  fireEvent.pointerMove(control, { pointerType, clientX: to.x, clientY: to.y });
}

/** Lifts the pointer at `at`, and the click the browser sends after it. */
function letGo(control: HTMLElement, at: ScreenPoint, pointerType: string): void {
  fireEvent.pointerUp(control, { pointerType, clientX: at.x, clientY: at.y });
  fireEvent.click(control);
}

/** The point between the viewer's two paragraphs, where a drop opens a line after the first. */
async function gapBetweenParagraphs(): Promise<ScreenPoint> {
  const [first, second] = await waitFor(() => {
    const found = [...document.querySelectorAll(".detail-body > .markdown-preview > p")];
    expect(found).toHaveLength(2);
    return found;
  });
  const top = (first as Element).getBoundingClientRect();
  const bottom = (second as Element).getBoundingClientRect();
  return { x: top.left + top.width / 2, y: (top.bottom + bottom.top) / 2 };
}

/** "Make" carried onto note B's row in the column and let go there (SideColumn.test.tsx). */
async function dropOnRowB(): Promise<void> {
  disk.set(FILE_B, BODY_B);
  renderWorkspace();
  const row = await rowOf(TITLE_B);
  row.append?.();
}

describe("Workspace › ドロップして書く", () => {
  beforeEach(setupWorkspace);
  afterEach(teardownWorkspace);

  /** Note A with two paragraphs, so the page has a gap between blocks to drop into. */
  const BODY_TWO = `${BODY_A}\n\n二段目`;

  // 7: "make" let go on a row opens that note to write on a fresh last line
  it("opens the note it is let go on, in the writing screen on a fresh line", async () => {
    await dropOnRowB();

    await waitFor(() => expect(titleInput().value).toBe(TITLE_B));
    await waitFor(() => expect(openedLines).toBe(1));
    expect(document.activeElement).toBe(editorBody());
  });

  // A line nothing has been typed on is not an edit: no save until its first character
  it("saves nothing for the opened line until its first character", async () => {
    await dropOnRowB();
    await waitFor(() => expect(openedLines).toBe(1));
    const empty = `${String(editorBody().textContent)}\n\n`;

    typeInEditor?.(empty);

    await sleep(SAVE_DEBOUNCE_MS + 400);
    expect(countOf("update_draft")).toBe(0);

    typeInEditor?.(`${empty}卵`);

    await waitFor(() => expect(writesTo(FILE_B)).toHaveLength(1), { timeout: 3000 });
    expect(writesTo(FILE_B)[0]?.body).toBe(`# ${TITLE_B}\n\n牛乳\n\n卵`);
  });

  it("enters the writing screen on a tap of the word that writes", async () => {
    await page.viewport(390, 844);
    await viewNoteA();
    const write = screen.getByRole("button", { name: "書く" });
    const at = middleOf(write);

    fireEvent.pointerDown(write, {
      pointerType: "touch",
      button: 0,
      clientX: at.x,
      clientY: at.y,
    });
    letGo(write, at, "touch");

    await waitFor(() => expect(document.querySelector(".note-title-input")).not.toBeNull());
    expect(openedLines).toBe(0);
  });

  it("writes from the gap that word is carried to", async () => {
    await page.viewport(390, 844);
    disk.set(FILE_A, BODY_TWO);
    await viewNoteA();
    const at = await gapBetweenParagraphs();
    const write = screen.getByRole("button", { name: "書く" });

    carryTo(write, at, "touch");

    await waitFor(() => expect(document.querySelector(".carry-line")).not.toBeNull());
    expect(document.querySelector(".carry-words")?.textContent).toBe("ここから書く");

    letGo(write, at, "touch");

    await waitFor(() => expect(document.querySelector(".note-title-input")).not.toBeNull());
    await waitFor(() => expect(openedLines).toBe(1));
  });
});

const WIDTHS = [
  ["a phone", 390],
  ["a wide window", 1280],
] as const;

// The page is always a note. The list is called over it (SideColumn.test.tsx)
describe("Workspace › 開いている Note", () => {
  beforeEach(async () => {
    await setupWorkspace();
    disk.set(FILE_B, BODY_B);
  });
  afterEach(teardownWorkspace);

  it.each(WIDTHS)("reads the newest with nothing asked for, on %s", async (_, width) => {
    await page.viewport(width, 844);

    renderWorkspace();

    await expect(screen.findByText(TEXT_A)).resolves.toBeDefined();
    expect([viewerTitle(), writingShown(), shell?.level()]).toStrictEqual([TITLE_A, false, null]);
  });

  // Coming back from another surface is coming back to what was being read there
  it("reads the one it was left on when it is come back to", async () => {
    renderWorkspace();
    await openRow(TITLE_B);
    await waitFor(() => expect(viewerTitle()).toBe(TITLE_B));

    navigateTo?.("/codex");
    await waitFor(() => expect(here?.pathname).toBe("/codex"));
    navigateTo?.("/");

    await waitFor(() => expect(viewerTitle()).toBe(TITLE_B));
  });

  it.each(WIDTHS)("goes one step back, to the note that is read, on %s", async (_, width) => {
    await page.viewport(width, 844);
    await viewNoteA();
    fireEvent.keyDown(document.body, { key: "e" });
    await waitFor(() => expect(writingShown()).toBe(true));

    shell?.level()?.();

    await waitFor(() => expect(writingShown()).toBe(false));
    expect([viewerTitle(), shell?.level()]).toStrictEqual([TITLE_A, null]);
  });

  // The URL still said the note that was left, so asking for it again changed nothing
  it("opens a note asked for again after another was chosen", async () => {
    renderWorkspace();
    await rowOf(TITLE_A);
    navigateTo?.(`/?file=${FILE_B}`);
    await waitFor(() => expect(shownTitle()).toBe(TITLE_B));

    await openRow(TITLE_A);
    await waitFor(() => expect(shownTitle()).toBe(TITLE_A));
    expect(here?.search).toBe("");
    navigateTo?.(`/?file=${FILE_B}`);

    await waitFor(() => expect(shownTitle()).toBe(TITLE_B));
  });

  it("reads the one next to a note that is deleted, and it again once that is undone", async () => {
    await viewNoteA();

    await pressRow("削除");

    await waitFor(() => expect(viewerTitle()).toBe(TITLE_B));
    expect(listedTitles()).toStrictEqual([TITLE_B]);

    shell?.toast()?.undo?.();

    await waitFor(() => expect(viewerTitle()).toBe(TITLE_A));
    expect(listedTitles()).toStrictEqual([TITLE_A, TITLE_B]);
  });

  // A stroke to the left on a row
  it("asks about a note from its row: it is read, with its line out", async () => {
    await openNoteA();

    const row = await rowOf(TITLE_B);
    row.ask?.();

    await waitFor(() => expect(noteLine()).not.toBeNull());
    await waitFor(() => expect(viewerTitle()).toBe(TITLE_B));
    expect(writingShown()).toBe(false);
  });

  it("says that there is none yet, and how the first is made", async () => {
    disk.clear();
    renderWorkspace();

    navigateTo?.(`/?file=${FILE_B}`);

    await expect(screen.findByText("Note がありません")).resolves.toBeDefined();
    expect([listedTitles(), shell?.level()]).toStrictEqual([[], null]);
  });
});

describe("Workspace › シェルに渡す段", () => {
  beforeEach(setupWorkspace);
  afterEach(teardownWorkspace);

  // A note that is read is as far out as there is: the stroke calls the column (AppLayout)
  it("has nothing to slide while a note is read", async () => {
    await page.viewport(390, 844);
    await viewNoteA();

    expect([shell?.level(), shell?.backStage()]).toStrictEqual([null, null]);
  });

  // 61: writing slides away with the same note, to be read, under it
  it("slides the writing page over the same note read, and only a full stroke ends it", async () => {
    await page.viewport(390, 844);
    await viewNoteA();
    fireEvent.keyDown(document.body, { key: "e" });
    await waitFor(() => expect(writingShown()).toBe(true));

    const stage = shell?.backStage()?.();

    const peek = document.querySelector(".detail-peek");
    expect(peek).not.toBeNull();
    expect(stage?.under).toBe(peek);
    expect(stage?.page).toBe(document.querySelector(".detail-pane"));
    expect(peek?.querySelector(".note-title-view")?.textContent).toBe(TITLE_A);

    stage?.done(false);

    await waitFor(() => expect(document.querySelector(".detail-peek")).toBeNull());
    expect(writingShown()).toBe(true);

    shell?.backStage()?.()?.done(true);

    await waitFor(() => expect(writingShown()).toBe(false));
    expect(viewerTitle()).toBe(TITLE_A);
  });

  // A mouse has no page to slide: its strokes take the step at once (AppLayout)
  it("hands a wide window nothing to slide", async () => {
    await openNoteA();

    expect(shell?.level()).not.toBeNull();
    expect(shell?.backStage()).toBeNull();
  });
});

/** How many headings the editor board was handed template examples for. */
const editorExamples = (): string | undefined => editorBody().dataset.examples;

describe("Workspace › 記入例のスイッチ", () => {
  // The switch is a module signal: it outlives a test unless it is put back
  beforeEach(async () => {
    await setupWorkspace();
    setExamplesShown(true);
  });
  afterEach(() => {
    setExamplesShown(true);
    teardownWorkspace();
  });

  const readsOfTemplate = (): Record<string, unknown>[] =>
    calls.filter((c) => c.cmd === "read_template").map((c) => c.args);

  /** Back on the writing screen from the viewer, with the editor up. */
  async function writeAgain(): Promise<void> {
    await startWriting();
    await waitFor(() => expect(editorBody().isContentEditable).toBe(true));
  }

  it("hands a template's examples to the editor and folds them from the line", async () => {
    meta.set(FILE_A, { template: TITLE_T });
    await openNoteA();

    await waitFor(() => expect(editorExamples()).toBe("1"));
    expect(readsOfTemplate()).toStrictEqual([{ filename: TEMPLATE.filename }]);
    expect(shell?.noteState()?.examples).toBe(true);

    await pressRow("記入例");

    await waitFor(() => expect(shell?.noteState()?.examples).toBe(false));
    await writeAgain();
    await waitFor(() => expect(editorExamples()).toBe("0"));
    // Folded, the template is not read at all
    expect(readsOfTemplate()).toHaveLength(1);

    await pressRow("記入例");

    await waitFor(() => expect(shell?.noteState()?.examples).toBe(true));
    await writeAgain();
    await waitFor(() => expect(editorExamples()).toBe("1"));
    expect(readsOfTemplate()).toHaveLength(2);
  });

  it("reads no template while the examples are folded", async () => {
    setExamplesShown(false);
    meta.set(FILE_A, { template: TITLE_T });
    await openNoteA();

    await sleep(100);
    expect(readsOfTemplate()).toHaveLength(0);
    expect(editorExamples()).toBe("0");
    expect(shell?.noteState()?.examples).toBe(false);
  });

  // A switch that changes nothing would only ask to be pressed
  it("reads nothing and offers no switch for a note not made from a template", async () => {
    await openNoteA();
    const sheet = await callLine();

    expect(within(sheet).queryByRole("button", { name: /^記入例/u })).toBeNull();
    expect(readsOfTemplate()).toHaveLength(0);
    expect(shell?.noteState()?.examples).toBeUndefined();
  });
});

describe("Workspace › 読む画面", () => {
  beforeEach(setupWorkspace);
  afterEach(teardownWorkspace);

  // The created time, the tags and a Codex's versions are a press on the title away
  it.each([
    ["phone", 390, 844],
    ["wide window", 1280, 800],
  ])("opens a note on its title and its words alone on a %s", async (_name, width, height) => {
    await page.viewport(width, height);
    meta.set(FILE_A, { tags: ["work"] });
    await viewNoteA();

    const head = document.querySelector(".detail-head");
    expect(head?.children).toHaveLength(1);
    expect(head?.textContent).toBe(TITLE_A);
  });

  // The board ⌘ calls stands in AppLayout, and what its rows do is this view's
  it("hands the shell what can be asked of the open note", async () => {
    await viewNoteA();
    await waitFor(() => expect(shell?.noteState()).toMatchObject({ kind: "note", writing: false }));

    shell?.noteState()?.write();
    await waitFor(() => expect(shell?.noteState()?.writing).toBe(true));

    shell?.noteState()?.done();
    await waitFor(() => expect(shell?.noteState()?.writing).toBe(false));

    shell?.noteState()?.toggleActions();
    await waitFor(() => expect(noteLine()).not.toBeNull());
  });
});

describe("Workspace › スマホの読む手", () => {
  beforeEach(setupWorkspace);
  afterEach(teardownWorkspace);

  // What else can be asked of it is a press on its title
  it("has only a pencil at the foot while a phone reads a note", async () => {
    await page.viewport(390, 844);
    await viewNoteA();

    expect(footWords()).toStrictEqual(["書く"]);
  });

  it("has nothing there while there is no note", async () => {
    await page.viewport(390, 844);
    disk.clear();
    renderWorkspace();
    await screen.findByText("Note がありません");

    expect(footWords()).toStrictEqual([]);
  });

  // Called from the foot, the title may have scrolled away with the text
  it("goes back up to the title to bring out what can be done with the note", async () => {
    await page.viewport(390, 300);
    disk.set(FILE_A, `${BODY_A}\n\n${"長い本文。\n\n".repeat(40)}`);
    await viewNoteA();
    const body = document.querySelector(".detail-body") as HTMLElement;
    body.style.cssText = "height: 200px; overflow-y: auto";
    body.scrollTop = 500;
    expect(body.scrollTop).toBe(500);

    shell?.noteState()?.toggleActions();

    await waitFor(() => expect(noteLine()).not.toBeNull());
    expect(body.scrollTop).toBe(0);
  });

  it("enters the writing screen from write, and steps away while writing", async () => {
    onTouch();
    await page.viewport(390, 844);
    await viewNoteA();

    fireEvent.click(footButton("書く"));

    await waitFor(() => expect(writingShown()).toBe(true));
    expect(footWords()).toStrictEqual([]);

    shell?.level()?.();

    await waitFor(() => expect(footWords()).toHaveLength(1));
  });

  // The same mark on a wide window, unseen until the pointer comes near (layout.test.ts)
  it("has the same at a wide window's foot", async () => {
    await viewNoteA();

    expect(footWords()).toStrictEqual(["書く"]);
  });
});

describe("Workspace › シェルに渡す状態", () => {
  beforeEach(setupWorkspace);
  afterEach(teardownWorkspace);

  const FILE_C = "20260903_140000.md";
  const TITLE_C = "育てる文書";
  const TEXT_C = "書き足していく";
  const BODY_C = `# ${TITLE_C}\n\n${TEXT_C}`;

  /** A Codex with the given versions, open in the viewer. */
  async function viewCodexC(own: { id: string; message: null; body: string }[]): Promise<void> {
    disk.set(FILE_C, BODY_C);
    kinds.set(FILE_C, "codex");
    versions.set(FILE_C, own);
    renderWorkspace();
    navigateTo?.("/codex");
    await openRow(TITLE_C);
    await screen.findByText(TEXT_C);
  }

  it("hands over a plain Note's state with nothing on", async () => {
    await viewNoteA();

    await waitFor(() => expect(shell?.noteState()).not.toBeNull());
    expect(shell?.noteState()).toMatchObject({
      comparing: false,
      map: false,
      examples: undefined,
      canCommit: false,
      canRevert: false,
    });
  });

  it("names a note with no heading as untitled", async () => {
    disk.set(FILE_B, "牛乳だけ");
    renderWorkspace();
    await rowOf(TITLE_A);

    navigateTo?.(`/?file=${FILE_B}`);

    await waitFor(() => expect(shownTitle()).toBe("(空の Note)"));
  });

  it("says when the map is laid alongside", async () => {
    await viewNoteA();

    await pressRow("マップ");

    await waitFor(() => expect(shell?.noteState()?.map).toBe(true));
  });

  it("offers revert once there is a backup, and writes it with the revision it read", async () => {
    const before = `# ${TITLE_A}\n\n前の本文`;
    localStorage.setItem(`note-backup:${FILE_A}`, before);
    await viewNoteA();
    await waitFor(() => expect(shell?.noteState()?.canRevert).toBe(true));

    shell?.noteState()?.revert();

    await waitFor(() => expect(disk.get(FILE_A)).toBe(before));
    const write = calls.find((c) => c.cmd === "update_draft")?.args;
    expect(write?.filename).toBe(FILE_A);
    expect(write?.body).toBe(before);
    expect(write?.revision).toBe(revisionOf(BODY_A));
  });

  it("offers a commit while a Codex has no version, and commits at once", async () => {
    await viewCodexC([]);
    await waitFor(() => expect(canCommit()).toBe(true));
    expect(shell?.noteState()?.commitDelta).toBeUndefined();

    shell?.noteState()?.commit();

    await waitFor(() => expect(countOf("commit_note_version")).toBe(1));
    expect(calls.find((c) => c.cmd === "commit_note_version")?.args).toStrictEqual({
      filename: FILE_C,
      message: null,
    });
    await waitFor(() => expect(canCommit()).toBe(false));
  });

  it("says while a version is compared", async () => {
    await viewCodexC([{ id: "v1", message: null, body: `# ${TITLE_C}\n\n最初の一行` }]);
    await waitFor(() => expect(shell?.noteState()?.comparing).toBe(false));

    await compareWith(1);

    expect(shell?.noteState()?.comparing).toBe(true);
    // There is no draft on screen to go back in, so nothing is offered that would write to it
    expect(shell?.noteState()?.canRevert).toBe(false);
  });

  it("clears the state when the view goes away", async () => {
    await viewNoteA();
    await waitFor(() => expect(shell?.noteState()).not.toBeNull());

    cleanup();
    flush();

    expect(shell?.noteState()).toBeNull();
  });
});
