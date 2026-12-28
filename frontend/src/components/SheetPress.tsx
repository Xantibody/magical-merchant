import { createSignal, flush, onCleanup, Show } from "solid-js";
import { Portal } from "@solidjs/web";
import type { Accessor } from "solid-js";
import type { JSX } from "@solidjs/web";
import FootSheet from "./FootSheet";
import PickRows from "./PickRows";
import { claimStroke } from "../lib/palm-gestures";
import { runAs } from "../lib/pick";
import type { DropAt, DropTarget, PickRow } from "../lib/pick";

interface Point {
  x: number;
  y: number;
}

/** What a press carries once it has slid past the sheet, or (with no rows) once it moves. */
interface Carry {
  /** Said while nothing would take it. */
  label: string;
  targetAt: DropAt;
}

interface SheetPressOptions {
  rows: () => PickRow[];
  /** The sheet's name for a screen reader. */
  label: () => string;
  /**
   * 0: the sheet rises on the press itself (a word whose only job is to list). Otherwise the
   * press must be held still this long (a word whose tap leads elsewhere).
   */
  holdMs: number;
  /** A slide up off the control raises the sheet at once, without waiting for the hold. */
  slideOpens?: boolean;
  /**
   * The control's own tap, for one whose tap must never be lost to the sheet (send): a release
   * back over the control runs it, however long the press, instead of leaving the sheet standing.
   */
  tap?: () => void;
  /** The sheet's foot, where what stood on the line must stay in sight. */
  foot?: () => JSX.Element;
  /** What the press carries past the sheet. With no rows it is carried from the first move. */
  carry?: () => Carry | null;
}

/** The handlers a trigger spreads on itself, and its own click guard. */
interface PressHandlers {
  onPointerDown: (e: PointerEvent & { currentTarget: HTMLElement }) => void;
  onPointerMove: (e: PointerEvent) => void;
  onPointerUp: (e: PointerEvent) => void;
  onPointerCancel: () => void;
  onContextMenu: (e: MouseEvent) => void;
}

interface SheetPress {
  handlers: PressHandlers;
  /** False right after a press the sheet took: the click that follows it is not a tap. */
  shouldClick: () => boolean;
  open: Accessor<boolean>;
  /** Raises the sheet to be tapped, for a press that has no pointer (a keyboard's). */
  stand: (from: HTMLElement) => void;
  /** The sheet itself, portalled over everything. Mount it once beside the trigger. */
  view: () => JSX.Element;
}

/** A finger may wander this far and still be holding still (Chrome's own slop is 8px). */
const SLOP_PX = 10;
/** A release this near the control still counts as on it: a thumb's pad, not a pointer's tip. */
const ON_CONTROL_PX = 8;
/** A slide this far off the sheet has left it, and carries what it pressed. */
const PAST_PX = 24;

/**
 * Every sheet a press raised, by the way to put it away. Android's back takes the topmost layer
 * first, and a sheet left for a tap is one; they live in their own controls, so they report here.
 */
const standingSheets = new Set<() => void>();

/** Whether a press has a sheet up (for the system back's layers). */
export function sheetStanding(): boolean {
  return standingSheets.size > 0;
}

/** Puts away the sheet a press has up, if one is. */
export function foldSheet(): void {
  for (const close of standingSheets) {
    close();
  }
}

/** Laid where the page draws what is under the finger. */
function placed(at: { left: number; top: number; width: number; height?: number }) {
  return {
    left: `${at.left}px`,
    top: `${at.top}px`,
    width: `${at.width}px`,
    height: at.height === undefined ? undefined : `${at.height}px`,
  };
}

/** What a carried press shows: what it would land on, and in words at the foot what that does. */
function Carried(props: { label: string; target: DropTarget | null }): JSX.Element {
  return (
    <div class="carry-layer" data-no-gesture>
      <Show when={props.target?.box}>
        {(box) => <span class="carry-box" style={placed(box())} aria-hidden="true" />}
      </Show>
      <Show when={props.target?.line}>
        {(line) => <span class="carry-line" style={placed(line())} aria-hidden="true" />}
      </Show>
      <p class="foot-row carry-words" aria-live="polite">
        {props.target?.label ?? props.label}
      </p>
    </div>
  );
}

/**
 * A press that chooses: it raises the sheet its rows stand on, and the thumb slides onto one and
 * lets go. Let go where it was pressed, the sheet stays up for a tap. Sliding on past the sheet
 * carries what was pressed into the page, to be dropped where it should land.
 *
 * Pointer events with capture, not the palm's touch rule: the slide is the trigger's own drag,
 * and the mouse uses the same one on a wide window. The moment the sheet is up it claims the
 * stroke from the gesture rule, so the same finger is never also a back or a raised panel.
 *
 * AIDEV-NOTE: a fan of round marks blooming out of the control was here before. It was a second
 * look for what a sheet of rows already says, so both the tap and the slide now use the sheet.
 */
export function createSheetPress(options: SheetPressOptions): SheetPress {
  const [lift, setLift] = createSignal<number | null>(null);
  const [under, setUnder] = createSignal<string | undefined>();
  const [carried, setCarried] = createSignal<{ carry: Carry; target: DropTarget | null } | null>(
    null,
  );
  /** Let go where it was pressed: the sheet stays for a second, tapped choice. */
  const [standing, setStanding] = createSignal(false);
  let press: { id: number; start: Point; moved: boolean } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let took = false;
  /** The press that raised the sheet has not been followed by another: its click is not a choice. */
  let spent = false;
  let trigger: HTMLElement | undefined;
  let layer: HTMLDivElement | undefined;

  const open = (): boolean => lift() !== null;
  const rowless = (): boolean => options.rows().length === 0;

  const onControl = (at: Point): boolean => {
    const box = trigger?.getBoundingClientRect();
    return (
      box !== undefined &&
      at.x >= box.left - ON_CONTROL_PX &&
      at.x <= box.right + ON_CONTROL_PX &&
      at.y >= box.top - ON_CONTROL_PX &&
      at.y <= box.bottom + ON_CONTROL_PX
    );
  };

  const close = (): void => {
    standingSheets.delete(close);
    setLift(null);
    setUnder(undefined);
    setCarried(null);
    setStanding(false);
  };

  const raise = (): void => {
    // The sheet's foot lies on the line the control stands on, wherever a keyboard has it
    const reach = trigger && getComputedStyle(trigger).getPropertyValue("--keyboard-lift");
    setLift(Number.parseFloat(reach ?? "") || 0);
    standingSheets.add(close);
    took = true;
    claimStroke();
    // A tick where the device has a motor: the hold has turned into the sheet
    globalThis.navigator?.vibrate?.(8);
    // The same move that raised it goes on to ask what is under the finger
    flush();
  };

  const choose = (row: PickRow | undefined): void => {
    close();
    row?.run();
  };

  const carryFrom = (at: Point): boolean => {
    const carry = options.carry?.();
    if (!carry) {
      return false;
    }
    setUnder(undefined);
    setCarried({ carry, target: carry.targetAt(at.x, at.y) });
    return true;
  };

  /** The row under the finger, or whether the finger has left the sheet. */
  const find = (at: Point): { row?: string; past: boolean } => {
    const sheet = layer?.querySelector(".foot-sheet")?.getBoundingClientRect();
    if (!layer || !sheet) {
      return { past: false };
    }
    if (at.y < sheet.top - PAST_PX || at.x > sheet.right + PAST_PX) {
      return { past: true };
    }
    const row = [...layer.querySelectorAll<HTMLElement>("[data-pick]")].find((one) => {
      const box = one.getBoundingClientRect();
      return at.y >= box.top && at.y < box.bottom;
    });
    return { row: row?.dataset.pick, past: false };
  };

  /** What is under the finger now: a row, or (past the sheet) a landing spot. */
  const track = (at: Point): void => {
    if (!open()) {
      return;
    }
    const current = carried();
    if (current) {
      setCarried({ ...current, target: current.carry.targetAt(at.x, at.y) });
      return;
    }
    const { row, past } = find(at);
    setUnder(row);
    if (past) {
      carryFrom(at);
    }
  };

  const onKey = (e: KeyboardEvent): void => {
    spent = false;
    if (open() && e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  };
  const onPress = (): void => {
    spent = false;
  };
  globalThis.addEventListener("keydown", onKey, true);
  globalThis.addEventListener("pointerdown", onPress, true);
  onCleanup(() => {
    globalThis.removeEventListener("keydown", onKey, true);
    globalThis.removeEventListener("pointerdown", onPress, true);
    clearTimeout(timer);
    standingSheets.delete(close);
  });

  /** A row or "close" pressed on a sheet left standing, unless it is the raising press's click. */
  const pressed = (run: () => void) => (): void => {
    if (!spent) {
      run();
    }
  };

  const handlers: PressHandlers = {
    onPointerDown: (e) => {
      if (e.button !== 0) {
        return;
      }
      trigger = e.currentTarget;
      took = false;
      press = { id: e.pointerId, start: { x: e.clientX, y: e.clientY }, moved: false };
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // A pointer already gone cannot be captured; the moves over the trigger still arrive
      }
      if (rowless()) {
        return;
      }
      if (options.holdMs <= 0) {
        raise();
        return;
      }
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (press && !press.moved) {
          raise();
        }
      }, options.holdMs);
    },
    onPointerMove: (e) => {
      if (!press || e.pointerId !== press.id) {
        return;
      }
      const at = { x: e.clientX, y: e.clientY };
      if (!press.moved && Math.hypot(at.x - press.start.x, at.y - press.start.y) > SLOP_PX) {
        press.moved = true;
        clearTimeout(timer);
        // Nothing to pick from: the press is a carry from its first real move
        if (rowless() && !open()) {
          raise();
          carryFrom(at);
          return;
        }
        if (options.slideOpens && !open() && at.y < press.start.y) {
          raise();
        }
      }
      track(at);
    },
    onPointerUp: (e) => {
      clearTimeout(timer);
      const ended = press;
      press = null;
      if (!ended || !open()) {
        return;
      }
      const current = carried();
      if (current) {
        close();
        current.target?.drop();
        return;
      }
      const row = options.rows().find((one) => one.id === under());
      if (row) {
        choose(row);
        return;
      }
      // A control whose tap is never lost: let go back on it, it does what a tap does. The
      // click after this press is still swallowed (took), so it runs once
      if (options.tap && (!ended.moved || onControl({ x: e.clientX, y: e.clientY }))) {
        close();
        options.tap();
        return;
      }
      // Let go where it was pressed: the sheet stays for a tapped choice
      if (!ended.moved) {
        spent = true;
        setStanding(true);
        return;
      }
      close();
    },
    onPointerCancel: () => {
      clearTimeout(timer);
      press = null;
      if (!standing()) {
        close();
      }
    },
    // A held finger is a context menu to the WebView; the sheet is this press's answer
    onContextMenu: (e) => e.preventDefault(),
  };

  const view = (): JSX.Element => (
    <Show when={open()}>
      <Portal>
        <Show
          when={carried()}
          fallback={
            <div ref={layer}>
              <FootSheet
                label={options.label()}
                held={!standing()}
                lift={lift() ?? 0}
                foot={options.foot?.()}
                onClose={pressed(close)}
              >
                <PickRows
                  rows={options.rows().map((row) =>
                    runAs(
                      row,
                      pressed(() => choose(row)),
                    ),
                  )}
                  under={under()}
                />
              </FootSheet>
            </div>
          }
        >
          {(current) => <Carried label={current().carry.label} target={current().target} />}
        </Show>
      </Portal>
    </Show>
  );

  return {
    handlers,
    shouldClick: () => {
      const tap = !took;
      took = false;
      return tap;
    },
    open,
    stand: (from) => {
      trigger = from;
      raise();
      took = false;
      setStanding(true);
    },
    view,
  };
}
