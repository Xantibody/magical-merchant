/**
 * The DOM side of the gesture rule (`gesture.ts`): reads what is under a landing finger, asks
 * the rule what the stroke means, then lets the screen follow the finger and settle when it
 * lifts, or calls up what the stroke asked for.
 *
 * Touch events, not pointer events. A pointer stream is cancelled the moment the browser takes
 * a stroke for its own scroll; touchmove keeps arriving either way. A mouse has none of this: on a wide
 * window every one of these strokes has a control instead (the word at the foot, the note's panel).
 *
 * One listener on the app, not one per surface, so the rule is the only arbiter: a row
 * listening for itself could not know that the same stroke is also the way back.
 */

import { commitsSlide, decideGesture, DOUBLE_TAP_MS, DOUBLE_TAP_PX, slideFollow } from "./gesture";
import type { GestureContext, GestureIntent } from "./gesture";

/** A screen that can be slid away to show the one below it (Workspace's writing over reading). */
export interface BackStage {
  /** The screen the finger moves. */
  page: HTMLElement;
  /** What shows through under it, if the screen has it at hand. */
  under?: HTMLElement;
  /** Called once the slide has settled, either way; on `true` the screen goes back. */
  done: (commit: boolean) => void;
}

export interface GestureHooks {
  /** What the shell knows about the screen right now. */
  screen: () => { canGoBack: boolean; canList: boolean; sheet: boolean };
  /** The screen with a level below it hands over what slides. Null: nothing to slide. */
  back: () => BackStage | null;
  /** The column at the left is called, by either kind of stroke. */
  list: () => void;
  /** The bar was pushed up: what can be done with the note comes out. */
  sheet: () => void;
  /** Two fingers tapped twice: the page alone, or the chrome back (85). */
  paper: () => void;
  /**
   * A wide window's two-finger trackpad strokes, read by the same rule: what one level out would
   * do right now (null: there is none), and the page that leans with the fingers.
   */
  wide: {
    active: () => boolean;
    out: () => (() => void) | null;
    page: () => HTMLElement | null;
  };
}

/** Wheel events further apart than this belong to separate two-finger strokes. */
const WHEEL_GAP_MS = 180;

/** How far two fingers travel across a trackpad before a level goes or comes. */
const WHEEL_COMMIT_PX = 110;

/** How far the page leans with the fingers before it gives (a hint of the step, not the step). */
const WHEEL_LEAN_PX = 28;

/** Where a press must not start any of these: things with drags of their own. */
const OWN_DRAGS = ".foot-sheet-layer, [role='dialog'], [data-no-gesture]";

const TEXT = "[contenteditable='true'], input, textarea, select";

/** The nearest box from `el` up that scrolls sideways and has somewhere to go. */
function sideScroller(el: Element | null, root: Element): { back: boolean; on: boolean } | null {
  for (let node = el; node && node !== root; node = node.parentElement) {
    if (node instanceof HTMLElement && node.scrollWidth > node.clientWidth + 1) {
      const overflow = getComputedStyle(node).overflowX;
      if (overflow === "auto" || overflow === "scroll") {
        return {
          back: node.scrollLeft > 0,
          on: node.scrollLeft + node.clientWidth < node.scrollWidth - 1,
        };
      }
    }
  }
  return null;
}

/**
 * Said to a row (`data-swipe`) by a stroke to the left on it.
 *
 * AIDEV-NOTE: actions drawn in from behind the row were here before. They were a second look for
 * what a sheet says, with room for only two of them, so the stroke calls the sheet itself up.
 */
const ASK_EVENT = "palm:ask";

function ask(row: HTMLElement | undefined): void {
  row?.dispatchEvent(new CustomEvent(ASK_EVENT));
}

/** A row's side of it: the ref that calls up what can be done with it. */
export function onRowStroke(run: () => void): (row: HTMLElement) => void {
  return (row) => row.addEventListener(ASK_EVENT, () => run());
}

/**
 * Said by a control that has taken the finger for a drag of its own after it landed (the word at
 * the foot, held still): whatever stroke the rule was still weighing ends here, so
 * the same finger is never also a back or a raised sheet.
 */
const CLAIM_EVENT = "palm:claim";

export function claimStroke(): void {
  globalThis.dispatchEvent(new CustomEvent(CLAIM_EVENT));
}

/** Plays a settle from where the finger left an element: a transition, then the styles go. */
function settle(el: HTMLElement, transform: string, then?: () => void): void {
  el.classList.add("palm-settling");
  // A frame so the transition sees the change, not the starting value
  requestAnimationFrame(() => {
    el.style.transform = transform;
  });
  let finished = false;
  const finish = (): void => {
    if (finished) {
      return;
    }
    finished = true;
    el.classList.remove("palm-settling");
    then?.();
  };
  el.addEventListener("transitionend", finish, { once: true });
  // A transition that never runs (reduced motion, a hidden element) sends no transitionend
  setTimeout(finish, 320);
}

interface Stroke {
  x: number;
  y: number;
  /** The last two samples, for the speed at release. */
  lastX: number;
  lastT: number;
  vx: number;
  context: GestureContext;
  intent: GestureIntent | "pending";
  row?: HTMLElement;
  stage?: BackStage | null;
}

/** A two-finger tap: when and where, to pair with the next one. */
interface TwoTap {
  t: number;
  x: number;
  y: number;
}

/** The page a stroke back slides, under the finger. */
function follow({ stage }: Stroke, dx: number): void {
  if (!stage) {
    return;
  }
  const width = globalThis.innerWidth;
  const x = slideFollow(dx, width);
  const progress = Math.min(1, x / width);
  stage.page.style.transform = `translateX(${x}px)`;
  if (stage.under) {
    // The screen below starts a quarter back and dimmed, and comes forward with the finger
    stage.under.style.transform = `translateX(${(progress - 1) * 25}%)`;
    stage.under.style.opacity = String(0.55 + progress * 0.45);
  }
}

/**
 * Wires the gestures onto `root` (the app). Returns the function that takes them off.
 */
export function attachGestures(root: HTMLElement, hooks: GestureHooks): () => void {
  let stroke: Stroke | null = null;
  let twoFinger: { t: number; x: number; y: number; moved: boolean } | null = null;
  let lastTwoTap: TwoTap | null = null;

  const contextAt = (target: Element, x: number): GestureContext => {
    const screen = hooks.screen();
    return {
      startX: x,
      canGoBack: screen.canGoBack,
      canList: screen.canList,
      onRow: target.closest("[data-swipe]") !== null,
      sideScroll: sideScroller(target, root),
      inText: target.closest(TEXT) !== null,
      onSheetBar: screen.sheet && target.closest(".foot-line") !== null,
    };
  };

  const onStart = (e: TouchEvent): void => {
    if (e.touches.length === 2) {
      const [a, b] = [e.touches.item(0), e.touches.item(1)];
      if (a && b) {
        twoFinger = {
          t: performance.now(),
          x: (a.clientX + b.clientX) / 2,
          y: (a.clientY + b.clientY) / 2,
          moved: false,
        };
      }
      // A second finger ends whatever the first one started; it never meant a slide
      stroke = null;
      return;
    }
    if (e.touches.length !== 1) {
      return;
    }
    const touch = e.touches.item(0);
    const target = e.target instanceof Element ? e.target : null;
    if (!touch || !target || target.closest(OWN_DRAGS)) {
      stroke = null;
      return;
    }
    stroke = {
      x: touch.clientX,
      y: touch.clientY,
      lastX: touch.clientX,
      lastT: e.timeStamp,
      vx: 0,
      context: contextAt(target, touch.clientX),
      intent: "pending",
      row: target.closest<HTMLElement>("[data-swipe]") ?? undefined,
    };
  };

  const begin = (s: Stroke): void => {
    if (s.intent === "back") {
      s.stage = hooks.back();
      if (!s.stage) {
        s.intent = "none";
        return;
      }
      s.stage.page.classList.add("palm-lifted");
      s.stage.under?.classList.add("palm-under");
    }
    if (s.intent === "row") {
      ask(s.row);
    }
    if (s.intent === "list") {
      hooks.list();
    }
    if (s.intent === "sheet") {
      hooks.sheet();
    }
  };

  const onMove = (e: TouchEvent): void => {
    if (twoFinger && e.touches.length === 2) {
      const [a, b] = [e.touches.item(0), e.touches.item(1)];
      if (a && b) {
        const x = (a.clientX + b.clientX) / 2;
        const y = (a.clientY + b.clientY) / 2;
        if (Math.hypot(x - twoFinger.x, y - twoFinger.y) > DOUBLE_TAP_PX / 2) {
          twoFinger.moved = true;
        }
      }
      return;
    }
    const s = stroke;
    const touch = e.touches.item(0);
    if (!s || !touch || e.touches.length !== 1) {
      return;
    }
    const dx = touch.clientX - s.x;
    const dy = touch.clientY - s.y;
    const dt = Math.max(1, e.timeStamp - s.lastT);
    s.vx = (touch.clientX - s.lastX) / dt;
    s.lastX = touch.clientX;
    s.lastT = e.timeStamp;
    if (s.intent === "pending") {
      s.intent = decideGesture(s.context, dx, dy);
      if (s.intent === "pending") {
        return;
      }
      begin(s);
    }
    if (s.intent === "scroll" || s.intent === "none" || s.intent === "sheet") {
      return;
    }
    // Ours from here: the page must not scroll under a sideways slide
    if (e.cancelable) {
      e.preventDefault();
    }
    follow(s, dx);
  };

  const end = ({ stage, vx }: Stroke, dx: number): void => {
    if (!stage) {
      return;
    }
    const through = commitsSlide({ distance: dx, velocity: vx }, globalThis.innerWidth);
    const clear = (): void => {
      stage.page.classList.remove("palm-lifted");
      stage.page.style.transform = "";
      if (stage.under) {
        stage.under.classList.remove("palm-under");
        stage.under.style.transform = "";
        stage.under.style.opacity = "";
      }
      stage.done(through);
    };
    if (stage.under) {
      stage.under.classList.add("palm-settling");
      requestAnimationFrame(() => {
        if (stage.under) {
          stage.under.style.transform = through ? "translateX(0%)" : "translateX(-25%)";
          stage.under.style.opacity = through ? "1" : "0.55";
        }
      });
      setTimeout(() => stage.under?.classList.remove("palm-settling"), 320);
    }
    settle(stage.page, through ? "translateX(100%)" : "translateX(0px)", clear);
  };

  const onEnd = (e: TouchEvent): void => {
    if (twoFinger && e.touches.length === 0) {
      const tap = twoFinger;
      twoFinger = null;
      const quick = performance.now() - tap.t < 300;
      if (quick && !tap.moved) {
        // The gap is from the first tap's lift to the second one's landing
        const near =
          lastTwoTap &&
          tap.t - lastTwoTap.t < DOUBLE_TAP_MS &&
          Math.hypot(tap.x - lastTwoTap.x, tap.y - lastTwoTap.y) < DOUBLE_TAP_PX;
        if (near) {
          lastTwoTap = null;
          hooks.paper();
        } else {
          lastTwoTap = { t: performance.now(), x: tap.x, y: tap.y };
        }
      }
      return;
    }
    const s = stroke;
    stroke = null;
    const touch = e.changedTouches.item(0);
    if (!s || !touch || s.intent === "pending") {
      return;
    }
    end(s, touch.clientX - s.x);
  };

  const onCancel = (): void => {
    const s = stroke;
    stroke = null;
    twoFinger = null;
    if (!s || s.intent === "pending") {
      return;
    }
    // Whatever was following the finger goes back where it was
    end(s, 0);
  };

  // ---- a wide window: two fingers on a trackpad ----

  /**
   * One two-finger stroke, put together from the wheel events it sends. The fingers move the
   * other way from the scroll they ask for (deltaX > 0 scrolls right, so the fingers went left).
   * A stroke whose meaning has been settled keeps it until the events stop for a moment.
   */
  interface Swipe {
    dx: number;
    dy: number;
    last: number;
    intent: GestureIntent | "pending";
    target: Element;
    row?: HTMLElement;
    /** The page leaning with the fingers. */
    page: HTMLElement | null;
    /** What it was for has been done: the rest of the stroke does nothing more. */
    done: boolean;
  }
  let swipe: Swipe | null = null;
  let swipeEnd: ReturnType<typeof setTimeout> | undefined;

  /** The stroke has stopped: a leaning page settles. */
  const finishSwipe = (): void => {
    const page = swipe?.page;
    swipe = null;
    if (page) {
      settle(page, "translateX(0px)", () => {
        page.style.transform = "";
      });
    }
  };

  const onWheel = (e: WheelEvent): void => {
    // A pinch is a zoom, and a phone has its fingers on the glass instead
    if (e.ctrlKey || !hooks.wide.active()) {
      return;
    }
    const now = e.timeStamp;
    if (!swipe || now - swipe.last > WHEEL_GAP_MS) {
      finishSwipe();
      const target = e.target instanceof Element ? e.target : null;
      if (!target || (target.closest(OWN_DRAGS) && !target.closest("[data-swipe]"))) {
        return;
      }
      swipe = {
        dx: 0,
        dy: 0,
        last: now,
        intent: "pending",
        target,
        row: target.closest<HTMLElement>("[data-swipe]") ?? undefined,
        page: null,
        done: false,
      };
    }
    const s = swipe;
    s.last = now;
    // Lines, not pixels, from some mice: a line is about a row's height
    const scale = e.deltaMode === 1 ? 32 : 1;
    s.dx -= e.deltaX * scale;
    s.dy -= e.deltaY * scale;
    clearTimeout(swipeEnd);
    swipeEnd = setTimeout(finishSwipe, WHEEL_GAP_MS);
    if (s.intent === "pending") {
      const out = hooks.wide.out();
      s.intent = decideGesture(
        {
          // The edge is a finger's; two fingers can start anywhere
          startX: Number.POSITIVE_INFINITY,
          canGoBack: out !== null,
          canList: hooks.screen().canList,
          onRow: s.row !== undefined,
          sideScroll: sideScroller(s.target, root),
          inText: s.target.closest(TEXT) !== null,
          onSheetBar: false,
        },
        s.dx,
        s.dy,
      );
      if (s.intent === "back") {
        s.page = hooks.wide.page();
      }
    }
    if (s.intent !== "back" && s.intent !== "row" && s.intent !== "list") {
      return;
    }
    // Ours: neither the page's own scroll nor the browser's history swipe takes it
    e.preventDefault();
    if (s.done) {
      return;
    }
    const lean = Math.max(-WHEEL_LEAN_PX, Math.min(WHEEL_LEAN_PX, s.dx * 0.25));
    if (s.page) {
      s.page.style.transform = `translateX(${lean}px)`;
    }
    if (Math.abs(s.dx) >= WHEEL_COMMIT_PX) {
      s.done = true;
      if (s.intent === "row") {
        ask(s.row);
      } else if (s.intent === "list") {
        hooks.list();
      } else {
        hooks.wide.out()?.();
      }
    }
  };

  // A control took the finger for its own drag: a stroke not yet decided is dropped, and one
  // already following goes back where it was
  const onClaim = (): void => {
    const s = stroke;
    stroke = null;
    if (s && s.intent !== "pending") {
      end(s, 0);
    }
  };
  globalThis.addEventListener(CLAIM_EVENT, onClaim);

  // Not passive: a slide that is ours stops the page scrolling under it
  root.addEventListener("touchstart", onStart, { passive: true });
  root.addEventListener("touchmove", onMove, { passive: false });
  root.addEventListener("touchend", onEnd, { passive: true });
  root.addEventListener("touchcancel", onCancel, { passive: true });
  root.addEventListener("wheel", onWheel, { passive: false });
  return () => {
    globalThis.removeEventListener(CLAIM_EVENT, onClaim);
    root.removeEventListener("touchstart", onStart);
    root.removeEventListener("touchmove", onMove);
    root.removeEventListener("touchend", onEnd);
    root.removeEventListener("touchcancel", onCancel);
    root.removeEventListener("wheel", onWheel);
    clearTimeout(swipeEnd);
  };
}
