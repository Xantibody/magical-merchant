import { describe, it, expect, afterEach, vi } from "vitest";
import type { JSX } from "@solidjs/web";
import { render, screen, fireEvent, cleanup } from "@solidjs/testing-library";
import {
  StatusDetails,
  StatusLine,
  StatusLinks,
  dotLabel,
  dotTone,
  faultWords,
  syncLine,
} from "./StatusDot";
import { ShellProvider, useShell } from "../lib/shell";
import type { NoteState, Shell } from "../lib/shell";
import { landing } from "../test-landing";

function note(overrides: Partial<NoteState> = {}): NoteState {
  return {
    map: false,
    examples: false,
    canCommit: false,
    canRevert: false,
    commit: () => {},
    revert: () => {},
    openSettings: () => {},
    openHistory: () => {},
    ...overrides,
  };
}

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

describe("dotTone", () => {
  it("is green when everything landed", () => {
    expect(dotTone("idle", "idle")).toBe("ok");
    expect(dotTone("savedAt", "success")).toBe("ok");
  });

  it("is grey while either a save or a sync is under way", () => {
    expect(dotTone("saving", "success")).toBe("busy");
    expect(dotTone("savedAt", "syncing")).toBe("busy");
  });

  // Red is the only tone that asks for anything, so it wins over work in flight
  it("is red on a failed save or sync, even with the other still running", () => {
    expect(dotTone("failed", "syncing")).toBe("failed");
    expect(dotTone("saving", "error")).toBe("failed");
  });

  // Being out of reach passes on its own, and what was written is safe on this device
  it("is grey while the server is out of reach", () => {
    expect(dotTone("savedAt", "offline")).toBe("busy");
    expect(dotTone("failed", "offline")).toBe("failed");
  });

  // Set up, then stopped: the user asked for sync and is not getting it
  it("is red when the login is gone", () => {
    expect(dotTone("idle", "no-key")).toBe("failed");
  });

  // A device that never asked for sync has nothing wrong, and a dot red forever says nothing
  it("stays green on a device never set up", () => {
    expect(dotTone("savedAt", "needs-setup")).toBe("ok");
  });
});

describe("dotLabel", () => {
  it("does not claim a sync on a device that has none", () => {
    expect(dotLabel("ok", "needs-setup")).toBe("保存しました");
    expect(dotLabel("ok", "success")).toBe("保存・同期済み");
  });

  // Grey is also the tone of work in flight, and "syncing…" would never come true
  it("says offline rather than syncing", () => {
    expect(dotLabel("busy", "offline")).toBe("オフライン");
    expect(dotLabel("busy", "syncing")).toBe("保存・同期中…");
  });
});

describe("syncLine", () => {
  it("names the sync in words, as the details do", () => {
    expect(syncLine("success")).toBe("すべて同期済み");
    expect(syncLine("idle")).toBe("すべて同期済み");
    expect(syncLine("syncing")).toBe("同期中…");
    expect(syncLine("error")).toBe("同期に失敗しました");
    expect(syncLine("no-key")).toBe("同期の鍵が使えません");
    expect(syncLine("offline")).toBe("オフライン");
  });

  // This device keeps everything to itself: no line to show
  it("says nothing on a device never set up", () => {
    expect(syncLine("needs-setup")).toBe("");
  });
});

// All a phone says of the state: what needs nothing from anyone is not said at all
describe("faultWords", () => {
  it("says nothing while all is well or on its way", () => {
    expect(faultWords("savedAt", "success")).toBe("");
    expect(faultWords("saving", "syncing")).toBe("");
    expect(faultWords("idle", "needs-setup")).toBe("");
  });

  // It passes without the user, and what was written is safe on this device
  it("says nothing while the server is out of reach", () => {
    expect(faultWords("savedAt", "offline")).toBe("");
  });

  it("names the half that failed, the save first", () => {
    expect(faultWords("savedAt", "error")).toBe("同期に失敗しました");
    expect(faultWords("idle", "no-key")).toBe("同期の鍵が使えません");
    expect(faultWords("failed", "error")).toBe("保存できませんでした");
  });
});

// R5: the state can be read without pressing anything
describe("StatusLine", () => {
  afterEach(() => {
    cleanup();
  });

  it("says the save time and the sync in words beside the dot", () => {
    const shell = inShell(() => <StatusLine sync="success" onOpen={() => {}} />);

    shell.setSaveState({ status: "savedAt", at: "14:02" });

    expect(screen.getByText("14:02 に保存")).toBeDefined();
    expect(screen.getByText("すべて同期済み")).toBeDefined();
  });

  it("falls back to the dot's own word where nothing was saved on this screen", () => {
    inShell(() => <StatusLine sync="needs-setup" onOpen={() => {}} />);

    expect(screen.getByText("保存しました")).toBeDefined();
  });

  // With no save on this screen the save half borrows the dot's words, which are the sync's here
  it("says offline once, beside a save that is on the device", () => {
    inShell(() => <StatusLine sync="offline" onOpen={() => {}} />);

    expect(screen.getByText("保存しました")).toBeDefined();
    expect(screen.getAllByText("オフライン")).toHaveLength(1);
  });

  it("wears the tone of the save", () => {
    const shell = inShell(() => <StatusLine sync="success" onOpen={() => {}} />);
    const line = screen.getByRole("button", { name: /保存と同期/u });

    expect(line.dataset.tone).toBe("ok");

    shell.setSaveState({ status: "saving", at: "" });
    expect(line.dataset.tone).toBe("busy");

    shell.setSaveState({ status: "failed", at: "" });
    expect(line.dataset.tone).toBe("failed");
  });

  it("turns red with the failure and opens the details", () => {
    const onOpen = vi.fn<(trigger: HTMLElement) => void>();
    inShell(() => <StatusLine sync="error" onOpen={onOpen} />);
    const line = screen.getByRole("button", { name: /保存と同期/u });

    expect(line.dataset.tone).toBe("failed");
    expect(screen.getByText("同期に失敗しました")).toBeDefined();
    fireEvent.click(line);
    expect(onOpen).toHaveBeenCalledWith(line);
  });
});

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

    shell.setNoteState(note());

    expect(screen.queryByRole("button", { name: "編集前に戻す" })).toBeNull();
    expect(screen.queryByRole("button", { name: "版を刻む" })).toBeNull();
  });

  it("folds, then reverts", () => {
    const revert = vi.fn<() => void>();
    const onClose = vi.fn<() => void>();
    const shell = inShell(() => <StatusDetails onClose={onClose} />);

    shell.setNoteState(note({ canRevert: true, revert }));
    fireEvent.click(screen.getByRole("button", { name: "編集前に戻す" }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(revert).toHaveBeenCalledTimes(1);
  });

  // The writing screen has no meta line, and this is where it can still read how far it moved
  it("sets the version beside the commit that would move it", () => {
    const commit = vi.fn<() => void>();
    const shell = inShell(() => <StatusDetails onClose={() => {}} />);

    shell.setNoteState(note({ version: "版 4 から +312 B", canCommit: true, commit }));
    fireEvent.click(screen.getByRole("button", { name: "版を刻む" }));

    expect(screen.getByText("版 4 から +312 B")).toBeDefined();
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it("names the states that are on, each leading to its switch", () => {
    const openSettings = vi.fn<() => void>();
    const openHistory = vi.fn<() => void>();
    const shell = inShell(() => <StatusDetails onClose={() => {}} />);

    shell.setNoteState(
      note({ map: true, examples: true, comparing: "版 2 と比較中", openSettings, openHistory }),
    );
    fireEvent.click(screen.getByRole("button", { name: "版 2 と比較中" }));
    fireEvent.click(screen.getByRole("button", { name: "マップ" }));
    fireEvent.click(screen.getByRole("button", { name: "記入例" }));

    expect(openHistory).toHaveBeenCalledTimes(1);
    expect(openSettings).toHaveBeenCalledTimes(2);
  });
});
