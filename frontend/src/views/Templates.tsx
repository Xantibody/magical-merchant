import {
  createDeferred,
  createEffect,
  createMemo,
  createSignal,
  flush,
  For,
  Match,
  onCleanup,
  onSettled,
  refresh,
  Show,
  Switch,
} from "solid-js";
import { Portal } from "@solidjs/web";
import type { JSX } from "@solidjs/web";
import FieldRows from "../components/FieldRows";
import FootMark, { FootSplit } from "../components/FootMark";
import ListPane from "../components/ListPane";
import RecordRow from "../components/RecordRow";
import TagEditor from "../components/TagEditor";
import TemplateSheet from "../components/TemplateSheet";
import TemplateToday from "../components/TemplateToday";
import TitleField from "../components/TitleField";
import { createAside } from "../lib/aside";
import { typedInvoke } from "../lib/commands";
import type { Template, TemplateDetail } from "../lib/commands";
import { useShell } from "../lib/shell";
import { t } from "../lib/i18n";
import { createKeyboardInset } from "../lib/keyboard-inset";
import { createWide } from "../lib/media";
import { joinTitle, splitTitle } from "../lib/note-title";
import type { PickRow } from "../lib/pick";
import { matchesShortcut } from "../lib/shortcuts";
import type { TagCount } from "../lib/tags";
import { classifyLines } from "../lib/template-examples";
import { createVarMenu } from "../lib/template-var-menu";
import { splitVariables, TEMPLATE_TAGS } from "../lib/template-vars";
import { readUsedTags } from "../lib/used-tags";
import "../styles/workspace.css";
import "../styles/templates.css";

const UNDO_MS = 5000;

/** The one template being edited. Compared with the template file to show "unsaved". */
interface Draft {
  title: string;
  body: string;
  tags: string[];
}

const EMPTY_DRAFT: Draft = { title: "", body: "", tags: [] };

/**
 * Drop characters a filename cannot hold. A template's name becomes its filename as is.
 *
 * This is here to fix a typo, not as the last line of defence. Separators, `..` and NUL are
 * all rejected again by core's `NoteFilename` once it receives them.
 */
function toFileStem(raw: string): string {
  return raw.trim().replaceAll(/[/\\:*?"<>|]/gu, "");
}

/** The editable shape of a template file: the title line is its own field. */
function toDraft(detail: TemplateDetail): Draft {
  const titled = splitTitle(detail.body);
  return { title: titled.title, body: titled.body, tags: detail.tags };
}

function isBlank(draft: Draft): boolean {
  return draft.title === "" && draft.body === "" && draft.tags.length === 0;
}

/** A row of the list: a saved template, or a new one that so far exists only as a draft. */
interface Row {
  filename: string;
  name: string;
  /** Whether the template file exists. A row that is only a draft has never been saved. */
  saved: boolean;
  /** Whether there is an edit not yet saved into the template. */
  draft: boolean;
}

function toRow({ filename, name }: Template, saved: boolean, draft: boolean): Row {
  return { filename, name, saved, draft };
}

/** How long typing pauses before the draft is written. Leaving the screen writes it at once. */
const DRAFT_DELAY_MS = 300;

/** What the screen says while there is no template, as an empty list of Notes does. */
function EmptyTemplates(): JSX.Element {
  return (
    <div class="notes-empty">
      <p class="notes-empty-title">{t().templates.empty}</p>
      <p class="notes-empty-body">{t().templates.emptyHint}</p>
    </div>
  );
}

/** The word at the foot must not take the caret: what it does is done where the caret is. */
function keepCaret(e: MouseEvent): void {
  e.preventDefault();
}

/**
 * The templates: the words a new note starts from.
 *
 * It is the same page as an open note's (Workspace), with the same title and body where a note
 * has them, the same list and the same …. The body is typed as plain text and not in Milkdown,
 * because what matters here is not how it looks but where the `{{...}}` are.
 */
export default function Templates(): JSX.Element {
  const shell = useShell();
  const wide = createWide();

  const templates = createDeferred<Template[] | undefined>(() => typedInvoke("list_templates"), {
    loadingValue: undefined,
  });
  const drafts = createAside(() => typedInvoke("list_template_drafts"));
  /** The saved template that is open. Null while there is none, or a new one is being made. */
  const [openFile, setOpenFile] = createSignal<string | null>(null);
  const [detailOpen, setDetailOpen] = createSignal(false);
  /** Holds a draft name only while creating a new one. null while editing an existing one. */
  const [draftName, setDraftName] = createSignal<string | null>(null);
  const [title, setTitle] = createSignal("");
  const [body, setBody] = createSignal("");
  const [tags, setTags] = createSignal<string[]>([]);
  const [saving, setSaving] = createSignal(false);
  /** The last state read from the template file or written to it. */
  const [baseline, setBaseline] = createSignal<Draft>(EMPTY_DRAFT);
  /** Hidden from the list only during the delete grace period. */
  const [hidden, setHidden] = createSignal<string[]>([]);
  /** The notes on disk: how many came from this template, and which one came last. */
  const notes = createAside(() => typedInvoke("list_notes"));
  const usedTags = createAside(readUsedTags);
  /** Save was pressed on a new template with no name. */
  const [nameAsked, setNameAsked] = createSignal(false);
  const [tagEditing, setTagEditing] = createSignal(false);

  let bodyRef: HTMLTextAreaElement | undefined;
  let titleRef: HTMLTextAreaElement | undefined;
  /** Counts what has been opened, so a save that lands late knows it is no longer the one open. */
  let opening = 0;

  /** The body a line at a time, with the lines of an example block told apart. */
  const bodyLines = createMemo<{ text: string; example: boolean }[]>(() => {
    const kinds = classifyLines(body());
    return body()
      .split("\n")
      .map((text, at) => ({ text, example: kinds[at] === "example" }));
  });

  /** Saved templates and never-saved drafts, one list by name. */
  const rows = createMemo<Row[]>(() => {
    const dropped = new Set(hidden());
    const drafted = new Map((drafts() ?? []).map((draft) => [draft.filename, draft]));
    const saved: Row[] = (templates() ?? []).map((template) =>
      toRow(template, true, drafted.has(template.filename)),
    );
    const savedFiles = new Set(saved.map((row) => row.filename));
    const fresh: Row[] = [...drafted.values()]
      .filter((draft) => !savedFiles.has(draft.filename))
      .map((draft) => toRow(draft, false, true));
    return [...saved, ...fresh]
      .filter((row) => !dropped.has(row.filename))
      .toSorted((a, b) => a.name.localeCompare(b.name));
  });

  /**
   * The filename a new template's draft is written under right now. Its name can still
   * change, and the draft moves with it.
   */
  let newDraftFile: string | undefined;

  /** Whether the name typed while creating a new one collides with another template. */
  const nameTaken = createMemo<boolean>(() => {
    const draft = toFileStem(draftName() ?? "");
    return (
      draft !== "" &&
      // Its own draft is in the list too; it is not a collision with itself
      rows().some((row) => row.name === draft && row.filename !== newDraftFile)
    );
  });

  const editing = (): boolean => openFile() !== null || draftName() !== null;
  const savedName = (): string | undefined => openFile()?.replace(/\.md$/u, "");
  const isOpen = (row: Row): boolean =>
    row.filename === (row.saved ? openFile() : draftName() !== null && newDraftFile);

  /** Copy in the state to edit, against the saved template it is compared with. */
  const load = (saved: Draft, shown: Draft = saved): void => {
    setTitle(shown.title);
    setBody(shown.body);
    setTags(shown.tags);
    setBaseline(saved);
    setSaving(false);
  };

  const current = (): Draft => ({ title: title(), body: body(), tags: tags() });

  /** Read a saved template, and its draft over it if there is one. */
  const openSaved = async (file: string): Promise<void> => {
    try {
      const [detail, draft] = await Promise.all([
        typedInvoke("read_template", { filename: file }),
        typedInvoke("read_template_draft", { filename: file }),
      ]);
      if (openFile() !== file || draftName() !== null) {
        return;
      }
      const saved = toDraft(detail);
      load(saved, draft ? toDraft(draft) : saved);
    } catch {
      if (openFile() === file) {
        load(EMPTY_DRAFT);
      }
    }
  };

  /** Whether it differs from the template file. */
  const dirty = createMemo<boolean>(() => {
    const base = baseline();
    return (
      title() !== base.title ||
      body() !== base.body ||
      tags().length !== base.tags.length ||
      tags().some((tag, at) => tag !== base.tags[at])
    );
  });

  /** Where what is being written is saved. Nothing is saved until the name is settled. */
  const targetFilename = (): string | undefined => {
    const draft = draftName();
    if (draft !== null) {
      const stem = toFileStem(draft);
      // The name is empty, or it already exists. Either one would overwrite by accident
      return stem === "" || nameTaken() ? undefined : `${stem}.md`;
    }
    return openFile() ?? undefined;
  };

  /**
   * Whether there is anything to save, which is also what the word at the foot says by being
   * there. A new one can be saved from the start: an empty template is still meaningful, and
   * pressed without a name the word asks for it.
   */
  const unsaved = (): boolean => !saving() && editing() && (draftName() !== null || dirty());

  let draftTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * Write the edit in progress to the template's draft. The template file itself is not
   * touched: every note made from it copies it, so it changes only on save. While a new one has
   * no name to go under, its draft stays under the last it had.
   */
  const writeDraft = (): void => {
    clearTimeout(draftTimer);
    draftTimer = undefined;
    const previous = draftName() === null ? undefined : newDraftFile;
    const filename = targetFilename() ?? previous;
    if (draftName() !== null) {
      newDraftFile = filename;
    }
    const draft = current();
    void (async () => {
      try {
        // A new template's name changed: the draft follows it rather than staying behind
        if (previous && previous !== filename) {
          await typedInvoke("discard_template_draft", { filename: previous });
        }
        if (filename) {
          await typedInvoke("save_template_draft", {
            filename,
            body: joinTitle(draft.title, draft.body),
            tags: draft.tags,
          });
        }
        await refresh(drafts);
      } catch {
        shell.showToast(t().templates.saveFailed);
      }
    })();
  };

  /** Called by every edit. The draft is written once typing pauses. */
  const edited = (): void => {
    clearTimeout(draftTimer);
    draftTimer = setTimeout(writeDraft, DRAFT_DELAY_MS);
  };

  /** Write a pending draft now: the screen is about to change. */
  const flushDraft = (): void => {
    if (draftTimer !== undefined) {
      writeDraft();
    }
  };
  onSettled(() => flushDraft);

  /** The list of variables over the title and the body (`lib/template-var-menu.ts`). */
  const varMenu = createVarMenu({
    input: (field) => (field === "title" ? titleRef : bodyRef),
    write: (field, value) => {
      if (field === "title") {
        setTitle(value);
      } else {
        setBody(value);
      }
      edited();
    },
  });

  /**
   * Save explicitly. A template left half-written breaks every note made from it, so this
   * is not built to write out on each keystroke; the draft is what keeps the keystrokes.
   */
  const save = (filename: string): void => {
    clearTimeout(draftTimer);
    draftTimer = undefined;
    const draft = current();
    const previous = newDraftFile;
    const saved = opening;
    setSaving(true);

    void (async () => {
      try {
        await typedInvoke("save_template", {
          filename,
          body: joinTitle(draft.title, draft.body),
          tags: draft.tags,
        });
        if (previous && previous !== filename) {
          await typedInvoke("discard_template_draft", { filename: previous });
        }
        if (saved === opening) {
          setBaseline(draft);
          setSaving(false);
          // From here on it is an existing template that is being edited
          newDraftFile = undefined;
          setDraftName(null);
          setOpenFile(filename);
        }
        await Promise.all([refresh(templates), refresh(drafts)]);
      } catch {
        if (saved === opening) {
          setSaving(false);
        }
        shell.showToast(t().templates.saveFailed);
      }
    })();
  };

  const openSheet = (): void => {
    varMenu.close();
    setTagEditing(false);
    shell.openSheet("note");
  };

  /** Pressed on a new template it cannot be saved as it is named, it asks for the name instead. */
  const pressSave = (): void => {
    const filename = targetFilename();
    if (filename === undefined) {
      setNameAsked(true);
      openSheet();
      return;
    }
    shell.closeSheet();
    save(filename);
  };

  /** Why a new one cannot be saved. An empty name is no fault until it is asked for. */
  const nameFault = (): string | undefined => {
    if (nameTaken()) {
      return t().templates.nameTaken;
    }
    return nameAsked() && toFileStem(draftName() ?? "") === ""
      ? t().templates.nameRequired
      : undefined;
  };

  /**
   * Rename the template file. The notes made from it keep the old name, which the sheet says
   * before this runs. What stopped it is answered in words.
   */
  const rename = async (typed: string): Promise<string | undefined> => {
    const from = openFile();
    const stem = toFileStem(typed);
    if (stem === "") {
      return t().templates.nameEmpty;
    }
    if (from === null || stem === savedName()) {
      return undefined;
    }
    if (rows().some((row) => row.name === stem)) {
      return t().templates.nameTaken;
    }
    const to = `${stem}.md`;
    // The draft moves with the template in core; one still waiting is written after
    const pending = draftTimer !== undefined;
    clearTimeout(draftTimer);
    draftTimer = undefined;

    try {
      await typedInvoke("rename_template", { from, to });
    } catch {
      return t().templates.renameFailed;
    }
    setOpenFile(to);
    // The draft is filed under the open template, which is the renamed one from here on
    flush();
    if (pending) {
      writeDraft();
    }
    shell.showToast(t().templates.renamed(stem));
    await Promise.all([refresh(templates), refresh(drafts)]);
    return undefined;
  };

  /**
   * Leave the editor. The draft carries whatever was unsaved, so there is nothing to
   * discard. The one exception is a new template that never had a name: there is no filename
   * to keep its draft under, so it is dropped with a way back.
   */
  const leaveEditor = (next: () => void): void => {
    flushDraft();
    varMenu.close();
    setNameAsked(false);
    opening += 1;
    const unnamed =
      draftName() !== null && targetFilename() === undefined && newDraftFile === undefined;
    const draft = current();
    if (unnamed && !isBlank(draft)) {
      const name = draftName();
      shell.showToast(t().templates.discarded, () => {
        newDraftFile = undefined;
        opening += 1;
        setOpenFile(null);
        setDraftName(name);
        load(EMPTY_DRAFT, draft);
        setDetailOpen(true);
      });
    }
    newDraftFile = undefined;
    next();
  };

  const startNew = (): void => {
    leaveEditor(() => {
      setOpenFile(null);
      setDraftName("");
      setDetailOpen(true);
      load(EMPTY_DRAFT);
      // Nothing can be saved until the name is settled, so it is what is asked first. Raised
      // now, within the press: a phone's keyboard opens only for a focus close to a gesture
      openSheet();
      flush();
    });
  };

  /** Takes up a row to be asked about or edited. Whether its page shows is the caller's. */
  const take = (row: Row): void => {
    leaveEditor(() => {
      if (row.saved) {
        setDraftName(null);
        setOpenFile(row.filename);
        void openSaved(row.filename);
        return;
      }
      // A template never saved: it is still being created, under the name it was left with
      newDraftFile = row.filename;
      setOpenFile(null);
      setDraftName(row.name);
      load(EMPTY_DRAFT);
      void (async () => {
        const draft = await typedInvoke("read_template_draft", { filename: row.filename });
        if (draft && newDraftFile === row.filename) {
          load(EMPTY_DRAFT, toDraft(draft));
        }
      })();
    });
  };

  const select = (row: Row): void => {
    take(row);
    setDetailOpen(true);
  };

  /** A stroke to the left on a row (25): a phone stays on its list, with the sheet over it. */
  const ask = (row: Row): void => {
    if (!isOpen(row)) {
      take(row);
    }
    openSheet();
  };

  /** A press on a row. On a wide window the list it was called on goes once one is chosen. */
  const pick = (row: Row): void => {
    shell.closeSheet();
    if (!(wide() && isOpen(row))) {
      select(row);
    }
  };

  const neighbor = (filename: string | undefined, step: 1 | -1): Row | undefined => {
    const at = rows().findIndex((row) => row.filename === filename);
    return at === -1 ? undefined : rows()[at + step];
  };
  const openRow = (): Row | undefined => rows().find((row) => isOpen(row));

  // A wide window has no list beside the page to choose from, so there is always one open
  createEffect(
    () =>
      wide() && !editing() && templates() !== undefined && drafts() !== undefined
        ? rows()[0]
        : undefined,
    (first) => {
      if (first) {
        select(first);
      }
    },
  );

  /** Drop the unsaved edit and go back to the saved template, with a way back. */
  const discardDraft = (): void => {
    const filename = openFile();
    if (filename === null) {
      return;
    }
    clearTimeout(draftTimer);
    draftTimer = undefined;
    const dropped = current();
    load(baseline());
    void (async () => {
      await typedInvoke("discard_template_draft", { filename });
      await refresh(drafts);
    })();

    shell.showToast(t().templates.discarded, () => {
      if (openFile() === filename) {
        load(baseline(), dropped);
      }
      void (async () => {
        await typedInvoke("save_template_draft", {
          filename,
          body: joinTitle(dropped.title, dropped.body),
          tags: dropped.tags,
        });
        await refresh(drafts);
      })();
    });
  };

  const remove = (row: Row): void => {
    clearTimeout(draftTimer);
    draftTimer = undefined;
    // Decided before the row goes. A phone goes back to the list instead, as it came
    const next = neighbor(row.filename, 1) ?? neighbor(row.filename, -1);
    newDraftFile = undefined;
    opening += 1;
    setHidden((files) => [...files, row.filename]);
    setDraftName(null);
    setOpenFile(null);
    setDetailOpen(false);
    // The one that takes its place opens on what is now true, not on the row just hidden
    flush();
    if (wide() && next) {
      select(next);
    }

    // AIDEV-NOTE: this timer outlives the screen on purpose. The undo toast lives in the shell
    // and stays after the route changes, so the delete has to wait out the same grace there:
    // clearing it on cleanup would drop a delete the user asked for, and running it at once
    // would leave an undo that no longer undoes anything. Tests run the grace out themselves
    const commit = setTimeout(() => {
      void (async () => {
        let refused = false;
        try {
          await typedInvoke("delete_template", { filename: row.filename });
        } catch {
          refused = true;
        }
        await Promise.all([refresh(templates), refresh(drafts)]);
        setHidden((files) => files.filter((file) => file !== row.filename));
        if (refused) {
          shell.showToast(t().notes.deleteFailed(row.name));
        }
      })();
    }, UNDO_MS);

    shell.showToast(t().templates.deleted, () => {
      clearTimeout(commit);
      setHidden((files) => files.filter((file) => file !== row.filename));
      if (wide()) {
        select(row);
      }
    });
  };

  // Cmd+S / Ctrl+S. With the word at the foot as the only way in, nothing can be kept while
  // writing. With Shift it is the app-wide "sync now", so it is not picked up here
  const onKeyDown = (e: KeyboardEvent): void => {
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "s") {
      e.preventDefault();
      if (unsaved()) {
        pressSave();
      }
    } else if (matchesShortcut(e, "noteActions") && editing()) {
      e.preventDefault();
      if (shell.sheet() === "note") {
        shell.closeSheet();
      } else {
        openSheet();
      }
    }
  };
  globalThis.addEventListener("keydown", onKeyDown);
  onCleanup(() => globalThis.removeEventListener("keydown", onKeyDown));

  const keyboard = createKeyboardInset(() => !wide() && shell.sheet() === "note");

  /**
   * On a phone a template open in the editor is a level over the list, as a note is: the word at
   * the foot and a stroke to the right go back to it, with the list showing through (60, 61).
   */
  let rootRef: HTMLDivElement | undefined;
  let detailRef: HTMLDivElement | undefined;
  const backToList = (): void => leaveEditor(() => setDetailOpen(false));
  createEffect(
    () => !wide() && detailOpen(),
    (level) => {
      if (!level) {
        return;
      }
      shell.setHeaderBack(backToList);
      shell.setBackStage(() => {
        if (!detailRef) {
          return null;
        }
        rootRef?.classList.add("workspace--peek");
        return {
          page: detailRef,
          under: rootRef?.querySelector<HTMLElement>(".list-pane") ?? undefined,
          done: (commit) => {
            rootRef?.classList.remove("workspace--peek");
            if (commit) {
              backToList();
            }
          },
        };
      });
      return () => {
        shell.setHeaderBack(null);
        shell.setBackStage(null);
      };
    },
  );

  /** Raises the page a field is about to take the caret on: the list has the sheet too. */
  const showPage = (): void => {
    setDetailOpen(true);
    flush();
  };

  /** On to the words, with the caret in them. */
  const write = (): void => {
    showPage();
    bodyRef?.focus();
  };

  /** What an open template can be asked. A row is there only while it would do something. */
  const sheetRows = (): PickRow[] => {
    const open = openRow();
    const asked: (PickRow | false | undefined)[] = [
      {
        id: "today",
        label: t().templates.today,
        does: "keeps",
        run: () => shell.openSheet("today"),
      },
      openFile() !== null &&
        dirty() && {
          id: "discard",
          label: t().templates.discardDraft,
          does: "changes",
          run: discardDraft,
        },
      {
        id: "write",
        label: t().viewer.write,
        icon: "pencil-simple",
        does: "changes",
        run: write,
      },
      open && {
        id: "delete",
        label: t().common.delete,
        icon: "trash",
        does: "changes",
        tone: "danger",
        hold: t().palm.holdDelete,
        run: () => remove(open),
      },
    ];
    return asked.filter((row) => row !== false && row !== undefined);
  };

  /** The month and the day before the tags in use: what a template's tag is mostly for. */
  const knownTags = (): TagCount[] => [
    ...TEMPLATE_TAGS.map((tag) => ({ tag, count: 0 })),
    ...(usedTags() ?? []),
  ];

  /** The names, as the Note and Codex lists have their titles. */
  const list = (): JSX.Element => (
    <ListPane
      called={wide()}
      next={(step) => neighbor(openRow()?.filename, step)?.filename}
      onStep={(filename) => {
        const row = rows().find((one) => one.filename === filename);
        if (row) {
          select(row);
        }
      }}
    >
      <Show
        when={rows().length > 0}
        fallback={
          <Show when={templates()}>
            <EmptyTemplates />
          </Show>
        }
      >
        <For each={rows()} keyed={(row) => row.filename}>
          {(row) => (
            <RecordRow
              id={row().filename}
              here={(wide() || shell.sheet() === "note") && isOpen(row())}
              // The open row follows the typing; the others what core last reported
              side={
                (isOpen(row()) ? dirty() || !row().saved : row().draft)
                  ? t().templates.unsaved
                  : undefined
              }
              onOpen={() => pick(row())}
              onAsk={() => ask(row())}
            >
              {row().name}
            </RecordRow>
          )}
        </For>
      </Show>
    </ListPane>
  );

  const newMark = (near: boolean): JSX.Element => (
    <FootMark
      icon="plus"
      label={t().make.word}
      class={near ? "foot-near" : undefined}
      onClick={startNew}
    />
  );

  return (
    <div class={["workspace templates", { "workspace--detail": detailOpen() }]} ref={rootRef}>
      {/* A phone's list is a page of its own. A wide window shows the template alone, and the
          list only once it is called, over the places (AppLayout hands over where) */}
      <Show
        when={!wide()}
        fallback={
          <Show when={shell.listSlot()}>{(slot) => <Portal mount={slot()}>{list()}</Portal>}</Show>
        }
      >
        {list()}
      </Show>

      <div class="detail-pane" ref={detailRef}>
        <Show
          when={editing()}
          fallback={
            <Show when={wide() && templates() && rows().length === 0}>
              <EmptyTemplates />
            </Show>
          }
        >
          <div class="detail-head">
            <TitleField
              ref={(el) => {
                titleRef = el;
              }}
              label={t().templates.titleLabel}
              placeholder={t().templates.titlePlaceholder}
              value={title()}
              keys={varMenu.keys}
              onFocus={() => varMenu.touched("title")}
              onBlur={varMenu.close}
              onNext={() => bodyRef?.focus()}
              onInput={(typed) => {
                setTitle(typed);
                edited();
              }}
            />
          </div>
          <div class="detail-panes">
            <div class="detail-body">
              {/* The textarea holds the text as written, and the colour of `{{...}}` is drawn by
                  a layer of the same text laid directly under it. A textarea cannot colour part
                  of itself, so stacking is the only way to show it */}
              <div class="template-body">
                <pre class="template-body-drawn" aria-hidden="true">
                  {/* The textarea's own placeholder would be drawn in its transparent text */}
                  <Show
                    when={body() !== ""}
                    fallback={<span class="template-faint">{t().templates.bodyPlaceholder}</span>}
                  >
                    <For keyed={false} each={bodyLines()}>
                      {(line, at) => (
                        <>
                          {at > 0 ? "\n" : ""}
                          <span class={{ "template-faint": line().example }}>
                            <For each={splitVariables(line().text)}>
                              {(run) => (
                                <span class={{ "template-var": run.variable }}>{run.text}</span>
                              )}
                            </For>
                          </span>
                        </>
                      )}
                    </For>
                  </Show>
                </pre>
                <textarea
                  class="template-body-input"
                  ref={bodyRef}
                  aria-label={t().templates.bodyLabel}
                  spellcheck={false}
                  value={body()}
                  onFocus={() => varMenu.touched("body")}
                  onBlur={varMenu.close}
                  onKeyDown={varMenu.keys}
                  onInput={(e) => {
                    const { value, selectionEnd: caret } = e.currentTarget;
                    setBody(value);
                    edited();
                    varMenu.bodyTyped(value, caret);
                  }}
                />
              </div>
            </div>
          </div>
        </Show>
      </div>

      {/* What this screen is for, after the word that says where you are. "Save" is there while
          there is something to save, and that is all that says so. A wide window keeps the others
          for when the pointer comes to the row */}
      <Show when={shell.placesSlot()}>
        {(slot) => (
          <Portal mount={slot()}>
            <Show
              when={editing() && (wide() || detailOpen())}
              fallback={
                <>
                  <FootSplit />
                  {newMark(false)}
                </>
              }
            >
              <FootSplit class={unsaved() ? undefined : "foot-near"} />
              <Show when={unsaved()}>
                <button type="button" class="foot-word" onMouseDown={keepCaret} onClick={pressSave}>
                  {t().common.save}
                </button>
              </Show>
              <button
                type="button"
                class="foot-word foot-near"
                aria-expanded={varMenu.opened() ? "true" : "false"}
                onMouseDown={keepCaret}
                onClick={varMenu.toggle}
              >
                {t().templates.vars}
              </button>
              <FootMark
                icon="dots-three"
                label={t().templates.panel}
                class="foot-near"
                aria-expanded={shell.sheet() === "note" ? "true" : "false"}
                onClick={openSheet}
              />
              <Show when={wide()}>{newMark(true)}</Show>
              <Show when={varMenu.opened()}>
                <FieldRows label={t().templates.vars} rows={varMenu.rows()} at={varMenu.index()} />
              </Show>
            </Show>
          </Portal>
        )}
      </Show>

      <Switch>
        <Match when={shell.sheet() === "note" && editing()}>
          <TemplateSheet
            name={draftName() ?? savedName() ?? ""}
            fresh={draftName() !== null}
            onName={(name) => {
              setDraftName(name);
              setNameAsked(false);
              edited();
            }}
            onNamed={() => {
              if (!nameTaken()) {
                shell.closeSheet();
                showPage();
                titleRef?.focus();
              }
            }}
            nameFault={nameFault()}
            onRename={rename}
            made={(notes() ?? []).filter((note) => note.template === savedName()).length}
            unsaved={unsaved()}
            onSave={pressSave}
            tags={() => (
              <TagEditor
                tags={tags()}
                own={tags()}
                known={knownTags()}
                editing={tagEditing()}
                onEditingChange={setTagEditing}
                onChange={(next) => {
                  setTags(next);
                  edited();
                }}
                onFind={shell.findTag}
              />
            )}
            rows={sheetRows()}
            lift={keyboard()}
            onClose={shell.closeSheet}
          />
        </Match>
        <Match when={shell.sheet() === "today" && editing()}>
          <TemplateToday
            source={joinTitle(title(), body())}
            tags={tags()}
            name={savedName()}
            notes={notes() ?? []}
            onClose={shell.closeSheet}
          />
        </Match>
      </Switch>
    </div>
  );
}
