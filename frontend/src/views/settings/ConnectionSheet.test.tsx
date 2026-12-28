import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@solidjs/testing-library";
import { mockIPC, clearMocks } from "@tauri-apps/api/mocks";
import { createSignal } from "solid-js";
import type { JSX } from "@solidjs/web";
import ConnectionSheet, { createConnection } from "./ConnectionSheet";
import { t } from "../../lib/i18n";

const BUCKET = { bucket_url: "https://r2.example/notes", region: "auto", key_id: "key-id" };
const NO_BUCKET = { bucket_url: "", region: "", key_id: "" };

let config: typeof BUCKET & { connection_file?: string };
let hasKey: boolean;
let editable: boolean;
/** What each command was called with, the reads left out. */
let sent: [cmd: string, args: unknown][];
let refusal: { kind: string } | null;
/** Why the settings themselves could not be read. */
let unread: { kind: string } | null;
/** What a command that changes the connection waits for before it is over. */
let pending: Promise<null> | null;

function mockCommands(): void {
  mockIPC((cmd, args) => {
    switch (cmd) {
      case "get_sync_config": {
        if (unread) {
          throw Object.assign(new Error("core's words"), unread);
        }
        return config;
      }
      case "has_sync_key": {
        return hasKey;
      }
      case "is_sync_config_editable": {
        return editable;
      }
      default: {
        sent.push([cmd, args]);
        if (refusal) {
          throw Object.assign(new Error("core's words"), refusal);
        }
        if (cmd === "sync_connection_code") {
          return "mm1-the-code";
        }
        // What the command leaves behind on the device
        hasKey = cmd !== "disconnect_sync";
        config = hasKey ? BUCKET : NO_BUCKET;
        return pending;
      }
    }
  });
}

/** The sheet, and what it has said in passing (a toast in the app). */
function Page(): JSX.Element {
  const [said, setSaid] = createSignal("");
  const connection = createConnection(setSaid);
  return (
    <>
      <ConnectionSheet connection={connection} onClose={() => {}} />
      <p>{said()}</p>
    </>
  );
}

const field = (label: string): HTMLInputElement => screen.getByLabelText<HTMLInputElement>(label);
const type = (label: string, value: string): void => {
  fireEvent.input(field(label), { target: { value } });
};
const press = (name: string): void => {
  fireEvent.click(screen.getByRole("button", { name }));
};
const connectWord = (): Promise<HTMLElement> => screen.findByRole("button", { name: "つなぐ" });

/** Opens the sheet: it is not there until the device has said whether it is connected. */
async function open(): Promise<void> {
  render(() => <Page />);
  await screen.findByRole("dialog", { name: t().settings.bucket });
}

/** The same on a device without a bucket, on to the bucket's own values. */
async function openValues(): Promise<void> {
  await open();
  press("1 台目を設定する");
  await screen.findByLabelText("バケットの URL");
}

describe("ConnectionSheet", () => {
  beforeEach(() => {
    config = NO_BUCKET;
    hasKey = false;
    editable = true;
    sent = [];
    refusal = null;
    unread = null;
    pending = null;
    mockCommands();
  });

  afterEach(() => {
    cleanup();
    clearMocks();
    vi.restoreAllMocks();
  });

  it("connects with the four values, and keeps no secret on the screen", async () => {
    await openValues();
    expect(field("リージョン").value).toBe("auto");
    type("バケットの URL", BUCKET.bucket_url);
    type("アクセスキー ID", BUCKET.key_id);
    // Without a secret, and none on this device, there is nothing to try
    await waitFor(() => expect(field("アクセスキー ID").value).toBe(BUCKET.key_id));
    expect(screen.queryByRole("button", { name: "つなぐ" })).toBeNull();
    type("シークレットアクセスキー", "secret");

    fireEvent.click(await connectWord());

    await waitFor(() => expect(screen.getByText(t().settings.connected)).toBeDefined());
    expect(sent).toStrictEqual([["connect_sync", { connection: { ...BUCKET, secret: "secret" } }]]);
    expect(screen.getByText(t().settings.connectedMessage)).toBeDefined();

    press("変更");
    await screen.findByLabelText("シークレットアクセスキー");
    expect(field("シークレットアクセスキー").value).toBe("");
  });

  // A device that syncs already has said it all in one line, so the four values are not there
  // until they are asked for
  it("connects with the code of another device", async () => {
    await open();
    expect(screen.queryByLabelText("バケットの URL")).toBeNull();
    type("接続コード", "mm1-abc");

    fireEvent.click(await connectWord());

    await waitFor(() => expect(screen.getByText(t().settings.connected)).toBeDefined());
    expect(sent).toStrictEqual([["connect_sync_with_code", { code: "mm1-abc" }]]);
  });

  // What was typed is what has to be mended, so it stays
  it("says why a connection did not work and keeps what was typed", async () => {
    await openValues();
    refusal = { kind: "noBucket" };
    type("バケットの URL", "https://r2.example/nots");
    type("アクセスキー ID", "key-id");
    type("シークレットアクセスキー", "secret");

    fireEvent.click(await connectWord());

    await waitFor(() =>
      expect(screen.getByText(t().settings.connectFailed(t().sync.reasons.noBucket))).toBeDefined(),
    );
    expect(field("バケットの URL").value).toBe("https://r2.example/nots");
    expect(field("シークレットアクセスキー").value).toBe("secret");
  });

  // The code holds the secret, so it is only on the screen once it was asked for, and it says so
  it("makes a connection code when asked, and copies it", async () => {
    config = BUCKET;
    hasKey = true;
    const copied = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    await open();
    expect(screen.queryByLabelText("接続コード")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "接続コードを作る" }));

    await waitFor(() => expect(field("接続コード").value).toBe("mm1-the-code"));
    expect(screen.getByText(t().settings.connectionCodeHint)).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "コピー" }));
    await waitFor(() => expect(copied).toHaveBeenCalledWith("mm1-the-code"));
  });

  // Only the key changed, or only the URL: the secret on this device stands for an empty field
  it("changes a connection without the secret being typed again, and can be called off", async () => {
    config = BUCKET;
    hasKey = true;
    await open();
    press("変更");
    await screen.findByLabelText("バケットの URL");
    type("バケットの URL", "https://r2.example/other");
    await connectWord();

    press("やめる");

    await waitFor(() => expect(screen.getByText(BUCKET.bucket_url)).toBeDefined());
    expect(sent).toStrictEqual([]);
  });

  // Calling it off would show the old connection while the new one is still being tried, and
  // a try that works is kept
  it("cannot be called off while the bucket is being tried", async () => {
    config = BUCKET;
    hasKey = true;
    await open();
    press("変更");
    const answer = Promise.withResolvers<null>();
    pending = answer.promise;

    fireEvent.click(await connectWord());

    const cancel = screen.getByRole("button", { name: "やめる" });
    await waitFor(() => expect(cancel).toHaveProperty("disabled", true));
    answer.resolve(null);
    await waitFor(() => expect(screen.getByText(t().settings.connectedMessage)).toBeDefined());
  });

  // Nix writes the settings of such a device. The one thing it must not write is the secret
  it("asks a device whose settings are fixed for the secret alone", async () => {
    config = BUCKET;
    editable = false;
    render(() => <Page />);

    await waitFor(() => expect(screen.getByText(BUCKET.bucket_url)).toBeDefined());
    expect(screen.queryByLabelText("バケットの URL")).toBeNull();
    type("シークレットアクセスキー", "secret");
    fireEvent.click(await connectWord());

    await waitFor(() =>
      expect(sent).toStrictEqual([
        ["connect_sync", { connection: { ...BUCKET, secret: "secret" } }],
      ]),
    );
  });

  // Everything about it is written in the file. Another device still needs its code
  it("offers nothing to change on a device whose connection is given in a file", async () => {
    config = { ...BUCKET, connection_file: "/run/secrets/code" };
    hasKey = true;
    editable = false;

    await open();

    expect(screen.getByText(BUCKET.bucket_url)).toBeDefined();
    expect(screen.getByText(t().settings.bucketGivenDesc)).toBeDefined();
    expect(screen.queryByRole("button", { name: "変更" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^切断/u })).toBeNull();
    expect(screen.getByRole("button", { name: "接続コードを作る" })).toBeDefined();
  });

  // Blank fields and no word would read as a device nobody has connected yet
  it("says that the file with the connection cannot be read", async () => {
    unread = { kind: "connectionFileUnread" };
    editable = false;

    render(() => <Page />);

    await waitFor(() =>
      expect(screen.getByText(t().sync.reasons.connectionFileUnread)).toBeDefined(),
    );
    // Nothing typed here could mend it
    expect(screen.queryByLabelText("接続コード")).toBeNull();
    expect(screen.queryByText(t().settings.connected)).toBeNull();
  });

  // A brush of the button must not stop the sync, so it is a held press like the other deletions
  it("disconnects on a held press and is as if never set up", async () => {
    config = BUCKET;
    hasKey = true;
    await open();
    const button = screen.getByRole("button", { name: /^切断/u });

    fireEvent.pointerDown(button, { pointerType: "mouse" });

    await waitFor(() => expect(sent).toStrictEqual([["disconnect_sync", {}]]), { timeout: 3000 });
    await waitFor(() => expect(field("接続コード").value).toBe(""));
    expect(screen.getByRole("button", { name: "1 台目を設定する" })).toBeDefined();
  });
});
