import { createSignal, flush } from "solid-js";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@solidjs/testing-library";
import KeyPanel from "./KeyPanel";
import type { KeyRow } from "../lib/key-rows";

function row(id: string, change: Partial<KeyRow> = {}): KeyRow {
  return { id, label: id, key: "", run: vi.fn<() => void>(), ...change };
}

describe("KeyPanel", () => {
  afterEach(() => {
    cleanup();
  });

  // A save landing says so in the board's last row. A press already on a row must still count
  it("keeps every row standing while the board's words change", () => {
    const late = vi.fn<() => void>();
    const [groups, setGroups] = createSignal<KeyRow[][]>([
      [row("Note")],
      [row("state", { label: "保存中" })],
    ]);
    render(() => <KeyPanel groups={groups()} />);
    const note = screen.getByRole("button", { name: "Note" });
    note.focus();

    setGroups([
      [row("Note", { run: late })],
      [row("state", { label: "保存に失敗", tone: "failed" })],
    ]);
    flush();

    expect(document.activeElement).toBe(note);
    expect(screen.getByRole("button", { name: "保存に失敗" }).dataset.tone).toBe("failed");
    fireEvent.click(note);
    expect(late).toHaveBeenCalledTimes(1);
  });
});
