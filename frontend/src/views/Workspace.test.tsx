import { describe, it, expect, beforeEach, afterEach, onTestFinished, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within } from "@solidjs/testing-library";
import { mockIPC, mockWindows, clearMocks } from "@tauri-apps/api/mocks";
import { page, userEvent } from "vitest/browser";
import { useLocation, useNavigate } from "@solidjs/router";
import { createEffect, flush, onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { Editor } from "@milkdown/kit/core";
import type { SearchHit, TagUsage } from "../lib/commands";
import { ShellProvider, useShell } from "../lib/shell";
import type { Shell } from "../lib/shell";
import { shortcutLabel } from "../lib/shortcuts";
import { setExamplesShown } from "../lib/template-examples";
import { TestRouter } from "../test-router";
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

// The row of tools that appears once the editor is up. Nothing here matters for these tests
vi.mock(import("../components/MarkdownToolbar"), () => ({
  default: (): JSX.Element => null,
}));

// markmap drags in d3. All that matters here is whether it is alongside and when it redraws
vi.mock(import("../components/MindmapView"), () => ({
  default: (props: { source: string }): JSX.Element => {
    const el = document.createElement("div");
    el.dataset.testid = "mindmap";
    createEffect(
      () => props.source,
      (source) => {
        el.textContent = source;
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
  list_notes: () => [...disk.keys()].map((filename) => summaryOf(filename)),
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

/** Renders the list alone. Nothing is opened, so what is visible is the rows themselves. */
function renderWorkspace(): void {
  render(() => (
    <ShellProvider>
      <CaptureShell />
      <TestRouter screens={{ "/": WorkspaceRoute, "/codex": CodexRoute }} />
    </ShellProvider>
  ));
}

const rowOf = (title: string): Promise<HTMLElement> =>
  screen.findByRole("button", { name: new RegExp(title, "u") });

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

/** Gets as far as note A being open. On a narrow screen the body appears only once it is open. */
async function openNoteA(): Promise<void> {
  renderWorkspace();
  fireEvent.click(await rowOf(TITLE_A));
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
  fireEvent.click(await rowOf(TITLE_A));
  await screen.findByText(TEXT_A);
}

function titleInput(): HTMLInputElement {
  return screen.getByPlaceholderText<HTMLInputElement>("タイトル");
}

/** The note's title on either screen: the viewer's heading, or the writing screen's field. */
function shownTitle(): string {
  return (
    document.querySelector(".note-title-view")?.textContent ??
    document.querySelector<HTMLInputElement>(".note-title-input")?.value ??
    ""
  );
}

/** The Codex version label handed to the shell. The writing screen has no meta line to read it from. */
const versionLabel = (): string | undefined => shell?.noteState()?.version;

/**
 * A version row in the history. Its first line is `版 N` plus a timestamp, so a digit of the
 * date follows the number. That is the marker that keeps it apart from the `版 N に戻す`
 * button shown under the selected row.
 */
const versionRow = (n: number): Promise<HTMLElement> =>
  screen.findByRole("button", { name: new RegExp(`^版 ${n} \\d`, "u") });

/**
 * The folded-corner page on a list row. A reread list rebuilds its rows, so this reads the
 * mark on the row that carries that title now, not on the row that was held before.
 */
const markOf = (title: string): HTMLElement | null =>
  screen
    .getByRole("button", { name: new RegExp(title, "u") })
    .querySelector<HTMLElement>(".page-mark");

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

/** The right panel while it is on screen. */
function openedPanel(): HTMLElement | null {
  return document.querySelector<HTMLElement>(".note-panel--open");
}

/** The toggle in the title row: the one control that docks and folds the right panel. */
function panelToggle(): HTMLElement {
  return screen.getByRole("button", { name: /^この (?:Note|Codex)$/u });
}

/** Opens the right panel from the strip, unless it is already open. The viewer has the way in. */
async function openPanel(): Promise<HTMLElement> {
  const done = screen.queryByRole("button", { name: "完了" });
  if (done) {
    fireEvent.click(done);
    await screen.findByRole("button", { name: /^この (?:Note|Codex)$/u });
  } else if (document.querySelector(".note-title-input")) {
    // A phone has no strip: the round way out at the foot (the shell's back) ends the writing
    shell?.headerBack()?.();
    await screen.findByRole("button", { name: /^この (?:Note|Codex)$/u });
  }
  if (!openedPanel()) {
    fireEvent.click(panelToggle());
  }
  return waitFor(() => {
    const panel = openedPanel();
    expect(panel).not.toBeNull();
    return panel as HTMLElement;
  });
}

/** Flips one of the panel's view switches (read-only, map, examples). */
async function flipSwitch(name: string): Promise<void> {
  const panel = await openPanel();
  fireEvent.click(within(panel).getByRole("switch", { name }));
}

/** Holds a held-to-confirm button down until it has gone through. */
async function holdDown(button: HTMLElement): Promise<void> {
  fireEvent(button, new PointerEvent("pointerdown", { pointerType: "mouse", bubbles: true }));
  await sleep(950);
  fireEvent(button, new PointerEvent("pointerup", { pointerType: "mouse", bubbles: true }));
}

/** Presses one of the panel's actions. Its name may carry the hold hint, so it is a prefix. */
async function runPanelAction(name: string): Promise<void> {
  const panel = await openPanel();
  const button = within(panel).getByRole("button", { name: new RegExp(`^${name}`, "u") });
  // The two that cannot be taken back are held, not clicked (96)
  if (button.classList.contains("hold-button")) {
    await holdDown(button);
    return;
  }
  fireEvent.click(button);
}

/** Opens the Codex panel's history tab. */
async function openHistoryTab(): Promise<void> {
  const panel = await openPanel();
  fireEvent.click(within(panel).getByRole("tab", { name: /^履歴/u }));
}

/**
 * Opens the panel and presses its `+ 追加` chip, then waits for the input. The meta line only
 * shows tags; they are edited at the top of the panel (ADR 0007).
 */
async function startTagEditing(): Promise<HTMLInputElement> {
  const panel = await openPanel();
  fireEvent.click(await within(panel).findByRole("button", { name: "追加" }));
  const input = await screen.findByLabelText<HTMLInputElement>("タグを追加");
  // Until the frontmatter is read, an edit could not know the tags it would write back
  await waitFor(() => expect(input.disabled).toBe(false));
  return input;
}

/** A `[[link]]` peek's own open button. It exists only while a peek is up. */
const peekOpen = (): HTMLElement | null => document.querySelector(".link-peek-open");

/** The rows under the viewer's body, each a record that points at the note. */
const backlinkRows = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>(".backlinks .backlink-row"),
];

/** The history tab's body. It exists only while the tab is open. */
const historyShown = (): boolean => document.querySelector(".history-panel") !== null;

/** The curtain darkening behind the sheet. It has no role and no name, so class finds it. */
function templateBackdrop(): Element {
  const found = document.querySelector(".template-picker-backdrop");
  if (!found) {
    throw new Error("expected the sheet to have a backdrop");
  }
  return found;
}

/**
 * The + pressed and let go where it was: the ring blooms round it and stands for a tapped
 * choice (`Ring.tsx`), the same order as the real thing.
 */
async function openRing(): Promise<HTMLElement> {
  const plus = screen.getByRole("button", { name: /新規/u });
  fireEvent.pointerDown(plus, { pointerType: "mouse", button: 0 });
  fireEvent.pointerUp(plus, { pointerType: "mouse", button: 0 });
  fireEvent.click(plus);
  await screen.findByRole("menu", { name: "ここから" });
  return plus;
}

/** The ring from the +, then its petal named `name`. */
async function chooseFromRing(name: RegExp): Promise<void> {
  await openRing();
  fireEvent.click(await screen.findByRole("menuitem", { name }));
}

/** The +, then `Note を作る` from its ring. */
async function createEmptyNote(): Promise<void> {
  await chooseFromRing(/Note を作る/u);
}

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
  // The width where the list and the detail sit side by side. Only in this shape can the
  // new-note button be pressed mid-edit; at phone width the whole list pane is hidden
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

  // The tags are written in the body too. Listing them on the row as well doubles the text
  // read before choosing, and the longer the title the sooner it is cut off
  it("keeps a row down to its title and one stamp", async () => {
    meta.set(FILE_A, { tags: ["sf6", "vega"] });
    renderWorkspace();

    const row = await rowOf(TITLE_A);

    expect(row.textContent).not.toContain("sf6");
    // Only one thing is left at the right edge: the time if today, otherwise the date
    expect(row.textContent).toMatch(new RegExp(`^${TITLE_A}(\\d\\d:\\d\\d|\\d\\d/\\d\\d)$`, "u"));
  });

  /**
   * The badge that floats at the shoulder while `Cmd` is held down. "+ new" is the list
   * bar's one button. The phone's compose button makes the same note and carries no badge: a
   * phone has no ⌘ to hold.
   */
  it("wears its key on the shoulder of the new-note button", async () => {
    renderWorkspace();
    await rowOf(TITLE_A);

    // The spelling depends on the platform: `Cmd` on macOS, `Ctrl+` elsewhere. Read it from
    // the table; do not copy it out
    expect(screen.getByRole("button", { name: /新規/u }).dataset.hintKey).toBe(
      shortcutLabel("newNote"),
    );
    // The phone's + (hidden on a wide window) has no ⌘ to wear
    expect(document.querySelector<HTMLElement>(".list-plus")?.dataset.hintKey).toBeUndefined();
  });
});

describe("Workspace › 触る端末からのテンプレート", () => {
  beforeEach(setupWorkspace);
  afterEach(teardownWorkspace);

  // The + blooms the ring on the press itself, and a finger slid onto a petal and let go
  // chooses it in one stroke. A finger keeps jittering a few px while it presses; that jitter
  // must neither cancel the ring nor make an empty note when it lifts (#253)
  it("opens the template sheet from the ring a finger slides through", async () => {
    renderWorkspace();
    const plus = await screen.findByRole("button", { name: /新規/u });
    const box = plus.getBoundingClientRect();
    const [x0, y0] = [box.left + box.width / 2, box.top + box.height / 2];

    fireEvent.pointerDown(plus, { pointerType: "touch", button: 0, clientX: x0, clientY: y0 });
    fireEvent.pointerMove(plus, { pointerType: "touch", clientX: x0 + 3, clientY: y0 + 2 });
    const petal = await screen.findByRole("menuitem", { name: /テンプレートから/u });
    const x = Number.parseFloat(petal.style.left);
    const y = Number.parseFloat(petal.style.top);
    fireEvent.pointerMove(plus, { pointerType: "touch", clientX: x, clientY: y });
    fireEvent.pointerUp(plus, { pointerType: "touch", clientX: x, clientY: y });
    fireEvent.click(plus);

    await screen.findByRole("menuitem", { name: /空の Note/u });
    expect(countOf("create_draft")).toBe(0);
  });

  // The sheet has no cancel button, and the curtain covers the button that opened it. The
  // curtain sits inside the container, so the component reads a press on it as an inside
  // press; unless the curtain handles it itself, a finger cannot get out without choosing
  // something
  it("closes the template sheet when the finger taps the backdrop", async () => {
    renderWorkspace();
    await rowOf(TITLE_A);
    await chooseFromRing(/テンプレートから/u);
    await screen.findByRole("menuitem", { name: /空の Note/u });

    fireEvent.click(templateBackdrop());

    await waitFor(() => expect(screen.queryByRole("menuitem", { name: /空の Note/u })).toBeNull());
    // Only got out. No note was added
    expect(countOf("create_draft")).toBe(0);
  });
});

describe("Workspace › ビューアと書く画面", () => {
  beforeEach(setupWorkspace);
  afterEach(teardownWorkspace);

  // A record opens to be read (ADR 0003). Nothing can be rewritten by accident, so the editor
  // and the title field wait for Write
  it("opens a note in the viewer, with no editor and no title field", async () => {
    renderWorkspace();
    fireEvent.click(await rowOf(TITLE_A));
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
    fireEvent.click(await rowOf(TITLE_A));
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
    fireEvent.click(await rowOf(TITLE_A));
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
    const done = screen.getByRole("button", { name: "完了" });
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
  it("goes back to the viewer on Escape from the body", async () => {
    await openNoteA();
    typeInEditor?.("書き足した本文");

    fireEvent.keyDown(editorBody(), { key: "Escape" });

    await waitFor(() => expect(screen.queryByTestId("editor-body")).toBeNull());
    await expect(screen.findByText("書き足した本文")).resolves.toBeDefined();
  });

  it("docks and folds the panel from the keyboard", async () => {
    await viewNoteA();

    fireEvent.keyDown(globalThis, { key: ".", metaKey: true });
    await waitFor(() => expect(openedPanel()).not.toBeNull());
    expect(shell?.notePanelPinned()).toBe(true);
    expect(screen.getByRole("button", { name: "この Note" }).getAttribute("aria-expanded")).toBe(
      "true",
    );

    fireEvent.keyDown(globalThis, { key: ".", metaKey: true });
    await waitFor(() => expect(openedPanel()).toBeNull());
    expect(shell?.notePanelPinned()).toBe(false);
  });

  // The strip's … and Cmd+. already dock and fold it. A second control for the same thing in
  // the panel's own corner only asked which one to press
  it("has no pin of its own; the strip's … folds it", async () => {
    await openNoteA();
    const panel = await openPanel();

    expect(panel.querySelector(".note-panel-pin")).toBeNull();
    expect(within(panel).queryByRole("button", { pressed: true })).toBeNull();
    expect(within(panel).queryByRole("button", { pressed: false })).toBeNull();

    fireEvent.click(panelToggle());
    await waitFor(() => expect(openedPanel()).toBeNull());
    expect(shell?.notePanelPinned()).toBe(false);
  });

  // The button and Cmd+. are the panel's only way in. An edge that opened it in passing also
  // needed a sentence at the panel's foot to explain itself
  it("has no hot zone at the edge and no rule written at its foot", async () => {
    await openNoteA();
    const panel = await openPanel();

    expect(document.querySelector(".note-panel-edge")).toBeNull();
    expect(panel.querySelector(".note-panel-foot")).toBeNull();
  });

  // It was opened on purpose, like the list, so Esc leaves it
  it("keeps the panel on Escape", async () => {
    await openNoteA();
    await openPanel();

    fireEvent.keyDown(globalThis, { key: "Escape" });

    await sleep(50);
    expect(openedPanel()).not.toBeNull();
  });

  // Writing is not interrupted (ADR 0012): the panel folds, and neither its button nor its key
  // brings it back until the viewer is
  it("has no way into the panel from the writing screen", async () => {
    await viewNoteA();
    await openPanel();

    await startWriting();
    await waitFor(() => expect(openedPanel()).toBeNull());

    expect(screen.queryByRole("button", { name: "この Note" })).toBeNull();
    fireEvent.keyDown(globalThis, { key: ".", metaKey: true });
    await sleep(50);
    expect(openedPanel()).toBeNull();
  });

  // What leads to the panel from outside the strip goes through the viewer
  it("leaves the writing screen when the status details open the panel", async () => {
    await openNoteA();
    await waitFor(() => expect(shell?.noteState()).not.toBeNull());

    shell?.noteState()?.openSettings();

    await waitFor(() => expect(openedPanel()).not.toBeNull());
    expect(screen.queryByPlaceholderText("タイトル")).toBeNull();
  });

  // There is no right edge to float it in on; ⌘. and … are its only ways in (ADR 0006)
  it("keeps no hot zone at the right edge", async () => {
    await openNoteA();

    expect(document.querySelector(".note-panel-edge")).toBeNull();
  });

  // Revert has nothing to swap in until this device has held an earlier body. Say why instead
  // of leaving a dead row
  it("says why revert cannot be pressed yet", async () => {
    await openNoteA();

    const panel = await openPanel();

    expect(
      within(panel).getByRole<HTMLButtonElement>("button", { name: /^編集前に戻す/u }).disabled,
    ).toBe(true);
    expect(within(panel).getByText("この端末で編集するとここから戻せます")).toBeDefined();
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

    await flipSwitch("マップ");

    await waitFor(() => expect(screen.getByTestId("mindmap")).toBeDefined());
    expect(screen.getByText(TEXT_A)).toBeDefined();
  });

  // Rebuilding the map alongside on every keystroke keeps the branches jumping next to the
  // writing. Let it catch up once the hand stops
  it("redraws the map once the typing pauses, not on every keystroke", async () => {
    await openNoteA();
    await flipSwitch("マップ");
    await screen.findByTestId("mindmap");

    typeInEditor?.("打ちかけ");
    typeInEditor?.("打ちかけの本文");

    expect(screen.getByTestId("mindmap").textContent).not.toContain("打ちかけ");
    await waitFor(() =>
      expect(screen.getByTestId("mindmap").textContent).toContain("打ちかけの本文"),
    );
  });

  // Waiting on opening the next note would leave the previous note's map up for one beat
  it("draws the next note's map right away", async () => {
    disk.set(FILE_B, BODY_B);
    meta.set(FILE_B, { view: "mindmap" });
    await openNoteA();
    await flipSwitch("マップ");
    await screen.findByTestId("mindmap");

    fireEvent.click(await rowOf(TITLE_B));

    await waitFor(() => expect(shownTitle()).toBe(TITLE_B));
    expect(screen.getByTestId("mindmap").textContent).toContain(TITLE_B);
  });
});

describe("Workspace › ノートに効くキー", () => {
  beforeEach(setupWorkspace);
  afterEach(teardownWorkspace);

  // The list reads as Scrawl does, newest first from the top: the next note in list order is
  // the one below
  it("draws the rows in list order from the top", async () => {
    disk.set(FILE_B, BODY_B);
    renderWorkspace();
    await rowOf(TITLE_B);

    const titles = [...document.querySelectorAll(".list-row-title")].map((el) => el.textContent);

    expect(titles).toStrictEqual([TITLE_A, TITLE_B]);
  });

  it("steps to the next note below on ⌘↓ from outside the text", async () => {
    disk.set(FILE_B, BODY_B);
    await openNoteA();

    fireEvent.keyDown(globalThis, { key: "ArrowDown", metaKey: true });

    await waitFor(() => expect(titleInput().value).toBe(TITLE_B));
  });

  // While the focus is on a list row, `Up` and `Down` move within that list as it is drawn. The
  // focus moves to the row they land on: without that, a second press counts again from the
  // first row
  it("steps to the next note on ↓ inside the list and moves focus with it", async () => {
    disk.set(FILE_B, BODY_B);
    await openNoteA();
    const rowA = await rowOf(TITLE_A);
    rowA.focus();

    fireEvent.keyDown(rowA, { key: "ArrowDown" });

    await waitFor(() => expect(shownTitle()).toBe(TITLE_B));
    expect(document.activeElement).toBe(await rowOf(TITLE_B));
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
  // either, so it falls through to scrolling the list
  it("does nothing on ↑ at the top of the list", async () => {
    disk.set(FILE_B, BODY_B);
    await openNoteA();
    const rowA = await rowOf(TITLE_A);
    rowA.focus();

    const consumed = !fireEvent.keyDown(rowA, { key: "ArrowUp" });

    await sleep(100);
    expect(titleInput().value).toBe(TITLE_A);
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
  it("opens the panel's details on ⌘⇧I while the caret is in the body", async () => {
    await openNoteA();
    await startEditingBody();

    fireEvent.keyDown(editorBody(), { key: "I", metaKey: true, shiftKey: true });

    const panel = await waitFor(() => {
      const found = openedPanel();
      expect(found).not.toBeNull();
      return found as HTMLElement;
    });
    // The record as written is read only now, when someone wants to see it
    await waitFor(() => expect(within(panel).getByText("2026/09/03 12:00")).toBeDefined());
    expect(
      within(panel)
        .getByRole("button", { name: /詳細/u })
        .getAttribute("aria-expanded"),
    ).toBe("true");
  });

  // The created time is the one record a person may move. It keeps the offset it was written
  // with, and the tags are written back as they were
  it("moves the created time from the details", async () => {
    meta.set(FILE_A, { tags: ["work"] });
    await openNoteA();
    fireEvent.keyDown(globalThis, { key: "I", metaKey: true, shiftKey: true });
    const panel = await openPanel();

    fireEvent.click(await within(panel).findByRole("button", { name: "2026/09/03 12:00" }));
    const input = await within(panel).findByLabelText<HTMLInputElement>("作成");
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
    expect(openedPanel()).toBeNull();
    expect(document.querySelector(".note-panel-details")).toBeNull();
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
   * The save state is worn by the status dot, which lives outside this
   * view (`AppLayout`). The hand-off goes through the shell, so this checks the landing
   * reached it.
   */
  it("hands the landing to the shell for the dot outside this view", async () => {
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

    fireEvent.click(await rowOf(TITLE_B));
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

    fireEvent.click(await rowOf(TITLE_B));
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
    await screen.findByText("会議メモ (同期後)");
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

  // The new-note button can be pressed mid-edit. If only the selection moves at that moment,
  // the next save writes the previous note's body into the new note
  it("keeps the typed body in its own note when a new note takes the selection", async () => {
    await openNoteA();
    await startEditingBody();
    typeInEditor?.(`${TEXT_A}\n\nもう一行`);

    await createEmptyNote();
    await waitFor(() => expect(titleInput().value).toBe(""));

    // Leaving the screen flushes every save that is waiting
    cleanup();
    await waitFor(() => expect(countOf("update_draft")).toBe(1));
    expect(writesTo(FILE_B)).toStrictEqual([]);
    expect(disk.get(FILE_A)).toContain("もう一行");
    expect(disk.get(FILE_B)).toBe("");
  });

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

    // Leaving the writing screen for the panel flushes the waiting save
    blockReads();
    await runPanelAction("削除");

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

    blockReads();
    // A deep link is what moves the selection under a writing hand: the list opens the viewer
    navigateTo?.(`/?file=${FILE_B}&edit=1`);
    // The selection has moved, but the body is still A's
    const rowB = await rowOf(TITLE_B);
    await waitFor(() => expect(rowB.classList.contains("list-row--selected")).toBe(true));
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
    expect(screen.queryByRole("button", { name: /会議メモ 改/u })).toBeNull();

    fireEvent.click(await rowOf(TITLE_B));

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
    fireEvent.click(await rowOf(TITLE_A));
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

    fireEvent.click(await rowOf(TITLE_B));
    await waitFor(() => expect(shownTitle()).toBe(TITLE_B));
    // Back to A, but the body does not arrive. Only the selection is A; on screen is B's body
    blockReads();
    fireEvent.click(await rowOf(TITLE_A));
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

    fireEvent.click(await rowOf(TITLE_B));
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

    fireEvent.click(await rowOf(TITLE_B));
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
    fireEvent.click(await rowOf(TITLE_B));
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

    await runPanelAction("編集前に戻す");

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

    await runPanelAction("編集前に戻す");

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

    await runPanelAction("編集前に戻す");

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

    await runPanelAction("編集前に戻す");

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

    await runPanelAction("編集前に戻す");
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

  /**
   * `Cmd N` makes a Note and moves to Notes. This surface's new button makes one of the
   * surface it is on, so a badge here means someone who types what the badge says gets a
   * different thing in a different place. The key is not missing; it is not this button's key.
   */
  it("wears no key on its new button, where ⌘N would make the other thing", async () => {
    addCodex();
    renderWorkspace();
    navigateTo?.("/codex");
    await rowOf(TITLE_C);

    expect(screen.getByRole("button", { name: /新規/u }).dataset.hintKey).toBeUndefined();
  });

  it("lists only the notes of its own surface", async () => {
    addCodex();
    renderWorkspace();

    await rowOf(TITLE_A);
    expect(screen.queryByRole("button", { name: new RegExp(TITLE_C, "u") })).toBeNull();

    navigateTo?.("/codex");
    await rowOf(TITLE_C);
    expect(screen.queryByRole("button", { name: new RegExp(TITLE_A, "u") })).toBeNull();
  });

  // A widget or a `[[link]]` knows only the ID, so it arrives at `/notes`. If the target is a
  // Codex, it is forwarded to that surface
  it("forwards ?file= that points at a codex to the Codex surface", async () => {
    addCodex();
    renderWorkspace();
    await rowOf(TITLE_A);

    navigateTo?.(`/?file=${FILE_C}`);

    await rowOf(TITLE_C);
    expect(screen.queryByRole("button", { name: new RegExp(TITLE_A, "u") })).toBeNull();
    await waitFor(() => expect(viewerTitle()).toBe(TITLE_C));
  });

  // 91: the note goes to Codex once the press has been held, and the list carries on with the
  // next note
  it("makes a codex once held, and goes on with the next note", async () => {
    disk.set(FILE_B, BODY_B);
    await viewNoteA();

    await runPanelAction("Codex にする");

    await waitFor(() => expect(kinds.get(FILE_A)).toBe("codex"));
    expect(document.querySelector(".list-pane-title")?.textContent).toBe("Note");
    await waitFor(() => expect(viewerTitle()).toBe(TITLE_B));
  });

  // The action cannot be undone, so a press too short to count moves nothing
  it("moves nothing on a short press", async () => {
    await viewNoteA();
    const panel = await openPanel();
    const button = within(panel).getByRole("button", { name: /^Codex にする/u });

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

    await runPanelAction("Codex にする");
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
    fireEvent.click(await rowOf(TITLE_C));
    await waitFor(() => expect(viewerTitle()).toBe(TITLE_C));

    const panel = await openPanel();

    within(panel).getByRole("switch", { name: "マップ" });
    expect(within(panel).queryByRole("button", { name: /^Codex にする/u })).toBeNull();
  });

  // A folded-corner page at the right edge of the row, left of the date. The number inside is
  // the version count and the frame colour says whether it has moved on. A Note row has none
  it("marks each codex row with a page that counts its versions", async () => {
    addCodex();
    versions.set(FILE_C, [{ id: "v1", message: null, body: BODY_C }]);
    renderWorkspace();
    navigateTo?.("/codex");

    await rowOf(TITLE_C);
    expect(markOf(TITLE_C)?.dataset.state).toBe("clean");
    expect(markOf(TITLE_C)?.querySelector(".page-mark-count")?.textContent).toBe("1");

    disk.set(FILE_C, `${BODY_C}\n\n動いた`);
    shell?.refreshData();
    await waitFor(() => expect(markOf(TITLE_C)?.dataset.state).toBe("dirty"));

    navigateTo?.("/");
    await rowOf(TITLE_A);
    expect(markOf(TITLE_A)).toBeNull();
  });

  it("creates a new document in the surface it is on", async () => {
    addCodex();
    renderWorkspace();
    navigateTo?.("/codex");
    await rowOf(TITLE_C);

    await chooseFromRing(/Codex を作る/u);

    await waitFor(() => expect(countOf("create_draft")).toBe(1));
    expect(calls.find((c) => c.cmd === "create_draft")?.args.kind).toBe("codex");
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
    fireEvent.click(await rowOf(TITLE_C));
    await startWriting();
    await waitFor(() => {
      expect(screen.getByText(TEXT_C)).toBeDefined();
      expect(editorBody().isContentEditable).toBe(true);
    });
  }

  // A version is a mark a person cuts. Neither a save nor moving to another note triggers one
  // ADR 0011: the version left the bottom bar for the meta line, which only the viewer has
  it("says the version on the viewer's meta line", async () => {
    disk.set(FILE_C, BODY_C);
    kinds.set(FILE_C, "codex");
    renderWorkspace();
    navigateTo?.("/codex");
    fireEvent.click(await rowOf(TITLE_C));

    await waitFor(() =>
      expect(document.querySelector(".detail-meta-line .detail-version-status")?.textContent).toBe(
        "版なし",
      ),
    );
  });

  it("never commits a version on its own", async () => {
    disk.set(FILE_D, `# ${TITLE_D}\n\n本文`);
    kinds.set(FILE_D, "codex");
    await openCodexC();
    await waitFor(() => expect(versionLabel()).toBe("版なし"));

    await startEditingBody();
    typeInEditor?.(`# ${TITLE_C}\n\n${TEXT_C}\n\n足した行`);
    await waitFor(() => expect(writesTo(FILE_C)).toHaveLength(1), { timeout: 3000 });
    fireEvent.click(await rowOf(TITLE_D));
    await waitFor(() => expect(shownTitle()).toBe(TITLE_D));

    expect(countOf("commit_note_version")).toBe(0);
    expect(versions.get(FILE_C)).toBeUndefined();
  });

  // The history compares the body on disk against the versions. Opening it with keystrokes that
  // exist only on screen makes Revert erase them, putting them neither into the before-restore
  // version nor into the draft
  it("flushes pending edits before showing history", async () => {
    await openCodexC();
    await waitFor(() => expect(versionLabel()).toBe("版なし"));

    await startEditingBody();
    typeInEditor?.(`# ${TITLE_C}\n\n${TEXT_C}\n\n足した行`);
    await openHistoryTab();

    // By the time the history is open, what was typed is already on disk
    await waitFor(() => expect(historyShown()).toBe(true));
    expect(writesTo(FILE_C)).toHaveLength(1);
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

    await runPanelAction("版を刻む");
    await sleep(100);
    expect(countOf("commit_note_version")).toBe(0);

    releaseWrites();
    await waitFor(() => expect(countOf("commit_note_version")).toBe(1));
    expect(writesTo(FILE_C)).toHaveLength(1);
    expect(versions.get(FILE_C)?.[0]?.body).toContain("足した行");
  });

  // Versions are committed on other devices too. If a sync reread freshens the body and the
  // list while only the version count on the meta line stays stale, it cannot be trusted
  it("refreshes the version status when data changes elsewhere", async () => {
    await openCodexC();
    await waitFor(() => expect(versionLabel()).toBe("版なし"));

    versions.set(FILE_C, [{ id: "v1", message: "別の端末で", body: BODY_C }]);
    shell?.refreshData();

    await waitFor(() => expect(versionLabel()).toBe("版 1"));
  });

  // Moving a Note to Codex keeps `[[ID]]` pointing at the same ID. With a resolution table
  // narrowed by surface, the link's title would vanish the moment it moved and it would drop
  // out of completion too
  it("resolves [[links]] and offers completion across both surfaces", async () => {
    disk.set(FILE_C, BODY_C);
    kinds.set(FILE_C, "codex");
    renderWorkspace();
    fireEvent.click(await rowOf(TITLE_A));
    await startWriting();
    await waitFor(() => expect(editorBody().isContentEditable).toBe(true));

    expect(editorBody().dataset.noteLinks?.split(",")).toContain(FILE_C.replace(/\.md$/u, ""));
  });

  // No message is asked for. It commits the moment it is pressed, the toast summarises it, and
  // during the grace period it can be undone. The undo only deletes the version file; it does
  // not touch the body
  it("commits at once without a message and can be undone from the toast", async () => {
    await openCodexC();
    await waitFor(() => expect(versionLabel()).toBe("版なし"));
    await openHistoryTab();
    await waitFor(() => expect(historyShown()).toBe(true));

    fireEvent.keyDown(globalThis, { key: "K", metaKey: true, shiftKey: true });

    await waitFor(() => expect(countOf("commit_note_version")).toBe(1));
    expect(calls.find((c) => c.cmd === "commit_note_version")?.args).toStrictEqual({
      filename: FILE_C,
      message: null,
    });
    // The history gains one dot as well: the hollow one for the draft plus the filled one for
    // the version. The row just committed enters with a hop, so only that one row is marked
    await waitFor(() => expect(document.querySelector(".history-row--fresh")).not.toBeNull());
    await waitFor(() => expect(versionLabel()).toBe("版 1"));
    expect(document.querySelectorAll(".history-panel .history-dot")).toHaveLength(2);
    expect(shell?.toast()?.message).toBe("版 1 を刻みました");
    expect(shell?.toast()?.detail).toBe(`${BODY_C.length} B`);

    shell?.toast()?.undo?.();

    await waitFor(() => expect(countOf("delete_note_version")).toBe(1));
    expect(calls.find((c) => c.cmd === "delete_note_version")?.args).toStrictEqual({
      filename: FILE_C,
      id: "v1",
    });
    await waitFor(() => expect(versionLabel()).toBe("版なし"));
    expect(disk.get(FILE_C)).toBe(BODY_C);
  });

  it("commits from the keyboard too", async () => {
    await openCodexC();

    fireEvent.keyDown(globalThis, { key: "k", metaKey: true, shiftKey: true });

    await waitFor(() => expect(countOf("commit_note_version")).toBe(1));
  });

  // Opening the history does not remove the body. A panel stands up on the right with the
  // newest version selected, and the difference from that version becomes marks in the body's
  // gutter. The editor folds away and the body becomes read-only
  it("opens the history beside the body with the latest version selected", async () => {
    await openCodexC();
    versions.set(FILE_C, [
      { id: "v2", message: null, body: BODY_C },
      { id: "v1", message: null, body: `# ${TITLE_C}\n\n最初の一行` },
    ]);

    await openHistoryTab();

    const newest = await versionRow(2);
    await waitFor(() => expect(newest.getAttribute("aria-current")).toBe("true"));
    expect(screen.queryByTestId("editor-body")).toBeNull();
    // The newest version equals the draft. No mark is raised, and the draft row says so
    expect(document.querySelector(".history-row--draft")?.textContent).toContain("同じ内容");
    expect(screen.getByText(TEXT_C)).toBeDefined();
    expect(document.querySelector(".diff-mark")).toBeNull();
    // The button that restores the selected version is only under that row
    expect(screen.getByRole("button", { name: "版 2 に戻す" })).toBeDefined();
    expect(screen.queryByRole("button", { name: "版 1 に戻す" })).toBeNull();

    fireEvent.click(await versionRow(1));

    await waitFor(() => {
      expect(document.querySelectorAll(".diff-mark--del").length).toBeGreaterThan(0);
      expect(document.querySelectorAll(".diff-mark--add").length).toBeGreaterThan(0);
    });
    // The comparison against version 2 from the moment it opened ran first. What we read is
    // the one after the press
    expect(calls.findLast((c) => c.cmd === "diff_note_versions")?.args).toStrictEqual({
      filename: FILE_C,
      from: "v1",
    });
    // A deleted line is one that exists only in the selected version. It is slotted into the
    // draft body so it can be read
    expect(screen.getByText("最初の一行")).toBeDefined();
    expect(screen.getByText(TEXT_C)).toBeDefined();

    // Esc closes it. The panel folds away and the viewer's body comes back
    fireEvent.keyDown(globalThis, { key: "Escape" });
    await waitFor(() => expect(historyShown()).toBe(false));
    expect(openedPanel()).toBeNull();
    await screen.findByText(TEXT_C);
  });

  // The newest version selected on opening comes from the list reread at that moment. Choosing
  // from the list already at hand would open the one that is a version behind whenever another
  // device has committed a newer one
  it("selects the version that is newest at the moment the history opens", async () => {
    versions.set(FILE_C, [{ id: "v1", message: null, body: BODY_C }]);
    await openCodexC();
    await waitFor(() => expect(versionLabel()).toBe("版 1"));

    versions.set(FILE_C, [
      { id: "v2", message: null, body: BODY_C },
      { id: "v1", message: null, body: BODY_C },
    ]);
    await openHistoryTab();

    const newest = await versionRow(2);
    await waitFor(() => expect(newest.getAttribute("aria-current")).toBe("true"));
  });

  // The history is the Codex panel's second tab. Opening the panel starts on the first one
  it("opens the history only from its tab", async () => {
    await openCodexC();

    const panel = await openPanel();
    expect(
      within(panel).getByRole("tab", { name: "この Codex" }).getAttribute("aria-selected"),
    ).toBe("true");
    expect(historyShown()).toBe(false);

    fireEvent.click(within(panel).getByRole("tab", { name: /^履歴/u }));
    await waitFor(() => expect(historyShown()).toBe(true));
    // With no versions, the next move, committing one, is right there
    expect(screen.getByText("まだ版がありません。いまの本文が最初の版になります。")).toBeDefined();

    // Back to the first tab leaves compare mode; the panel stays docked
    fireEvent.click(within(panel).getByRole("tab", { name: "この Codex" }));
    await waitFor(() => expect(historyShown()).toBe(false));
    await screen.findByText(TEXT_C);
    expect(openedPanel()).not.toBeNull();

    teardownWorkspace();
    await setupWorkspace();
    await openNoteA();
    const notePanel = await openPanel();
    expect(within(notePanel).queryByRole("tab")).toBeNull();
  });

  /**
   * The tab and this key are the ways into the history. A badge floats
   * at the tab's shoulder when `Cmd` is held, so the key must work, and fold it again.
   */
  it("opens and folds the history from ⌘⇧H", async () => {
    await openCodexC();

    fireEvent.keyDown(editorBody(), { key: "H", metaKey: true, shiftKey: true });

    await waitFor(() => expect(historyShown()).toBe(true));
    expect(openedPanel()).not.toBeNull();

    fireEvent.keyDown(globalThis, { key: "H", metaKey: true, shiftKey: true });

    await waitFor(() => expect(historyShown()).toBe(false));
    await waitFor(() => expect(openedPanel()).toBeNull());
  });

  // The badge that floats at the shoulder while `Cmd` is held. It appears on every way in
  // that has a key which works
  it("wears the keys on the shoulders of the toggle and the history tab", async () => {
    await openCodexC();
    fireEvent.click(screen.getByRole("button", { name: "完了" }));
    await screen.findByRole("button", { name: "この Codex" });

    expect(screen.getByRole("button", { name: "この Codex" }).dataset.hintKey).toBe(
      shortcutLabel("noteActions"),
    );
    const panel = await openPanel();
    expect(within(panel).getByRole("tab", { name: /^履歴/u }).dataset.hintKey).toBe(
      shortcutLabel("noteHistory"),
    );
  });

  // The strip's … folds the whole panel, history included, and the editor comes back
  it("folds the history and the panel from the strip's toggle", async () => {
    await openCodexC();
    versions.set(FILE_C, [{ id: "v1", message: null, body: BODY_C }]);

    await openHistoryTab();
    await waitFor(() => expect(historyShown()).toBe(true));

    await openPanel();
    fireEvent.click(panelToggle());

    await waitFor(() => expect(openedPanel()).toBeNull());
    expect(historyShown()).toBe(false);
    await screen.findByText(TEXT_C);
  });

  it("restores a version with the revision it read and swaps the body in", async () => {
    await openCodexC();
    const OLD_BODY = `# ${TITLE_C}\n\n最初の一行`;
    versions.set(FILE_C, [{ id: "v1", message: "最初の骨組み", body: OLD_BODY }]);

    await openHistoryTab();
    fireEvent.click(await versionRow(1));
    fireEvent.click(await screen.findByRole("button", { name: "版 1 に戻す" }));

    await waitFor(() => expect(countOf("restore_note_version")).toBe(1));
    const args = calls.find((c) => c.cmd === "restore_note_version")?.args;
    expect(args?.filename).toBe(FILE_C);
    expect(args?.id).toBe("v1");
    // Writes with the revision read at the time. If it was rewritten elsewhere, core refuses
    expect(args?.revision).toBe(revisionOf(BODY_C));
    // The restored body appears on screen and the history folds away
    await waitFor(() => expect(screen.getByText("最初の一行")).toBeDefined());
    expect(historyShown()).toBe(false);
    // The pre-restore draft becomes the newest version, and the restored body differs from it,
    // so a distance is shown
    await waitFor(() => expect(versionLabel()).toMatch(/^版 2 から /u));
  });

  // The restore write can go through while the reread that follows never reaches the screen.
  // The screen then holds the pre-restore body while only the revision is the post-restore one,
  // and saving the next keystroke walks straight past core's check and silently crushes the
  // version just restored
  it("does not claim a restore the screen never received, nor overwrite it on the next save", async () => {
    await openCodexC();
    const OLD_BODY = `# ${TITLE_C}\n\n最初の一行`;
    versions.set(FILE_C, [{ id: "v1", message: "最初の骨組み", body: OLD_BODY }]);

    await openHistoryTab();
    fireEvent.click(await versionRow(1));
    // The restore write goes through, but the reread that follows cannot read the disk
    readFails = true;
    fireEvent.click(await screen.findByRole("button", { name: "版 1 に戻す" }));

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
    await openCodexC();
    versions.set(FILE_C, [{ id: "v1", message: null, body: `# ${TITLE_C}\n\n最初の一行` }]);

    await openHistoryTab();
    fireEvent.click(await versionRow(1));
    fireEvent.click(await screen.findByRole("button", { name: "版 1 に戻す" }));

    await waitFor(() => expect(shell?.toast()?.message).toBe("戻せませんでした"));
    expect(countOf("restore_note_version")).toBe(0);
    expect(disk.get(FILE_C)).toBe(BODY_C);
  });

  // 29: a phone's panel is a sheet over the body, not a screen in its place. The history is
  // its second tab, the body stays to be compared under it, and pressing a version sinks the
  // sheet to its first stop, where the compare line and its ways out are
  it("gives a phone a sheet whose history compares under the body", async () => {
    await page.viewport(390, 844);
    versions.set(FILE_C, [
      { id: "v2", message: null, body: BODY_C },
      { id: "v1", message: null, body: `# ${TITLE_C}\n\n最初の一行` },
    ]);
    await openCodexC();

    await openHistoryTab();

    await waitFor(() =>
      expect(document.querySelector(".note-sheet .history-panel--screen")).not.toBeNull(),
    );
    expect(document.querySelector(".detail-body")).not.toBeNull();

    fireEvent.click(await versionRow(1));

    const line = await waitFor(() => {
      const found = document.querySelector<HTMLElement>(".sheet-summary--compare");
      expect(found).not.toBeNull();
      return found as HTMLElement;
    });
    expect(line.querySelector(".compare-bar-title")?.textContent).toBe("版 1 と比較中");
    await waitFor(() =>
      expect(line.querySelector(".compare-bar-detail")?.textContent).toBe(
        "3 行追加 · 3 行削除 · 読み取り専用",
      ),
    );
    await waitFor(() =>
      expect(document.querySelectorAll(".diff-mark--add").length).toBeGreaterThan(0),
    );

    // Its × ends the comparison and puts the sheet away; the body is read again
    fireEvent.click(line.querySelector(".icon-button") as HTMLElement);
    await waitFor(() => expect(document.querySelector(".sheet-summary--compare")).toBeNull());
    await screen.findByText(TEXT_C);
  });
});

describe("Workspace › タグ", () => {
  beforeEach(setupWorkspace);
  afterEach(teardownWorkspace);

  // The suggestions count notes and entries together, a tag that starts with what was typed
  // comes first, and the created time is written back unmoved
  it("adds a used tag from the panel's suggestions", async () => {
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
      ).toStrictEqual(["#idea2", "#ideal1", "「ide」を新しく追加"]),
    );

    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => expect(countOf("update_note_meta")).toBe(1));
    expect(calls.find((c) => c.cmd === "update_note_meta")?.args).toStrictEqual({
      filename: FILE_A,
      time: "2026-09-03T12:00:00+09:00",
      tags: ["work", "idea"],
    });
    // The new tag joins the panel's chips, and the input stays for the next one
    await waitFor(() =>
      expect(within(openedPanel() as HTMLElement).getByText("#idea")).toBeDefined(),
    );
    expect(document.activeElement).toBe(screen.getByLabelText("タグを追加"));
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
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("タグを追加")));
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

    fireEvent.click(await rowOf(TITLE_B));
    await waitFor(() => expect(shownTitle()).toBe(TITLE_B));
    shell?.toast()?.undo?.();

    await waitFor(() => expect(meta.get(FILE_A)?.tags).toStrictEqual(["work", "idea"]));
    expect(meta.get(FILE_B)?.tags).toStrictEqual(["shop"]);
  });

  // Esc peels one layer: the tag input first. The panel around it stays open
  it("folds only the tag input on the first Escape", async () => {
    await viewNoteA();
    const input = await startTagEditing();

    fireEvent.keyDown(input, { key: "Escape" });

    await waitFor(() => expect(screen.queryByLabelText("タグを追加")).toBeNull());
    expect(openedPanel()).not.toBeNull();
  });

  // One part, one role: the line shows the tags, and only the panel changes them
  it("shows the tags on the meta line with nothing there to press", async () => {
    meta.set(FILE_A, { tags: ["work"] });
    await viewNoteA();

    const line = document.querySelector(".detail-meta-line") as HTMLElement;
    await waitFor(() => expect(line.textContent).toContain("#work"));
    expect(line.querySelector("button")).toBeNull();
  });

  // Where a tag is removed differs by where it lives, so the line tells them apart
  it("outlines a tag written in the body, and only that one", async () => {
    disk.set(FILE_A, `# ${TITLE_A}\n\n${TEXT_A} #idea`);
    meta.set(FILE_A, { tags: ["work"], bodyTags: ["idea"] });
    await viewNoteA();

    const outlined = await waitFor(() => {
      const found = document.querySelectorAll(".meta-tag--body");
      expect(found).toHaveLength(1);
      return found;
    });
    expect(outlined[0].textContent).toBe("#idea");
  });

  // The strip's controls are symbols and keys, like the rail. The name stays for the pointer
  // and the screen reader
  it("names the strip's write and done buttons without printing them", async () => {
    await viewNoteA();

    const write = await screen.findByRole("button", { name: "書く" });
    expect(write.textContent).toBe("");
    expect(write.title).toContain("書く");

    fireEvent.click(write);

    const done = await screen.findByRole("button", { name: "完了" });
    expect(done.textContent).toBe("");
    expect(done.title).toContain("完了");
  });

  // Choosing a record is opening it, wherever the hand was (ADR 0003)
  it("opens a note chosen from the list in the viewer, even from the writing screen", async () => {
    disk.set(FILE_B, BODY_B);
    await openNoteA();

    fireEvent.click(await rowOf(TITLE_B));

    await waitFor(() => expect(shownTitle()).toBe(TITLE_B));
    expect(screen.queryByPlaceholderText("タイトル")).toBeNull();
  });

  it("offers a tag's × as soon as the panel is open", async () => {
    meta.set(FILE_A, { tags: ["work"] });
    await openNoteA();

    await openPanel();

    await expect(screen.findByRole("button", { name: "タグ work を外す" })).resolves.toBeDefined();
  });
});

describe("Workspace › 整えるパネルの節", () => {
  beforeEach(setupWorkspace);
  afterEach(teardownWorkspace);

  // The headings left the screen for the shapes (ADR 0013); a screen reader still hears the names
  it("keeps each section's name for the screen reader, without a visible heading", async () => {
    await openNoteA();
    const panel = await openPanel();

    expect(within(panel).getByRole("group", { name: "タグ" })).toBeDefined();
    expect(within(panel).getByRole("group", { name: "表示" })).toBeDefined();
    expect(within(panel).queryByText("タグ")).toBeNull();
    expect(within(panel).queryByText("表示")).toBeNull();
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

    await runPanelAction("削除");
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: new RegExp(TITLE_A, "u") })).toBeNull(),
    );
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

    await runPanelAction("削除");
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: new RegExp(TITLE_A, "u") })).toBeNull(),
    );
    disk.delete(FILE_A);
    await vi.advanceTimersByTimeAsync(5000);

    await waitFor(() =>
      expect(shell?.toast()?.message).toBe(`「${TITLE_A}」を削除できませんでした`),
    );
    expect(screen.queryByRole("button", { name: new RegExp(TITLE_A, "u") })).toBeNull();
  });

  // The move cannot be undone, so it lands on Codex only once it went through
  it("stays on the note and says so when the move to Codex is refused", async () => {
    refused.add("promote_note_to_codex");
    await viewNoteA();

    await runPanelAction("Codex にする");

    await waitFor(() => expect(shell?.toast()?.message).toBe("Codex にできませんでした"));
    expect(kinds.get(FILE_A)).toBeUndefined();
    expect(document.querySelector(".list-pane-title")?.textContent).toBe("Note");
    expect(viewerTitle()).toBe(TITLE_A);
  });

  it("says so when a new note cannot be made", async () => {
    refused.add("create_draft");
    renderWorkspace();
    await rowOf(TITLE_A);

    await createEmptyNote();

    await waitFor(() => expect(shell?.toast()?.message).toBe("Note を作れませんでした"));
  });

  // Codex is a proper noun of its own, so a new one that fails is not called a Note
  it("names the surface it is on when a new document cannot be made", async () => {
    refused.add("create_draft");
    renderWorkspace();
    navigateTo?.("/codex");
    await waitFor(() =>
      expect(document.querySelector(".list-pane-title")?.textContent).toBe("Codex"),
    );

    await chooseFromRing(/Codex を作る/u);

    await waitFor(() => expect(shell?.toast()?.message).toBe("Codex を作れませんでした"));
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

  // 88: following a reference does not lose the place. The linked note is lifted beside this
  // one, which stays as it was
  it("lifts the linked note beside the one being read, without reopening it", async () => {
    const link = await viewLinkingNote();
    const readsBefore = readsOf(FILE_A);

    fireEvent.click(link);

    const card = await waitFor(() => {
      const found = document.querySelector<HTMLElement>(".link-peek-card");
      expect(found).not.toBeNull();
      return found as HTMLElement;
    });
    await waitFor(() => expect(within(card).getByText("牛乳")).toBeDefined());
    expect(card.querySelector(".link-peek-title")?.textContent).toBe(TITLE_B);
    expect(viewerTitle()).toBe(TITLE_A);
    expect(readsOf(FILE_A)).toBe(readsBefore);
    // A press on a link is not the one tap that writes
    expect(screen.queryByTestId("editor-body")).toBeNull();
  });

  it("puts the peek away on Escape", async () => {
    fireEvent.click(await viewLinkingNote());
    await waitFor(() => expect(peekOpen()).not.toBeNull());

    fireEvent.keyDown(globalThis, { key: "Escape" });

    await waitFor(() => expect(peekOpen()).toBeNull());
    expect(viewerTitle()).toBe(TITLE_A);
  });

  it("opens the linked note in place from the peek's open button", async () => {
    fireEvent.click(await viewLinkingNote());
    const open = await waitFor(() => {
      const found = peekOpen();
      expect(found).not.toBeNull();
      return found as HTMLElement;
    });

    fireEvent.click(open);

    await waitFor(() => expect(viewerTitle()).toBe(TITLE_B));
    expect(peekOpen()).toBeNull();
  });

  // A link knows only the ID. A target that lives on the other surface is opened there
  it("sends a linked Codex to the Codex surface", async () => {
    kinds.set(FILE_B, "codex");
    fireEvent.click(await viewLinkingNote());
    const open = await waitFor(() => {
      const found = peekOpen();
      expect(found).not.toBeNull();
      return found as HTMLElement;
    });

    fireEvent.click(open);

    await waitFor(() => expect(here?.pathname).toBe("/codex"));
    expect(here?.search).toBe(`?file=${FILE_B}`);
    await waitFor(() => expect(viewerTitle()).toBe(TITLE_B));
  });

  // On a phone the peek is a level over the page, and over the writing screen too: one back
  // puts it away first, the next ends the writing, the last goes to the list
  it("peels the peek before the writing screen on a phone's back", async () => {
    await page.viewport(390, 844);
    fireEvent.click(await viewLinkingNote());
    await waitFor(() => expect(peekOpen()).not.toBeNull());
    fireEvent.keyDown(document.body, { key: "e" });
    await waitFor(() => expect(document.querySelector(".note-title-input")).not.toBeNull());

    shell?.headerBack()?.();

    await waitFor(() => expect(peekOpen()).toBeNull());
    expect(document.querySelector(".note-title-input")).not.toBeNull();

    shell?.headerBack()?.();

    await waitFor(() => expect(document.querySelector(".note-title-input")).toBeNull());
    expect(document.querySelector(".workspace--detail")).not.toBeNull();

    shell?.headerBack()?.();

    await waitFor(() => expect(document.querySelector(".workspace--detail")).toBeNull());
  });
});

describe("Workspace › ビューアの下のバックリンク", () => {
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

  /** Note A in the viewer, with the given records pointing at it. */
  async function viewPointedNote(hits: SearchHit[]): Promise<void> {
    disk.set(FILE_B, BODY_B);
    backlinkHits.set(FILE_A, hits);
    await viewNoteA();
    await waitFor(() => expect(backlinkRows()).toHaveLength(hits.length));
  }

  it("lists what points at the note under its body, a title or else the snippet", async () => {
    await viewPointedNote([NOTE_HIT, SCRAWL_HIT]);

    const [noteRow, scrawlRow] = backlinkRows();
    expect(noteRow?.querySelector(".backlink-title")?.textContent).toBe(TITLE_B);
    expect(noteRow?.querySelector(".backlink-date")?.textContent).toBe("09/03");
    expect(scrawlRow?.querySelector(".backlink-title")?.textContent).toBe("朝に書いた一行");
    expect(scrawlRow?.querySelector(".backlink-date")?.textContent).toBe("09/01");
    expect(calls.find((c) => c.cmd === "find_backlinks")?.args).toStrictEqual({
      filename: FILE_A,
    });
  });

  it("opens a Note that points here in place", async () => {
    await viewPointedNote([NOTE_HIT]);

    fireEvent.click(backlinkRows()[0] as HTMLElement);

    await waitFor(() => expect(viewerTitle()).toBe(TITLE_B));
  });

  // A Scrawl entry has no note of its own to open: its day on Scrawl is where it lives
  it("goes to the day on Scrawl for an entry that points here", async () => {
    await viewPointedNote([SCRAWL_HIT]);

    fireEvent.click(backlinkRows()[0] as HTMLElement);

    await waitFor(() => expect(here?.search).toBe("?day=2026-09-01"));
    expect(here?.pathname).toBe("/");
  });

  it("leaves the whole section out when nothing points here", async () => {
    await viewNoteA();

    await waitFor(() => expect(countOf("find_backlinks")).toBe(1));
    await sleep(50);
    expect(document.querySelector(".backlinks")).toBeNull();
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

/** The list's +: pressed it blooms the ring, slid past the ring it is carried. */
const listPlus = (): HTMLElement => screen.getByRole("button", { name: /新規/u });

/** Carries the list's + onto note B's row and lets go there. */
async function dropPlusOnRowB(): Promise<void> {
  disk.set(FILE_B, BODY_B);
  renderWorkspace();
  const at = middleOf(await rowOf(TITLE_B));
  carryTo(listPlus(), at, "mouse");
  await waitFor(() => expect(document.querySelector(".ring-drop-box")).not.toBeNull());
  letGo(listPlus(), at, "mouse");
}

describe("Workspace › ドロップして書く", () => {
  beforeEach(setupWorkspace);
  afterEach(teardownWorkspace);

  /** Note A with two paragraphs, so the page has a gap between blocks to drop into. */
  const BODY_TWO = `${BODY_A}\n\n二段目`;

  // 7: the + let go on a row opens that note to write on a fresh last line
  it("opens the note a + is let go on, in the writing screen on a fresh line", async () => {
    await dropPlusOnRowB();

    await waitFor(() => expect(titleInput().value).toBe(TITLE_B));
    await waitFor(() => expect(openedLines).toBe(1));
    expect(document.activeElement).toBe(editorBody());
  });

  // A wide window's page takes the carried + too, at the gap it is let go in
  it("writes from the gap between two paragraphs the + is let go in", async () => {
    disk.set(FILE_A, BODY_TWO);
    await viewNoteA();
    const at = await gapBetweenParagraphs();

    carryTo(listPlus(), at, "mouse");

    await waitFor(() => expect(document.querySelector(".ring-drop-line")).not.toBeNull());
    expect(document.querySelector(".ring-caption")?.textContent).toBe("ここから書く");

    letGo(listPlus(), at, "mouse");

    await waitFor(() => expect(document.querySelector(".note-title-input")).not.toBeNull());
    await waitFor(() => expect(openedLines).toBe(1));
  });

  // A line nothing has been typed on is not an edit: no save until its first character
  it("saves nothing for the opened line until its first character", async () => {
    await dropPlusOnRowB();
    await waitFor(() => expect(openedLines).toBe(1));
    const empty = `${String(editorBody().textContent)}\n\n`;

    typeInEditor?.(empty);

    await sleep(SAVE_DEBOUNCE_MS + 400);
    expect(countOf("update_draft")).toBe(0);

    typeInEditor?.(`${empty}卵`);

    await waitFor(() => expect(writesTo(FILE_B)).toHaveLength(1), { timeout: 3000 });
    expect(writesTo(FILE_B)[0]?.body).toBe(`# ${TITLE_B}\n\n牛乳\n\n卵`);
  });

  it("enters the writing screen on a tap of the phone's pencil", async () => {
    await page.viewport(390, 844);
    await viewNoteA();
    const pencil = screen.getByRole("button", { name: "書く" });
    const at = middleOf(pencil);

    fireEvent.pointerDown(pencil, {
      pointerType: "touch",
      button: 0,
      clientX: at.x,
      clientY: at.y,
    });
    letGo(pencil, at, "touch");

    await waitFor(() => expect(document.querySelector(".note-title-input")).not.toBeNull());
    expect(openedLines).toBe(0);
  });

  it("writes from the gap the phone's pencil is carried to", async () => {
    await page.viewport(390, 844);
    disk.set(FILE_A, BODY_TWO);
    await viewNoteA();
    const at = await gapBetweenParagraphs();
    const pencil = screen.getByRole("button", { name: "書く" });

    carryTo(pencil, at, "touch");

    await waitFor(() => expect(document.querySelector(".ring-drop-line")).not.toBeNull());

    letGo(pencil, at, "touch");

    await waitFor(() => expect(document.querySelector(".note-title-input")).not.toBeNull());
    await waitFor(() => expect(openedLines).toBe(1));
  });
});

/** The phone's note sheet (the panel), told apart from a link peek's sheet. */
const panelSheet = (): Element | null =>
  document.querySelector(".note-sheet:not(.link-peek-sheet)");

/**
 * The sheet has risen. A close asked for in the two frames before it starts to is lost in
 * Kobalte's drawer, which no hand is quick enough to do.
 */
const sheetRisen = (): Promise<void> =>
  waitFor(() => expect(document.querySelector(".note-sheet[data-opening]")).not.toBeNull());

const writingShown = (): boolean => document.querySelector(".note-title-input") !== null;

/** Whether a phone shows the note rather than the list. */
const detailShown = (): boolean => document.querySelector(".workspace--detail") !== null;

describe("Workspace › シェルに渡す段", () => {
  beforeEach(setupWorkspace);
  afterEach(teardownWorkspace);

  it("hands a phone's note its way back, and none to the list or a wide window", async () => {
    await page.viewport(390, 844);
    renderWorkspace();
    fireEvent.click(await rowOf(TITLE_A));
    await screen.findByText(TEXT_A);

    expect(shell?.headerBack()).toBeTypeOf("function");

    shell?.headerBack()?.();

    await waitFor(() => expect(detailShown()).toBe(false));
    expect(shell?.headerBack()).toBeNull();

    teardownWorkspace();
    await setupWorkspace();
    await viewNoteA();
    expect(shell?.headerBack()).toBeNull();
  });

  // 60: the stroke to the right slides the note away with its list showing through under it
  it("slides the read note over its list, and only a full stroke goes back", async () => {
    await page.viewport(390, 844);
    await viewNoteA();

    const stage = shell?.backStage()?.();

    expect(stage?.page).toBe(document.querySelector(".detail-pane"));
    expect(stage?.under).toBe(document.querySelector(".list-pane"));
    expect(document.querySelector(".workspace--peek")).not.toBeNull();

    stage?.done(false);

    expect(document.querySelector(".workspace--peek")).toBeNull();
    await sleep(50);
    expect(detailShown()).toBe(true);
    expect(viewerTitle()).toBe(TITLE_A);

    shell?.backStage()?.()?.done(true);

    await waitFor(() => expect(detailShown()).toBe(false));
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
    expect(detailShown()).toBe(true);
  });

  // The sheet and a peek are layers over the page: the stroke has nothing to slide under them
  it("has no stage to slide while the sheet or a peek is up", async () => {
    await page.viewport(390, 844);
    disk.set(FILE_A, `${BODY_A}\n\n[[${FILE_B.replace(/\.md$/u, "")}]]`);
    disk.set(FILE_B, BODY_B);
    await viewNoteA();

    fireEvent.click(screen.getByRole("button", { name: "この Note" }));
    await sheetRisen();
    expect(shell?.backStage()?.()).toBeNull();

    shell?.headerBack()?.();
    await waitFor(() => expect(panelSheet()).toBeNull());
    fireEvent.click(document.querySelector("a.note-link") as HTMLElement);
    await waitFor(() => expect(peekOpen()).not.toBeNull());
    expect(shell?.backStage()?.()).toBeNull();
  });

  // One level out at a time: the sheet, then the peek, then the writing, then the list
  it("peels a phone's levels one back at a time", async () => {
    await page.viewport(390, 844);
    disk.set(FILE_A, `${BODY_A}\n\n[[${FILE_B.replace(/\.md$/u, "")}]]`);
    disk.set(FILE_B, BODY_B);
    await viewNoteA();
    fireEvent.click(await waitFor(() => document.querySelector("a.note-link") as HTMLElement));
    await waitFor(() => expect(peekOpen()).not.toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "この Note" }));
    await sheetRisen();

    shell?.headerBack()?.();

    await waitFor(() => expect(panelSheet()).toBeNull());
    expect(peekOpen()).not.toBeNull();

    shell?.headerBack()?.();

    await waitFor(() => expect(peekOpen()).toBeNull());
    expect(detailShown()).toBe(true);

    fireEvent.keyDown(document.body, { key: "e" });
    await waitFor(() => expect(writingShown()).toBe(true));

    shell?.headerBack()?.();

    await waitFor(() => expect(writingShown()).toBe(false));
    expect(detailShown()).toBe(true);

    shell?.headerBack()?.();

    await waitFor(() => expect(detailShown()).toBe(false));
  });

  // A wide window's two-finger strokes: out ends the writing first, then brings a tucked list
  // back; cover tucks the list under the note, and the tuck is remembered on this device
  it("steps a wide window's levels: writing, then the list beside the note", async () => {
    await openNoteA();
    const levels = shell?.pageLevels();
    expect(levels?.beside?.edge).toBe(document.querySelector(".sheet-grip-host"));

    shell?.pageLevels()?.out()?.();

    await waitFor(() => expect(writingShown()).toBe(false));
    expect(shell?.pageLevels()?.out()).toBeNull();

    shell?.pageLevels()?.cover()?.();

    expect(shell?.listTucked()).toBe(true);
    expect(shell?.pageLevels()?.beside?.tucked()).toBe(true);
    expect(localStorage.getItem("list-tucked")).toBe("tucked");
    await waitFor(() => expect(document.querySelector(".workspace--tucked")).not.toBeNull());
    expect(shell?.pageLevels()?.cover()).toBeNull();

    shell?.pageLevels()?.out()?.();

    expect(shell?.listTucked()).toBe(false);
    expect(localStorage.getItem("list-tucked")).toBeNull();
    await waitFor(() => expect(document.querySelector(".workspace--tucked")).toBeNull());
  });

  it("has no levels to hand over on a phone", async () => {
    await page.viewport(390, 844);
    await viewNoteA();

    expect(shell?.pageLevels()).toBeNull();
  });
});

describe("Workspace › テンプレートから作る", () => {
  beforeEach(setupWorkspace);
  afterEach(teardownWorkspace);

  /** The ring's template petal, then the template's row in the sheet. */
  async function pickTemplate(): Promise<void> {
    renderWorkspace();
    await rowOf(TITLE_A);
    await chooseFromRing(/テンプレートから/u);
    fireEvent.click(await screen.findByRole("menuitem", { name: new RegExp(TEMPLATE.name, "u") }));
  }

  it("makes the note from the template and opens it to write", async () => {
    await pickTemplate();

    await waitFor(() => expect(titleInput().value).toBe(TITLE_T));
    const made = calls.findIndex((c) => c.cmd === "create_from_template");
    expect(calls[made]?.args.filename).toBe(TEMPLATE.filename);
    expect(calls[made]?.args.locale).toBe("ja");
    expect(calls[made]?.args.client).toBeTypeOf("object");
    // The list is read again after it is made, so the new note has a row to open on
    expect(calls.slice(made).some((c) => c.cmd === "list_notes")).toBe(true);
    await rowOf(TITLE_T);
    await waitFor(() => expect(editorBody().textContent).toBe("今日やったこと"));
  });

  it("says so when the template is refused", async () => {
    templateRefused = true;

    await pickTemplate();

    await waitFor(() =>
      expect(shell?.toast()?.message).toBe("テンプレートから Note を作れませんでした"),
    );
    expect(document.querySelector(".note-title-input")).toBeNull();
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

  it("hands a template's examples to the editor and folds them from the panel", async () => {
    meta.set(FILE_A, { template: TITLE_T });
    await openNoteA();

    await waitFor(() => expect(editorExamples()).toBe("1"));
    expect(readsOfTemplate()).toStrictEqual([{ filename: TEMPLATE.filename }]);
    expect(shell?.noteState()?.examples).toBe(true);

    await flipSwitch("記入例");

    await waitFor(() => expect(shell?.noteState()?.examples).toBe(false));
    await writeAgain();
    await waitFor(() => expect(editorExamples()).toBe("0"));
    // Folded, the template is not read at all
    expect(readsOfTemplate()).toHaveLength(1);

    await flipSwitch("記入例");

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
    const panel = await openPanel();

    expect(within(panel).queryByRole("switch", { name: "記入例" })).toBeNull();
    expect(readsOfTemplate()).toHaveLength(0);
    expect(shell?.noteState()?.examples).toBe(false);
  });
});

describe("Workspace › スマホの一覧と読む画面", () => {
  beforeEach(setupWorkspace);
  afterEach(teardownWorkspace);

  // The list says the writer's words and the month they were written in. The day, the count and
  // the version are kept, and said by the note's sheet
  it("lists the titles under their month and nothing else", async () => {
    await page.viewport(390, 844);
    renderWorkspace();
    await rowOf(TITLE_A);

    expect(document.querySelector(".list-row-stamp")).toBeNull();
    expect(document.querySelector(".list-big-title")).toBeNull();
    expect(document.querySelector(".list-search")).toBeNull();
    expect(document.querySelector(".list-group-label")?.textContent).toBe("9月");
  });

  it("leaves the version mark off a Codex row", async () => {
    await page.viewport(390, 844);
    disk.set("20260903_140000.md", "# 育てる文書\n\n本文");
    kinds.set("20260903_140000.md", "codex");
    renderWorkspace();
    navigateTo?.("/codex");
    await rowOf("育てる文書");

    expect(document.querySelector(".page-mark")).toBeNull();
  });

  it("keeps the day on every row of a wide window", async () => {
    await page.viewport(1280, 800);
    renderWorkspace();
    await rowOf(TITLE_A);

    expect(document.querySelector(".list-row-stamp")).not.toBeNull();
  });

  // The created time and the tags are in the sheet the … raises
  it("opens a note on its title and its words alone", async () => {
    await page.viewport(390, 844);
    await viewNoteA();

    expect(document.querySelector(".note-title-view")?.textContent).toBe(TITLE_A);
    expect(document.querySelector(".detail-meta-line")).toBeNull();
    expect(document.querySelector(".detail-head")?.children).toHaveLength(1);
  });
});

/** The phone's reading hand: the sheet's … and the pencil, low on the right. */
const palmActions = (): HTMLElement | null => document.querySelector(".palm-actions");

describe("Workspace › スマホの読む手", () => {
  beforeEach(setupWorkspace);
  afterEach(teardownWorkspace);

  // 63: the note's sheet and the pencil, opposite the word at the foot
  it("offers the sheet's … and the pencil while a phone reads a note", async () => {
    await page.viewport(390, 844);
    await viewNoteA();

    const hand = palmActions() as HTMLElement;
    expect(hand).not.toBeNull();
    expect(within(hand).getByRole("button", { name: "この Note" })).toBeDefined();
    expect(within(hand).getByRole("button", { name: "書く" })).toBeDefined();
  });

  it("raises the sheet from the …, and steps away while the sheet is up", async () => {
    await page.viewport(390, 844);
    await viewNoteA();

    fireEvent.click(
      within(palmActions() as HTMLElement).getByRole("button", { name: "この Note" }),
    );

    await waitFor(() => expect(panelSheet()).not.toBeNull());
    expect(palmActions()).toBeNull();

    shell?.headerBack()?.();

    await waitFor(() => expect(palmActions()).not.toBeNull());
  });

  it("enters the writing screen from the pencil, and steps away while writing", async () => {
    await page.viewport(390, 844);
    await viewNoteA();

    fireEvent.click(within(palmActions() as HTMLElement).getByRole("button", { name: "書く" }));

    await waitFor(() => expect(writingShown()).toBe(true));
    expect(palmActions()).toBeNull();

    shell?.headerBack()?.();

    await waitFor(() => expect(palmActions()).not.toBeNull());
  });

  // The compare bar stands at the foot in its place, with its own ways back
  it("steps away while the compare bar is up", async () => {
    await page.viewport(390, 844);
    const FILE_C = "20260903_140000.md";
    const TEXT_C = "書き足していく";
    disk.set(FILE_C, `# 育てる文書\n\n${TEXT_C}`);
    kinds.set(FILE_C, "codex");
    versions.set(FILE_C, [{ id: "v1", message: null, body: "# 育てる文書\n\n最初の一行" }]);
    renderWorkspace();
    navigateTo?.("/codex");
    fireEvent.click(await rowOf("育てる文書"));
    await screen.findByText(TEXT_C);
    await openHistoryTab();
    await waitFor(() => expect(historyShown()).toBe(true));

    // The sheet goes down, the comparison stays
    shell?.headerBack()?.();

    await waitFor(() => expect(document.querySelector(".compare-bar")).not.toBeNull());
    expect(palmActions()).toBeNull();
  });

  it("has no reading hand on a wide window", async () => {
    await viewNoteA();

    expect(palmActions()).toBeNull();
  });
});

describe("Workspace › ステータスの詳細に渡す状態", () => {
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
    fireEvent.click(await rowOf(TITLE_C));
    await screen.findByText(TEXT_C);
  }

  it("hands over a plain Note's state with nothing on", async () => {
    await viewNoteA();

    await waitFor(() => expect(shell?.noteState()?.title).toBe(TITLE_A));
    expect(shell?.noteState()).toMatchObject({
      version: undefined,
      comparing: undefined,
      map: false,
      examples: false,
      canCommit: false,
      canRevert: false,
    });
  });

  it("names a note with no heading as untitled", async () => {
    disk.set(FILE_B, "牛乳だけ");
    renderWorkspace();
    await rowOf(TITLE_A);

    navigateTo?.(`/?file=${FILE_B}`);

    await waitFor(() => expect(shell?.noteState()?.title).toBe("(空の Note)"));
  });

  it("says when the map is laid alongside", async () => {
    await viewNoteA();

    await flipSwitch("マップ");

    await waitFor(() => expect(shell?.noteState()?.map).toBe(true));
  });

  // The status details' revert is the panel's revert: the same write, the same revision
  it("offers revert once there is a backup, and reverts as the panel does", async () => {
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

  // Committing from the details is the panel's commit: at once, with no message
  it("offers a commit while a Codex has no version, and commits as the panel does", async () => {
    await viewCodexC([]);
    await waitFor(() => expect(shell?.noteState()?.canCommit).toBe(true));
    expect(shell?.noteState()?.version).toBe("版なし");

    shell?.noteState()?.commit();

    await waitFor(() => expect(countOf("commit_note_version")).toBe(1));
    expect(calls.find((c) => c.cmd === "commit_note_version")?.args).toStrictEqual({
      filename: FILE_C,
      message: null,
    });
    await waitFor(() => expect(shell?.noteState()?.canCommit).toBe(false));
    expect(shell?.noteState()?.version).toBe("版 1");
  });

  it("opens the history from the details and says what is compared", async () => {
    await viewCodexC([{ id: "v1", message: null, body: `# ${TITLE_C}\n\n最初の一行` }]);
    await waitFor(() => expect(shell?.noteState()?.comparing).toBeUndefined());

    shell?.noteState()?.openHistory();

    await waitFor(() => expect(historyShown()).toBe(true));
    expect(openedPanel()).not.toBeNull();
    await waitFor(() =>
      expect(shell?.noteState()?.comparing).toBe(
        "版 1 と比較中 · 3 行追加 · 3 行削除 · 読み取り専用",
      ),
    );
  });

  it("clears the state when the view goes away", async () => {
    await viewNoteA();
    await waitFor(() => expect(shell?.noteState()).not.toBeNull());

    cleanup();
    flush();

    expect(shell?.noteState()).toBeNull();
  });
});
