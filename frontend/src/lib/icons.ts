const ICONS = {
  table: () => import("@phosphor-icons/core/assets/regular/table.svg?raw"),
  "caret-down": () => import("@phosphor-icons/core/assets/regular/caret-down.svg?raw"),
  "arrow-line-down": () => import("@phosphor-icons/core/assets/regular/arrow-line-down.svg?raw"),
  "list-bullets": () => import("@phosphor-icons/core/assets/regular/list-bullets.svg?raw"),
  "list-numbers": () => import("@phosphor-icons/core/assets/regular/list-numbers.svg?raw"),
  "list-checks": () => import("@phosphor-icons/core/assets/regular/list-checks.svg?raw"),
  "text-indent": () => import("@phosphor-icons/core/assets/regular/text-indent.svg?raw"),
  "text-outdent": () => import("@phosphor-icons/core/assets/regular/text-outdent.svg?raw"),
  "code-block": () => import("@phosphor-icons/core/assets/regular/code-block.svg?raw"),
  x: () => import("@phosphor-icons/core/assets/regular/x.svg?raw"),
  // AIDEV-NOTE: a fill weight, when one is needed, is registered as one entry with -fill on the
  // name (from assets/fill/). There is no weight argument
} as const;

export type IconName = keyof typeof ICONS;

const loaded = new Map<IconName, string>();

/** The picture, where it is already here. */
export function iconSvg(name: IconName): string | undefined {
  return loaded.get(name);
}

/** The picture, fetched. A missing one leaves its box empty; it does not take the screen with it. */
export async function loadIcon(name: IconName): Promise<string> {
  try {
    const mod = await ICONS[name]();
    loaded.set(name, mod.default);
    return mod.default;
  } catch {
    return "";
  }
}
