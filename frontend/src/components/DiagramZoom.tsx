import { onSettled } from "solid-js";
import { Portal } from "@solidjs/web";
import type { JSX } from "@solidjs/web";
import type { ExportFormat } from "../lib/diagram-export";
import { t } from "../lib/i18n";
import type { PickRow } from "../lib/pick";
import { fitToViewport, toCss, wheelFactor, zoomAtPoint } from "../lib/zoom-transform";
import FootSheet from "./FootSheet";
import type { Point, Transform } from "../lib/zoom-transform";

export interface ZoomedDiagram {
  svg: string;
  /** The diagram's natural size in px. It is the viewBox width and height, the same value mermaid writes as the SVG's max-width */
  width: number;
  height: number;
}

/** The factor for one press of a word at the foot. It feels like plus or minus 25% */
const STEP = 1.25;

/** The factor for one double click. Larger than the words', so one action reaches a size you can read at */
const DOUBLE_CLICK = 1.6;

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/**
 * Reads a diagram on a sheet as high as the window. The wheel (a trackpad pinch arrives as
 * ctrl+wheel) and two fingers set the scale, a drag sets the position. On opening it is placed
 * in the middle at a size that fits.
 *
 * Pressing the background does not close it: that cannot be told apart from the start of a
 * drag. It closes with Escape or the row's first word.
 */
export default function DiagramZoom(props: {
  diagram: ZoomedDiagram;
  onSave: (format: ExportFormat) => void;
  onClose: () => void;
}): JSX.Element {
  let stage: HTMLDivElement | undefined;
  let canvas: HTMLDivElement | undefined;

  // The scale and the position are not signals. Rather than causing a re-render on every
  // wheel or drag step, the DOM transform is written directly
  let current: Transform = { scale: 1, tx: 0, ty: 0 };

  const apply = (next: Transform): void => {
    current = next;
    if (canvas) {
      canvas.style.transform = toCss(next);
    }
  };

  const viewport = (): { width: number; height: number } => ({
    width: stage?.clientWidth ?? 0,
    height: stage?.clientHeight ?? 0,
  });

  const fitToScreen = (): void => {
    apply(fitToViewport(viewport(), props.diagram));
  };

  /** Client coordinates to coordinates from the top left of where the diagram lies */
  const local = (clientX: number, clientY: number): Point => {
    const rect = stage?.getBoundingClientRect();
    return { x: clientX - (rect?.left ?? 0), y: clientY - (rect?.top ?? 0) };
  };

  const zoomAt = (point: Point, factor: number): void => {
    apply(zoomAtPoint(current, point, factor));
  };

  const zoomCenter = (factor: number): void => {
    const { width, height } = viewport();
    zoomAt({ x: width / 2, y: height / 2 }, factor);
  };

  // The fingers (pointers) held down. One is a drag, two is a pinch
  const pointers = new Map<number, Point>();

  const onPointerDown = (e: PointerEvent): void => {
    stage?.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, local(e.clientX, e.clientY));
    stage?.classList.add("is-dragging");
  };

  const onPointerMove = (e: PointerEvent): void => {
    const previous = pointers.get(e.pointerId);
    if (!previous) {
      return;
    }
    const point = local(e.clientX, e.clientY);
    pointers.set(e.pointerId, point);

    if (pointers.size === 1) {
      apply({
        ...current,
        tx: current.tx + point.x - previous.x,
        ty: current.ty + point.y - previous.y,
      });
      return;
    }
    // Pinch: the change in the gap between the two is the scale, the midpoint's movement is
    // the translation
    const other = [...pointers.entries()].find(([id]) => id !== e.pointerId)?.[1];
    if (!other) {
      return;
    }
    const before = midpoint(previous, other);
    const after = midpoint(point, other);
    const spread = distance(previous, other);
    const factor = spread > 0 ? distance(point, other) / spread : 1;
    const zoomed = zoomAtPoint(current, before, factor);
    apply({ ...zoomed, tx: zoomed.tx + after.x - before.x, ty: zoomed.ty + after.y - before.y });
  };

  const onPointerEnd = (e: PointerEvent): void => {
    pointers.delete(e.pointerId);
    if (pointers.size === 0) {
      stage?.classList.remove("is-dragging");
    }
  };

  const onDblClick = (e: MouseEvent): void => {
    zoomAt(local(e.clientX, e.clientY), DOUBLE_CLICK);
  };

  const words = (): PickRow[] => [
    { id: "larger", label: t().preview.zoomIn, run: () => zoomCenter(STEP) },
    { id: "smaller", label: t().preview.zoomOut, run: () => zoomCenter(1 / STEP) },
    { id: "whole", label: t().preview.fit, run: fitToScreen },
    { id: "svg", label: t().preview.saveSvg, run: () => props.onSave("svg") },
    { id: "png", label: t().preview.savePng, run: () => props.onSave("png") },
  ];

  onSettled(() => {
    fitToScreen();

    // Taken before the page hears of it, which would go one step back under the diagram
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        props.onClose();
      }
    };
    globalThis.addEventListener("keydown", onKeyDown, true);

    // Not passive. Without preventDefault, a pinch (ctrl+wheel) is taken by the OS as a
    // zoom of the whole page
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault();
      zoomAt(local(e.clientX, e.clientY), wheelFactor(e.deltaY, e.ctrlKey));
    };
    stage?.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      globalThis.removeEventListener("keydown", onKeyDown, true);
      stage?.removeEventListener("wheel", onWheel);
    };
  });

  // Out of the note: what holds its text would clip it, and give it the text's column
  return (
    <Portal>
      <FootSheet
        full
        label={t().preview.zoom}
        words={words()}
        onClose={() => props.onClose()}
        over={
          <div
            ref={stage}
            class="diagram-stage"
            role="presentation"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerEnd}
            onPointerCancel={onPointerEnd}
            onDblClick={onDblClick}
          >
            <div
              ref={canvas}
              class="diagram-canvas"
              style={{ width: `${props.diagram.width}px` }}
              innerHTML={props.diagram.svg}
            />
          </div>
        }
      />
    </Portal>
  );
}
