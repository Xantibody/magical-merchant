import { describe, it, expect, afterEach, vi } from "vitest";
import type { JSX } from "@solidjs/web";
import { render, screen, fireEvent, cleanup } from "@solidjs/testing-library";
import { StatusDetails, StatusLinks } from "./StatusDetails";
import { ShellProvider, useShell } from "../lib/shell";
import type { Shell } from "../lib/shell";
import { noteState } from "../test/note-state";
import { landing } from "../test-landing";

/** Mounts `what` inside a shell and hands the shell back, for a test to set state on. */
function inShell(what: () => JSX.Element): Shell {
  let captured: Shell | undefined;
  const Probe = (): JSX.Element => {
    captured = useShell();
    return what();
  };
  render(() => (
    <ShellProvider>
      <Probe />
    </ShellProvider>
  ));
  if (!captured) {
    throw new Error("the shell did not mount");
  }
  return landing(captured);
}

describe("StatusLinks", () => {
  afterEach(() => {
    cleanup();
  });

  it("offers the way around at the foot of the details", () => {
    const onScrawl = vi.fn<() => void>();
    const onSearch = vi.fn<() => void>();
    const onSettings = vi.fn<() => void>();
    const onKeys = vi.fn<() => void>();
    inShell(() => (
      <StatusLinks
        onScrawl={onScrawl}
        onSearch={onSearch}
        onSettings={onSettings}
        onKeys={onKeys}
      />
    ));

    // Settings is not one of the three proper nouns, so it is translated like the palette's row
    fireEvent.click(screen.getByRole("button", { name: "設定" }));
    fireEvent.click(screen.getByRole("button", { name: "キー" }));
    fireEvent.click(screen.getByRole("button", { name: "Scrawl" }));
    fireEvent.click(screen.getByRole("button", { name: "検索" }));

    expect(onSettings).toHaveBeenCalledTimes(1);
    expect(onKeys).toHaveBeenCalledTimes(1);
    expect(onScrawl).toHaveBeenCalledTimes(1);
    expect(onSearch).toHaveBeenCalledTimes(1);
  });
});

describe("StatusDetails", () => {
  afterEach(() => {
    cleanup();
  });

  it("says when the save landed", () => {
    const shell = inShell(() => <StatusDetails onClose={() => {}} />);

    shell.setSaveState({ status: "savedAt", at: "22:18" });

    expect(screen.getByText("22:18 に保存")).toBeDefined();
  });

  it("says a failed save outright", () => {
    const shell = inShell(() => <StatusDetails onClose={() => {}} />);

    shell.setSaveState({ status: "failed", at: "22:18" });

    expect(screen.getByText("保存できませんでした")).toBeDefined();
    expect(screen.queryByText("22:18 に保存")).toBeNull();
  });

  // The two actions are worth a place only while they would do something
  it("offers no action on a note with nothing to do", () => {
    const shell = inShell(() => <StatusDetails onClose={() => {}} />);

    shell.setNoteState(noteState());

    expect(screen.queryByRole("button", { name: "編集前に戻す" })).toBeNull();
    expect(screen.queryByRole("button", { name: "版を刻む" })).toBeNull();
  });

  it("folds, then reverts", () => {
    const revert = vi.fn<() => void>();
    const onClose = vi.fn<() => void>();
    const shell = inShell(() => <StatusDetails onClose={onClose} />);

    shell.setNoteState(noteState({ canRevert: true, revert }));
    fireEvent.click(screen.getByRole("button", { name: "編集前に戻す" }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(revert).toHaveBeenCalledTimes(1);
  });

  // The writing screen has no way into the panel, and this is where it can still read how far it moved
  it("sets the version beside the commit that would move it", () => {
    const commit = vi.fn<() => void>();
    const shell = inShell(() => <StatusDetails onClose={() => {}} />);

    shell.setNoteState(noteState({ version: "版 4 から +312 B", canCommit: true, commit }));
    fireEvent.click(screen.getByRole("button", { name: "版を刻む" }));

    expect(screen.getByText("版 4 から +312 B")).toBeDefined();
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it("names the states that are on, each leading to its switch", () => {
    const openSettings = vi.fn<() => void>();
    const openHistory = vi.fn<() => void>();
    const shell = inShell(() => <StatusDetails onClose={() => {}} />);

    shell.setNoteState(
      noteState({
        map: true,
        examples: true,
        comparing: "版 2 と比較中",
        openSettings,
        openHistory,
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "版 2 と比較中" }));
    fireEvent.click(screen.getByRole("button", { name: "マップ" }));
    fireEvent.click(screen.getByRole("button", { name: "記入例" }));

    expect(openHistory).toHaveBeenCalledTimes(1);
    expect(openSettings).toHaveBeenCalledTimes(2);
  });
});
