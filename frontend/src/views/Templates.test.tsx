import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, onTestFinished } from "vitest";
import { page } from "vitest/browser";
import { render, screen, fireEvent, cleanup, waitFor } from "@solidjs/testing-library";
import { mockIPC, clearMocks } from "@tauri-apps/api/mocks";
import type { JSX } from "@solidjs/web";
import { ShellProvider, useShell } from "../lib/shell";
import type { Shell } from "../lib/shell";
import UndoToast from "../components/UndoToast";
import { TestRouter } from "../test-router";
import FootSlot from "../test/foot-slot";
import Templates from "./Templates";

// The reason for mockIPC rather than vi.mock is written in commands.test.ts
const DAILY = {
  filename: "daily.md",
  name: "daily",
  tags: ["daily"],
  preview: "Daily {{date}}",
};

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
/** Rejections no one caught, while a test listens for them. */
const uncaught: unknown[] = [];

/**
 * The event is the proof that no one caught the rejection. preventDefault keeps it from
 * reaching the runner as an error of its own.
 */
function holdUncaught(event: PromiseRejectionEvent): void {
  event.preventDefault();
  uncaught.push(event.reason);
}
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
      return [DAILY];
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
    if (cmd === "rename_template") {
      renamed.push(args as { from: string; to: string });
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

// AppLayout draws the toast. The test should reach as far as reporting the discard, so it
// lines up the same pair
function renderTemplates() {
  return render(() => (
    <ShellProvider>
      <CaptureShell />
      <FootSlot />
      <TestRouter screens={{ "/": Templates }} />
      <UndoToast />
    </ShellProvider>
  ));
}

/** Advance until the list has arrived and the first entry is open. */
async function openDaily() {
  const rendered = renderTemplates();
  await waitFor(() => expect(screen.getByText("daily")).toBeDefined());
  fireEvent.click(screen.getByText("daily"));
  await waitFor(() =>
    expect(screen.getByLabelText<HTMLInputElement>("Note のタイトル").value).toBe("Daily {{date}}"),
  );
  return rendered;
}

function saveButton(): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>("button", { name: "保存" });
}

/** The word at the foot that makes one, the same one a list of Notes has. */
function newTemplate(): HTMLElement {
  return screen.getByRole("button", { name: "作る" });
}

function bodyInput(container: HTMLElement): HTMLTextAreaElement {
  const el = container.querySelector<HTMLTextAreaElement>(".templates-body-input");
  if (!el) {
    throw new Error("templates-body-input not found");
  }
  return el;
}

function listPane(container: HTMLElement): HTMLElement {
  const el = container.querySelector<HTMLElement>(".list-pane");
  if (!el) {
    throw new Error("list-pane not found");
  }
  return el;
}

/** The insert button over the body. Only a wide screen shows it, so it is found by class. */
function insertButton(container: HTMLElement): HTMLButtonElement {
  const el = container.querySelector<HTMLButtonElement>(".templates-insert-button");
  if (!el) {
    throw new Error("templates-insert-button not found");
  }
  return el;
}

/** Open the ⋯ menu of the template being edited. */
function openMenu(): void {
  fireEvent.click(screen.getByLabelText("その他の操作"));
}

/** Where the text inside a field starts, on the screen. */
function textLeft(el: HTMLElement): number {
  return el.getBoundingClientRect().left + Number.parseFloat(getComputedStyle(el).paddingLeft);
}

describe("Templates", () => {
  beforeEach(() => {
    saved.length = 0;
    deleted.length = 0;
    deleteRefusal = undefined;
    refusedDeletes.length = 0;
    uncaught.length = 0;
    drafts.clear();
    discardedDrafts.length = 0;
    renamed.length = 0;
    notes.length = 0;
    mockCommands();
  });

  afterEach(() => {
    clearMocks();
    cleanup();
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  // A row says what pressing "create" makes today, not how the definition is spelled
  it("lists each template with the title it makes today", async () => {
    const { container } = renderTemplates();
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

    await waitFor(() => expect(screen.getByText("daily")).toBeDefined());
    const meta = container.querySelector(".list-row .list-row-meta");

    expect(meta?.textContent).toBe(`Daily ${today}`);
  });

  // Tags on the row squeezed the name. They are read under the automatic tags once opened
  it("keeps tags off the list rows", async () => {
    const { container } = renderTemplates();

    await waitFor(() => expect(screen.getByText("daily")).toBeDefined());

    expect(listPane(container).querySelector(".tag-badge")).toBeNull();
  });

  // The edit screen shows it exactly as written. If the variables were resolved here, an
  // intended correction would write a fixed date in
  it("shows the body with its variables unresolved", async () => {
    const { container } = await openDaily();

    expect(bodyInput(container).value).toBe("## メモ");
    expect(screen.getByLabelText<HTMLInputElement>("Note のタイトル").value).toBe("Daily {{date}}");
  });

  it("puts a variable where the cursor is", async () => {
    const { container } = await openDaily();
    const body = bodyInput(container);
    body.setSelectionRange(2, 2);

    fireEvent.click(screen.getByText("日付"));

    await waitFor(() => expect(body.value).toBe("##{{date}} メモ"));
  });

  // A variable goes into the field touched last. Dropping into the body while the title is
  // being typed would leave no way to put a variable in the title
  it("puts a variable into the title while the title has the focus", async () => {
    await openDaily();
    const title = screen.getByLabelText<HTMLInputElement>("Note のタイトル");
    fireEvent.focus(title);
    title.setSelectionRange(0, 0);

    fireEvent.click(screen.getByText("日付"));

    await waitFor(() => expect(title.value).toBe("{{date}}Daily {{date}}"));
  });

  it("puts a variable into the tag field while the tag field has the focus", async () => {
    const { container } = await openDaily();
    const tagInput = screen.getByLabelText<HTMLInputElement>("タグを追加");
    fireEvent.focus(tagInput);

    fireEvent.click(screen.getByText("日付"));

    await waitFor(() => expect(tagInput.value).toBe("{{date}}"));
    expect(bodyInput(container).value).toBe("## メモ");
  });

  // Come back to the body and the insertion target returns to the body too
  it("goes back to the body once the body has the focus again", async () => {
    const { container } = await openDaily();
    const body = bodyInput(container);
    fireEvent.focus(screen.getByLabelText("Note のタイトル"));
    fireEvent.focus(body);
    body.setSelectionRange(2, 2);

    fireEvent.click(screen.getByText("日付"));

    await waitFor(() => expect(body.value).toBe("##{{date}} メモ"));
  });

  // "This is what it becomes made today". Whether a variable is written right is seen here
  it("previews the title as it will be written today", async () => {
    const { container } = await openDaily();
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

    const preview = container.querySelector(".templates-preview");

    expect(preview?.textContent).toContain(`Daily ${today}`);
  });

  // Without seeing the body too, there is no way to check that a line with a variable comes out as intended
  it("previews the body as it will be written today", async () => {
    const { container } = await openDaily();
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

    fireEvent.input(bodyInput(container), { target: { value: "## {{date}} のメモ\n- [ ] 洗濯" } });

    await waitFor(() =>
      expect(container.querySelector(".templates-preview-body h2")?.textContent).toBe(
        `${today} のメモ`,
      ),
    );
    expect(container.querySelector(".templates-preview-task")?.textContent).toBe("洗濯");
  });

  it("links the previous note where the body asks for it", async () => {
    notes.push({
      template: "daily",
      filename: "20260924_090000.md",
      time: "2026-09-24T09:00:00+09:00",
      preview: "Daily 2026-09-24",
    });
    const { container } = await openDaily();

    fireEvent.input(bodyInput(container), { target: { value: "前回: {{prev}}" } });

    await waitFor(() =>
      expect(container.querySelector(".templates-preview-prev")?.textContent).toBe(
        "Daily 2026-09-24",
      ),
    );
    expect(screen.getByText("「前回」は Daily 2026-09-24 へのリンクになります")).toBeDefined();
  });

  // Core drops the line on creation when there is nothing to link to; the preview shows that
  it("leaves out the previous-note line while there is no previous note", async () => {
    const { container } = await openDaily();

    fireEvent.input(bodyInput(container), { target: { value: "上\n前回: {{prev}}" } });

    await waitFor(() =>
      expect(screen.getByText("前回の Note がまだないので「前回」の行は省かれます")).toBeDefined(),
    );
    expect(container.querySelector(".templates-preview-paragraph")?.textContent).toBe("上");
    expect(container.querySelectorAll(".templates-preview-paragraph")).toHaveLength(1);
  });

  it("says how many example lines stay out of the note", async () => {
    const { container } = await openDaily();

    fireEvent.input(bodyInput(container), {
      target: { value: "## 状況\n{{eg}}\n- 何?\n- なぜ?\n\n## 次" },
    });

    await waitFor(() =>
      expect(screen.getByText("記入例 2 行は Note に書き出されません")).toBeDefined(),
    );
  });

  // The example block is not written into a note. "Made today" is where the written shape is
  // shown, so leaving it here would read as something that does not go away
  it("keeps the example block out of the preview", async () => {
    const { container } = await openDaily();

    fireEvent.input(bodyInput(container), {
      target: { value: "## 状況\n{{eg}}\n- 何があったか?\n\n## 次" },
    });
    const body = container.querySelector(".templates-preview-body");
    await waitFor(() => expect(body?.textContent).toContain("状況"));
    expect(body?.textContent).not.toContain("何があったか?");
    expect(body?.textContent).not.toContain("{{eg}}");
  });

  // The syntax can be typed by hand, but being typeable alone does not make it discoverable
  it("offers the example marker as a chip", async () => {
    const { container } = await openDaily();

    const chips = [...container.querySelectorAll(".templates-var-chip")].map(
      (chip) => chip.textContent,
    );

    expect(chips).toContain("記入例");
  });

  // The example block is never written into a note. Faint, it reads as a prompt, not content
  it("draws the lines of an example block faint", async () => {
    const { container } = await openDaily();

    fireEvent.input(bodyInput(container), {
      target: { value: "## 状況\n{{eg}}\n- 何があったか?\n\n## 次" },
    });

    await waitFor(() =>
      expect(
        [...container.querySelectorAll(".templates-body-highlight .templates-eg")].map(
          (line) => line.textContent,
        ),
      ).toStrictEqual(["- 何があったか?"]),
    );
  });

  // The textarea's own placeholder is drawn in its transparent text colour
  it("says what the body is for while it is empty", async () => {
    const { container } = await openDaily();

    fireEvent.input(bodyInput(container), { target: { value: "" } });

    await waitFor(() =>
      expect(
        container.querySelector(".templates-body-highlight .templates-body-placeholder")
          ?.textContent,
      ).toBe("テンプレートの本文…"),
    );
  });

  it("names the field a variable will go into on the insert button", async () => {
    const { container } = await openDaily();
    const button = insertButton(container);
    expect(button.textContent).toContain("→ 本文");

    fireEvent.focus(screen.getByLabelText("Note のタイトル"));

    await waitFor(() => expect(button.textContent).toContain("→ タイトル"));
  });

  it("inserts the variable picked from the insert button's list", async () => {
    const { container } = await openDaily();
    const body = bodyInput(container);
    body.setSelectionRange(2, 2);

    fireEvent.click(insertButton(container));
    fireEvent.click(await screen.findByRole("option", { name: /時刻/u }));

    await waitFor(() => expect(body.value).toBe("##{{time}} メモ"));
  });

  /** Type `{{` at the end of the body, the way a person would. */
  async function typeBraces(container: HTMLElement): Promise<HTMLTextAreaElement> {
    const body = bodyInput(container);
    body.focus();
    fireEvent.input(body, { target: { value: "前回: {{" } });
    await screen.findByRole("listbox");
    return body;
  }

  it("offers the variables once {{ is typed, and puts the one picked in its place", async () => {
    const { container } = await openDaily();
    const body = await typeBraces(container);

    fireEvent.keyDown(body, { key: "ArrowDown" });
    fireEvent.keyDown(body, { key: "ArrowDown" });
    fireEvent.keyDown(body, { key: "ArrowDown" });
    fireEvent.keyDown(body, { key: "Enter" });

    await waitFor(() => expect(body.value).toBe("前回: {{prev}}"));
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("wraps around at the ends of the list", async () => {
    const { container } = await openDaily();
    const body = await typeBraces(container);

    fireEvent.keyDown(body, { key: "ArrowUp" });
    fireEvent.keyDown(body, { key: "Enter" });

    await waitFor(() => expect(body.value).toBe("前回: {{eg}}"));
  });

  // The Enter that commits a conversion belongs to the IME (#102)
  it("leaves the Enter that ends an IME conversion alone", async () => {
    const { container } = await openDaily();
    const body = await typeBraces(container);

    fireEvent.keyDown(body, { key: "Enter", isComposing: true });

    expect(body.value).toBe("前回: {{");
    expect(screen.getByRole("listbox")).toBeDefined();
  });

  it("closes the suggestions on Escape", async () => {
    const { container } = await openDaily();
    const body = await typeBraces(container);

    fireEvent.keyDown(body, { key: "Escape" });

    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    expect(body.value).toBe("前回: {{");
  });

  // A held Backspace runs past the end of the text. Removing a tag is the ×'s alone (#331)
  it("leaves the tags alone on Backspace in an empty tag field", async () => {
    const { container } = await openDaily();
    const tagInput = screen.getByLabelText("タグを追加");

    fireEvent.keyDown(tagInput, { key: "Backspace" });

    expect(container.querySelectorAll(".templates-tags .tag-badge")).toHaveLength(1);
  });

  it("marks a tag that holds a variable apart from a fixed one", async () => {
    const { container } = await openDaily();
    const tagInput = screen.getByLabelText("タグを追加");

    fireEvent.input(tagInput, { target: { value: "{{date:YYYY-MM}}" } });
    fireEvent.keyDown(tagInput, { key: "Enter" });

    await waitFor(() =>
      expect(container.querySelectorAll(".templates-tags .tag-badge--var")).toHaveLength(1),
    );
    // The fixed tag keeps its solid border
    expect(container.querySelectorAll(".templates-tags .tag-badge")).toHaveLength(2);
  });

  // If the Enter that confirms a conversion added a tag, a kanji tag could never be finished (#102)
  it("does not add a tag while the IME is composing", async () => {
    const { container } = await openDaily();
    const tagInput = screen.getByLabelText("タグを追加");

    fireEvent.input(tagInput, { target: { value: "打ち合わせ" } });
    fireEvent.keyDown(tagInput, { key: "Enter", isComposing: true });

    expect(container.querySelectorAll(".templates-tags .tag-badge")).toHaveLength(1);
  });

  // Three fields that all look like a title. Named, they cannot be taken for each other
  it("labels the name, the note's title and the body", async () => {
    await openDaily();

    expect(screen.getByText("テンプレート名")).toBeDefined();
    expect(screen.getByText("Note のタイトル")).toBeDefined();
    expect(screen.getByText("本文")).toBeDefined();
  });

  // Green is for the two seconds right after a save; after that nothing is left to say
  it("says saved for a moment after saving, then nothing", async () => {
    const { container } = await openDaily();
    fireEvent.input(bodyInput(container), { target: { value: "直した" } });
    expect(screen.getByText("未保存", { selector: ".detail-save-status" })).toBeDefined();

    fireEvent.click(saveButton());

    await waitFor(() => expect(screen.getByText("保存しました")).toBeDefined());
    await waitFor(() => expect(screen.queryByText("保存しました")).toBeNull(), { timeout: 3000 });
    expect(container.querySelector(".detail-save-status")).toBeNull();
  });

  // A disabled button does not say why. Pressed, it takes the user to what is missing
  it("asks for a name when a new template without one is saved", async () => {
    renderTemplates();
    await waitFor(() => expect(screen.getByText("daily")).toBeDefined());
    fireEvent.click(newTemplate());
    fireEvent.input(screen.getByLabelText("Note のタイトル"), { target: { value: "週次" } });
    fireEvent.focus(screen.getByLabelText("Note のタイトル"));

    expect(saveButton().disabled).toBe(false);
    fireEvent.click(saveButton());

    await waitFor(() =>
      expect(
        screen.getByText("名前を入れると保存できます。名前は Note との紐付けに使われます"),
      ).toBeDefined(),
    );
    expect(document.activeElement).toBe(screen.getByLabelText("テンプレート名"));
    expect(saved).toHaveLength(0);
  });

  // The delete is a 5-second tombstone. Each test runs the grace out (or undoes it) while
  // its own IPC mock is still in place: a timer left behind fires into the next file's run
  it("deletes from the more menu after the undo window", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await openDaily();

    openMenu();
    fireEvent.click(screen.getByText("削除"));

    await waitFor(() => expect(screen.getByText("テンプレートを削除しました")).toBeDefined());
    expect(screen.queryByText("daily")).toBeNull();
    expect(deleted).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(5000);
    expect(deleted).toStrictEqual(["daily.md"]);
  });

  it("keeps the template when undo is pressed in time", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await openDaily();

    openMenu();
    fireEvent.click(screen.getByText("削除"));
    await waitFor(() => expect(screen.queryByText("daily")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "元に戻す" }));

    await waitFor(() => expect(screen.getByText("daily")).toBeDefined());
    await vi.advanceTimersByTimeAsync(5000);
    expect(deleted).toHaveLength(0);
  });

  // What a refused delete does today: nothing catches the rejection, so the row stays hidden
  // until the screen is left and no failure is reported. 48 turns this expectation over
  it("keeps the row hidden when the delete is refused", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    deleteRefusal = Object.assign(new Error("template not found"), { kind: "missing" });
    globalThis.addEventListener("unhandledrejection", holdUncaught);
    onTestFinished(() => globalThis.removeEventListener("unhandledrejection", holdUncaught));
    await openDaily();

    openMenu();
    fireEvent.click(screen.getByText("削除"));
    await waitFor(() => expect(screen.getByText("テンプレートを削除しました")).toBeDefined());
    await vi.advanceTimersByTimeAsync(5000);

    await waitFor(() => expect(uncaught).toStrictEqual([deleteRefusal]));
    expect(refusedDeletes).toStrictEqual(["daily.md"]);
    expect(screen.queryByText("daily")).toBeNull();
  });

  it("closes the more menu on Escape", async () => {
    await openDaily();
    openMenu();

    fireEvent.keyDown(document.body, { key: "Escape" });

    await waitFor(() => expect(screen.queryByText("削除")).toBeNull());
  });

  it("offers to discard only while there is something unsaved", async () => {
    await openDaily();

    openMenu();

    expect(screen.queryByText("保存していない変更を破棄")).toBeNull();
  });

  it("says how many notes lose their link before renaming", async () => {
    notes.push(
      { template: "daily", filename: "20260901_090000.md", preview: "Daily" },
      { template: "daily", filename: "20260902_090000.md", preview: "Daily" },
      { template: "weekly", filename: "20260903_090000.md", preview: "Weekly" },
      { filename: "20260904_090000.md", preview: "Plain" },
    );
    await openDaily();

    fireEvent.click(screen.getByRole("button", { name: "名前を変更" }));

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

    fireEvent.click(screen.getByRole("button", { name: "名前を変更" }));

    await waitFor(() =>
      expect(screen.getByText("このテンプレートから作った Note はまだありません。")).toBeDefined(),
    );
  });

  it("renames on Enter and says so", async () => {
    await openDaily();
    fireEvent.click(screen.getByRole("button", { name: "名前を変更" }));
    const input = screen.getByLabelText<HTMLInputElement>("新しい名前");

    fireEvent.input(input, { target: { value: "diary" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => expect(renamed).toStrictEqual([{ from: "daily.md", to: "diary.md" }]));
    await waitFor(() => expect(screen.getByText("名前を「diary」に変更しました")).toBeDefined());
  });

  // The Enter that commits a conversion belongs to the IME (#102)
  it("does not rename on the Enter that ends an IME conversion", async () => {
    await openDaily();
    fireEvent.click(screen.getByRole("button", { name: "名前を変更" }));
    const input = screen.getByLabelText<HTMLInputElement>("新しい名前");

    fireEvent.input(input, { target: { value: "日記" } });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });

    expect(renamed).toHaveLength(0);
  });

  it("refuses to rename to nothing", async () => {
    await openDaily();
    fireEvent.click(screen.getByRole("button", { name: "名前を変更" }));
    const input = screen.getByLabelText<HTMLInputElement>("新しい名前");
    fireEvent.input(input, { target: { value: "" } });

    fireEvent.click(screen.getAllByRole("button", { name: "名前を変更" }).at(-1) as HTMLElement);

    await waitFor(() => expect(screen.getByText("名前を入れてください")).toBeDefined());
    expect(renamed).toHaveLength(0);
  });

  // Renaming onto another template's name would replace that template
  it("refuses to rename onto a name in use", async () => {
    drafts.set("weekly.md", { body: "# 週次", tags: [] });
    await openDaily();
    fireEvent.click(screen.getByRole("button", { name: "名前を変更" }));
    const input = screen.getByLabelText<HTMLInputElement>("新しい名前");
    fireEvent.input(input, { target: { value: "weekly" } });

    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => expect(screen.getByText("同じ名前のテンプレートがあります")).toBeDefined());
    expect(renamed).toHaveLength(0);
  });

  it("closes the rename panel on Escape", async () => {
    await openDaily();
    fireEvent.click(screen.getByRole("button", { name: "名前を変更" }));

    fireEvent.keyDown(screen.getByLabelText("新しい名前"), { key: "Escape" });

    await waitFor(() => expect(screen.queryByLabelText("新しい名前")).toBeNull());
  });

  it("counts the notes made from each template on its row", async () => {
    notes.push(
      { template: "daily", filename: "20260901_090000.md", preview: "Daily" },
      { template: "daily", filename: "20260902_090000.md", preview: "Daily" },
    );
    const { container } = renderTemplates();
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

    await waitFor(() =>
      expect(container.querySelector(".list-row .list-row-meta")?.textContent).toBe(
        `Daily ${today} · 2 件`,
      ),
    );
  });

  // Saving under the same name would silently overwrite the template that already exists
  it("refuses to save a new template onto an existing name", async () => {
    renderTemplates();
    await waitFor(() => expect(screen.getByText("daily")).toBeDefined());

    fireEvent.click(newTemplate());
    fireEvent.input(screen.getByLabelText("テンプレート名"), { target: { value: "daily" } });

    await waitFor(() => expect(screen.getByText("同じ名前のテンプレートがあります")).toBeDefined());
    fireEvent.click(saveButton());
    expect(saved).toHaveLength(0);
    expect(document.activeElement).toBe(screen.getByLabelText("テンプレート名"));
  });

  // Nothing can be saved until the name is settled. Take the user there first
  it("puts the cursor in the name field when a new template starts", async () => {
    renderTemplates();
    await waitFor(() => expect(screen.getByText("daily")).toBeDefined());

    fireEvent.click(newTemplate());

    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByLabelText("テンプレート名")),
    );
  });

  it("writes a new template under the name that was typed", async () => {
    renderTemplates();
    await waitFor(() => expect(screen.getByText("daily")).toBeDefined());

    fireEvent.click(newTemplate());
    fireEvent.input(screen.getByLabelText("テンプレート名"), { target: { value: "weekly" } });
    fireEvent.input(screen.getByLabelText("Note のタイトル"), {
      target: { value: "週次 {{date}}" },
    });
    fireEvent.click(saveButton());

    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].filename).toBe("weekly.md");
    // What is saved is exactly what was written. Resolving is the job of the core that makes the note
    expect(saved[0].body).toBe("# 週次 {{date}}\n");
  });

  // A template left half-written breaks the notes made from it as well. A shape that is
  // still being typed never goes out to disk
  it("writes nothing until save is pressed", async () => {
    const { container } = await openDaily();

    fireEvent.input(bodyInput(container), { target: { value: "書きかけ" } });

    expect(saved).toHaveLength(0);
    expect(saveButton().disabled).toBe(false);
  });

  it("has nothing to save until something changes", async () => {
    await openDaily();

    expect(saveButton().disabled).toBe(true);
  });

  it("goes back to having nothing to save right after a save", async () => {
    const { container } = await openDaily();

    fireEvent.input(bodyInput(container), { target: { value: "直した" } });
    fireEvent.click(saveButton());

    await waitFor(() => expect(saved).toHaveLength(1));
    await waitFor(() => expect(saveButton().disabled).toBe(true));
  });

  it("saves on ⌘S while the body is being written", async () => {
    const { container } = await openDaily();

    fireEvent.input(bodyInput(container), { target: { value: "直した" } });
    fireEvent.keyDown(bodyInput(container), { key: "s", metaKey: true });

    await waitFor(() => expect(saved).toHaveLength(1));
  });

  // ⌘⇧S is the app-wide "sync now". If a save ran here too, one press meant as a sync would
  // send half-written text out to disk
  it("leaves ⌘⇧S to the sync shortcut", async () => {
    const { container } = await openDaily();

    fireEvent.input(bodyInput(container), { target: { value: "書きかけ" } });
    fireEvent.keyDown(bodyInput(container), { key: "S", metaKey: true, shiftKey: true });

    expect(saved).toHaveLength(0);
  });

  // Leaving keeps the edit as a draft. The template itself is untouched until save
  it("keeps unsaved changes as a draft on the way back", async () => {
    const { container } = await openDaily();
    fireEvent.input(bodyInput(container), { target: { value: "書きかけ" } });

    fireEvent.click(screen.getByLabelText("一覧に戻る"));

    await waitFor(() => expect(drafts.get("daily.md")?.body).toBe("# Daily {{date}}\n\n書きかけ"));
    expect(saved).toHaveLength(0);
    expect(screen.queryByText("保存していない変更を破棄しました")).toBeNull();
  });

  it("opens a template with its draft in place of the saved text", async () => {
    drafts.set("daily.md", { body: "# Daily {{date}}\n\n書きかけ", tags: ["daily"] });
    const { container } = await openDaily();

    await waitFor(() => expect(bodyInput(container).value).toBe("書きかけ"));
    expect(saveButton().disabled).toBe(false);
  });

  it("marks a row whose template has a draft as unsaved", async () => {
    drafts.set("daily.md", { body: "# Daily {{date}}\n\n書きかけ", tags: ["daily"] });
    const { container } = renderTemplates();

    await waitFor(() =>
      expect(listPane(container).querySelector(".list-row .templates-row-unsaved")).not.toBeNull(),
    );
  });

  // A new template is only a draft until its first save. It still has a row to come back to
  it("lists a template never saved as new", async () => {
    drafts.set("weekly.md", { body: "# 週次", tags: [] });
    const { container } = renderTemplates();

    await waitFor(() => expect(screen.getByText("weekly")).toBeDefined());
    const row = [...listPane(container).querySelectorAll(".list-row")].find((el) =>
      el.textContent?.includes("weekly"),
    );
    expect(row?.querySelector(".list-row-meta")?.textContent).toBe("新規");
  });

  it("keeps a new template as a draft under the name typed", async () => {
    renderTemplates();
    await waitFor(() => expect(screen.getByText("daily")).toBeDefined());

    fireEvent.click(newTemplate());
    fireEvent.input(screen.getByLabelText("テンプレート名"), { target: { value: "weekly" } });
    fireEvent.input(screen.getByLabelText("Note のタイトル"), { target: { value: "週次" } });

    await waitFor(() => expect(drafts.get("weekly.md")?.body).toBe("# 週次\n"));
    expect(saved).toHaveLength(0);
  });

  // Every keystroke of the name would otherwise leave a draft behind under each prefix
  it("moves a new template's draft when its name changes", async () => {
    renderTemplates();
    await waitFor(() => expect(screen.getByText("daily")).toBeDefined());
    fireEvent.click(newTemplate());
    const name = screen.getByLabelText("テンプレート名");
    fireEvent.input(name, { target: { value: "week" } });
    await waitFor(() => expect(drafts.has("week.md")).toBe(true));

    fireEvent.input(name, { target: { value: "weekly" } });

    await waitFor(() => expect(drafts.has("weekly.md")).toBe(true));
    expect(drafts.has("week.md")).toBe(false);
  });

  it("discards the draft back to the saved template, and can put it back", async () => {
    const { container } = await openDaily();
    fireEvent.input(bodyInput(container), { target: { value: "書きかけ" } });
    await waitFor(() => expect(drafts.has("daily.md")).toBe(true));

    openMenu();
    fireEvent.click(screen.getByText("保存していない変更を破棄"));

    await waitFor(() => expect(bodyInput(container).value).toBe("## メモ"));
    expect(drafts.has("daily.md")).toBe(false);
    await waitFor(() => expect(screen.getByText("保存していない変更を破棄しました")).toBeDefined());

    fireEvent.click(screen.getByText("元に戻す"));

    await waitFor(() => expect(bodyInput(container).value).toBe("書きかけ"));
    await waitFor(() => expect(drafts.get("daily.md")?.body).toBe("# Daily {{date}}\n\n書きかけ"));
  });
});

/** On a wide screen the list stands as a permanent column beside the template being edited. */
describe("Templates on a wide screen", () => {
  beforeAll(async () => {
    await import("../index.css");
  });

  beforeEach(async () => {
    mockCommands();
    await page.viewport(1280, 800);
  });

  afterEach(() => {
    clearMocks();
    cleanup();
    document.body.innerHTML = "";
  });

  // The columns are the Note screen's, and this screen can be opened before that one was read
  it("stands the list beside the page with its own stylesheets alone", async () => {
    const { container } = await openDaily();
    const box = (selector: string): DOMRect =>
      (container.querySelector(selector) as HTMLElement).getBoundingClientRect();

    expect(box(".detail-pane").left).toBeGreaterThanOrEqual(box(".list-pane").right);
    expect(box(".detail-pane").top).toBe(box(".list-pane").top);
  });

  // The title is one line heading the body's 640px column, not a field that stretches down
  // the pane and starts at its left edge
  it("sets the title as one line over the body's column", async () => {
    const { container } = await openDaily();

    const title = screen.getByLabelText<HTMLInputElement>("Note のタイトル");

    expect(title.getBoundingClientRect().height).toBeLessThan(60);
    expect(textLeft(title)).toBeCloseTo(textLeft(bodyInput(container)), 0);
  });

  // What it makes today stands beside what is being written; nothing to open first
  it("keeps the preview beside the editor", async () => {
    const { container } = await openDaily();

    const preview = container.querySelector<HTMLElement>(".templates-preview");
    const tabs = container.querySelector<HTMLElement>(".templates-tabs");

    expect(preview?.getBoundingClientRect().width).toBe(320);
    expect(preview?.getBoundingClientRect().left).toBeGreaterThan(
      bodyInput(container).getBoundingClientRect().right - 1,
    );
    expect(getComputedStyle(tabs as HTMLElement).display).toBe("none");
  });

  // The name gets a line of its own, so a long title beside it cannot cut it short
  it("puts the title under the name, not beside it", async () => {
    const { container } = renderTemplates();
    await waitFor(() => expect(screen.getByText("daily")).toBeDefined());

    const name = listPane(container).querySelector(".list-row-title");
    const meta = listPane(container).querySelector(".list-row-meta");

    expect(name?.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      Number(meta?.getBoundingClientRect().top),
    );
  });

  // The list stands beside the template, so there is no level to go back down to
  it("hands the shell no way back", async () => {
    await openDaily();

    expect(capturedShell().headerBack()).toBeNull();
    expect(capturedShell().backStage()).toBeNull();
  });
});

/** A phone has room for one of the two at a time; a segmented control switches them. */
describe("Templates on a phone", () => {
  beforeAll(async () => {
    await import("../index.css");
  });

  beforeEach(async () => {
    notes.length = 0;
    drafts.clear();
    saved.length = 0;
    shell = undefined;
    mockCommands();
    await page.viewport(390, 844);
  });

  afterEach(() => {
    clearMocks();
    cleanup();
    document.body.innerHTML = "";
  });

  it("switches between editing and what it makes today", async () => {
    const { container } = await openDaily();
    const preview = container.querySelector(".templates-preview") as HTMLElement;
    expect(getComputedStyle(preview).display).toBe("none");

    fireEvent.click(screen.getByRole("tab", { name: "今日作ると" }));

    await waitFor(() => expect(getComputedStyle(preview).display).not.toBe("none"));
    expect(bodyInput(container).getClientRects()).toHaveLength(0);

    fireEvent.click(screen.getByRole("tab", { name: "編集" }));

    await waitFor(() => expect(getComputedStyle(preview).display).toBe("none"));
  });

  // An open template is a level over the list, as a note is: the round way out and a stroke
  // to the right both come from what the screen hands the shell
  it("hands the shell a way back once a template is open", async () => {
    renderTemplates();
    await waitFor(() => expect(screen.getByText("daily")).toBeDefined());
    expect(capturedShell().headerBack()).toBeNull();
    expect(capturedShell().backStage()).toBeNull();

    fireEvent.click(screen.getByText("daily"));

    await waitFor(() => expect(capturedShell().headerBack()).not.toBeNull());
    expect(capturedShell().backStage()).not.toBeNull();
  });

  it("goes back to the list from the round way out", async () => {
    const { container } = await openDaily();
    const root = container.querySelector(".templates") as HTMLElement;
    expect(root.classList.contains("workspace--detail")).toBe(true);

    capturedShell().headerBack()?.();

    await waitFor(() => expect(root.classList.contains("workspace--detail")).toBe(false));
    expect(capturedShell().headerBack()).toBeNull();
    expect(capturedShell().backStage()).toBeNull();
  });

  // The stroke moves the template and shows the list through under it
  it("slides the template over the list", async () => {
    const { container } = await openDaily();
    const root = container.querySelector(".templates") as HTMLElement;

    const stage = capturedShell().backStage()?.();

    expect(stage?.page).toBe(container.querySelector(".detail-pane"));
    expect(stage?.under).toBe(listPane(container));
    expect(root.classList.contains("workspace--peek")).toBe(true);
  });

  // Leaving keeps the edit as a draft, the same as the back button does
  it("goes back to the list on a slide that commits, keeping the edit as a draft", async () => {
    const { container } = await openDaily();
    const root = container.querySelector(".templates") as HTMLElement;
    fireEvent.input(bodyInput(container), { target: { value: "書きかけ" } });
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
