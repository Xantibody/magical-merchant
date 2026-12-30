import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { page } from "vitest/browser";
import { render, screen, fireEvent, cleanup, waitFor, within } from "@solidjs/testing-library";
import { mockIPC, clearMocks } from "@tauri-apps/api/mocks";
import { flush } from "solid-js";
import type { JSX } from "@solidjs/web";
import { ShellProvider, useShell } from "../lib/shell";
import type { Shell } from "../lib/shell";
import UndoToast from "../components/UndoToast";
import { TestRouter } from "../test-router";
import FootSlot from "../test/foot-slot";
import ListSlot from "../test/list-slot";
import Templates from "./Templates";

// The reason for mockIPC rather than vi.mock is written in commands.test.ts
const DAILY = {
  filename: "daily.md",
  name: "daily",
  tags: ["daily"],
  preview: "Daily {{date}}",
};

/** What `list_templates` answers with. */
const listed: (typeof DAILY)[] = [];

interface SavedTemplate {
  filename: string;
  body: string;
  tags: string[];
}

const saved: SavedTemplate[] = [];
const deleted: string[] = [];
/** Set to make `delete_template` refuse the way core does, with `{ kind, message }`. */
let deleteRefusal: Error | undefined;
/** Every `delete_template` that was refused, by filename. */
const refusedDeletes: string[] = [];
/** Drafts as core keeps them, by filename. Seed one to open a template that has a draft. */
const drafts = new Map<string, { body: string; tags: string[] }>();
const discardedDrafts: string[] = [];
const renamed: { from: string; to: string }[] = [];
/** The notes on disk, by the template they came from. Only `template` is read here. */
const notes: { template?: string; filename?: string; time?: string; preview?: string }[] = [];

function mockCommands(): void {
  mockIPC((cmd, args) => {
    const filename = (args as { filename?: string }).filename ?? "";
    if (cmd === "list_templates") {
      return listed;
    }
    if (cmd === "read_template") {
      return { body: "# Daily {{date}}\n\n## メモ", tags: ["daily"] };
    }
    if (cmd === "save_template") {
      saved.push(args as unknown as SavedTemplate);
      drafts.delete(filename);
      return;
    }
    if (cmd === "delete_template") {
      if (deleteRefusal) {
        refusedDeletes.push(filename);
        throw deleteRefusal;
      }
      deleted.push(filename);
      drafts.delete(filename);
      return;
    }
    if (cmd === "list_notes") {
      return notes;
    }
    if (cmd === "count_tags") {
      return [{ tag: "work", notes: 2, entries: 1 }];
    }
    if (cmd === "rename_template") {
      const { from, to } = args as { from: string; to: string };
      renamed.push({ from, to });
      listed.splice(0, 1, { ...DAILY, filename: to, name: to.replace(/\.md$/u, "") });
      return;
    }
    if (cmd === "list_template_drafts") {
      return [...drafts.entries()].map(([file, draft]) => ({
        filename: file,
        name: file.replace(/\.md$/u, ""),
        tags: draft.tags,
        preview: draft.body.split("\n")[0].replace(/^#+\s*/u, ""),
      }));
    }
    if (cmd === "read_template_draft") {
      return drafts.get(filename) ?? null;
    }
    if (cmd === "save_template_draft") {
      const { body, tags } = args as unknown as SavedTemplate;
      drafts.set(filename, { body, tags });
      return true;
    }
    if (cmd === "discard_template_draft") {
      discardedDrafts.push(filename);
      drafts.delete(filename);
      return;
    }
    throw new Error(`unexpected command ${cmd}`);
  });
}

/** The shell the screen hands its way back to. AppLayout reads it in the app. */
let shell: Shell | undefined;

function CaptureShell(): JSX.Element {
  shell = useShell();
  return null;
}

function capturedShell(): Shell {
  if (!shell) {
    throw new Error("shell not captured");
  }
  return shell;
}

// AppLayout draws the toast and the row at the foot. The test should reach as far as reporting
// the discard, so it lines up the same parts
function renderTemplates() {
  return render(() => (
    <ShellProvider>
      <CaptureShell />
      <FootSlot />
      <ListSlot />
      <TestRouter screens={{ "/": Templates }} />
      <UndoToast />
    </ShellProvider>
  ));
}

function titleInput(): HTMLTextAreaElement {
  return screen.getByLabelText<HTMLTextAreaElement>("Note のタイトル");
}

function bodyInput(): HTMLTextAreaElement {
  return screen.getByLabelText<HTMLTextAreaElement>("本文");
}

/** The row of the list that holds this name. The same name can stand on the sheet too. */
function row(name: string): HTMLElement {
  const found = [...document.querySelectorAll<HTMLElement>(".list-scroll .record")].find((one) =>
    one.textContent?.startsWith(name),
  );
  if (!found) {
    throw new Error(`${name} is not in the list`);
  }
  return found;
}

const names = (): (string | null)[] =>
  [...document.querySelectorAll(".list-scroll .record")].map((one) => one.textContent);

/** Advance until the list has arrived and the first entry is open. */
async function openDaily() {
  const rendered = renderTemplates();
  fireEvent.click(await waitFor(() => row("daily")));
  await waitFor(() => expect(titleInput().value).toBe("Daily {{date}}"));
  return rendered;
}

/** The word at the page's foot that saves. It is there only while there is something to save. */
const saveWord = (): HTMLElement | null =>
  within(document.querySelector(".foot-slot") as HTMLElement).queryByRole("button", {
    name: "保存",
  });

function pressSave(): void {
  const word = saveWord();
  if (!word) {
    throw new Error("nothing to save");
  }
  fireEvent.click(word);
}

/** The word at the foot that makes one, the same one a list of Notes has. */
async function startNew(): Promise<HTMLInputElement> {
  renderTemplates();
  await waitFor(() => row("daily"));
  fireEvent.click(screen.getByRole("button", { name: "作る" }));
  return screen.findByLabelText<HTMLInputElement>("名前");
}

/** What the open template is besides its words, called up by the … at the foot. */
function openSheet(): Promise<HTMLElement> {
  fireEvent.click(screen.getByRole("button", { name: "このテンプレート" }));
  return screen.findByRole("dialog", { name: "このテンプレート" });
}

const sheet = (): HTMLElement | null => screen.queryByRole("dialog", { name: "このテンプレート" });

/** The open template's name, turned into a field. */
async function openName(): Promise<HTMLInputElement> {
  await openSheet();
  fireEvent.click(screen.getByRole("button", { name: "名前を変える" }));
  return screen.findByLabelText<HTMLInputElement>("名前");
}

/** Presses "delete" for as long as it takes. The timers have to be fake: the undo is timed too. */
async function holdDelete(): Promise<void> {
  await openSheet();
  const button = screen.getByRole("button", { name: /^削除/u });
  fireEvent(button, new PointerEvent("pointerdown", { pointerType: "mouse", bubbles: true }));
  await vi.advanceTimersByTimeAsync(950);
}

/** The note it would make now, raised over it. */
async function openToday(): Promise<HTMLElement> {
  await openSheet();
  fireEvent.click(screen.getByRole("button", { name: "今日作ると" }));
  return waitFor(() => {
    const found = document.querySelector<HTMLElement>(".note-peek");
    if (!found) {
      throw new Error("no note raised");
    }
    return found;
  });
}

function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

const discardedToast = (): HTMLElement | null =>
  screen.queryByText("保存していない変更を破棄しました");

function reset(): void {
  listed.splice(0, listed.length, DAILY);
  saved.length = 0;
  deleted.length = 0;
  deleteRefusal = undefined;
  refusedDeletes.length = 0;
  drafts.clear();
  discardedDrafts.length = 0;
  renamed.length = 0;
  notes.length = 0;
  shell = undefined;
  mockCommands();
}

function teardown(): void {
  clearMocks();
  cleanup();
  vi.useRealTimers();
  document.body.innerHTML = "";
}

describe("Templates", () => {
  beforeEach(async () => {
    reset();
    await page.viewport(390, 844);
  });

  afterEach(teardown);

  // Its tags, how many notes came from it and what it makes today are its sheet's to say
  it("lists the templates by their names alone", async () => {
    drafts.set("weekly.md", { body: "# 週次", tags: ["weekly"] });
    notes.push({ template: "daily", filename: "20260901_090000.md", preview: "Daily" });
    renderTemplates();

    await waitFor(() => expect(names()).toStrictEqual(["daily", "weekly 未保存"]));
  });

  it("says what there is to do while there is none", async () => {
    listed.length = 0;
    renderTemplates();

    await waitFor(() => expect(screen.getByText("テンプレートがありません")).toBeDefined());
  });

  // The page shows it exactly as written. If the variables were resolved here, an intended
  // correction would write a fixed date in
  it("shows the title and the body with their variables unresolved", async () => {
    await openDaily();

    expect(bodyInput().value).toBe("## メモ");
    expect(titleInput().value).toBe("Daily {{date}}");
  });

  it("goes on to the body from the title on Enter", async () => {
    await openDaily();
    titleInput().focus();

    fireEvent.keyDown(titleInput(), { key: "Enter" });

    expect(document.activeElement).toBe(bodyInput());
  });

  // The example block is never written into a note. Faint, it reads as a prompt, not content
  it("draws the lines of an example block faint", async () => {
    await openDaily();

    fireEvent.input(bodyInput(), {
      target: { value: "## 状況\n{{eg}}\n- 何があったか?\n\n## 次" },
    });

    await waitFor(() =>
      expect(
        [...document.querySelectorAll(".template-faint")].map((line) => line.textContent),
      ).toStrictEqual(["- 何があったか?"]),
    );
  });

  // The textarea's own placeholder is drawn in its transparent text colour
  it("says what the body is for while it is empty", async () => {
    await openDaily();

    fireEvent.input(bodyInput(), { target: { value: "" } });

    await waitFor(() =>
      expect(document.querySelector(".template-faint")?.textContent).toBe("テンプレートの本文…"),
    );
  });
});

/** Calls the variables up from the word at the foot. */
function callVars(): HTMLElement[] {
  fireEvent.click(screen.getByRole("button", { name: "変数" }));
  flush();
  return screen.getAllByRole("option");
}

/** The one with this name, pressed as a finger does: the field takes the press down. */
function pick(name: string): void {
  const option = callVars().find((one) => one.textContent?.startsWith(name));
  if (!option) {
    throw new Error(`${name} is not offered`);
  }
  fireEvent.mouseDown(option);
}

/** Type `{{` at the end of the body, the way a person would. */
async function typeBraces(): Promise<HTMLTextAreaElement> {
  const body = bodyInput();
  body.focus();
  fireEvent.input(body, { target: { value: "前回: {{" } });
  await screen.findByRole("listbox");
  return body;
}

describe("Templates › 変数", () => {
  beforeEach(async () => {
    reset();
    await page.viewport(390, 844);
  });

  afterEach(teardown);

  it("says what each becomes today, or what happens to its line", async () => {
    await openDaily();

    const offered = callVars().map((one) => one.textContent);

    expect(offered[0]).toBe(`日付 ${todayIso()}`);
    expect(offered[1]).toBe(`年月 ${todayIso().slice(0, 7)}`);
    expect(offered.slice(4)).toStrictEqual([
      "前回の Note なければ行ごと消える",
      "記入例 Note には残らない",
    ]);
  });

  it("puts a variable where the cursor is", async () => {
    await openDaily();
    bodyInput().focus();
    bodyInput().setSelectionRange(2, 2);

    pick("日付");

    await waitFor(() => expect(bodyInput().value).toBe("##{{date}} メモ"));
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  // A variable goes into the field touched last. Dropping into the body while the title is
  // being typed would leave no way to put a variable in the title
  it("puts a variable into the title while the title has the focus", async () => {
    await openDaily();
    titleInput().focus();
    titleInput().setSelectionRange(0, 0);
    flush();

    pick("日付");

    await waitFor(() => expect(titleInput().value).toBe("{{date}}Daily {{date}}"));
  });

  // Come back to the body and the insertion target returns to the body too
  it("goes back to the body once the body has the focus again", async () => {
    await openDaily();
    titleInput().focus();
    flush();
    bodyInput().focus();
    bodyInput().setSelectionRange(2, 2);
    flush();

    pick("日付");

    await waitFor(() => expect(bodyInput().value).toBe("##{{date}} メモ"));
  });

  // Nothing has the caret right after opening. The keys of the list are the field's to take
  it("gives the body the caret when no field has it", async () => {
    await openDaily();

    callVars();

    expect(document.activeElement).toBe(bodyInput());
  });

  it("goes when the field it is for is left", async () => {
    await openDaily();
    callVars();

    bodyInput().blur();

    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
  });

  it("offers the variables once {{ is typed, and puts the one picked in its place", async () => {
    await openDaily();
    const body = await typeBraces();

    fireEvent.keyDown(body, { key: "ArrowDown" });
    fireEvent.keyDown(body, { key: "ArrowDown" });
    fireEvent.keyDown(body, { key: "Enter" });

    await waitFor(() => expect(body.value).toBe("前回: {{time}}"));
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("wraps around at the ends of the list", async () => {
    await openDaily();
    const body = await typeBraces();

    fireEvent.keyDown(body, { key: "ArrowUp" });
    fireEvent.keyDown(body, { key: "Enter" });

    await waitFor(() => expect(body.value).toBe("前回: {{eg}}"));
  });

  // The Enter that commits a conversion belongs to the IME (#102)
  it("leaves the Enter that ends an IME conversion alone", async () => {
    await openDaily();
    const body = await typeBraces();

    fireEvent.keyDown(body, { key: "Enter", isComposing: true });

    expect(body.value).toBe("前回: {{");
    expect(screen.getByRole("listbox")).toBeDefined();
  });

  it("closes the suggestions on Escape", async () => {
    await openDaily();
    const body = await typeBraces();

    fireEvent.keyDown(body, { key: "Escape" });

    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    expect(body.value).toBe("前回: {{");
  });
});

describe("Templates › 今日作ると", () => {
  beforeEach(async () => {
    reset();
    await page.viewport(390, 844);
  });

  afterEach(teardown);

  // Whether a variable is written right is seen here, before the template is saved
  it("raises the note it would make, title, tags and body", async () => {
    await openDaily();
    fireEvent.input(bodyInput(), { target: { value: "## {{date}} のメモ\n\n- 洗濯" } });

    const note = await openToday();

    expect(note.querySelector(".note-peek-title")?.textContent).toBe(`Daily ${todayIso()}`);
    expect(note.querySelector(".note-peek-tags")?.textContent).toBe("#daily");
    await waitFor(() =>
      expect(note.querySelector(".markdown-preview h2")?.textContent).toBe(`${todayIso()} のメモ`),
    );
    expect(note.querySelector("li")?.textContent).toBe("洗濯");
  });

  it("links the note made from it last where the body asks for it", async () => {
    notes.push(
      {
        template: "daily",
        filename: "20260924_090000.md",
        time: "2026-09-24T09:00:00+09:00",
        preview: "Daily 2026-09-24",
      },
      {
        template: "daily",
        filename: "20260923_090000.md",
        time: "2026-09-23T09:00:00+09:00",
        preview: "Daily 2026-09-23",
      },
    );
    await openDaily();
    fireEvent.input(bodyInput(), { target: { value: "前回: {{prev}}" } });

    const note = await openToday();

    await waitFor(() =>
      expect(note.querySelector(".markdown-preview a")?.textContent).toBe("Daily 2026-09-24"),
    );
  });

  // Core drops the line on creation when there is nothing to link to, and the example always
  it("leaves out what is not written into the note", async () => {
    await openDaily();
    fireEvent.input(bodyInput(), {
      target: { value: "上\n\n前回: {{prev}}\n\n{{eg}}\n何があったか?\n\n下" },
    });

    const note = await openToday();

    await waitFor(() =>
      expect(
        [...note.querySelectorAll(".markdown-preview p")].map((line) => line.textContent),
      ).toStrictEqual(["上", "下"]),
    );
  });
});

describe("Templates › タグ", () => {
  beforeEach(async () => {
    reset();
    await page.viewport(390, 844);
  });

  afterEach(teardown);

  async function editTags(): Promise<HTMLInputElement> {
    await openSheet();
    fireEvent.click(screen.getByRole("button", { name: "タグを足す" }));
    return screen.findByRole<HTMLInputElement>("textbox", { name: "タグを足す" });
  }

  it("offers the month and the day before the tags already in use", async () => {
    await openDaily();

    await editTags();

    const offered = await screen.findAllByRole("option");
    expect(offered.map((option) => option.textContent)).toStrictEqual([
      "#{{date:YYYY-MM}}",
      "#{{date}}",
      "#work",
    ]);
  });

  it("saves the tag added with the template, not before", async () => {
    await openDaily();
    await editTags();

    fireEvent.click(await screen.findByRole("option", { name: "#{{date:YYYY-MM}}" }));
    await waitFor(() => expect(saveWord()).not.toBeNull());
    expect(saved).toHaveLength(0);
    fireEvent.keyDown(document.body, { key: "s", metaKey: true });

    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].tags).toStrictEqual(["daily", "{{date:YYYY-MM}}"]);
  });

  it("takes a tag off through its ×", async () => {
    await openDaily();
    await editTags();

    fireEvent.click(screen.getByRole("button", { name: "タグ daily を外す" }));

    await waitFor(() => expect(screen.queryByRole("button", { name: "#daily" })).toBeNull());
    expect(saveWord()).not.toBeNull();
  });
});

describe("Templates › 名前", () => {
  beforeEach(async () => {
    reset();
    await page.viewport(390, 844);
  });

  afterEach(teardown);

  it("says how many notes lose their link before renaming", async () => {
    notes.push(
      { template: "daily", filename: "20260901_090000.md", preview: "Daily" },
      { template: "daily", filename: "20260902_090000.md", preview: "Daily" },
      { template: "weekly", filename: "20260903_090000.md", preview: "Weekly" },
      { filename: "20260904_090000.md", preview: "Plain" },
    );
    await openDaily();

    await openName();

    await waitFor(() =>
      expect(
        screen.getByText(
          "このテンプレートから作った 2 件の Note との紐付けが切れます。Note 自体は残ります。",
        ),
      ).toBeDefined(),
    );
  });

  it("says so when no note came from the template yet", async () => {
    await openDaily();

    await openName();

    expect(screen.getByText("このテンプレートから作った Note はまだありません。")).toBeDefined();
  });

  it("renames on Enter and says so", async () => {
    await openDaily();
    const input = await openName();
    await waitFor(() => expect(document.activeElement).toBe(input));

    fireEvent.input(input, { target: { value: "diary" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => expect(renamed).toStrictEqual([{ from: "daily.md", to: "diary.md" }]));
    await waitFor(() => expect(screen.getByText("名前を「diary」に変更しました")).toBeDefined());
    await waitFor(() =>
      expect(within(sheet() as HTMLElement).getByRole("heading").textContent).toBe("diary"),
    );
  });

  // The page behind keeps what was being written: a rename is not a change of template
  it("keeps the edit in progress over a rename", async () => {
    await openDaily();
    fireEvent.input(bodyInput(), { target: { value: "書きかけ" } });
    const input = await openName();

    fireEvent.input(input, { target: { value: "diary" } });
    fireEvent.click(screen.getByRole("button", { name: "名前を変える" }));

    await waitFor(() => expect(renamed).toHaveLength(1));
    await waitFor(() => expect(drafts.get("diary.md")?.body).toBe("# Daily {{date}}\n\n書きかけ"));
    expect(bodyInput().value).toBe("書きかけ");
  });

  // The Enter that commits a conversion belongs to the IME (#102)
  it("does not rename on the Enter that ends an IME conversion", async () => {
    await openDaily();
    const input = await openName();

    fireEvent.input(input, { target: { value: "日記" } });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });

    expect(renamed).toHaveLength(0);
  });

  it("refuses to rename to nothing", async () => {
    await openDaily();
    const input = await openName();

    fireEvent.input(input, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "名前を変える" }));

    await waitFor(() => expect(screen.getByText("名前を入れてください")).toBeDefined());
    expect(renamed).toHaveLength(0);
  });

  // Renaming onto another template's name would replace that template
  it("refuses to rename onto a name in use", async () => {
    drafts.set("weekly.md", { body: "# 週次", tags: [] });
    await openDaily();
    const input = await openName();

    fireEvent.input(input, { target: { value: "weekly" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => expect(screen.getByText("同じ名前のテンプレートがあります")).toBeDefined());
    expect(renamed).toHaveLength(0);
  });

  it("puts the name back on Escape, and keeps the sheet", async () => {
    await openDaily();
    const input = await openName();
    fireEvent.input(input, { target: { value: "diary" } });

    fireEvent.keyDown(input, { key: "Escape" });

    await waitFor(() => expect(screen.queryByLabelText("名前")).toBeNull());
    expect(within(sheet() as HTMLElement).getByRole("heading").textContent).toBe("daily");
  });
});

describe("Templates › 新しいテンプレート", () => {
  beforeEach(async () => {
    reset();
    await page.viewport(390, 844);
  });

  afterEach(teardown);

  // Nothing can be saved until the name is settled. Take the user there first
  it("asks for the name first, with the caret in it", async () => {
    const name = await startNew();

    await waitFor(() => expect(document.activeElement).toBe(name));
  });

  it("goes on to the title once the name is given", async () => {
    const name = await startNew();
    fireEvent.input(name, { target: { value: "weekly" } });

    fireEvent.keyDown(name, { key: "Enter" });

    await waitFor(() => expect(sheet()).toBeNull());
    expect(document.activeElement).toBe(titleInput());
  });

  it("writes a new template under the name that was typed", async () => {
    const name = await startNew();
    fireEvent.input(name, { target: { value: "weekly" } });
    fireEvent.keyDown(name, { key: "Enter" });
    fireEvent.input(titleInput(), { target: { value: "週次 {{date}}" } });
    pressSave();

    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].filename).toBe("weekly.md");
    // What is saved is exactly what was written. Resolving is the job of the core that makes the note
    expect(saved[0].body).toBe("# 週次 {{date}}\n");
    await waitFor(() => expect(saveWord()).toBeNull());
  });

  // The sheet stands over the row that saves the page, so it has the word too
  it("saves an empty one from the sheet", async () => {
    const name = await startNew();
    fireEvent.input(name, { target: { value: "weekly" } });

    fireEvent.click(
      within(sheet() as HTMLElement).getByRole<HTMLButtonElement>("button", { name: "保存" }),
    );

    await waitFor(() => expect(saved).toHaveLength(1));
    expect(sheet()).toBeNull();
  });

  // A word that did nothing would not say why. Pressed, it asks for what is missing
  it("asks for a name when one without it is saved", async () => {
    await startNew();
    capturedShell().closeSheet();
    fireEvent.input(titleInput(), { target: { value: "週次" } });

    pressSave();

    await waitFor(() =>
      expect(
        screen.getByText("名前を入れると保存できます。名前は Note との紐付けに使われます"),
      ).toBeDefined(),
    );
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("名前")));
    expect(saved).toHaveLength(0);
  });

  // Saving under the same name would silently overwrite the template that already exists
  it("refuses to save onto an existing name", async () => {
    const name = await startNew();
    fireEvent.input(name, { target: { value: "daily" } });

    await waitFor(() => expect(screen.getByText("同じ名前のテンプレートがあります")).toBeDefined());
    fireEvent.keyDown(document.body, { key: "s", metaKey: true });

    expect(saved).toHaveLength(0);
    expect(sheet()).not.toBeNull();
  });

  it("keeps a new template as a draft under the name typed", async () => {
    const name = await startNew();
    fireEvent.input(name, { target: { value: "weekly" } });
    fireEvent.input(titleInput(), { target: { value: "週次" } });

    await waitFor(() => expect(drafts.get("weekly.md")?.body).toBe("# 週次\n"));
    expect(saved).toHaveLength(0);
  });

  // Every keystroke of the name would otherwise leave a draft behind under each prefix
  it("moves a new template's draft when its name changes", async () => {
    const name = await startNew();
    fireEvent.input(name, { target: { value: "week" } });
    await waitFor(() => expect(drafts.has("week.md")).toBe(true));

    fireEvent.input(name, { target: { value: "weekly" } });

    await waitFor(() => expect(drafts.has("weekly.md")).toBe(true));
    expect(drafts.has("week.md")).toBe(false);
  });

  // With no name there is no draft to keep it in, so what was written goes, with a way back
  it("offers back what was written under no name", async () => {
    await startNew();
    capturedShell().closeSheet();
    fireEvent.input(titleInput(), { target: { value: "週次" } });

    capturedShell().headerBack()?.();
    await waitFor(() => expect(discardedToast()).not.toBeNull());
    fireEvent.click(screen.getByText("元に戻す"));

    await waitFor(() => expect(titleInput().value).toBe("週次"));
  });

  it("opens a template never saved where it was left", async () => {
    drafts.set("weekly.md", { body: "# 週次", tags: [] });
    renderTemplates();

    fireEvent.click(await waitFor(() => row("weekly")));

    await waitFor(() => expect(titleInput().value).toBe("週次"));
    expect(saveWord()).not.toBeNull();
  });
});

describe("Templates › 保存と下書き", () => {
  beforeEach(async () => {
    reset();
    await page.viewport(390, 844);
  });

  afterEach(teardown);

  // The word is what says that something is not saved yet, and nothing else does
  it("has the word that saves only while there is something to save", async () => {
    await openDaily();
    expect(saveWord()).toBeNull();

    fireEvent.input(bodyInput(), { target: { value: "直した" } });
    await waitFor(() => expect(saveWord()).not.toBeNull());
    pressSave();

    await waitFor(() => expect(saved).toHaveLength(1));
    await waitFor(() => expect(saveWord()).toBeNull());
  });

  // A template left half-written breaks the notes made from it as well. A shape that is
  // still being typed never goes out to disk
  it("writes nothing until save is pressed", async () => {
    await openDaily();

    fireEvent.input(bodyInput(), { target: { value: "書きかけ" } });

    await waitFor(() => expect(drafts.has("daily.md")).toBe(true));
    expect(saved).toHaveLength(0);
  });

  it("saves on ⌘S while the body is being written", async () => {
    await openDaily();

    fireEvent.input(bodyInput(), { target: { value: "直した" } });
    fireEvent.keyDown(bodyInput(), { key: "s", metaKey: true });

    await waitFor(() => expect(saved).toHaveLength(1));
  });

  // ⌘⇧S is the app-wide "sync now". If a save ran here too, one press meant as a sync would
  // send half-written text out to disk
  it("leaves ⌘⇧S to the sync shortcut", async () => {
    await openDaily();

    fireEvent.input(bodyInput(), { target: { value: "書きかけ" } });
    fireEvent.keyDown(bodyInput(), { key: "S", metaKey: true, shiftKey: true });

    expect(saved).toHaveLength(0);
  });

  it("opens a template with its draft in place of the saved text", async () => {
    drafts.set("daily.md", { body: "# Daily {{date}}\n\n書きかけ", tags: ["daily"] });
    await openDaily();

    await waitFor(() => expect(bodyInput().value).toBe("書きかけ"));
    expect(saveWord()).not.toBeNull();
  });

  it("offers to discard only while there is something unsaved", async () => {
    await openDaily();

    await openSheet();

    expect(screen.queryByText("保存していない変更を破棄")).toBeNull();
  });

  it("discards the draft back to the saved template, and can put it back", async () => {
    await openDaily();
    fireEvent.input(bodyInput(), { target: { value: "書きかけ" } });
    await waitFor(() => expect(drafts.has("daily.md")).toBe(true));

    await openSheet();
    fireEvent.click(screen.getByText("保存していない変更を破棄"));

    await waitFor(() => expect(bodyInput().value).toBe("## メモ"));
    await waitFor(() => expect(drafts.has("daily.md")).toBe(false));
    await waitFor(() => expect(discardedToast()).not.toBeNull());

    fireEvent.click(screen.getByText("元に戻す"));

    await waitFor(() => expect(bodyInput().value).toBe("書きかけ"));
    await waitFor(() => expect(drafts.get("daily.md")?.body).toBe("# Daily {{date}}\n\n書きかけ"));
  });
});

describe("Templates › 削除", () => {
  beforeEach(async () => {
    reset();
    await page.viewport(390, 844);
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  afterEach(teardown);

  // The delete is a 5-second tombstone. Each test runs the grace out (or undoes it) while
  // its own IPC mock is still in place: a timer left behind fires into the next file's run
  it("deletes once held, after the undo window", async () => {
    await openDaily();

    await holdDelete();

    await waitFor(() => expect(screen.getByText("テンプレートを削除しました")).toBeDefined());
    expect(names()).toStrictEqual([]);
    expect(deleted).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(5000);
    expect(deleted).toStrictEqual(["daily.md"]);
  });

  it("keeps the template when undo is pressed in time", async () => {
    await openDaily();

    await holdDelete();
    await waitFor(() => expect(names()).toStrictEqual([]));
    fireEvent.click(screen.getByRole("button", { name: "元に戻す" }));

    await waitFor(() => expect(names()).toStrictEqual(["daily"]));
    await vi.advanceTimersByTimeAsync(5000);
    expect(deleted).toHaveLength(0);
  });

  // Kept hidden, a template still on disk would read as deleted until the screen is left
  it("brings the row back and says so when the delete is refused", async () => {
    deleteRefusal = Object.assign(new Error("template not found"), { kind: "missing" });
    await openDaily();

    await holdDelete();
    await waitFor(() => expect(screen.getByText("テンプレートを削除しました")).toBeDefined());
    await vi.advanceTimersByTimeAsync(5000);

    await waitFor(() => expect(screen.getByText("「daily」を削除できませんでした")).toBeDefined());
    expect(refusedDeletes).toStrictEqual(["daily.md"]);
    expect(names()).toStrictEqual(["daily"]);
  });
});

/** Where the text inside a field starts, on the screen. */
function textLeft(el: HTMLElement): number {
  return el.getBoundingClientRect().left + Number.parseFloat(getComputedStyle(el).paddingLeft);
}

/** A wide window shows the template alone, as it does a note. */
describe("Templates on a wide window", () => {
  beforeAll(async () => {
    await import("../index.css");
  });

  beforeEach(async () => {
    reset();
    await page.viewport(1280, 800);
  });

  afterEach(teardown);

  async function openFirst(): Promise<void> {
    renderTemplates();
    await waitFor(() => expect(titleInput().value).toBe("Daily {{date}}"));
  }

  // There is no list beside the page to choose from
  it("opens the first template by itself, with no list on the page", async () => {
    await openFirst();

    expect(document.querySelector(".workspace .list-pane")).toBeNull();
    expect(names()).toStrictEqual(["daily"]);
  });

  it("puts the called list away once a template is chosen", async () => {
    drafts.set("weekly.md", { body: "# 週次", tags: [] });
    await openFirst();
    capturedShell().openSheet("places");

    fireEvent.click(row("weekly"));

    await waitFor(() => expect(titleInput().value).toBe("週次"));
    expect(capturedShell().sheet()).toBeNull();
  });

  it("steps to the next template on Down, from the list", async () => {
    drafts.set("weekly.md", { body: "# 週次", tags: [] });
    await openFirst();
    row("daily").focus();

    fireEvent.keyDown(row("daily"), { key: "ArrowDown" });

    await waitFor(() => expect(titleInput().value).toBe("週次"));
    expect(document.activeElement).toBe(row("weekly"));
  });

  it("goes on with the next template once one is deleted", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    drafts.set("weekly.md", { body: "# 週次", tags: [] });
    await openFirst();

    await holdDelete();

    await waitFor(() => expect(titleInput().value).toBe("週次"));
    await vi.advanceTimersByTimeAsync(5000);
    expect(deleted).toStrictEqual(["daily.md"]);
  });

  it("calls the sheet up and puts it away on ⌘.", async () => {
    await openFirst();

    fireEvent.keyDown(document.body, { key: ".", metaKey: true });
    await waitFor(() => expect(sheet()).not.toBeNull());
    fireEvent.keyDown(document.body, { key: ".", metaKey: true });

    await waitFor(() => expect(sheet()).toBeNull());
  });

  it("sets the title as one line over the body's column, where a note has them", async () => {
    await openFirst();

    expect(titleInput().getBoundingClientRect().height).toBeLessThan(60);
    expect(textLeft(titleInput())).toBeCloseTo((1280 - 640) / 2, 0);
    expect(textLeft(bodyInput())).toBeCloseTo(textLeft(titleInput()), 0);
  });

  // The field lies over the layer that is drawn, letter for letter, however long the text is. A
  // last line with nothing on it yet once came out a line short
  it("scrolls the page, never the field", async () => {
    await openFirst();

    fireEvent.input(bodyInput(), { target: { value: "行\n".repeat(80) } });
    flush();

    const drawn = document.querySelector(".template-body-drawn") as HTMLElement;
    expect(bodyInput().scrollHeight).toBeLessThanOrEqual(bodyInput().clientHeight);
    expect(bodyInput().getBoundingClientRect().height).toBe(drawn.getBoundingClientRect().height);
  });

  // The template is all there is, so there is no level to go back down to
  it("hands the shell no way back", async () => {
    await openFirst();

    expect(capturedShell().headerBack()).toBeNull();
    expect(capturedShell().backStage()).toBeNull();
  });
});

/** On a phone an open template is a level over the list. */
describe("Templates on a phone", () => {
  beforeAll(async () => {
    await import("../index.css");
  });

  beforeEach(async () => {
    reset();
    await page.viewport(390, 844);
  });

  afterEach(teardown);

  // An open template is a level over the list, as a note is: the word at the foot and a stroke
  // to the right both come from what the screen hands the shell
  it("hands the shell a way back once a template is open", async () => {
    renderTemplates();
    await waitFor(() => row("daily"));
    expect(capturedShell().headerBack()).toBeNull();
    expect(capturedShell().backStage()).toBeNull();

    fireEvent.click(row("daily"));

    await waitFor(() => expect(capturedShell().headerBack()).not.toBeNull());
    expect(capturedShell().backStage()).not.toBeNull();
  });

  // Leaving keeps the edit as a draft. The template itself is untouched until save
  it("goes back to the list, keeping the edit as a draft", async () => {
    const { container } = await openDaily();
    const root = container.querySelector(".templates") as HTMLElement;
    expect(root.classList.contains("workspace--detail")).toBe(true);
    fireEvent.input(bodyInput(), { target: { value: "書きかけ" } });

    capturedShell().headerBack()?.();

    await waitFor(() => expect(root.classList.contains("workspace--detail")).toBe(false));
    expect(capturedShell().headerBack()).toBeNull();
    await waitFor(() => expect(drafts.get("daily.md")?.body).toBe("# Daily {{date}}\n\n書きかけ"));
    await waitFor(() => expect(names()).toStrictEqual(["daily 未保存"]));
    expect(saved).toHaveLength(0);
    expect(discardedToast()).toBeNull();
  });

  // What was open stays mounted, and must lie nowhere on the list
  it("leaves nothing of the page under the list once it is left", async () => {
    const { container } = await openDaily();

    capturedShell().headerBack()?.();

    await waitFor(() => expect(container.querySelector(".detail-pane")?.clientHeight).toBe(0));
    expect(screen.getByRole("button", { name: "作る" })).toBeDefined();
  });

  // The list has the sheet too, and nothing of the page under it: the title cannot take the caret
  // until the page is up
  it("goes on to the page once a draft asked about on the list has its name", async () => {
    drafts.set("weekly.md", { body: "# 週次", tags: [] });
    const { container } = renderTemplates();
    const asked = await waitFor(() => row("weekly"));
    asked.dispatchEvent(new CustomEvent("palm:ask"));
    const name = await screen.findByLabelText<HTMLInputElement>("名前");
    await waitFor(() => expect(titleInput().value).toBe("週次"));

    fireEvent.keyDown(name, { key: "Enter" });

    await waitFor(() => expect(sheet()).toBeNull());
    expect(container.querySelector(".workspace--detail")).not.toBeNull();
    expect(document.activeElement).toBe(titleInput());
  });

  // The words are not on the screen there, so nothing would say that they went with the name
  it("keeps a draft whose name is cleared on the list under the name it had", async () => {
    drafts.set("weekly.md", { body: "# 週次", tags: [] });
    renderTemplates();
    const asked = await waitFor(() => row("weekly"));
    asked.dispatchEvent(new CustomEvent("palm:ask"));
    const name = await screen.findByLabelText<HTMLInputElement>("名前");
    await waitFor(() => expect(titleInput().value).toBe("週次"));

    fireEvent.input(name, { target: { value: "" } });
    capturedShell().closeSheet();

    // Written again as the page has it, which ends the title's line
    await waitFor(() => expect(drafts.get("weekly.md")?.body).toBe("# 週次\n"));
    expect(names()).toStrictEqual(["daily", "weekly 未保存"]);
    fireEvent.click(row("daily"));
    await waitFor(() => expect(titleInput().value).toBe("Daily {{date}}"));
    expect(discardedToast()).toBeNull();
    expect(discardedDrafts).toHaveLength(0);
  });

  // The stroke moves the template and shows the list through under it
  it("slides the template over the list", async () => {
    const { container } = await openDaily();
    const root = container.querySelector(".templates") as HTMLElement;

    const stage = capturedShell().backStage()?.();

    expect(stage?.page).toBe(container.querySelector(".detail-pane"));
    expect(stage?.under).toBe(container.querySelector(".list-pane"));
    expect(root.classList.contains("workspace--peek")).toBe(true);
  });

  it("goes back to the list on a slide that commits, keeping the edit as a draft", async () => {
    const { container } = await openDaily();
    const root = container.querySelector(".templates") as HTMLElement;
    fireEvent.input(bodyInput(), { target: { value: "書きかけ" } });
    const stage = capturedShell().backStage()?.();

    stage?.done(true);

    await waitFor(() => expect(root.classList.contains("workspace--detail")).toBe(false));
    expect(root.classList.contains("workspace--peek")).toBe(false);
    expect(capturedShell().headerBack()).toBeNull();
    await waitFor(() => expect(drafts.get("daily.md")?.body).toBe("# Daily {{date}}\n\n書きかけ"));
    expect(saved).toHaveLength(0);
  });

  it("stays on the template when the slide falls back", async () => {
    const { container } = await openDaily();
    const root = container.querySelector(".templates") as HTMLElement;
    const stage = capturedShell().backStage()?.();

    stage?.done(false);

    expect(root.classList.contains("workspace--peek")).toBe(false);
    expect(root.classList.contains("workspace--detail")).toBe(true);
    expect(capturedShell().headerBack()).not.toBeNull();
  });
});
