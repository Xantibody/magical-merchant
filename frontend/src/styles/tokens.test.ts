import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { cdp } from "vitest/browser";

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

function element(selector: string): Element {
  const found = document.querySelector(selector);
  if (!found) {
    throw new Error(`expected ${selector} to be mounted`);
  }
  return found;
}

/** The scheme the OS is in, or what the browser started with. */
async function system(scheme: "light" | "dark" | ""): Promise<void> {
  await cdp().send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-color-scheme", value: scheme }],
  });
}

/** What no class colours: the page under the system's bars, and the parts a browser draws. */
function unclassed(): Record<string, string> {
  document.body.innerHTML = "<input><textarea></textarea>";
  const page = getComputedStyle(document.documentElement);
  return {
    ground: page.backgroundColor,
    scrollbar: page.scrollbarColor,
    accent: page.accentColor,
    input: getComputedStyle(element("input")).backgroundColor,
    textarea: getComputedStyle(element("textarea")).backgroundColor,
  };
}

describe("the colour scheme", () => {
  beforeAll(async () => {
    await import("../index.css");
  });

  afterEach(async () => {
    delete document.documentElement.dataset.theme;
    document.body.innerHTML = "";
    await system("");
  });

  // A theme chosen in Settings is the app's, whatever the OS is set to. What the sheet under
  // every other coloured, it coloured from the OS: the strips of page under a phone's system
  // bars came out white over a dark app, and a scrollbar dark on dark
  it.each([
    ["light", "dark"],
    ["dark", "light"],
  ] as const)("colours the %s theme the same on a system set to %s", async (theme, os) => {
    document.documentElement.dataset.theme = theme;
    await system(theme);
    const own = unclassed();
    await system(os);
    expect(matchMedia("(prefers-color-scheme: dark)").matches).toBe(os === "dark");

    expect(unclassed()).toStrictEqual(own);
  });

  // data-theme holds the resolved theme, "system" included (lib/theme.ts), so a sheet that
  // asks the OS itself disagrees with the app as soon as the two differ
  it("asks the system for its scheme in no stylesheet", () => {
    expect(
      Object.entries(sources)
        .filter(([, css]) => css.replaceAll(/\/\*.*?\*\//gsu, "").includes("prefers-color-scheme"))
        .map(([file]) => file),
    ).toStrictEqual([]);
  });

  // Open Props' normalize sets it from the OS. A date picker, a scrollbar or a bare button
  // then draws in the OS's scheme over the app's colours
  it.each(["light", "dark"])("draws native controls in the %s theme the app is in", (theme) => {
    document.documentElement.dataset.theme = theme;

    expect(getComputedStyle(document.documentElement).colorScheme).toBe(theme);
  });
});

describe("what a field asks before anything is typed", () => {
  beforeAll(async () => {
    await import("../index.css");
    // These are not in index.css (they load with the lazy view), so import them explicitly
    await import("./workspace.css");
    await import("./editor.css");
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  // Every placeholder started out at three quarters of whatever colour its sheet gave it, so
  // none was drawn in the token it names. The one in a code block had no sheet, and took a gray
  // from the OS's scheme: dark on the dark theme's code, where the OS was light
  it.each([
    ["Scrawl's field", '<textarea class="capture-input" placeholder="?"></textarea>', "faint"],
    ["a title", '<textarea class="note-title-input" placeholder="?"></textarea>', "faint"],
    ["a field on a sheet", '<input class="sheet-field" placeholder="?">', "faint"],
    [
      "a code block's language",
      '<div class="milkdown-editor"><input class="code-language-input" placeholder="?"></div>',
      "faint",
    ],
    ["the search", '<input class="placeholder:text-muted-foreground" placeholder="?">', "muted"],
  ])("draws the words in %s in the token its sheet names", (_name, field, token) => {
    document.body.innerHTML = `${field}<i style="color: var(--app-text-${token})"></i>`;
    const asked = getComputedStyle(element("[placeholder]"), "::placeholder");

    expect(asked.opacity).toBe("1");
    expect(asked.color).toBe(getComputedStyle(element("i")).color);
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
