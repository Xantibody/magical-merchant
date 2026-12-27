import { typedInvoke } from "./commands";
import type { TagCount } from "./tags";

/** The tags in use anywhere, most used first. */
export async function readUsedTags(): Promise<TagCount[]> {
  const used = await typedInvoke("count_tags");
  return used.map((usage) => ({ tag: usage.tag, count: usage.notes + usage.entries }));
}
