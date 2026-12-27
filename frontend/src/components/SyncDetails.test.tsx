import { describe, it, expect, afterEach } from "vitest";
import { createSignal } from "solid-js";
import { render, screen, fireEvent, cleanup, waitFor } from "@solidjs/testing-library";
import { memoryHistory } from "@solidjs/router";
import SyncDetails from "./SyncDetails";
import type { SyncState, SyncStatus } from "../lib/sync";
import type { SyncProgress } from "../lib/sync-status";
import { t } from "../lib/i18n";
import { TestRouter } from "../test-router";
import type { TestHistory } from "../test-router";

/** A sync state frozen at one status. The details only read; nothing here needs Tauri */
function frozen(
  status: SyncStatus,
  reason: string,
  read: SyncProgress | null,
  fixed: boolean,
): SyncState {
  const [value] = createSignal(status);
  const [progress] = createSignal(read);
  const [off] = createSignal(false);
  const [none] = createSignal<Date | null>(null);
  const [message] = createSignal(reason);
  const [zero] = createSignal(0);
  const [timingFixed] = createSignal(fixed);
  return {
    status: value,
    message,
    progress,
    lastSyncedAt: none,
    autoSync: off,
    setAutoSync: async () => {},
    syncNow: async () => {},
    syncOnStart: off,
    setSyncOnStart: async () => {},
    timingError: () => "",
    timingFixed,
    resume: () => {},
    leave: () => {},
    alertVersion: zero,
  };
}

function mount(
  status: SyncStatus,
  reason = "",
  read: SyncProgress | null = null,
  fixed = false,
): { history: TestHistory } {
  const history = memoryHistory();
  render(() => (
    <TestRouter
      history={history}
      screens={{
        "*": () => <SyncDetails sync={frozen(status, reason, read, fixed)} onClose={() => {}} />,
      }}
    />
  ));
  return { history };
}

describe("SyncDetails", () => {
  afterEach(() => {
    cleanup();
  });

  // Landing on the list of settings would leave the user one press short of what they were told of
  it("sends the unset device to where a bucket is connected", async () => {
    const { history } = mount("needs-setup");

    fireEvent.click(screen.getByRole("button", { name: "つなぐ" }));

    await waitFor(() => expect(history.get()).toBe("/settings?ask=connection"));
  });

  it("leads to the bucket from a sync that works", async () => {
    const { history } = mount("success");

    fireEvent.click(screen.getByRole("button", { name: "バケット" }));

    await waitFor(() => expect(history.get()).toBe("/settings?ask=connection"));
  });

  // Pressed, they would only spring back: Nix writes the file they are kept in
  it("shows the two switches without letting them be pressed where a file decides", () => {
    mount("success", "", null, true);

    for (const name of [t().sync.autoSync, t().sync.syncOnStart]) {
      expect(screen.getByRole("button", { name })).toHaveProperty("disabled", true);
    }
    expect(screen.getByText(t().sync.timingFixed)).toBeDefined();
  });

  it("leaves the two switches to the user everywhere else", () => {
    mount("success");

    expect(screen.getByRole("button", { name: t().sync.autoSync })).toHaveProperty(
      "disabled",
      false,
    );
    expect(screen.queryByText(t().sync.timingFixed)).toBeNull();
  });

  // Nothing to do but wait, so it says what will happen. The reason is shown as it came: a
  // mistyped address looks the same from here, and only the reason gives it away
  it("says it is offline, what happens next, and why", () => {
    mount("offline", "Network error: dns error");

    expect(screen.getByText("オフライン")).toBeDefined();
    expect(screen.getByText(/つながったら/u)).toBeDefined();
    expect(screen.getByText("Network error: dns error")).toBeDefined();
    expect(screen.getByRole("button", { name: "再試行" })).toBeDefined();
  });

  // The line at the top edge passes. Whoever opens the details wants the same numbers there
  it("says how far a long sync has come", () => {
    mount("syncing", "", { done: 120, total: 300 });

    expect(screen.getByText("同期しています 120 / 300")).toBeDefined();
  });

  // A key that does not work is not "local only". The device was set up for sync and it has
  // stopped, so the details say so and the one action is to connect again
  it("says the key does not work and offers to connect again", async () => {
    const { history } = mount("no-key");

    expect(screen.getByText("同期の鍵が使えません")).toBeDefined();
    expect(screen.queryByText(/この端末の中だけに残ります/u)).toBeNull();
    // The settings are still the user's; the switches stay in reach
    expect(screen.getByRole("button", { name: "保存時に自動同期" })).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: "つなぎ直す" }));

    await waitFor(() => expect(history.get()).toBe("/settings?ask=connection"));
  });
});
