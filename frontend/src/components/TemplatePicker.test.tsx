import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import TemplatePicker from "./TemplatePicker";
import type { Template } from "../lib/commands";

const TEMPLATES: Template[] = [
  {
    filename: "daily.md",
    name: "daily",
    tags: ["{{date:YYYY-MM}}", "daily"],
    preview: "Daily {{date}}",
  },
  { filename: "meeting.md", name: "meeting", tags: [], preview: "打ち合わせ" },
];

function renderPicker(templates: Template[] = TEMPLATES) {
  mockIPC((cmd) => (cmd === "list_templates" ? templates : null));
  const onPick = vi.fn<(template: Template) => void>();
  const onManage = vi.fn<() => void>();
  const onClose = vi.fn<() => void>();
  render(() => <TemplatePicker onPick={onPick} onManage={onManage} onClose={onClose} />);
  return { onPick, onManage };
}

describe("TemplatePicker", () => {
  afterEach(() => {
    cleanup();
    clearMocks();
  });

  // Pressing here makes a note right now. What the reader wants to know is what tag it
  // gets if created today, and `{{date:YYYY-MM}}` left as it is says nothing.
  it("lists every template by name, and says the tag it gives today after it", async () => {
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    renderPicker();

    await screen.findByRole("button", { name: `daily #${month}` });

    expect(screen.queryByRole("button", { name: "meeting" })).not.toBeNull();
  });

  it("hands back the template that was chosen", async () => {
    const { onPick } = renderPicker();

    fireEvent.click(await screen.findByRole("button", { name: /daily/u }));

    expect(onPick).toHaveBeenCalledExactlyOnceWith(TEMPLATES[0]);
  });

  it("offers the way to the management screen beside close", async () => {
    const { onManage } = renderPicker();

    fireEvent.click(await screen.findByRole("button", { name: "テンプレートを管理" }));

    expect(onManage).toHaveBeenCalledTimes(1);
  });

  it("says so when there is no template", async () => {
    renderPicker([]);

    await screen.findByRole("dialog");

    expect(document.querySelector(".sheet-line")).not.toBeNull();
    expect(document.querySelector(".pick-row")).toBeNull();
  });
});
