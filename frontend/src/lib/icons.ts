import arrowBendUpLeft from "@phosphor-icons/core/assets/regular/arrow-bend-up-left.svg?raw";
import caretDown from "@phosphor-icons/core/assets/regular/caret-down.svg?raw";
import caretLeft from "@phosphor-icons/core/assets/regular/caret-left.svg?raw";
import check from "@phosphor-icons/core/assets/regular/check.svg?raw";
import checkCircle from "@phosphor-icons/core/assets/regular/check-circle.svg?raw";
import copy from "@phosphor-icons/core/assets/regular/copy.svg?raw";
import dotsThree from "@phosphor-icons/core/assets/regular/dots-three.svg?raw";
import gearSix from "@phosphor-icons/core/assets/regular/gear-six.svg?raw";
import magnifyingGlass from "@phosphor-icons/core/assets/regular/magnifying-glass.svg?raw";
import pencilSimple from "@phosphor-icons/core/assets/regular/pencil-simple.svg?raw";
import plus from "@phosphor-icons/core/assets/regular/plus.svg?raw";
import tag from "@phosphor-icons/core/assets/regular/tag.svg?raw";
import trash from "@phosphor-icons/core/assets/regular/trash.svg?raw";
import treeStructure from "@phosphor-icons/core/assets/regular/tree-structure.svg?raw";
import x from "@phosphor-icons/core/assets/regular/x.svg?raw";

/**
 * The marks at the foot, on every sheet and under what was pressed, and the one after a word that
 * brings a board. They come with the app: a sheet that rose with its marks still on their way would
 * fill in after it.
 */
const MARKS = {
  "arrow-bend-up-left": arrowBendUpLeft,
  "caret-down": caretDown,
  "caret-left": caretLeft,
  check,
  "check-circle": checkCircle,
  copy,
  "dots-three": dotsThree,
  "gear-six": gearSix,
  "magnifying-glass": magnifyingGlass,
  "pencil-simple": pencilSimple,
  plus,
  tag,
  trash,
  "tree-structure": treeStructure,
  x,
} as const;

const ICONS = {
  table: () => import("@phosphor-icons/core/assets/regular/table.svg?raw"),
  "arrow-line-down": () => import("@phosphor-icons/core/assets/regular/arrow-line-down.svg?raw"),
  "list-bullets": () => import("@phosphor-icons/core/assets/regular/list-bullets.svg?raw"),
  "list-numbers": () => import("@phosphor-icons/core/assets/regular/list-numbers.svg?raw"),
  "list-checks": () => import("@phosphor-icons/core/assets/regular/list-checks.svg?raw"),
  "text-indent": () => import("@phosphor-icons/core/assets/regular/text-indent.svg?raw"),
  "text-outdent": () => import("@phosphor-icons/core/assets/regular/text-outdent.svg?raw"),
  "code-block": () => import("@phosphor-icons/core/assets/regular/code-block.svg?raw"),
  "text-b": () => import("@phosphor-icons/core/assets/regular/text-b.svg?raw"),
  "text-italic": () => import("@phosphor-icons/core/assets/regular/text-italic.svg?raw"),
  "text-strikethrough": () =>
    import("@phosphor-icons/core/assets/regular/text-strikethrough.svg?raw"),
  code: () => import("@phosphor-icons/core/assets/regular/code.svg?raw"),
  // AIDEV-NOTE: a fill weight, when one is needed, is registered as one entry with -fill on the
  // name (from assets/fill/). There is no weight argument
} as const;

type MarkName = keyof typeof MARKS;
type LazyName = keyof typeof ICONS;

export type IconName = MarkName | LazyName;

const loaded = new Map<IconName, string>();

function isMark(name: IconName): name is MarkName {
  return Object.hasOwn(MARKS, name);
}

/** The picture, where it is already here. */
export function iconSvg(name: IconName): string | undefined {
  return isMark(name) ? MARKS[name] : loaded.get(name);
}

/** The picture, fetched. A missing one leaves its box empty; it does not take the screen with it. */
export async function loadIcon(name: IconName): Promise<string> {
  if (isMark(name)) {
    return MARKS[name];
  }
  try {
    const { default: svg } = await ICONS[name]();
    loaded.set(name, svg);
    return svg;
  } catch {
    return "";
  }
}
