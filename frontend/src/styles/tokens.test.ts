import { describe, it, expect, beforeAll, afterEach } from "vitest";

/**
 * The colour tokens, read the way `polish.test.ts` reads the finish. A token is only a promise
 * if every surface goes through it: a colour written by hand on one surface looks right in the
 * theme it was tried in and nowhere else.
 */

const sources = import.meta.glob("./*.css", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

interface Rule {
  file: string;
  selector: string;
  body: string;
}

/** Innermost rules, so one inside `@media` reads as itself. Comments are not code. */
function rules(): Rule[] {
  const found: Rule[] = [];
  for (const [file, css] of Object.entries(sources)) {
    const code = css.replaceAll(/\/\*.*?\*\//gsu, "");
    for (const match of code.matchAll(/(?<selector>[^{}]+)\{(?<body>[^{}]*)\}/gu)) {
      found.push({
        file,
        selector: (match.groups?.selector ?? "").trim().replaceAll(/\s+/gu, " "),
        body: match.groups?.body ?? "",
      });
    }
  }
  return found;
}

function name(rule: Rule): string {
  return `${rule.file} ${rule.selector}`;
}

/** Every `--app-*` name the stylesheets match with `pattern`, sorted. */
function tokenNames(pattern: RegExp): string[] {
  const names = new Set<string>();
  for (const css of Object.values(sources)) {
    for (const match of css.replaceAll(/\/\*.*?\*\//gsu, "").matchAll(pattern)) {
      names.add(match.groups?.token ?? "");
    }
  }
  return [...names].toSorted();
}

describe("tokens", () => {
  // An undefined custom property makes var() empty without a word: the hover that never
  // shows, the input that is transparent
  it("defines every --app-* token a stylesheet reads", () => {
    const defined = new Set(tokenNames(/(?<token>--app-[\w-]+)\s*:/gu));

    expect(
      tokenNames(/var\(\s*(?<token>--app-[\w-]+)/gu).filter((token) => !defined.has(token)),
    ).toStrictEqual([]);
  });

  // A colour nothing draws is still a choice offered to the next surface
  it("defines no --app-* token that nothing reads", () => {
    const read = new Set(tokenNames(/var\(\s*(?<token>--app-[\w-]+)/gu));

    expect(
      tokenNames(/(?<token>--app-[\w-]+)\s*:/gu).filter((token) => !read.has(token)),
    ).toStrictEqual([]);
  });
});

describe("the colour scheme", () => {
  beforeAll(async () => {
    await import("../index.css");
  });

  afterEach(() => {
    delete document.documentElement.dataset.theme;
  });

  // Open Props' normalize sets it from the OS. A date picker, a scrollbar or a bare button
  // then draws in the OS's scheme over the app's colours
  it.each(["light", "dark"])("draws native controls in the %s theme the app is in", (theme) => {
    document.documentElement.dataset.theme = theme;

    expect(getComputedStyle(document.documentElement).colorScheme).toBe(theme);
  });
});

/** A rule that fills with accent or danger and writes words over it. */
function writesOnAFill(rule: Rule): boolean {
  return (
    /background(?:-color)?:\s*var\(--app-(?:accent|danger)\)/u.test(rule.body) &&
    /(?:^|[\s;])color:/u.test(rule.body)
  );
}

describe("a fill of accent or danger", () => {
  // There is no filled button: what goes on is a word, and bold says which. A fill is a mark
  // (a rule, a dot, a bar), and words on one would need a colour of their own in each theme
  it("carries no words", () => {
    expect(
      rules()
        .filter((rule) => writesOnAFill(rule))
        .map((rule) => name(rule)),
    ).toStrictEqual([]);
  });
});
