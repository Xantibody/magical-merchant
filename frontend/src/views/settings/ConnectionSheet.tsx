/**
 * The bucket this device syncs through, and the key it reaches it with. A bucket is only ever kept
 * after it was tried, so there is nothing to save here.
 */

import { createMemo, createSignal, onSettled, Show } from "solid-js";
import type { Accessor } from "solid-js";
import type { JSX } from "@solidjs/web";
import FootSheet from "../../components/FootSheet";
import PickRows from "../../components/PickRows";
import SheetField from "../../components/SheetField";
import { typedInvoke } from "../../lib/commands";
import type { Connection } from "../../lib/commands";
import { t } from "../../lib/i18n";
import type { PickRow } from "../../lib/pick";
import { syncErrorKind, syncErrorText, unreadSettingsText } from "../../lib/sync-status";

/** What R2 calls its one region, and most buckets anyone would type here are R2's. */
const USUAL_REGION = "auto";

export interface ConnectionState {
  /** What is in the fields. The secret stays empty until one is typed: it is never read back. */
  typed: Accessor<Connection>;
  type: (part: Partial<Connection>) => void;
  /** A connection code pasted here. */
  code: Accessor<string>;
  setCode: (code: string) => void;
  /** False until the device was asked. The sheet waits, or a connected one would flash the fields. */
  loaded: Accessor<boolean>;
  /** The settings name a bucket and this device holds the key's secret. */
  connected: Accessor<boolean>;
  editable: Accessor<boolean>;
  /** The connection lies in a file the settings name, and the app may not write those. */
  given: Accessor<boolean>;
  /** The fields are open although a bucket is connected. */
  changing: Accessor<boolean>;
  change: () => void;
  /** Closes the fields, and puts back what the device has. */
  cancelChange: () => Promise<void>;
  /** The bucket's own values are asked for, where another device's code would say them all. */
  first: Accessor<boolean>;
  askValues: () => void;
  /** There is enough in the fields to try. */
  complete: Accessor<boolean>;
  busy: Accessor<boolean>;
  connect: () => Promise<void>;
  /** The connection code made for another device, once asked for. */
  madeCode: Accessor<string>;
  makeCode: () => Promise<void>;
  copyCode: () => Promise<void>;
  disconnect: () => Promise<void>;
  /** What went wrong last, in words, or nothing. */
  fault: Accessor<string>;
}

/**
 * What the sheet shows and does.
 *
 * AIDEV-NOTE: Settings creates this, not the sheet. A press on the page puts a sheet away, and
 * what was typed but not tried yet has to be there when it is called up again
 */
export function createConnection(say: (text: string) => void): ConnectionState {
  const [typed, setTyped] = createSignal<Connection>({
    bucket_url: "",
    region: USUAL_REGION,
    key_id: "",
    secret: "",
  });
  const [code, setCode] = createSignal("");
  const [loaded, setLoaded] = createSignal(false);
  const [connected, setConnected] = createSignal(false);
  const [editable, setEditable] = createSignal(false);
  const [inFile, setInFile] = createSignal(false);
  const [changing, setChanging] = createSignal(false);
  const [first, setFirst] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [madeCode, setMadeCode] = createSignal("");
  const [fault, setFault] = createSignal("");

  const type = (part: Partial<Connection>): void => {
    setTyped((now) => ({ ...now, ...part }));
  };

  /** Puts the device's own connection in the fields, and forgets every secret typed or shown. */
  const load = async (): Promise<void> => {
    setCode("");
    setMadeCode("");
    setChanging(false);
    setFirst(false);
    try {
      const { bucket_url, region, key_id, connection_file } = await typedInvoke("get_sync_config");
      setTyped({ bucket_url, region: region || USUAL_REGION, key_id, secret: "" });
      setInFile(Boolean(connection_file));
    } catch (error) {
      // Opened with nothing configured, it starts blank
      setInFile(syncErrorKind(error) === "connectionFileUnread");
      const unread = unreadSettingsText(error);
      if (unread) {
        setFault(unread);
      }
    }
    try {
      setConnected(await typedInvoke("has_sync_key"));
    } catch {
      setConnected(false);
    }
  };

  onSettled(() => {
    void (async () => {
      try {
        setEditable(await typedInvoke("is_sync_config_editable"));
      } catch {
        setEditable(false);
      }
      await load();
      setLoaded(true);
    })();
  });

  /** A secret left empty stands for the one this device holds. */
  const complete = (): boolean => {
    const { bucket_url, key_id, secret } = typed();
    return Boolean(
      code().trim() || (bucket_url.trim() && key_id.trim() && (secret || connected())),
    );
  };

  /** A code says all there is to say, so one that was pasted is what is tried. */
  const connect = async (): Promise<void> => {
    if (busy() || !complete()) {
      return;
    }
    setBusy(true);
    setFault("");
    try {
      await (code().trim()
        ? typedInvoke("connect_sync_with_code", { code: code() })
        : typedInvoke("connect_sync", { connection: typed() }));
      await load();
      say(t().settings.connectedMessage);
    } catch (error) {
      setFault(t().settings.connectFailed(syncErrorText(error)));
    } finally {
      setBusy(false);
    }
  };

  const makeCode = async (): Promise<void> => {
    try {
      // Without a secret of its own it is made with the one the device holds
      setMadeCode(await typedInvoke("sync_connection_code", { connection: typed() }));
    } catch (error) {
      setFault(syncErrorText(error));
    }
  };

  const copyCode = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(madeCode());
      say(t().settings.connectionCodeCopied);
    } catch {
      setFault(t().reach.copyFailed);
    }
  };

  const disconnect = async (): Promise<void> => {
    try {
      await typedInvoke("disconnect_sync");
      await load();
      say(t().settings.disconnectedMessage);
    } catch (error) {
      setFault(t().settings.disconnectFailed(syncErrorText(error)));
    }
  };

  return {
    typed,
    type,
    code,
    setCode,
    loaded,
    connected,
    editable,
    given: () => inFile() && !editable(),
    changing,
    change: () => setChanging(true),
    cancelChange: async () => {
      setFault("");
      await load();
    },
    first,
    askValues: () => setFirst(true),
    complete,
    busy,
    connect,
    madeCode,
    makeCode,
    copyCode,
    disconnect,
    fault,
  };
}

/** The bucket this device is connected to, and what can be done with that. */
function Connected(props: { connection: ConnectionState }): JSX.Element {
  const rows = createMemo((): PickRow[] => {
    const { connection } = props;
    return [
      ...(connection.madeCode()
        ? []
        : [
            {
              id: "code",
              label: t().settings.makeConnectionCode,
              run: () => {
                void connection.makeCode();
              },
            },
          ]),
      ...(connection.given()
        ? []
        : [
            { id: "change", label: t().settings.changeConnection, run: () => connection.change() },
            {
              id: "disconnect",
              label: t().settings.disconnect,
              hold: t().settings.disconnectHold,
              tone: "danger" as const,
              run: () => {
                void connection.disconnect();
              },
            },
          ]),
    ];
  });

  return (
    <>
      <p class="sheet-line">{t().settings.connected}</p>
      <p class="sheet-line">{props.connection.typed().bucket_url}</p>
      <Show when={props.connection.given()}>
        <p class="sheet-line">{t().settings.bucketGivenDesc}</p>
      </Show>
      <Show when={props.connection.madeCode()}>
        {(made) => (
          <>
            <SheetField readonly label={t().settings.connectionCode} value={made()} />
            <p class="sheet-line">{t().settings.connectionCodeHint}</p>
          </>
        )}
      </Show>
      <PickRows rows={rows()} />
    </>
  );
}

/** Where a bucket is named: by another device's code, or by its values. */
function Fields(props: { connection: ConnectionState }): JSX.Element {
  const values = (): boolean =>
    props.connection.first() || props.connection.changing() || !props.connection.editable();
  const enter = (): void => {
    void props.connection.connect();
  };

  return (
    <>
      <p class="sheet-line">{t().settings.connectionCodeDesc}</p>
      <SheetField
        secret
        label={t().settings.connectionCode}
        value={props.connection.code()}
        placeholder="mm1-…"
        onInput={props.connection.setCode}
        onEnter={enter}
      />
      <Show
        when={values()}
        fallback={
          <PickRows
            rows={[
              {
                id: "first",
                label: t().firstRun.firstDevice,
                run: () => props.connection.askValues(),
              },
            ]}
          />
        }
      >
        <Show
          when={props.connection.editable()}
          fallback={
            <>
              <p class="sheet-line">{t().settings.bucketFixedDesc}</p>
              <p class="sheet-line">{props.connection.typed().bucket_url}</p>
            </>
          }
        >
          <p class="sheet-line">{t().settings.bucketDesc}</p>
          <SheetField
            label={t().settings.bucketUrl}
            value={props.connection.typed().bucket_url}
            onInput={(bucket_url) => props.connection.type({ bucket_url })}
            placeholder="https://….r2.cloudflarestorage.com/notes"
            onEnter={enter}
          />
          <SheetField
            label={t().settings.region}
            value={props.connection.typed().region}
            onInput={(region) => props.connection.type({ region })}
            onEnter={enter}
          />
          <SheetField
            label={t().settings.keyId}
            value={props.connection.typed().key_id}
            onInput={(key_id) => props.connection.type({ key_id })}
            onEnter={enter}
          />
        </Show>
        <SheetField
          secret
          label={t().settings.secret}
          value={props.connection.typed().secret}
          onInput={(secret) => props.connection.type({ secret })}
          placeholder={props.connection.connected() ? t().settings.secretHeld : undefined}
          onEnter={enter}
        />
      </Show>
    </>
  );
}

export default function ConnectionSheet(props: {
  connection: ConnectionState;
  lift?: number;
  onClose: () => void;
}): JSX.Element {
  const asking = (): boolean =>
    !props.connection.given() && (!props.connection.connected() || props.connection.changing());
  /** Beside "close": the way on, offered once there is something to go on with. */
  const words = createMemo((): PickRow[] => {
    const { connection } = props;
    if (!asking()) {
      return connection.madeCode()
        ? [
            {
              id: "copy",
              label: t().settings.copyConnectionCode,
              run: () => {
                void connection.copyCode();
              },
            },
          ]
        : [];
    }
    const connect: PickRow = {
      id: "connect",
      label: connection.busy() ? t().settings.connecting : t().settings.connect,
      disabled: connection.busy(),
      run: () => {
        void connection.connect();
      },
    };
    return [
      ...(connection.complete() ? [connect] : []),
      ...(connection.changing()
        ? [
            {
              id: "cancel",
              label: t().common.cancel,
              // A try that works is kept, so calling it off halfway would show the wrong one
              disabled: connection.busy(),
              run: () => {
                void connection.cancelChange();
              },
            },
          ]
        : []),
    ];
  });

  return (
    <Show when={props.connection.loaded()}>
      <FootSheet
        label={t().settings.bucket}
        lift={props.lift}
        words={words()}
        onClose={() => props.onClose()}
      >
        <Show
          when={asking()}
          fallback={
            <Show
              when={props.connection.connected()}
              // The file is there to be mended, and nothing typed here would do it
              fallback={<p class="sheet-line">{t().settings.bucketGivenDesc}</p>}
            >
              <Connected connection={props.connection} />
            </Show>
          }
        >
          <Fields connection={props.connection} />
        </Show>
        <Show when={props.connection.fault()}>
          {(why) => (
            <p class="sheet-line" data-tone="danger" role="alert">
              {why()}
            </p>
          )}
        </Show>
      </FootSheet>
    </Show>
  );
}
