/**
 * The sync page of Settings: the bucket this device syncs through, and the key it reaches it
 * with. A bucket is only ever kept after it was tried, so there is nothing to save here.
 */

import { createSignal, onSettled, Show } from "solid-js";
import type { Accessor } from "solid-js";
import type { JSX } from "@solidjs/web";
import HoldButton from "../../components/HoldButton";
import { typedInvoke } from "../../lib/commands";
import type { Connection } from "../../lib/commands";
import { t } from "../../lib/i18n";
import { createWide } from "../../lib/media";
import { useShell } from "../../lib/shell";
import { syncErrorKind, syncErrorText, unreadSettingsText } from "../../lib/sync-status";
import { Row } from "./Rows";

/** What R2 calls its one region, and most buckets anyone would type here are R2's. */
const USUAL_REGION = "auto";

/** The line at the foot of a Settings page. Settings owns it; a page only writes to it. */
interface SettingsMessage {
  /** Shows the text until something replaces it. An empty string clears the line. */
  setMessage: (text: string) => void;
  /** Shows the text for two seconds. */
  flash: (text: string) => void;
}

interface SyncSettings {
  /** What is in the fields. The secret stays empty until one is typed: it is never read back. */
  typed: Accessor<Connection>;
  type: (part: Partial<Connection>) => void;
  /** A connection code pasted here. */
  code: Accessor<string>;
  setCode: (code: string) => void;
  /** False until the device was asked. The page waits, or a connected one would flash the fields. */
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
  busy: Accessor<boolean>;
  connect: () => Promise<void>;
  connectWithCode: () => Promise<void>;
  /** The connection code made for another device, once asked for. */
  madeCode: Accessor<string>;
  makeCode: () => Promise<void>;
  copyCode: () => Promise<void>;
  disconnect: () => Promise<void>;
}

/**
 * What the sync page shows and does.
 *
 * AIDEV-NOTE: Settings creates this, not SyncPage. Settings rebuilds a page on every
 * switch and this has to outlive that: the config is read once when Settings opens, and
 * what was typed but not tried yet is still there after a look at another page
 */
export function createSyncSettings({ setMessage, flash }: SettingsMessage): SyncSettings {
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
  const [busy, setBusy] = createSignal(false);
  const [madeCode, setMadeCode] = createSignal("");

  const type = (part: Partial<Connection>): void => {
    setTyped((now) => ({ ...now, ...part }));
  };

  /** Puts the device's own connection in the fields, and forgets every secret typed or shown. */
  const load = async (): Promise<void> => {
    setCode("");
    setMadeCode("");
    setChanging(false);
    try {
      const { bucket_url, region, key_id, connection_file } = await typedInvoke("get_sync_config");
      setTyped({ bucket_url, region: region || USUAL_REGION, key_id, secret: "" });
      setInFile(Boolean(connection_file));
    } catch (error) {
      // Opened with nothing configured, it starts blank
      setInFile(syncErrorKind(error) === "connectionFileUnread");
      const unread = unreadSettingsText(error);
      if (unread) {
        setMessage(unread);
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

  const attempt = async (tryIt: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setMessage("");
    try {
      await tryIt();
      await load();
      flash(t().settings.connectedMessage);
    } catch (error) {
      setMessage(t().settings.connectFailed(syncErrorText(error)));
    } finally {
      setBusy(false);
    }
  };

  const connect = (): Promise<void> =>
    attempt(() => typedInvoke("connect_sync", { connection: typed() }));

  const connectWithCode = (): Promise<void> =>
    attempt(() => typedInvoke("connect_sync_with_code", { code: code() }));

  const makeCode = async (): Promise<void> => {
    try {
      // Without a secret of its own it is made with the one the device holds
      setMadeCode(await typedInvoke("sync_connection_code", { connection: typed() }));
    } catch (error) {
      setMessage(syncErrorText(error));
    }
  };

  const copyCode = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(madeCode());
      flash(t().settings.connectionCodeCopied);
    } catch {
      setMessage(t().reach.copyFailed);
    }
  };

  const disconnect = async (): Promise<void> => {
    try {
      await typedInvoke("disconnect_sync");
      await load();
      flash(t().settings.disconnectedMessage);
    } catch (error) {
      setMessage(t().settings.disconnectFailed(syncErrorText(error)));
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
    cancelChange: load,
    busy,
    connect,
    connectWithCode,
    madeCode,
    makeCode,
    copyCode,
    disconnect,
  };
}

/** One field of the connection, its name over it. */
function Field(props: {
  label: string;
  value: string;
  onType: (value: string) => void;
  placeholder?: string;
  /** Not shown as it is typed. */
  secret?: boolean;
}): JSX.Element {
  return (
    <label class="settings-field">
      <span class="settings-field-label">{props.label}</span>
      <input
        type={props.secret ? "password" : "text"}
        class="settings-input settings-input--mono"
        value={props.value}
        onInput={(e) => props.onType(e.currentTarget.value)}
        placeholder={props.placeholder}
        autocomplete="off"
        autocapitalize="off"
        autocorrect="off"
        spellcheck={false}
      />
    </label>
  );
}

/** One part of the connection that the settings file fixes. */
function Fixed(props: { label: string; value: string }): JSX.Element {
  return (
    <div class="settings-field">
      <span class="settings-field-label">{props.label}</span>
      <p class="settings-readonly">{props.value}</p>
    </div>
  );
}

/** The bucket this device is connected to, and what can be done with that. */
function ConnectedRow(props: { sync: SyncSettings }): JSX.Element {
  return (
    <Row
      label={t().settings.bucket}
      desc={props.sync.given() ? t().settings.bucketGivenDesc : undefined}
      tall
    >
      <p class="settings-status">
        <span class="settings-dot settings-dot--on" />
        {t().settings.connected}
      </p>
      <p class="settings-readonly">{props.sync.typed().bucket_url}</p>

      <Show when={props.sync.madeCode()}>
        {(made) => (
          <>
            <input
              type="text"
              class="settings-input settings-input--mono"
              aria-label={t().settings.connectionCode}
              value={made()}
              readonly
              onFocus={(e) => e.currentTarget.select()}
            />
            <p class="settings-hint">{t().settings.connectionCodeHint}</p>
          </>
        )}
      </Show>

      <div class="settings-actions">
        <Show
          when={props.sync.madeCode()}
          fallback={
            <button
              type="button"
              class="button-secondary"
              onClick={() => {
                void props.sync.makeCode();
              }}
            >
              {t().settings.makeConnectionCode}
            </button>
          }
        >
          <button
            type="button"
            class="button-primary"
            onClick={() => {
              void props.sync.copyCode();
            }}
          >
            {t().settings.copyConnectionCode}
          </button>
        </Show>
        <Show when={!props.sync.given()}>
          <button type="button" class="button-secondary" onClick={() => props.sync.change()}>
            {t().settings.changeConnection}
          </button>
          <HoldButton
            label={t().settings.disconnect}
            hint={t().settings.disconnectHold}
            danger
            onConfirm={() => {
              void props.sync.disconnect();
            }}
          />
        </Show>
      </div>
    </Row>
  );
}

/** Where a bucket is named: by another device's code, or by its values. */
function ConnectRows(props: { sync: SyncSettings }): JSX.Element {
  /** Everything a try needs. A secret left empty stands for the one this device holds. */
  const complete = (): boolean => {
    const { bucket_url, key_id, secret } = props.sync.typed();
    return Boolean(bucket_url.trim() && key_id.trim() && (secret || props.sync.connected()));
  };

  return (
    <>
      <Row
        label={t().settings.connectionCode}
        desc={t().settings.connectionCodeDesc}
        labelFor="settings-connection-code"
        tall
      >
        <input
          id="settings-connection-code"
          type="password"
          class="settings-input settings-input--mono"
          value={props.sync.code()}
          onInput={(e) => props.sync.setCode(e.currentTarget.value)}
          placeholder="mm1-…"
          autocomplete="off"
        />
        <div class="settings-actions">
          <button
            type="button"
            class="button-primary"
            disabled={props.sync.busy() || !props.sync.code().trim()}
            onClick={() => {
              void props.sync.connectWithCode();
            }}
          >
            {props.sync.busy() ? t().settings.connecting : t().settings.connect}
          </button>
        </div>
      </Row>

      <Row
        label={t().settings.bucket}
        desc={props.sync.editable() ? t().settings.bucketDesc : t().settings.bucketFixedDesc}
        tall
      >
        <Show
          when={props.sync.editable()}
          fallback={
            <>
              <Fixed label={t().settings.bucketUrl} value={props.sync.typed().bucket_url} />
              <Fixed label={t().settings.keyId} value={props.sync.typed().key_id} />
            </>
          }
        >
          <Field
            label={t().settings.bucketUrl}
            value={props.sync.typed().bucket_url}
            onType={(bucket_url) => props.sync.type({ bucket_url })}
            placeholder="https://….r2.cloudflarestorage.com/notes"
          />
          <Field
            label={t().settings.region}
            value={props.sync.typed().region}
            onType={(region) => props.sync.type({ region })}
          />
          <Field
            label={t().settings.keyId}
            value={props.sync.typed().key_id}
            onType={(key_id) => props.sync.type({ key_id })}
          />
        </Show>
        <Field
          label={t().settings.secret}
          value={props.sync.typed().secret}
          onType={(secret) => props.sync.type({ secret })}
          placeholder={props.sync.connected() ? t().settings.secretHeld : undefined}
          secret
        />
        <div class="settings-actions">
          <button
            type="button"
            class="button-primary"
            disabled={props.sync.busy() || !complete()}
            onClick={() => {
              void props.sync.connect();
            }}
          >
            {props.sync.busy() ? t().settings.connecting : t().settings.connect}
          </button>
          <Show when={props.sync.changing()}>
            <button
              type="button"
              class="button-secondary"
              disabled={props.sync.busy()}
              onClick={() => {
                void props.sync.cancelChange();
              }}
            >
              {t().common.cancel}
            </button>
          </Show>
        </div>
      </Row>
    </>
  );
}

export default function SyncPage(props: { sync: SyncSettings }): JSX.Element {
  const shell = useShell();
  const wide = createWide();
  return (
    <Show when={props.sync.loaded()}>
      {/* A phone draws no state while all is well, so the details have no mark to be opened
          from. The switches in them are settings, and this is where those are looked for */}
      <Show when={!wide() && props.sync.connected()}>
        <Row label={t().settings.autoSync} desc={t().settings.autoSyncDesc}>
          <button
            type="button"
            class="button-secondary"
            onClick={(e) => shell.togglePopover("sync", e.currentTarget)}
          >
            {t().settings.autoSyncOpen}
          </button>
        </Row>
      </Show>
      <Show
        when={!props.sync.connected() || props.sync.changing()}
        fallback={<ConnectedRow sync={props.sync} />}
      >
        {/* The file is there to be mended, and nothing typed here would do it */}
        <Show
          when={!props.sync.given()}
          fallback={<Row label={t().settings.bucket} desc={t().settings.bucketGivenDesc} tall />}
        >
          <ConnectRows sync={props.sync} />
        </Show>
      </Show>
    </Show>
  );
}
