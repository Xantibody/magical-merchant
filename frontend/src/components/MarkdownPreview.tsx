import { createDeferred, createSignal, onCleanup, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { typedInvoke } from "../lib/commands";
import { createCopyFeedback } from "../lib/copy-feedback";
import { exportName, rasterize, sizedSvg, textToBase64 } from "../lib/diagram-export";
import { t } from "../lib/i18n";
import { renderMarkdown } from "../lib/markdown";
import { resolvedTheme } from "../lib/theme";
import { zoomSize } from "../lib/zoom-transform";
import DiagramZoom from "./DiagramZoom";
import "../styles/markdown-preview.css";
import type { ExportFormat } from "../lib/diagram-export";
import type { LineMark } from "../lib/diff-marks";
import type { ZoomedDiagram } from "./DiagramZoom";

interface MarkdownPreviewProps {
  source: string;
  /** Lookup table that draws `[[ID]]` as a title. Without it the stored form shows. */
  noteTitles?: ReadonlyMap<string, string>;
  /** Registry that draws `:name:` as an image. Without it the stored form shows. */
  glyphs?: ReadonlyMap<string, string>;
  /** Leading part of the filename when exporting a diagram. The note's stem. Without it, a generic name */
  exportStem?: string;
  /** Text shown to the user when an export fails. Without it, the failure is silent */
  onError?: (message: string) => void;
  /**
   * Per-line marks while the history is open (`lib/diff-marks.ts`). When given,
   * +/- stand in the margin. Neither the body's colour nor its text changes.
   */
  marks?: readonly (LineMark | undefined)[];
}

/** Time until "copied" goes back to "copy". Same as the editor's node view */
const COPY_RESET_MS = 1500;

/** The PNG background. Left transparent, the lines vanish in a viewer with a dark background */
function surfaceColor(): string {
  const color = getComputedStyle(document.documentElement).getPropertyValue("--app-surface");
  return color.trim() || "#ffffff";
}

export default function MarkdownPreview(props: MarkdownPreviewProps): JSX.Element {
  /** The diagram on its sheet, and which of the note's it is: what it is saved as counts them */
  const [zoomed, setZoomed] = createSignal<(ZoomedDiagram & { index: number }) | undefined>();

  let root: HTMLDivElement | undefined;

  // Deferred: the last render stays up until the next is ready, and nothing else waits for it
  const html = createDeferred(
    () => {
      // mermaid bakes the theme colours into the SVG, so a theme switch forces a redraw. The
      // tool labels are baked into the output too, so a language change redraws as well
      resolvedTheme();
      t();
      return props.source
        ? renderMarkdown(props.source, props.noteTitles, props.glyphs, props.marks)
        : "";
    },
    { loadingValue: "" },
  );

  // The button showing "copied". It lives inside innerHTML, so a signal cannot hold it; the
  // pressed button itself is changed. Losing that on a redraw is fine
  let copiedButton: HTMLElement | undefined;

  const applyCopyState = (copied: boolean): void => {
    if (!copiedButton) {
      return;
    }
    copiedButton.textContent = copied ? t().common.copied : t().common.copy;
  };

  const copyFeedback = createCopyFeedback(
    (text) => navigator.clipboard.writeText(text),
    applyCopyState,
    COPY_RESET_MS,
  );
  onCleanup(() => copyFeedback.dispose());

  const copyBlock = (button: HTMLElement): void => {
    const source = button.closest("pre")?.dataset.source;
    if (source === undefined) {
      return;
    }
    // Moving to another block takes the previous mark down. There is only one reset timer, for the last copy
    if (copiedButton !== button) {
      applyCopyState(false);
      copiedButton = button;
    }
    copyFeedback.copy(source);
  };

  // Unlike the body, a diagram cannot wrap. On a narrow screen it is shrunk to
  // fit the width and opens at full size only when pressed
  const openZoom = (figure: Element): void => {
    const svg = figure.querySelector<SVGSVGElement>(".mermaid-figure svg");
    const size = svg && zoomSize(svg.viewBox.baseVal, svg.getBoundingClientRect());
    // A diagram that cannot be measured does not open: it would be an empty sheet
    if (!svg || !size) {
      return;
    }
    const figures = [...(root?.querySelectorAll(".mermaid-block") ?? [])];
    setZoomed({ svg: svg.outerHTML, ...size, index: figures.indexOf(figure) + 1 });
  };

  /** To the native save dialog. Cancel is not a failure, so it says nothing */
  const exportDiagram = async (
    diagram: { svg: string; index: number },
    format: ExportFormat,
  ): Promise<void> => {
    try {
      const dataBase64 =
        format === "svg"
          ? textToBase64(sizedSvg(diagram.svg))
          : await rasterize(diagram.svg, surfaceColor());
      await typedInvoke("save_export", {
        suggestedName: exportName(props.exportStem, diagram.index, format),
        dataBase64,
      });
    } catch {
      props.onError?.(t().preview.exportFailed);
    }
  };

  /** What is pressed is static HTML inside the render output, so it is received in this one place */
  const onClick = (e: MouseEvent): void => {
    const target = e.target instanceof Element ? e.target : null;
    const copy = target?.closest<HTMLElement>(".code-copy");
    if (copy) {
      copyBlock(copy);
      return;
    }
    const figure = target?.closest(".mermaid-block");
    if (figure) {
      openZoom(figure);
    }
  };

  // Enter anywhere else in the viewer starts writing: standing on a diagram it opens that
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === "Enter" && e.target instanceof Element && e.target.matches(".mermaid-block")) {
      e.preventDefault();
      e.stopPropagation();
      openZoom(e.target);
    }
  };

  return (
    <>
      <div
        ref={root}
        class={["markdown-preview", { "markdown-preview--marked": props.marks !== undefined }]}
        innerHTML={html()}
        onClick={onClick}
        onKeyDown={onKeyDown}
        role="presentation"
      />

      <Show when={zoomed()}>
        {(diagram) => (
          <DiagramZoom
            diagram={diagram()}
            onSave={(format) => {
              void exportDiagram(diagram(), format);
            }}
            onClose={() => setZoomed(undefined)}
          />
        )}
      </Show>
    </>
  );
}
