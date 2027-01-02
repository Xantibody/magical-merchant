import { createEffect, createMemo, createSignal, For, onSettled, Show, untrack } from "solid-js";
import type { JSX } from "@solidjs/web";
import {
  getBezierPath,
  getBoundsOfRects,
  getViewportForBounds,
  PanOnScrollMode,
  Position,
  XYPanZoom as createPanZoom,
} from "@xyflow/system";
import type { PanZoomInstance } from "@xyflow/system";
import { typedInvoke } from "../lib/commands";
import { t } from "../lib/i18n";
import { layCards, withHanging } from "../lib/map-cards";
import type { MapCard } from "../lib/map-cards";
import { DOTS, mapPicture } from "../lib/map-picture";
import "../styles/mindmap.css";

export interface MindmapViewProps {
  /** The first card of each tree (`mapCards`, `mapNotes`). */
  roots: MapCard[];
  /** A card that leads to its note was pressed (`MapCard.note`). */
  onOpen?: (route: string) => void;
  /** What its picture is saved as begins with this: a note's ID, or what was looked for. */
  exportStem: string;
  /** Hands out what saves all of the map as a picture, the way a hand has arranged it. */
  onReady?: (save: () => void) => void;
  onError?: (message: string) => void;
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** How far a hand took a card from where it was laid, and which of them lies over which. */
interface Moved {
  x: number;
  y: number;
  over: number;
}

/** The card in the hand with what hangs on it, and where the pointer last was. */
interface Held {
  keys: string[];
  card: HTMLElement;
  x: number;
  y: number;
  /** Nothing until the press has become a stroke. */
  over?: number;
}

const MIN_ZOOM = 0.2;
const MAX_ZOOM = 2;
/** Between the map and the edge of its box when all of it is shown. */
const MARGIN = "28px";
/** A press that moves less than this is a press, on a link for one. */
const STROKE_PX = 3;

const NOWHERE: Box = { x: 0, y: 0, width: 0, height: 0 };

function shifted(box: Box, by: Moved | undefined): Box {
  return by ? { ...box, x: box.x + by.x, y: box.y + by.y } : box;
}

/**
 * A card takes the press that lands on it, and the ground it lies on stays. Two fingers are a
 * pinch wherever they land, and a phone's map is mostly cards.
 */
function keepFromGround(press: MouseEvent | TouchEvent): void {
  if (!("touches" in press) || press.touches.length === 1) {
    press.stopPropagation();
  }
}

/**
 * The body's headings and lists as cards that a hand can move. Where they were moved to is kept
 * while the map is up, and nowhere else: opened again, it is laid out afresh.
 *
 * It is drawn here, and `@xyflow/system` (the part of React Flow under React) turns the strokes
 * into where the whole map lies. It is imported lazily, so only a map that is called up pays for it.
 *
 * AIDEV-NOTE: Solid Flow, which draws the cards too, was tried and dropped: 20 KB more gzipped, for
 * editing, handles and selecting that nothing here needs
 */
export default function MindmapView(props: MindmapViewProps): JSX.Element {
  let pane: HTMLDivElement | undefined;
  let layer: HTMLDivElement | undefined;
  let panZoom: PanZoomInstance | undefined;
  let held: Held | undefined;
  let topmost = 0;

  /**
   * Whether there is a box to draw in. On a phone the list picks a note while the detail pane is
   * display: none, and every card measures 0 × 0 there, so nothing is drawn until there is room.
   */
  const [hasRoom, setHasRoom] = createSignal(false);
  /** How the whole map lies in the box. */
  const [view, setView] = createSignal({ x: 0, y: 0, zoom: 1 });
  const [laid, setLaid] = createSignal<ReadonlyMap<string, Box>>(new Map());
  const [moved, setMoved] = createSignal<ReadonlyMap<string, Moved>>(new Map());

  const roots = createMemo(() => (hasRoom() ? props.roots : []));
  const cards = createMemo(() => roots().flatMap((root) => withHanging(root)));
  const links = createMemo(() =>
    cards().flatMap((from) => from.next.map((to) => ({ key: to.key, from: from.key, to }))),
  );

  const boxOf = (key: string): Box => shifted(laid().get(key) ?? NOWHERE, moved().get(key));

  const path = (from: string, to: string): string => {
    const [start, end] = [boxOf(from), boxOf(to)];
    const [d] = getBezierPath({
      sourceX: start.x + start.width,
      sourceY: start.y + start.height / 2,
      sourcePosition: Position.Right,
      targetX: end.x,
      targetY: end.y + end.height / 2,
      targetPosition: Position.Left,
    });
    return d;
  };

  /** What the cards cover, wherever a hand has taken them. There is at least one. */
  const areaOf = (boxes: ReadonlyMap<string, Box>): Box => {
    const byHand = untrack(moved);
    return [...boxes]
      .map(([key, box]) => shifted(box, byHand.get(key)))
      .reduce((a, b) => getBoundsOfRects(a, b));
  };

  /** Shows all of the map. */
  const fit = (boxes: ReadonlyMap<string, Box>): void => {
    if (!pane || !panZoom || boxes.size === 0) {
      return;
    }
    const { clientWidth, clientHeight } = pane;
    void panZoom.setViewport(
      getViewportForBounds(areaOf(boxes), clientWidth, clientHeight, MIN_ZOOM, 1, MARGIN),
    );
  };

  /** To the native save dialog. Cancel is not a failure, so it says nothing. */
  const save = async (): Promise<void> => {
    if (!layer || laid().size === 0) {
      return;
    }
    try {
      await typedInvoke("save_export", {
        suggestedName: `${props.exportStem}-map.png`,
        dataBase64: await mapPicture(layer, areaOf(laid())),
      });
    } catch {
      props.onError?.(t().preview.exportFailed);
    }
  };

  /** Lays the cards, once they are drawn, for the box as it is now, and shows all of them. */
  const lay = (first: readonly MapCard[], all: readonly MapCard[]): void => {
    // Drawn in the order of `all`. A card is as big as what is written on it
    const drawn = layer?.querySelectorAll<HTMLElement>(".mindmap-card") ?? [];
    const sizes = new Map(
      all.map((card, i) => [
        card.key,
        { width: drawn[i]?.offsetWidth ?? 0, height: drawn[i]?.offsetHeight ?? 0 },
      ]),
    );
    const sizeOf = (card: MapCard) => sizes.get(card.key) ?? NOWHERE;
    const places = layCards(first, sizeOf, {
      width: pane?.clientWidth ?? 0,
      height: pane?.clientHeight ?? 0,
    });
    const boxes = new Map(
      all.map((card) => [card.key, { ...NOWHERE, ...places.get(card.key), ...sizeOf(card) }]),
    );
    setLaid(boxes);
    fit(boxes);
  };

  createEffect(
    () => ({ first: roots(), all: cards() }),
    ({ first, all }) => {
      // Another note, or a card that is gone: nothing of it is kept
      const keys = new Set(all.map((card) => card.key));
      setMoved((kept) => new Map([...kept].filter(([key]) => keys.has(key))));
      lay(first, all);
    },
  );

  onSettled(() => {
    if (!pane || !layer) {
      return;
    }
    const made = createPanZoom({
      domNode: pane,
      minZoom: MIN_ZOOM,
      maxZoom: MAX_ZOOM,
      viewport: { x: 0, y: 0, zoom: 1 },
      translateExtent: [
        [-Infinity, -Infinity],
        [Infinity, Infinity],
      ],
      onDraggingChange: () => {},
    });
    made.update({
      noWheelClassName: "nowheel",
      noPanClassName: "nopan",
      preventScrolling: true,
      panOnScroll: false,
      panOnDrag: true,
      panOnScrollMode: PanOnScrollMode.Free,
      panOnScrollSpeed: 0.5,
      userSelectionActive: false,
      zoomOnPinch: true,
      zoomOnScroll: true,
      zoomOnDoubleClick: false,
      zoomActivationKeyPressed: false,
      lib: "mindmap",
      onTransformChange: ([x, y, zoom]) => setView({ x, y, zoom }),
      connectionInProgress: false,
      paneDragThreshold: 1,
    });
    panZoom = made;

    // Not handlers of Solid's: it hears a press at the document, after the ground has
    layer.addEventListener("mousedown", keepFromGround);
    layer.addEventListener("touchstart", keepFromGround, { passive: true });

    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      const room = width > 0 && height > 0;
      // Only the box changed (a rotated phone, the note panel docking), and with it how many
      // columns of trees show largest. What a hand has arranged stays as it is, and is only shown
      // whole again. Gaining room at all goes through the effect above
      if (room && hasRoom()) {
        if (moved().size === 0) {
          lay(roots(), cards());
        } else {
          fit(laid());
        }
      }
      setHasRoom(room);
    });
    observer.observe(pane);
    props.onReady?.(() => {
      void save();
    });
    return () => {
      observer.disconnect();
      made.destroy();
      panZoom = undefined;
    };
  });

  const take = (card: MapCard, press: PointerEvent & { currentTarget: HTMLElement }): void => {
    if (press.isPrimary && press.button === 0) {
      held = {
        keys: withHanging(card).map((one) => one.key),
        card: press.currentTarget,
        x: press.clientX,
        y: press.clientY,
      };
    }
  };

  const drop = (): void => {
    held = undefined;
  };

  const carry = (move: PointerEvent): void => {
    if (!held || !move.isPrimary) {
      return;
    }
    // Let go outside the window, before the stroke had the pointer to itself
    if (move.buttons === 0) {
      drop();
      return;
    }
    const by = { x: move.clientX - held.x, y: move.clientY - held.y };
    if (held.over === undefined) {
      if (Math.hypot(by.x, by.y) < STROKE_PX) {
        return;
      }
      held.card.setPointerCapture(move.pointerId);
      topmost += 1;
      held.over = topmost;
    }
    const { keys, over } = held;
    const { zoom } = view();
    held.x = move.clientX;
    held.y = move.clientY;
    setMoved((before) => {
      const after = new Map(before);
      for (const key of keys) {
        const { x = 0, y = 0 } = before.get(key) ?? {};
        after.set(key, { x: x + by.x / zoom, y: y + by.y / zoom, over });
      }
      return after;
    });
  };

  return (
    <div
      ref={(el) => {
        pane = el;
      }}
      class="mindmap-view"
      // A stroke here moves a card or the map, never the screen
      data-no-gesture
      style={{
        "background-size": `${DOTS * view().zoom}px ${DOTS * view().zoom}px`,
        "background-position": `${view().x}px ${view().y}px`,
      }}
      onPointerDown={(press) => {
        // The second finger of a pinch: the first one lets its card go
        if (!press.isPrimary) {
          drop();
        }
      }}
      onPointerMove={carry}
      onPointerUp={drop}
      onPointerCancel={drop}
      // A link or a picture on a card would be dragged off as one
      onDragStart={(drag) => drag.preventDefault()}
    >
      <div
        ref={(el) => {
          layer = el;
        }}
        class="mindmap-cards"
        style={{
          transform: `translate(${view().x}px, ${view().y}px) scale(${view().zoom})`,
        }}
      >
        <svg class="mindmap-links">
          <For each={links()} keyed={(link) => link.key}>
            {(link) => (
              <path
                class={{ "mindmap-link--then": link().to.isThen }}
                d={path(link().from, link().key)}
              />
            )}
          </For>
        </svg>
        <For each={cards()} keyed={(card) => card.key}>
          {(card) => (
            <div
              class={[
                "mindmap-card",
                {
                  "mindmap-card--lines": card().lines.length > 0,
                  "mindmap-card--column": card().hasColumn,
                  "mindmap-card--from": !roots().includes(card()),
                  "mindmap-card--to": card().next.length > 0,
                },
              ]}
              style={{
                transform: `translate(${boxOf(card().key).x}px, ${boxOf(card().key).y}px)`,
                "z-index": moved().get(card().key)?.over ?? 0,
              }}
              onPointerDown={(press) => take(card(), press)}
            >
              {/* markdown-it rendered these with raw HTML off (lib/mindmap.ts) */}
              <Show
                when={card().note}
                fallback={<div class="mindmap-card-title" innerHTML={card().title} />}
              >
                {(note) => (
                  <div class="mindmap-card-title">
                    <a
                      class="note-link"
                      href={note().route}
                      onClick={(press) => {
                        press.preventDefault();
                        props.onOpen?.(note().route);
                      }}
                    >
                      {note().title}
                    </a>
                  </div>
                )}
              </Show>
              <For each={card().lines} keyed={false}>
                {(line) => (
                  <div class="mindmap-card-line">
                    <p class="mindmap-card-word" innerHTML={line().content} />
                    <For each={line().under} keyed={false}>
                      {(one) => <p class="mindmap-card-under" innerHTML={one()} />}
                    </For>
                  </div>
                )}
              </For>
            </div>
          )}
        </For>
      </div>
    </div>
  );
}
