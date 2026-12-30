import { describe, it, expect } from "vitest";

/**
 * Every icon in the table is drawn somewhere.
 *
 * An entry of `MARKS` is part of the startup bundle and one of `ICONS` a chunk of its own, so an
 * entry nobody renders still ships either way, and knip does not look at object keys. Every place
 * that picks an icon writes its name as a string literal (directly or in a `Record<_, IconName>`
 * table), so reading the sources as text and looking for the quoted name is enough.
 */

const table = import.meta.glob("./icons.ts", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const sources = import.meta.glob(["../**/*.{ts,tsx}", "!../**/*.test.{ts,tsx}", "!./icons.ts"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

function iconNames(): string[] {
  const text = Object.values(table)[0] ?? "";
  const tables = Array.from(
    text.matchAll(/^const (?:MARKS|ICONS) = \{(?<entries>.*?)^\} as const;/gmsu),
    (match) => match.groups?.entries ?? "",
  );
  return Array.from(
    tables.join("\n").matchAll(/^ {2}"?(?<name>[a-z-]+)"?(?::|,$)/gmu),
    (match) => match.groups?.name ?? "",
  );
}

describe("Icon table", () => {
  it("reads the names out of the table", () => {
    // Every spelling of a key, in both tables: quoted (with a hyphen), bare, and shorthand
    expect(iconNames()).toStrictEqual(
      expect.arrayContaining(["list-checks", "table", "caret-left", "x"]),
    );
    expect(iconNames()).not.toContain("size");
  });

  it("has no entry that no source names", () => {
    const code = Object.values(sources).join("\n");
    const unused = iconNames().filter((name) => !code.includes(`"${name}"`));
    expect(unused).toStrictEqual([]);
  });
});
