/** The images a body can show where it says `:name:`: what is registered, and how one is added. */

import { createMemo, createSignal, For, refresh, Show } from "solid-js";
import type { Accessor } from "solid-js";
import type { JSX } from "@solidjs/web";
import FootSheet from "../../components/FootSheet";
import SheetField from "../../components/SheetField";
import ThingSheet from "../../components/ThingSheet";
import { createAside } from "../../lib/aside";
import { errorText, typedInvoke } from "../../lib/commands";
import type { GlyphSummary } from "../../lib/commands";
import {
  glyphFormatOf,
  glyphs,
  isGlyphName,
  loadGlyphs,
  planGlyphImport,
  suggestGlyphName,
} from "../../lib/glyphs";
import { t } from "../../lib/i18n";
import type { PickRow } from "../../lib/pick";

const UNDO_MS = 5000;

/** An image chosen but not yet registered. Saved once a name is decided. */
interface PendingGlyph {
  file: File;
  format: "png" | "svg";
}

/** An image file as base64. IPC carries only strings. */
async function readAsBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  // Passing it all to fromCodePoint at once hits the argument limit. Even a file at the 256 KiB cap is chunked
  for (let at = 0; at < bytes.length; at += 0x80_00) {
    binary += String.fromCodePoint(...bytes.subarray(at, at + 0x80_00));
  }
  return btoa(binary);
}

async function write(name: string, format: PendingGlyph["format"], file: File): Promise<void> {
  await typedInvoke("save_glyph", { name, format, dataBase64: await readAsBase64(file) });
}

export interface GlyphState {
  registered: Accessor<GlyphSummary[]>;
  pending: Accessor<PendingGlyph | null>;
  name: Accessor<string>;
  setName: (name: string) => void;
  /** One file asks for its name; two or more are registered under the names they have. */
  pick: (list: FileList | null) => void;
  save: () => Promise<void>;
  cancel: () => void;
  saving: Accessor<boolean>;
  remove: (glyph: GlyphSummary) => void;
  /** What went wrong last, in words, or nothing. */
  fault: Accessor<string>;
}

/**
 * What the sheet shows and does. Settings creates it: a name taken off the list stays off it while
 * its deletion can still be undone, whether the sheet is up or not.
 */
export function createGlyphState(say: (text: string, undo?: () => void) => void): GlyphState {
  const list = createAside(() => typedInvoke("list_glyphs"));
  const [hidden, setHidden] = createSignal<string[]>([]);
  const [pending, setPending] = createSignal<PendingGlyph | null>(null);
  const [name, setName] = createSignal("");
  const [saving, setSaving] = createSignal(false);
  const [fault, setFault] = createSignal("");

  /** The renderer's own table is reread too, so a body gone back to can look the image up. */
  const reread = async (): Promise<void> => {
    await refresh(list);
    await loadGlyphs();
  };

  const cancel = (): void => {
    setPending(null);
    setName("");
    setFault("");
  };

  const pickOne = (file: File): void => {
    const format = glyphFormatOf(file.name);
    if (!format) {
      setFault(t().settings.glyphUnsupported);
      return;
    }
    setFault("");
    setPending({ file, format });
    setName(suggestGlyphName(file.name));
  };

  /**
   * A folder or a multi-selection. Names are taken from the file names without
   * asking, and all are registered at once. core replaces a same name, so it is
   * an overwrite; the sheet says so.
   */
  const importAll = async (files: File[]): Promise<void> => {
    const plan = planGlyphImport(files);
    setSaving(true);
    setFault("");
    let savedCount = 0;
    let failed = 0;
    try {
      for (const { name: from, format, file } of plan.ready) {
        try {
          // Written one at a time. There is no reason to make them race into the same folder
          // oxlint-disable-next-line no-await-in-loop
          await write(from, format, file);
          savedCount += 1;
        } catch {
          // One failure does not stop the rest. A broken SVG in the mix still lets the others register
          failed += 1;
        }
      }
      // Once, at the end. Reading per file makes the list jump once per file
      await reread();
    } finally {
      setSaving(false);
    }
    say(t().settings.glyphsImported(savedCount, plan.skipped.length + failed));
  };

  const save = async (): Promise<void> => {
    const image = pending();
    const named = name().trim();
    if (!image || !isGlyphName(named) || saving()) {
      return;
    }
    setSaving(true);
    setFault("");
    try {
      await write(named, image.format, image.file);
      cancel();
      await reread();
      say(t().settings.glyphSaved(named));
    } catch (error) {
      setFault(t().settings.glyphSaveFailed(errorText(error)));
    } finally {
      setSaving(false);
    }
  };

  // Delete + Undo. The same 5-second tombstone as templates
  const remove = (glyph: GlyphSummary): void => {
    const show = (): void => {
      setHidden((names) => names.filter((one) => one !== glyph.name));
    };
    setHidden((names) => [...names, glyph.name]);

    const commit = setTimeout(() => {
      void (async () => {
        await typedInvoke("delete_glyph", { name: glyph.name });
        await reread();
        show();
      })();
    }, UNDO_MS);

    say(t().settings.glyphDeleted, () => {
      clearTimeout(commit);
      show();
    });
  };

  return {
    registered: () => (list() ?? []).filter((glyph) => !hidden().includes(glyph.name)),
    pending,
    name,
    setName,
    pick: (picked) => {
      const files = [...(picked ?? [])];
      const [only] = files;
      if (files.length === 1 && only) {
        pickOne(only);
      } else if (files.length > 1) {
        void importAll(files);
      }
    },
    save,
    cancel,
    saving,
    remove,
    fault,
  };
}

/** A glyph beside the name a body calls it by. */
function Named(props: { name: string }): JSX.Element {
  return (
    <>
      <Show when={glyphs().get(props.name)}>
        {(url) => (
          <>
            <img class="glyph" src={url()} alt="" draggable={false} />{" "}
          </>
        )}
      </Show>
      {`:${props.name}:`}
    </>
  );
}

export default function GlyphSheet(props: {
  glyphs: GlyphState;
  lift?: number;
  onClose: () => void;
}): JSX.Element {
  let files: HTMLInputElement | undefined;
  let folder: HTMLInputElement | undefined;
  /** The one pressed: its own sheet stands where the list did, and the way out of it is the list. */
  const [asked, setAsked] = createSignal<string | null>(null);
  const askedGlyph = (): GlyphSummary | undefined =>
    props.glyphs.registered().find((glyph) => glyph.name === asked());

  const words = createMemo((): PickRow[] => {
    const { glyphs: state } = props;
    if (!state.pending()) {
      const disabled = state.saving();
      return [
        { id: "file", label: t().settings.addGlyph, disabled, run: () => files?.click() },
        { id: "folder", label: t().settings.addGlyphsFolder, disabled, run: () => folder?.click() },
      ];
    }
    const save: PickRow = {
      id: "save",
      label: t().common.save,
      disabled: state.saving(),
      run: () => {
        void state.save();
      },
    };
    return [
      ...(isGlyphName(state.name().trim()) ? [save] : []),
      { id: "cancel", label: t().common.cancel, run: () => state.cancel() },
    ];
  });

  const take = (input: HTMLInputElement): void => {
    props.glyphs.pick(input.files);
    // So that choosing the same file again still fires change
    input.value = "";
  };

  const list = (): JSX.Element => (
    <FootSheet
      label={t().settings.glyphs}
      lift={props.lift}
      words={words()}
      onClose={() => props.onClose()}
    >
      <Show
        when={props.glyphs.pending()}
        fallback={
          <>
            <p class="sheet-line">{t().settings.glyphsHint}</p>
            <div class="sheet-words" role="group" aria-label={t().settings.glyphs}>
              <For each={props.glyphs.registered()} keyed={(glyph) => glyph.name}>
                {(glyph) => (
                  <button
                    type="button"
                    class="sheet-word"
                    aria-haspopup="dialog"
                    onClick={() => setAsked(glyph().name)}
                  >
                    {/* In a line of its own, or the space after the image would go */}
                    <span>
                      <Named name={glyph().name} />
                    </span>
                  </button>
                )}
              </For>
            </div>
          </>
        }
      >
        {(image) => (
          <>
            <p class="sheet-line">
              <img
                class="glyph"
                src={URL.createObjectURL(image().file)}
                alt={t().settings.glyphImage}
                draggable={false}
              />
            </p>
            <SheetField
              first
              label={t().settings.glyphName}
              value={props.glyphs.name()}
              onInput={props.glyphs.setName}
              onEnter={() => {
                void props.glyphs.save();
              }}
            />
            <p class="sheet-line">{t().settings.glyphNameHint}</p>
          </>
        )}
      </Show>
      <Show when={props.glyphs.fault()}>
        {(why) => (
          <p class="sheet-line" data-tone="danger" role="alert">
            {why()}
          </p>
        )}
      </Show>
      {/* No dialog plugin is added. The browser's file picker is enough. AIDEV-NOTE:
          webkitdirectory is non-standard, but every engine reads it for a folder pick. It is not
          in Solid's JSX types, so it is set through a ref. Android's WebView sometimes cannot show
          it, so the other input takes several files as well. accept has no effect on a folder
          pick; planGlyphImport does the filtering of the contents */}
      <input
        ref={files}
        type="file"
        hidden
        accept=".png,.svg,image/png,image/svg+xml"
        multiple
        aria-label={t().settings.addGlyph}
        onChange={(e) => take(e.currentTarget)}
      />
      <input
        ref={(el) => {
          folder = el;
          el.setAttribute("webkitdirectory", "");
        }}
        type="file"
        hidden
        multiple
        aria-label={t().settings.addGlyphsFolder}
        onChange={(e) => take(e.currentTarget)}
      />
    </FootSheet>
  );

  return (
    <Show when={askedGlyph()} fallback={list()}>
      {(glyph) => (
        <ThingSheet
          label={`:${glyph().name}:`}
          title={<Named name={glyph().name} />}
          lift={props.lift}
          rows={[
            {
              id: "delete",
              label: t().common.delete,
              icon: "trash",
              does: "changes",
              tone: "danger",
              hold: t().palm.holdDelete,
              run: () => props.glyphs.remove(glyph()),
            },
          ]}
          onClose={() => setAsked(null)}
        />
      )}
    </Show>
  );
}
