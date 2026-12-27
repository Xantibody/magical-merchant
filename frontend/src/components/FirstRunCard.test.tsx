import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@solidjs/testing-library";
import { mockIPC, clearMocks } from "@tauri-apps/api/mocks";
import FirstRunCard from "./FirstRunCard";
import { t } from "../lib/i18n";

function paste(code: string): void {
  fireEvent.input(screen.getByLabelText("接続コード"), { target: { value: code } });
  fireEvent.click(screen.getByRole("button", { name: "つなぐ" }));
}

describe("FirstRunCard", () => {
  beforeEach(() => {
    localStorage.removeItem("first-run-dismissed");
  });

  afterEach(() => {
    cleanup();
    clearMocks();
    localStorage.removeItem("first-run-dismissed");
  });

  it("connects with the code of another device and goes away", async () => {
    const connected = vi.fn<(cmd: string, args: unknown) => null>(() => null);
    mockIPC(connected);
    render(() => <FirstRunCard when onFirstDevice={() => {}} />);

    paste("mm1-abc");

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(connected).toHaveBeenCalledWith("connect_sync_with_code", { code: "mm1-abc" });
  });

  // The refusal arrives as { kind, message }. The card stays, with what the user can do
  it("stays and says what is wrong with a code that is not whole", async () => {
    mockIPC(() => {
      throw Object.assign(new Error("Not a connection code"), { kind: "badConnectionCode" });
    });
    render(() => <FirstRunCard when onFirstDevice={() => {}} />);

    paste("mm1-");

    await waitFor(() => expect(screen.getByText(t().sync.reasons.badConnectionCode)).toBeDefined());
    expect(screen.getByRole("dialog")).toBeDefined();
  });

  // The first device has no code to paste. Without this way out it would only read "later"
  it("sends the first device to where the bucket is typed", () => {
    const onFirstDevice = vi.fn<() => void>();
    render(() => <FirstRunCard when onFirstDevice={onFirstDevice} />);

    fireEvent.click(screen.getByRole("button", { name: "1 台目を設定する" }));

    expect(onFirstDevice).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
