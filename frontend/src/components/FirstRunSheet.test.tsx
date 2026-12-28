import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@solidjs/testing-library";
import { mockIPC, clearMocks } from "@tauri-apps/api/mocks";
import FirstRunSheet, { firstRunUnseen } from "./FirstRunSheet";
import { t } from "../lib/i18n";

const onClose = vi.fn<() => void>();
const onFirstDevice = vi.fn<() => void>();

const mount = (): void => {
  render(() => <FirstRunSheet onFirstDevice={onFirstDevice} onClose={onClose} />);
};

const paste = (code: string): void => {
  fireEvent.input(screen.getByLabelText("接続コード"), { target: { value: code } });
};

describe("FirstRunSheet", () => {
  beforeEach(() => {
    localStorage.removeItem("first-run-dismissed");
    onClose.mockClear();
    onFirstDevice.mockClear();
  });

  afterEach(() => {
    cleanup();
    clearMocks();
    localStorage.removeItem("first-run-dismissed");
  });

  it("connects with the code of another device and goes away", async () => {
    const connected = vi.fn<(cmd: string, args: unknown) => null>(() => null);
    mockIPC(connected);
    mount();
    // Nothing to connect with yet, so the word for it is not there
    expect(screen.queryByRole("button", { name: "つなぐ" })).toBeNull();

    paste("mm1-abc");
    fireEvent.click(await screen.findByRole("button", { name: "つなぐ" }));

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(connected).toHaveBeenCalledWith("connect_sync_with_code", { code: "mm1-abc" });
  });

  // The refusal arrives as { kind, message }. The sheet stays, with what the user can do
  it("stays and says what is wrong with a code that is not whole", async () => {
    mockIPC(() => {
      throw Object.assign(new Error("Not a connection code"), { kind: "badConnectionCode" });
    });
    mount();

    paste("mm1-");
    fireEvent.keyDown(screen.getByLabelText("接続コード"), { key: "Enter" });

    await expect(screen.findByText(t().sync.reasons.badConnectionCode)).resolves.toBeDefined();
    expect(onClose).not.toHaveBeenCalled();
  });

  // The first device has no code to paste. Without this way out it would only read "close"
  it("sends the first device to where the bucket is typed", () => {
    mount();

    fireEvent.click(screen.getByRole("button", { name: "1 台目を設定する" }));

    expect(onFirstDevice).toHaveBeenCalledTimes(1);
  });

  it("is shown until it has been put away once", () => {
    mount();
    expect(firstRunUnseen()).toBe(true);

    cleanup();

    expect(firstRunUnseen()).toBe(false);
  });
});
