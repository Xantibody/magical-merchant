/**
 * ブラウザ単体で UI を検証するための Tauri IPC モック。
 *
 * `BROWSER_MOCK=1 pnpm vite` のときだけ vite.config.ts が index.html の先頭に
 * インライン注入する。モジュールグラフより先に実行される普通の <script> なので、
 * `@tauri-apps/api` が `window.__TAURI_INTERNALS__` を読む頃には必ず居る。
 * プロダクションビルドには一切含まれない。
 *
 * 作り物の状態(Scrawl・ノート・テンプレ)は IIFE の中に閉じる。外に出て
 * いるのは、その状態を何も見ない純粋なヘルパだけ。
 *
 * TS 化はしない(インライン注入される素の <script> なので)。型は JSDoc で書き、
 * `tsconfig.dev.json` の checkJs が見る。
 */

/**
 * ノート 1 件の作り物。省略可能なキーは、本物の frontmatter で
 * `skip_serializing_if` が落とすものと同じ。
 * @typedef {object} MockNote
 * @property {string} time
 * @property {"note" | "codex"} [kind] 置き場。無ければ Note
 * @property {string[]} tags
 * @property {string | null} [view]
 * @property {string} body
 * @property {string} [updated]
 * @property {string} [source]
 * @property {string} [origin]
 * @property {string} [template]
 */

/**
 * 一覧が返す 1 件。commands.ts の `Note` と同じ形。
 * @typedef {object} NoteSummary
 * @property {"note" | "codex"} kind
 * @property {string} path
 * @property {string} filename
 * @property {string} time
 * @property {string[]} tags
 * @property {string} preview
 * @property {string} [origin]
 * @property {string} [template]
 * @property {string} [view]
 * @property {number} [version_count]
 * @property {boolean} [dirty]
 */

/**
 * @typedef {object} MockTemplate
 * @property {string[]} tags
 * @property {string} body
 */

/**
 * @typedef {object} MockGlyph
 * @property {string} format
 * @property {string} url
 */

/**
 * 行末 JSON の中身。実ファイルと同じく、空のものはキーごと無い。
 * @typedef {object} MockContext
 * @property {number} battery
 * @property {boolean} is_charging
 * @property {string} network_type
 * @property {string} os
 * @property {string} os_version
 * @property {string} arch
 * @property {{ latitude: number, longitude: number }} [location]
 * @property {string} [s]
 */

/** @param {number} n */
const pad = (n) => String(n).padStart(2, "0");

/**
 * core の `format_stamp` と同じトークン。strftime には渡さない。
 * @param {Date} date
 * @param {string} pattern
 */
const formatStamp = (date, pattern) =>
  pattern
    .replaceAll("YYYY", String(date.getFullYear()))
    .replaceAll("MM", pad(date.getMonth() + 1))
    .replaceAll("DD", pad(date.getDate()))
    .replaceAll("HH", pad(date.getHours()))
    .replaceAll("mm", pad(date.getMinutes()))
    .replaceAll("ss", pad(date.getSeconds()));

/**
 * ノートのファイル名になる `YYYYMMDD_HHMMSS`。
 * @param {Date} date
 */
const stampOf = (date) =>
  `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}_${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;

/**
 * @param {string} filename
 * @param {MockTemplate} template
 */
const templateSummary = (filename, template) => ({
  filename,
  name: filename.replace(/\.md$/u, ""),
  tags: template.tags,
  preview: (template.body.split("\n").find((line) => line.trim()) ?? "")
    .replace(/^#+\s*/u, "")
    .trim(),
});

/**
 * 本物は data:image/svg+xml;base64 で返す。ここも同じ形にしておく。
 * @param {string} svg
 */
const svgDataUrl = (svg) => `data:image/svg+xml;base64,${btoa(svg)}`;

/**
 * @param {string} label
 * @param {string} fill
 */
const glyphSvg = (label, fill) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="${fill}"/><text x="16" y="21" font-size="12" font-family="sans-serif" font-weight="700" text-anchor="middle" fill="#fff">${label}</text></svg>`;

/** @param {number} ms */
const delay = (ms) =>
  // oxlint-disable-next-line promise/avoid-new
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/**
 * core の Revision の代わり。本文が同じなら同じ値、違えば違う値になれば足りる。
 * @param {string} body
 */
const revisionOf = (body) => {
  let hash = 5381;
  for (const ch of body) {
    hash = ((hash * 33) ^ (ch.codePointAt(0) ?? 0)) >>> 0;
  }
  return hash.toString(16);
};

/**
 * @param {number} lat
 * @param {number} lon
 */
const placeKey = (lat, lon) => `${lat.toFixed(2)},${lon.toFixed(2)}`;

/**
 * 本流(core)の domain::tags::tag::fold_tag と同じ規則: 同一性は ASCII の大小を見ない。
 * 綴りは畳まずに持ち回るので、これを使うのは突き合わせのときだけ。
 * @param {string} tag
 */
const foldTag = (tag) => tag.replaceAll(/[A-Z]/gu, (c) => c.toLowerCase());

/**
 * core が返す一致位置と同じ数え方。UTF-16 の要素数ではなく文字数で数える。
 * @param {string} text
 */
const charCount = (text) => [...text].length;

/**
 * 日ファイルの 1 行からエントリ本文を取り出す。本流(core)の
 * `strip_scrawl_prefix` と同じで、時刻の見出しも末尾のコンテキスト JSON も
 * 本文ではない — 読ませるのも探させるのも書かれた文だけ。
 * @param {string} raw
 */
const entryText = (raw) => raw.replace(/^- \[\d\d:\d\d:\d\d\] /u, "").replace(/ \{.*\}$/u, "");

/**
 * 絞り込みの無い一覧の抜粋。本流(core)の `utils::text::head` と同じで、本文の
 * 先頭 40 字と、超えた分の省略記号だけ — 一致が無いので光らせる場所も無い。
 * @param {string} text
 */
const headExcerpt = (text) => {
  const flat = text.replaceAll("\n", " ");
  const chars = [...flat];
  return chars.length > 40 ? `${chars.slice(0, 40).join("")}…` : flat;
};

/** lib/tags.ts の TAG と同じ。 */
const TAG = /(?<![\p{L}\p{N}_-])#(?<tag>[\p{L}\p{N}_-]+)/gu;

/**
 * 大小を無視して重複を落とす。残るのは先に出たほうで、綴りは打たれたまま。
 * 本流(core)の `domain::tags::tag::fold_unique` と同じ。
 * @param {Iterable<string>} tags
 */
const foldUnique = (tags) => {
  /** @type {Map<string, string>} */
  const seen = new Map();
  for (const tag of tags) {
    if (!seen.has(foldTag(tag))) {
      seen.set(foldTag(tag), tag);
    }
  }
  return [...seen.values()];
};

/**
 * 本文に書かれたタグ。
 * @param {string} text
 */
const parseTags = (text) => foldUnique([...text.matchAll(TAG)].map((m) => m.groups?.tag ?? ""));

/**
 * 行がコードフェンスの区切りなら、その記号と本数。core の `tags::fence_marker`
 * と同じで、3 本以上だけが区切り。
 * @param {string} line
 */
const fenceMarker = (line) => {
  const trimmed = line.trimStart();
  const [marker] = trimmed;
  if (marker !== "`" && marker !== "~") {
    return null;
  }
  let len = 0;
  while (trimmed[len] === marker) {
    len += 1;
  }
  return len >= 3 ? { marker, len } : null;
};

/**
 * 1 行のうち、インラインコードの外側だけ。閉じない `` ` `` はただの記号として
 * 以降も本文に読む — core の `tags::collect_line` と同じ。
 * @param {string} line
 */
const outsideCode = (line) => {
  const spans = [];
  let rest = line;
  for (let start = rest.indexOf("`"); start !== -1; start = rest.indexOf("`")) {
    spans.push(rest.slice(0, start));
    const after = rest.slice(start);
    let ticks = 0;
    while (after[ticks] === "`") {
      ticks += 1;
    }
    const delim = after.slice(0, ticks);
    const body = after.slice(ticks);
    const end = body.indexOf(delim);
    rest = end === -1 ? body : body.slice(end + ticks);
  }
  spans.push(rest);
  return spans;
};

/**
 * ノート本文に書かれたタグ。core の `tags::parse` と同じで、コードフェンスの
 * 中とインラインコードは読まない — `#include` や CSS の `#id` は書き手が
 * タグのつもりで打ったものではない。
 *
 * Scrawl の側(`parseTags`)はこれを通さない。あちらは日ファイルの 1 行で
 * フェンスを持てず、`lib/tags.ts` の綴りに合わせてある。
 * @param {string} body
 */
const bodyTags = (body) => {
  const tags = [];
  /** @type {{ marker: string, len: number } | null} */
  let fence = null;
  for (const line of body.split("\n")) {
    const edge = fenceMarker(line);
    if (fence) {
      // 開いたときより短い区切りでは閉じない
      if (edge && edge.marker === fence.marker && edge.len >= fence.len) {
        fence = null;
      }
    } else if (edge) {
      fence = edge;
    } else {
      for (const span of outsideCode(line)) {
        for (const m of span.matchAll(TAG)) {
          tags.push(m.groups?.tag ?? "");
        }
      }
    }
  }
  return tags;
};

/**
 * ノートが名乗るタグ。core の `NoteSummary::from_file` は frontmatter のぶんと
 * 本文に書かれたぶんを `tags::merge` で畳んでから配るので、`NoteSummary` と
 * `SearchHit` に乗るのは常に合わせたほう。frontmatter が先。
 *
 * `read_note_meta` だけはここを通さない。あれは frontmatter そのものを返す
 * 経路で、タグ欄が編集するのは書かれた 1 行のほうだから。
 * @param {{ tags?: string[], body: string }} note
 */
const noteTags = (note) => foldUnique([...(note.tags ?? []), ...bodyTags(note.body)]);

/**
 * How every command refuses: `{ kind, message }`, as the Rust side's `CommandError`. The real
 * one arrives as a plain object; an Error with the same two keys reads the same to the app
 * (an object with `kind`, and `message` for the words).
 * @param {string} kind
 * @param {string} message
 */
const commandError = (kind, message) => Object.assign(new Error(message), { kind });

/**
 * The two body writes take `revision` as a required argument, and Tauri refuses a call
 * without it before the command runs. The harness refuses it the same way, so a call
 * that drops it shows up here instead of writing over the body unchecked.
 * @param {string} command
 * @param {unknown} revision
 */
const requireRevision = (command, revision) => {
  if (typeof revision !== "string") {
    throw new TypeError(
      `invalid args \`revision\` for command \`${command}\`: command ${command} missing required key revision`,
    );
  }
};

/**
 * Codex の版 1 つ。core は `data/codex/<stem>/<id>.md` に置くが、ここでは本文ごと持つ。
 * @typedef {object} MockVersion
 * @property {string} id
 * @property {string} time
 * @property {string | null} message
 * @property {string} body
 */

/**
 * core の版 ID と同じ形: 時刻の刻印 + 本文の指紋 8 桁。
 * @param {string} time
 * @param {string} body
 */
const versionIdOf = (time, body) =>
  `${time.slice(0, 19).replaceAll(/[-:]/gu, "").replace("T", "_")}-${revisionOf(body).padStart(8, "0").slice(0, 8)}`;

/** @param {MockVersion} version */
const versionSummary = ({ id, time, message, body }) => ({
  id,
  time,
  message,
  bytes: new TextEncoder().encode(body).length,
});

/**
 * core の `diff_note_versions`(similar の unified_diff、前後 3 行)の真似。
 * 行の LCS を引いて 1 つのハンクにまとめる。同じなら空文字列。
 * @param {string} from
 * @param {string} to
 * @param {string} fromName
 * @param {string} toName
 */
const unifiedDiff = (from, to, fromName, toName) => {
  if (from === to) {
    return "";
  }
  const a = from.split("\n");
  const b = to.split("\n");
  const table = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i][j] =
        a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  /** @type {{ sign: " " | "-" | "+", text: string, old: number, new: number }[]} */
  const ops = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      ops.push({ sign: " ", text: a[i], old: i, new: j });
      i += 1;
      j += 1;
    } else if (j >= b.length || (i < a.length && table[i + 1][j] >= table[i][j + 1])) {
      ops.push({ sign: "-", text: a[i], old: i, new: j });
      i += 1;
    } else {
      ops.push({ sign: "+", text: b[j], old: i, new: j });
      j += 1;
    }
  }
  const changed = ops.map((op, index) => (op.sign === " " ? -1 : index)).filter((x) => x >= 0);
  const start = Math.max(0, (changed[0] ?? 0) - 3);
  const end = Math.min(ops.length, (changed.at(-1) ?? 0) + 4);
  const hunk = ops.slice(start, end);
  const first = hunk[0] ?? { old: 0, new: 0 };
  const oldCount = hunk.filter((op) => op.sign !== "+").length;
  const newCount = hunk.filter((op) => op.sign !== "-").length;
  const header = `@@ -${first.old + 1},${oldCount} +${first.new + 1},${newCount} @@`;
  return [
    `--- ${fromName}`,
    `+++ ${toName}`,
    header,
    ...hunk.map((op) => op.sign + op.text),
    "",
  ].join("\n");
};

(() => {
  if (globalThis.__TAURI_INTERNALS__) {
    return;
  }

  // ---- Scrawl のつくりもの ----

  // 地名は OS が言語ごとに違う答えを返す。ハーネスでもそれを真似る
  const PLACES = [
    { lat: 35.6812, lon: 139.7671, ja: "千代田区丸の内", en: "Marunouchi, Chiyoda" },
    { lat: 35.659, lon: 139.7005, ja: "渋谷区神南", en: "Jinnan, Shibuya" },
    { lat: 35.6284, lon: 139.7387, ja: "品川区大崎", en: "Osaki, Shinagawa" },
  ];

  const TEXTS = [
    "朝の散歩で考えた設計メモ #design",
    "対空は :623k: で取る。起き攻めは :236p: 重ね #fgc",
    "コードレビューの指摘を反映した",
    "mermaid の描画が重い気がするので後で測る #perf",
    "買い物リスト: 牛乳、卵、コーヒー豆",
    "同期の競合をどう見せるか検討 #sync",
    "Scrawl の仮想化はまだ要らない、件数を先に測る",
    // 大文字を含むタグ。チップに打った綴りのまま出ることを画面で確かめる
    "読書メモ: 設計の背景を残すことについて #CognitiveBias",
    "ウィジェットからの起動導線を確認した",
  ];

  /** 書いた入り口の固定語彙。`undefined` は名乗る前に書かれた記録。 */
  const SOURCES = ["app", "widget", "cli", "mcp", undefined];

  /**
   * @param {number} dayIndex
   * @param {number} entryIndex
   */
  function contextFor(dayIndex, entryIndex) {
    if ((dayIndex + entryIndex) % 3 === 2) {
      return null;
    }
    /** @type {MockContext} */
    const ctx = {
      battery: 20 + ((dayIndex * 13 + entryIndex * 29) % 80),
      is_charging: entryIndex % 4 === 0,
      network_type: ["WiFi", "Mobile", "WiFi", "Ethernet"][entryIndex % 4],
      os: entryIndex % 2 === 0 ? "macos" : "android",
      os_version: entryIndex % 2 === 0 ? "15.5" : "15",
      arch: "aarch64",
    };
    if ((dayIndex + entryIndex) % 2 === 0) {
      const place = PLACES[(dayIndex + entryIndex) % PLACES.length];
      ctx.location = {
        latitude: place.lat + (entryIndex % 5) * 0.0004,
        longitude: place.lon + (entryIndex % 7) * 0.0003,
      };
    }
    // 書いた入り口。実ファイルと同じく行末 JSON の最後に置き、名乗らない
    // エントリも混ぜる — キーが無い記録でも行のメタ表示が崩れないこと
    const source = SOURCES[(dayIndex + entryIndex) % SOURCES.length];
    if (source) {
      ctx.s = source;
    }
    return ctx;
  }

  /**
   * date(ISO) -> raw 行の配列(古い順)。
   * @type {Map<string, string[]>}
   */
  const scrawl = new Map();
  const today = new Date();
  for (let d = 0; d < 20; d += 1) {
    const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() - d);
    const iso = `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
    const lines = [];
    const count = 4 + ((d * 7) % 5);
    for (let i = 0; i < count; i += 1) {
      const time = `${pad(8 + i * 2)}:${pad((i * 17) % 60)}:${pad((i * 23) % 60)}`;
      const ctx = contextFor(d, i);
      const suffix = ctx ? ` ${JSON.stringify(ctx)}` : "";
      lines.push(`- [${time}] ${TEXTS[(d + i) % TEXTS.length]}${suffix}`);
    }
    scrawl.set(iso, lines);
  }

  // ---- ノートのつくりもの ----

  /**
   * Scrawl は実時刻基準で作られるので、origin も同じ基準で合わせる。
   * @param {number} days
   */
  const isoDaysAgo = (days) => {
    const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() - days);
    return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
  };

  const codeSample = [
    "```typescript",
    "export function debounce<T extends unknown[]>(fn: (...args: T) => void, ms: number) {",
    "  let timer: ReturnType<typeof setTimeout> | undefined;",
    "  return (...args: T) => {",
    "    if (timer) clearTimeout(timer);",
    "    timer = setTimeout(() => fn(...args), ms);",
    "  };",
    "}",
    "```",
  ].join("\n");

  const mermaidSample = [
    "```mermaid",
    "flowchart TD",
    "  A[編集開始] --> B{保存済み?}",
    "  B -- はい --> C[プレビュー]",
    "  B -- いいえ --> D[1秒待って保存]",
    "  D --> C",
    "```",
  ].join("\n");

  const longSections = [];
  for (let i = 1; i <= 30; i += 1) {
    longSections.push(
      `## セクション ${i}`,
      "",
      `本文の段落です。エディタとプレビューの描画コストを測るための行。行番号 ${i}。`,
      "",
    );
  }

  const designBody = `# 設計の見取り図\n\n## UI\n\n- ヘッダ\n- Scrawl\n  - 入力バー\n  - 日付ジャンプ\n\n## コア\n\n- 保存\n- 同期\n  - 認証\n  - 競合`;

  /**
   * Codex ごとの版。新しい順。1 本だけ版を持たせ、最新の版は下書きと同じ
   * (「変更あり」が消えた状態)にしてある
   * @type {Map<string, MockVersion[]>}
   */
  const versions = new Map([
    [
      "20260812_140000.md",
      [
        {
          id: versionIdOf("2026-08-14T10:00:00+09:00", designBody),
          time: "2026-08-14T10:00:00+09:00",
          message: "同期の下に認証と競合を足した",
          body: designBody,
        },
        {
          id: versionIdOf("2026-08-13T09:30:00+09:00", "before"),
          time: "2026-08-13T09:30:00+09:00",
          message: null,
          body: "# 設計の見取り図\n\n## UI\n\n- ヘッダ\n- Scrawl\n  - 入力バー\n  - 日付ジャンプ\n\n## コア\n\n- 保存\n- 同期",
        },
        {
          id: versionIdOf("2026-08-12T14:05:00+09:00", "first"),
          time: "2026-08-12T14:05:00+09:00",
          message: "最初の骨組み",
          body: "# 設計の見取り図\n\n## UI\n\n- ヘッダ\n- Scrawl\n\n## コア\n\n- 保存",
        },
      ],
    ],
  ]);

  /**
   * Codex でなければ core と同じく断る。版のコマンドは全部ここを通る。
   * @param {string} filename
   */
  const codexOf = (filename) => {
    const note = notes.get(filename);
    if (!note || note.kind !== "codex") {
      throw commandError("other", `not a codex: ${filename}`);
    }
    return note;
  };

  /**
   * @param {string} filename
   * @param {string} id
   */
  const versionOf = (filename, id) => {
    codexOf(filename);
    const version = (versions.get(filename) ?? []).find((v) => v.id === id);
    if (!version) {
      throw commandError("missing", `version not found: ${id}`);
    }
    return version;
  };

  /** @type {Map<string, MockNote>} */
  const notes = new Map([
    [
      "20260810_090000.md",
      {
        // Codex の面の検証用。Note からのリンク(リンク集)が面を跨いで開くこと
        kind: "codex",
        time: "2026-08-10T09:00:00+09:00",
        tags: ["perf"],
        view: null,
        body: `# パフォーマンス検証ノート\n\nコードブロックと図の混ざった長文。\n\n${codeSample}\n\n${mermaidSample}\n\n${longSections.join("\n")}`,
      },
    ],
    [
      "20260812_140000.md",
      {
        kind: "codex",
        time: "2026-08-12T14:00:00+09:00",
        tags: ["design"],
        view: "mindmap",
        // エージェントが書いたノート。メタデータパネルの「書いたツール」検証用
        source: "mcp",
        body: designBody,
      },
    ],
    [
      "20260812_150000.md",
      {
        time: "2026-08-12T15:00:00+09:00",
        tags: ["design"],
        // 読み取り専用ノートの検証用。本文を押しても編集に入らないが、
        // ノートリンクは辿れること
        view: "preview",
        body: "# 読むだけのノート\n\n押しても編集に入らない本文。\n\n参照: [[20260811_100000]]\n\n- 一覧から開いても書き始まらない\n- タイトル欄も動かない",
      },
    ],
    [
      "20260811_100000.md",
      {
        time: "2026-08-11T10:00:00+09:00",
        tags: [],
        view: null,
        // 一度書き直したノート。メタデータパネルの更新日時の検証用
        updated: "2026-08-14T22:10:00+09:00",
        // [[リンク]] の解決とバックリンクの検証用。3 本目は表示文字つき
        body: "# リンク集\n\nまず [[20260813_083000]] を読む。次に [[20260810_090000]]。\n\n詳しくは [[20260810_090000|重い方のノート]] を見る。",
      },
    ],
    [
      "20260813_083000.md",
      {
        time: "2026-08-13T08:30:00+09:00",
        tags: [],
        view: null,
        // ウィジェットで捕まえたエントリから育ったノート
        source: "widget",
        // グリフ `:236p:` の描画検証用。登録の無い `:foo:` と時刻は文字のまま
        body: "# 短いメモ\n\n今日やることを 3 つだけ。\n\n- :236p: の入力を安定させる\n- 12:30:45 に :foo: を確認\n- `:236p:` はコードなので文字のまま",
        // 昇格ノートのチップ検証用。3 日前のエントリから育ったことにする
        origin: `${isoDaysAgo(3)}T08:00:00`,
      },
    ],
    [
      "20260813_083100.md",
      {
        time: "2026-08-13T08:31:00+09:00",
        tags: [],
        view: null,
        body: "# 同じ記録から育った 2 本目\n\n1 つのエントリに複数チップが並ぶ場合の検証用。",
        origin: `${isoDaysAgo(3)}T08:00:00`,
      },
    ],
    [
      "20260809_235900.md",
      {
        time: "2026-08-09T23:59:00+09:00",
        tags: [],
        view: null,
        body: "# 元の記録が消えたノート\n\n日の見出し直下に避難するチップの検証用。",
        // どのエントリの時刻とも一致しない origin = 昇格元が消えた状態
        origin: `${isoDaysAgo(3)}T23:59:00`,
      },
    ],
  ]);

  // バックリンク検証用: 昨日のエントリからも 短いメモ を指しておく
  scrawl.get(isoDaysAgo(1))?.push(`- [21:00:00] 昨日の続きは [[20260813_083000]] にまとめた`);

  // 週次ダイジェストの「1年前の今日」検証用
  {
    const yearAgo = new Date(today.getFullYear() - 1, today.getMonth(), today.getDate());
    const iso = `${yearAgo.getFullYear()}-${pad(yearAgo.getMonth() + 1)}-${pad(yearAgo.getDate())}`;
    scrawl.set(iso, [`- [12:00:00] 一年前のきょうの記録`]);
  }

  const noteList = () =>
    [...notes.entries()]
      .toSorted(([a], [b]) => b.localeCompare(a))
      .map(([filename, note]) => {
        /** @type {NoteSummary} */
        const summary = {
          kind: note.kind ?? "note",
          path: `/mock/data/${filename}`,
          filename,
          time: note.time,
          tags: noteTags(note),
          preview: note.body.slice(0, 120),
        };
        // core が `skip_serializing_if` で落とすのと同じく、無いキーは生やさない
        if (note.origin) {
          summary.origin = note.origin;
        }
        if (note.template) {
          summary.template = note.template;
        }
        if (note.view) {
          summary.view = note.view;
        }
        // core と同じく Codex の行だけ。版の数と、最新の版から下書きが動いたか
        if (summary.kind === "codex") {
          const own = versions.get(filename) ?? [];
          summary.version_count = own.length;
          summary.dirty = own.length > 0 && own[0].body !== note.body;
        }
        return summary;
      });

  // ---- テンプレートのつくりもの ----

  /**
   * Unsaved template edits, filename -> { tags, body }. Local like core's, so they
   * never appear in a sync.
   * @type {Map<string, MockTemplate>}
   */
  const templateDrafts = new Map();

  /**
   * filename -> { tags, body }。変数は本物と同じく未解決のまま持つ。
   * @type {Map<string, MockTemplate>}
   */
  const templates = new Map([
    [
      "daily.md",
      {
        tags: ["daily", "{{date:YYYY-MM}}"],
        body: "# Daily {{date}} ({{weekday}})\n\n## 今日やること\n\n- [ ] \n\n## メモ\n\n前回: {{prev}}",
      },
    ],
    [
      "review.md",
      {
        tags: ["review"],
        body: "### 1. 状況（Context）\n{{eg}}\n- その場の状態と、本来の方向性は？\n- どんなズレや違和感があったか？\n\n### 2. 影響（Impact）\n{{eg}}\n- 行動や結果にどう影響したか？\n\n### 3. 次の一手（Next Action）\n{{eg}}\n- 次に同じ状況で使う「トリガー」は？",
      },
    ],
    [
      "meeting.md",
      {
        tags: ["meeting"],
        body: "# {{date}} 打ち合わせ\n\n## 出席者\n\n## 決まったこと\n\n## 宿題\n\n- [ ] ",
      },
    ],
    [
      "weekly.md",
      {
        tags: ["weekly"],
        body: "# 週次ふりかえり {{date:YYYY-MM-DD}}\n\n## よかったこと\n\n## 次に試すこと\n\n前回: {{prev}}",
      },
    ],
  ]);

  /** @type {Record<string, string[]>} */
  const WEEKDAYS = {
    ja: ["日", "月", "火", "水", "木", "金", "土"],
    en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  };

  const PREV_LINE = /\{\{\s*prev\s*(?::[^}]*)?\}\}/u;
  /** 記入例ブロックの開き印。core と同じく、行がまるごとこれのときだけ。 */
  const EG_MARKER = /^\{\{\s*eg\s*(?::[^}]*)?\}\}$/u;

  /**
   * 記入例を落とす。core の `resolve_vars` と同じ規則 — 印の行と、空行か
   * 次の見出しまでのブロックはノートに書かれない。
   * @param {string[]} lines
   */
  const withoutExamples = (lines) => {
    const kept = [];
    let dropping = false;
    for (const line of lines) {
      const trimmed = line.trim();
      // ブロックを閉じる行(空行・見出し)はブロックの外なので残る
      const inside = dropping && trimmed !== "" && !trimmed.startsWith("#");
      if (!inside) {
        dropping = EG_MARKER.test(trimmed);
        if (!dropping) {
          kept.push(line);
        }
      }
    }
    return kept;
  };

  /**
   * core の `resolve_vars` と同じ規則で解く。ハーネスだけ違う結果を返すと、
   * ブラウザで見た画面が実機の答え合わせにならない。
   * @param {string} body
   * @param {string | null} prev
   * @param {string} locale
   */
  const resolveVars = (body, prev, locale) =>
    withoutExamples(body.split("\n"))
      // 前回が無いときは、その行を丸ごと落とす(「前回: 」だけを残さない)
      .filter((line) => prev !== null || !PREV_LINE.test(line))
      .map((line) =>
        line.replaceAll(/\{\{(?<inner>[^}]*)\}\}/gu, (raw, inner) => {
          const at = inner.indexOf(":");
          const name = (at === -1 ? inner : inner.slice(0, at)).trim();
          const arg = at === -1 ? undefined : inner.slice(at + 1).trim();
          const now = new Date();
          if (name === "date") {
            return formatStamp(now, arg || "YYYY-MM-DD");
          }
          if (name === "time") {
            return formatStamp(now, arg || "HH:mm");
          }
          if (name === "weekday") {
            return (WEEKDAYS[locale] ?? WEEKDAYS.en)[now.getDay()];
          }
          if (name === "prev") {
            return prev ?? "";
          }
          // 知らない変数は書いたまま残す
          return raw;
        }),
      )
      .join("\n");

  // ---- グリフのつくりもの ----

  /**
   * name -> { format, url }。
   * @type {Map<string, MockGlyph>}
   */
  const glyphs = new Map([
    ["236p", { format: "svg", url: svgDataUrl(glyphSvg("236P", "#d9480f")) }],
    ["623k", { format: "svg", url: svgDataUrl(glyphSvg("623K", "#1c7ed6")) }],
  ]);

  // ---- イベント ----

  /**
   * `transformCallback` が預かった受け口。本物ではここを Rust 側が叩く。
   * ブラウザではモック自身が叩き、同期のように「押したあとで結果が届く」
   * 経路も動くようにする。
   * @type {Map<number, (event: { event: string, id: number, payload: unknown }) => void>}
   */
  const eventHandlers = new Map();

  /**
   * イベント名 → 待っている受け口の id。
   * @type {Map<string, number[]>}
   */
  const listeners = new Map();

  /**
   * @param {string} event
   * @param {unknown} payload
   */
  const emit = (event, payload) => {
    for (const id of listeners.get(event) ?? []) {
      eventHandlers.get(id)?.({ event, id, payload });
    }
  };

  /** 同期を押された回数。成功と失敗を交互に見せるのに使う */
  let syncRuns = 0;

  /** @type {{ bucket_url: string, region: string, key_id: string, connection_file?: string, auto_sync: boolean, sync_on_start: boolean }} */
  const NO_BUCKET = {
    bucket_url: "",
    region: "",
    key_id: "",
    auto_sync: false,
    sync_on_start: false,
  };
  const MOCK_BUCKET = {
    bucket_url: "https://mock.r2.cloudflarestorage.com/notes",
    region: "auto",
    key_id: "mock-key-id",
  };
  const mockParams = new URLSearchParams(location.search);
  // `?nobucket` starts as a device never set up, `?longsync` as one that was away for months:
  // every sync then reads 300 entries for six seconds. `?nixsync` is a device whose connection
  // Nix names a file for, and `?nixsync=unread` one where that file is not there
  const nixSync = mockParams.get("nixsync");
  /** @type {typeof NO_BUCKET} */
  let syncConfig = mockParams.has("nobucket") ? { ...NO_BUCKET } : { ...NO_BUCKET, ...MOCK_BUCKET };
  if (nixSync !== null) {
    syncConfig = { ...syncConfig, connection_file: "/run/secrets/mock", auto_sync: true };
  }
  const readSyncConfig = () => {
    if (nixSync === "unread") {
      throw commandError("connectionFileUnread", "Could not read the connection file.");
    }
    return syncConfig;
  };
  const longSync = mockParams.has("longsync");

  // ---- コマンド実装 ----

  // まだ使われていない名前と、その名前が名乗る時刻。core の `create_draft`
  // と同じく、同じ秒に 2 本作られたら空いている秒まで 1 秒ずつ進める。
  // ここで潰すと、「+ 新規」を続けて押したときだけモックが実物と違う挙動を見せる
  const freeNoteName = () => {
    const time = new Date();
    while (notes.has(`${stampOf(time)}.md`)) {
      time.setSeconds(time.getSeconds() + 1);
    }
    return { filename: `${stampOf(time)}.md`, time };
  };

  const commands = {
    list_scrawl_dates: () => [...scrawl.keys()].toSorted().toReversed(),
    /** @param {{ date: string }} args */
    read_scrawl_by_date: ({ date }) => scrawl.get(date) ?? [],
    /** @param {{ recent: number, extra: string[] }} args */
    read_scrawl_days: ({ recent, extra }) => {
      const dates = [...scrawl.keys()].toSorted().toReversed();
      // The same pick as core: the newest `recent` days and the ones named, newest first, once each
      const wanted = [...new Set([...dates.slice(0, recent), ...extra])].toSorted().toReversed();
      return { dates, days: wanted.map((date) => ({ date, entries: scrawl.get(date) ?? [] })) };
    },
    /** @param {{ text: string }} args */
    save_quick_capture: ({ text }) => {
      const now = new Date();
      const iso = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
      const line = `- [${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}] ${text}`;
      scrawl.set(iso, [...(scrawl.get(iso) ?? []), line]);
    },
    // The one-line window the OS key floats (backend/src/shortcut.rs). A browser tab has no window to show
    // or hide: the page plays it over itself (lib/capture-window.ts stand-in), and "sent" goes
    // to the main window the way the real one does
    capture_window_show: () => null,
    capture_window_hide: () => null,
    capture_window_sent: () => {
      emit("scrawl-captured", { via: "window" });
    },
    /** @param {{ date: string, index: number, raw: string }} args */
    delete_scrawl_entry: ({ date, index, raw }) => {
      const lines = scrawl.get(date) ?? [];
      // core と同じ守り。index が読んだ行を指していなければ消さない
      if (lines[index] !== raw) {
        throw commandError("stale", `Stale: scrawl entry ${index}`);
      }
      lines.splice(index, 1);
    },
    // 実機のジオコーダは即答しない。名前が後から届く画面を再現する
    /** @param {{ coordinates: [number, number][], locale: string }} args */
    resolve_places: async ({ coordinates, locale }) => {
      await delay(600);
      /** @type {[string, string][]} */
      const answers = [];
      for (const [lat, lon] of coordinates) {
        const hit = PLACES.find((p) => placeKey(p.lat, p.lon) === placeKey(lat, lon));
        if (hit) {
          answers.push([placeKey(lat, lon), locale === "en" ? hit.en : hit.ja]);
        }
      }
      return answers;
    },
    /** @param {{ query: string, tags: string[] }} args */
    search_all: ({ query, tags }) => commands.search_records({ query, tags, filter: {} }),
    /** @param {{ query: string, tags: string[], filter: { kind?: string | null, from?: string | null, to?: string | null } }} args */
    search_records: ({ query, tags, filter }) => {
      const needle = query.trim().toLowerCase();
      // 本流(core)の domain::tags::tag と同じ規則: `#` の有無と ASCII の大小は見ない
      const scope = tags
        .map((tag) => foldTag(tag.trim().replace(/^#/u, "")))
        .filter((tag) => tag.length > 0);
      const { kind, from, to } = filter;
      if (!needle && scope.length === 0 && !kind && !from && !to) {
        return [];
      }
      /**
       * Same as core: the filter comes before the cap.
       * @param {string} own
       * @param {string} date
       */
      const inFilter = (own, date) =>
        (!kind || kind === own) && (!from || from <= date) && (!to || date <= to);
      /** @param {string[]} own */
      const inScope = (own) => scope.every((tag) => own.some((t) => foldTag(t) === tag));
      /**
       * 本流(core)と同じ形: 一致の前後を含む抜粋と、文字数の一致位置。
       * @param {string} text
       */
      const excerpt = (text) => {
        const flat = text.replaceAll("\n", " ");
        // タグだけで絞った一覧には光らせる場所がない
        const at = needle ? flat.toLowerCase().indexOf(needle) : -1;
        if (at === -1) {
          return { snippet: flat.slice(0, 90), match_start: null, match_len: null };
        }
        const start = Math.max(0, at - 40);
        const lead = start > 0 ? "…" : "";
        const snippet = lead + flat.slice(start, at + needle.length + 40);
        return {
          snippet,
          match_start: charCount(lead + flat.slice(start, at)),
          match_len: charCount(flat.slice(at, at + needle.length)),
        };
      };
      const hits = [];
      for (const [iso, lines] of scrawl) {
        lines.forEach((raw, index) => {
          const text = entryText(raw);
          const own = parseTags(text);
          if (!text.toLowerCase().includes(needle) || !inScope(own) || !inFilter("scrawl", iso)) {
            return;
          }
          hits.push({
            kind: "scrawl",
            title: text.split("\n")[0],
            date: iso,
            filename: null,
            index,
            tags: own,
            ...excerpt(text),
          });
        });
      }
      for (const [filename, note] of notes) {
        const own = noteTags(note);
        const date = note.time.slice(0, 10);
        if (
          note.body.toLowerCase().includes(needle) &&
          inScope(own) &&
          inFilter(note.kind ?? "note", date)
        ) {
          hits.push({
            kind: note.kind ?? "note",
            title: note.body.split("\n")[0].replace(/^#+\s*/u, ""),
            date: note.time.slice(0, 10),
            filename,
            index: null,
            tags: own,
            ...excerpt(note.body),
          });
        }
      }
      return hits.toSorted((a, b) => b.date.localeCompare(a.date)).slice(0, 100);
    },
    // 文字列で絞らない全件。件数を切らないのは、画面がここから種類 / タグ /
    // 期間の件数を数えるため — 切ると 101 件目からチップの数字が嘘になる
    browse_all: () => {
      const hits = [];
      for (const [iso, lines] of scrawl) {
        lines.forEach((raw, index) => {
          const text = entryText(raw);
          hits.push({
            kind: "scrawl",
            title: text.split("\n")[0],
            snippet: headExcerpt(text),
            date: iso,
            filename: null,
            index,
            tags: parseTags(text),
            match_start: null,
            match_len: null,
          });
        });
      }
      for (const [filename, note] of notes) {
        hits.push({
          kind: note.kind ?? "note",
          title: note.body.split("\n")[0].replace(/^#+\s*/u, ""),
          snippet: headExcerpt(note.body),
          date: note.time.slice(0, 10),
          filename,
          index: null,
          tags: noteTags(note),
          match_start: null,
          match_len: null,
        });
      }
      return hits.toSorted((a, b) => b.date.localeCompare(a.date));
    },
    /** @param {{ limit: number }} args */
    recent_records: ({ limit }) => commands.browse_all().slice(0, limit),
    // Core's `count_tags`: one row per folded tag, named by the first spelling met in the
    // newest-first list, most used first and a tie by the folded name
    count_tags: () => {
      /** @type {Map<string, { tag: string, notes: number, entries: number }>} */
      const rows = new Map();
      // tsc loses the Scrawl rows `browse_all` pushes inside a callback, so the shape is said here
      const hits = /** @type {{ kind: string, tags: string[] }[]} */ (commands.browse_all());
      for (const hit of hits) {
        for (const tag of hit.tags) {
          const row = rows.get(foldTag(tag)) ?? { tag, notes: 0, entries: 0 };
          if (hit.kind === "scrawl") {
            row.entries += 1;
          } else {
            row.notes += 1;
          }
          rows.set(foldTag(tag), row);
        }
      }
      return [...rows]
        .toSorted(
          ([a, x], [b, y]) => y.notes + y.entries - (x.notes + x.entries) || (a < b ? -1 : 1),
        )
        .map(([, row]) => row);
    },
    list_notes: () => noteList(),
    /** @param {{ filename: string }} args */
    find_backlinks: ({ filename }) => {
      const needle = `[[${filename.replace(/\.md$/u, "")}]]`;
      const hits = [];
      for (const [iso, lines] of scrawl) {
        lines.forEach((raw, index) => {
          const text = entryText(raw);
          if (text.includes(needle)) {
            hits.push({
              kind: "scrawl",
              title: text.split("\n")[0],
              snippet: text.slice(0, 90),
              date: iso,
              filename: null,
              index,
              tags: [],
              match_start: null,
              match_len: null,
            });
          }
        });
      }
      for (const [name, note] of notes) {
        if (name !== filename && note.body.includes(needle)) {
          hits.push({
            kind: note.kind ?? "note",
            title: note.body.split("\n")[0].replace(/^#+\s*/u, ""),
            snippet: note.body.slice(0, 90),
            date: note.time.slice(0, 10),
            filename: name,
            index: null,
            tags: noteTags(note),
            match_start: null,
            match_len: null,
          });
        }
      }
      return hits.toSorted((a, b) => b.date.localeCompare(a.date));
    },
    /** @param {{ filename: string }} args */
    read_note: async ({ filename }) => {
      // ディスク読みの往復ぶん。ノート切替の描画順の検証に効く
      await delay(30);
      const body = notes.get(filename)?.body ?? "";
      return { body, revision: revisionOf(body) };
    },
    /** @param {{ filename: string }} args */
    read_note_meta: async ({ filename }) => {
      await delay(30);
      const note = notes.get(filename);
      if (!note) {
        throw commandError("missing", `Not found: ${filename}`);
      }
      return {
        time: note.time,
        tags: note.tags,
        ...(note.view ? { view: note.view } : {}),
        ...(note.updated ? { updated: note.updated } : {}),
        // 名乗る前に作られたノートにはキーごと無い。core が
        // `skip_serializing_if` で落とすのと同じ形にしておく
        ...(note.source ? { source: note.source } : {}),
      };
    },
    /** @param {{ filename: string, time: string, tags: string[] }} args */
    update_note_meta: ({ filename, time, tags }) => {
      const note = notes.get(filename);
      if (note) {
        Object.assign(note, { time, tags });
      }
    },
    /** @param {{ filename: string, view: string | null }} args */
    set_note_view: ({ filename, view }) => {
      const note = notes.get(filename);
      if (note) {
        note.view = view;
      }
    },
    /** @param {{ filename: string, origin: string | null }} args */
    set_note_origin: ({ filename, origin }) => {
      const note = notes.get(filename);
      if (note) {
        note.origin = origin ?? undefined;
      }
    },
    /** @param {{ filename: string }} args */
    delete_note: ({ filename }) => {
      notes.delete(filename);
      // core は codex/<stem>/ ごと消す
      versions.delete(filename);
    },
    /** @param {{ filename: string }} args */
    promote_note_to_codex: ({ filename }) => {
      const note = notes.get(filename);
      if (note) {
        note.kind = "codex";
      }
    },
    /** @param {{ body: string, tags?: string[], origin?: string, kind?: "note" | "codex" }} args */
    create_draft: ({ body, tags, origin, kind }) => {
      const { filename, time } = freeNoteName();
      notes.set(filename, {
        ...(kind === "codex" ? { kind } : {}),
        time: time.toISOString(),
        tags: tags ?? [],
        view: null,
        // 画面から作ったノートはアプリが名乗る。実装(`create_draft`)と
        // 揃えておかないと、作った直後だけメタデータの行が 1 本足りない
        source: "app",
        body,
        ...(origin ? { origin } : {}),
      });
      return filename;
    },
    // ---- Codex の版。core と同じく Codex にしか効かない ----
    /** @param {{ filename: string, message?: string | null }} args */
    commit_note_version: ({ filename, message }) => {
      const note = codexOf(filename);
      const time = new Date().toISOString();
      const version = {
        id: versionIdOf(time, note.body),
        time,
        message: message ?? null,
        body: note.body,
      };
      const own = versions.get(filename) ?? [];
      // 同じ ID(同じ秒・同じ本文)はもう刻んである
      if (!own.some((v) => v.id === version.id)) {
        versions.set(filename, [version, ...own]);
      }
      return versionSummary(version);
    },
    /** @param {{ filename: string }} args */
    list_note_versions: ({ filename }) => {
      codexOf(filename);
      return (versions.get(filename) ?? []).map((version) => versionSummary(version));
    },
    /** @param {{ filename: string, id: string }} args */
    read_note_version: ({ filename, id }) => versionOf(filename, id).body,
    /** @param {{ filename: string, from: string }} args */
    diff_note_versions: ({ filename, from }) =>
      unifiedDiff(versionOf(filename, from).body, codexOf(filename).body, from, "draft"),
    /** @param {{ filename: string, id: string, revision: string }} args */
    restore_note_version: ({ filename, id, revision }) => {
      requireRevision("restore_note_version", revision);
      const note = codexOf(filename);
      const restored = versionOf(filename, id).body;
      if (revision !== revisionOf(note.body)) {
        throw commandError("stale", `Stale: ${filename} changed since it was read`);
      }
      // 戻す前の下書きを先に刻む。戻したことも戻せる
      const time = new Date().toISOString();
      versions.set(filename, [
        { id: versionIdOf(time, note.body), time, message: "before restore", body: note.body },
        ...(versions.get(filename) ?? []),
      ]);
      note.body = restored;
      note.updated = time;
      return revisionOf(restored);
    },
    /** @param {{ filename: string }} args */
    note_version_status: ({ filename }) => {
      const note = codexOf(filename);
      const own = versions.get(filename) ?? [];
      const [latest] = own;
      return {
        count: own.length,
        dirty: latest !== undefined && latest.body !== note.body,
        bytes_delta: latest
          ? new TextEncoder().encode(note.body).length -
            new TextEncoder().encode(latest.body).length
          : 0,
      };
    },
    /** @param {{ filename: string, id: string }} args */
    delete_note_version: ({ filename, id }) => {
      versionOf(filename, id);
      versions.set(
        filename,
        (versions.get(filename) ?? []).filter((v) => v.id !== id),
      );
      return null;
    },
    /** @param {{ filename: string, body: string, revision: string }} args */
    update_draft: ({ filename, body, revision }) => {
      requireRevision("update_draft", revision);
      const note = notes.get(filename);
      if (!note) {
        // core はノートを作り直さない。消えたノートへの保存は探す段で断られる
        throw commandError("missing", `Not found: ${filename}`);
      }
      // The same check core makes: if someone rewrote it after the read, nothing goes over it
      if (revision !== revisionOf(note.body)) {
        throw commandError("stale", `Stale: ${filename} changed since it was read`);
      }
      note.body = body;
      // core と同じく、本文の保存だけが更新日時を打つ
      note.updated = new Date().toISOString();
      return revisionOf(body);
    },
    list_templates: () =>
      [...templates.entries()]
        .map(([filename, template]) => templateSummary(filename, template))
        .toSorted((a, b) => a.name.localeCompare(b.name)),
    /** @param {{ filename: string }} args */
    read_template: async ({ filename }) => {
      await delay(30);
      const template = templates.get(filename);
      if (!template) {
        throw commandError("missing", "template not found");
      }
      return { body: template.body, tags: template.tags };
    },
    /** @param {{ filename: string, body: string, tags?: string[] }} args */
    save_template: ({ filename, body, tags }) => {
      templates.set(filename, { body, tags: tags ?? [] });
      // As in core, the draft has now been written where it belongs
      templateDrafts.delete(filename);
    },
    /** @param {{ filename: string }} args */
    delete_template: ({ filename }) => {
      templates.delete(filename);
      templateDrafts.delete(filename);
    },
    /** @param {{ from: string, to: string }} args */
    rename_template: ({ from, to }) => {
      const template = templates.get(from);
      if (!template) {
        throw commandError("missing", "template not found");
      }
      if (templates.has(to)) {
        throw commandError("other", "template already exists");
      }
      templates.delete(from);
      templates.set(to, template);
      const draft = templateDrafts.get(from);
      if (draft) {
        templateDrafts.delete(from);
        templateDrafts.set(to, draft);
      }
    },
    /** @param {{ filename: string, body: string, tags?: string[] }} args */
    save_template_draft: ({ filename, body, tags }) => {
      const draft = { body, tags: tags ?? [] };
      const saved = templates.get(filename);
      // A draft equal to the saved template is no draft, as in core
      if (saved && saved.body === draft.body && saved.tags.join("\n") === draft.tags.join("\n")) {
        templateDrafts.delete(filename);
        return false;
      }
      templateDrafts.set(filename, draft);
      return true;
    },
    /** @param {{ filename: string }} args */
    read_template_draft: ({ filename }) => templateDrafts.get(filename) ?? null,
    /** @param {{ filename: string }} args */
    discard_template_draft: ({ filename }) => {
      templateDrafts.delete(filename);
    },
    list_template_drafts: () =>
      [...templateDrafts.entries()]
        .map(([filename, draft]) => templateSummary(filename, draft))
        .toSorted((a, b) => a.name.localeCompare(b.name)),
    // A browser has no home screen. Answering "unsupported" keeps the menu entry
    // hidden here, as it is on desktop
    template_widget_pinnable: () => false,
    /** @param {{ filename: string }} args */
    pin_template_widget: ({ filename }) => {
      if (!templates.has(filename)) {
        throw commandError("missing", "template not found");
      }
      return false;
    },
    /** @param {{ filename: string, locale: string }} args */
    create_from_template: ({ filename, locale }) => {
      const template = templates.get(filename);
      if (!template) {
        throw commandError("missing", "template not found");
      }
      const name = filename.replace(/\.md$/u, "");

      const [previous] = [...notes.entries()]
        .filter(([, note]) => note.template === name)
        .toSorted(([a], [b]) => b.localeCompare(a));
      const prev = previous ? `[[${previous[0].replace(/\.md$/u, "")}]]` : null;

      const { filename: created, time } = freeNoteName();
      notes.set(created, {
        time: time.toISOString(),
        tags: template.tags
          .map((tag) => resolveVars(tag, prev, locale))
          .filter((tag) => tag.trim()),
        view: null,
        source: "app",
        body: resolveVars(template.body, prev, locale),
        template: name,
      });
      return { filename: created };
    },
    list_glyphs: () =>
      [...glyphs.entries()]
        .map(([name, glyph]) => ({
          name,
          filename: `${name}.${glyph.format}`,
          format: glyph.format,
          // データ URL の base64 部分のおおよその生バイト数
          bytes: Math.floor((glyph.url.length - glyph.url.indexOf(",") - 1) * 0.75),
        }))
        .toSorted((a, b) => a.name.localeCompare(b.name)),
    read_glyphs: () =>
      [...glyphs.entries()]
        .map(([name, glyph]) => ({ name, url: glyph.url }))
        .toSorted((a, b) => a.name.localeCompare(b.name)),
    /** @param {{ name: string, format: string, dataBase64: string }} args */
    save_glyph: ({ name, format, dataBase64 }) => {
      // core と同じ規則。通らない名前は本物でも保存できない
      if (!/^[a-z0-9][a-z0-9_+-]{0,31}$/u.test(name)) {
        throw commandError("other", `Invalid path: ${name}`);
      }
      if (format !== "png" && format !== "svg") {
        throw commandError("broken", `Parse error: unsupported glyph format: ${format}`);
      }
      const mime = format === "png" ? "image/png" : "image/svg+xml";
      glyphs.set(name, { format, url: `data:${mime};base64,${dataBase64}` });
    },
    /** @param {{ name: string }} args */
    delete_glyph: ({ name }) => {
      glyphs.delete(name);
    },
    /** @param {{ suggestedName: string, dataBase64: string }} args */
    save_export: ({ suggestedName, dataBase64 }) => {
      // ブラウザに保存ダイアログは無い。書き出した中身を別タブで開いて、
      // 目で確かめられるようにする
      const mime = suggestedName.endsWith(".png") ? "image/png" : "image/svg+xml";
      const bytes = Uint8Array.from(atob(dataBase64), (c) => c.codePointAt(0) ?? 0);
      window.open(URL.createObjectURL(new Blob([bytes], { type: mime })), "_blank");
      return { saved: true };
    },
    // 本物と同じく、押した側には何も返さない。結果は sync-complete で届く。
    // 1 回目は成功、2 回目は失敗を 1 件混ぜて交互に流す: 失敗の文言だけは
    // core が kind で返して画面側が訳すので、押し直せば両方の道が見られる
    //
    // ブラウザを圏外にすると、本物と同じ kind の失敗で終わる
    sync_start: () => {
      if (!navigator.onLine) {
        const message = "Network error: error sending request: dns error";
        setTimeout(() => emit("sync-error", { kind: "network", message }), 400);
        return;
      }
      syncRuns += 1;
      const result =
        syncRuns % 2 === 0
          ? {
              uploaded: 0,
              downloaded: 1,
              deleted_remote: 0,
              deleted_local: 0,
              conflicts: 0,
              errors: [{ kind: "unsafe_key", key: "../20260805_101500.md" }],
            }
          : {
              uploaded: 2,
              downloaded: 1,
              deleted_remote: 0,
              deleted_local: 0,
              conflicts: 1,
              errors: [],
            };
      if (longSync) {
        const total = 300;
        for (let done = 0; done < total; done += 10) {
          setTimeout(() => emit("sync-progress", { done, total }), (done / total) * 6000);
        }
        setTimeout(() => {
          emit("sync-progress", { done: total, total });
          emit("sync-complete", result);
        }, 6000);
        return;
      }
      // すぐ返すと「同期中」が一瞬も見えない
      setTimeout(() => emit("sync-complete", result), 400);
    },
    sync_status: () => ({ is_syncing: false, last_synced_at: null, last_error: null }),
    // A key with "wrong" in its ID stands for one the bucket refuses; any other connects
    /** @param {{ connection: { bucket_url: string, region: string, key_id: string } }} args */
    connect_sync: ({ connection }) => {
      if (!/^https:\/\/[^/]+\/[^/]+/u.test(connection.bucket_url)) {
        throw commandError("badBucketUrl", "Not a bucket's URL.");
      }
      if (connection.key_id.includes("wrong")) {
        throw commandError("notAuthenticated", "The bucket refused the access key.");
      }
      const { bucket_url, region, key_id } = connection;
      syncConfig = { ...syncConfig, bucket_url, region, key_id };
      emit("sync-connection-changed", null);
    },
    /** @param {{ code: string }} args */
    connect_sync_with_code: ({ code }) => {
      if (!code.startsWith("mm1-")) {
        throw commandError("badConnectionCode", "Not a connection code.");
      }
      commands.connect_sync({ connection: MOCK_BUCKET });
    },
    sync_connection_code: () => `mm1-${"bW9ja2VkLWNvbm5lY3Rpb24".repeat(6)}`,
    disconnect_sync: () => {
      syncConfig = { ...NO_BUCKET };
      emit("sync-connection-changed", null);
    },
    has_sync_key: () => readSyncConfig().bucket_url !== "",
    get_sync_config: readSyncConfig,
    /** @param {{ autoSync: boolean, syncOnStart: boolean }} args */
    save_sync_timing: ({ autoSync, syncOnStart }) => {
      syncConfig = { ...syncConfig, auto_sync: autoSync, sync_on_start: syncOnStart };
    },
    is_sync_config_editable: () => nixSync === null,

    /** @param {{ event: string, handler: number }} args */
    "plugin:event|listen": ({ event, handler }) => {
      listeners.set(event, [...(listeners.get(event) ?? []), handler]);
      // 本物はこの id を unlisten に渡してくる。ハンドラの id をそのまま使う
      return handler;
    },
    // 受け口を外すのは `__TAURI_EVENT_PLUGIN_INTERNALS__` 側 (下)。
    // こちらは「バックエンドも忘れた」の返事なので何もしない
    "plugin:event|unlisten": () => null,
    "plugin:deep-link|get_current": () => null,
    // tauri.conf.json の version がそのまま返る。ブラウザには読む先が無いので
    // 実在しない番号を名乗らせ、実機の表示と見分けが付くようにしておく
    "plugin:app|version": () => "0.0.0-mock",
    // ブラウザに全画面にする窓は無い。設定を入れても何も起きないのが正しい
    "plugin:window|set_fullscreen": () => null,
    "plugin:geolocation|check_permissions": () => ({
      location: "denied",
      coarseLocation: "denied",
    }),
  };

  let callbackId = 0;

  globalThis.__TAURI_INTERNALS__ = {
    invoke: async (cmd, args) => {
      // cmd はただの文字列なので、表の側を「名前 → ハンドラ」として引く
      const table = /** @type {Record<string, (args: Record<string, unknown>) => unknown>} */ (
        /** @type {unknown} */ (commands)
      );
      const handler = table[cmd];
      if (!handler) {
        throw new Error(`mock: unknown command ${cmd}`);
      }
      // await して返す。ハンドラが同期に投げても、本物と同じく reject で届く
      return await handler(args ?? {});
    },
    /** @param {(event: { event: string, id: number, payload: unknown }) => void} handler */
    transformCallback: (handler) => {
      callbackId += 1;
      eventHandlers.set(callbackId, handler);
      return callbackId;
    },
    /** @param {number} id */
    unregisterCallback: (id) => {
      eventHandlers.delete(id);
    },
    convertFileSrc: (path) => path,
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
  };

  // The harness stands in for the OS: `capture-window.ts` reads the flag to let the page play
  // the one-line window, and `__mockOpenUrl` delivers a link the way Spotlight and a Shortcut
  // would. `backend/src/links.rs` writes a Scrawl link's line before any page is asked, so this does too;
  // any other link goes to the page's deep-link listeners as the plugin would deliver it
  Object.assign(globalThis, {
    __MM_BROWSER_MOCK__: true,
    /** @param {string} raw */
    __mockOpenUrl: (raw) => {
      const url = new URL(raw);
      const text = url.searchParams.get("text")?.trim() ?? "";
      if (url.hostname === "scrawl" && text) {
        commands.save_quick_capture({ text });
        emit("scrawl-captured", { via: "link" });
        return;
      }
      emit("deep-link://new-url", [raw]);
    },
  });

  // unlisten はここを直に呼ぶ (invoke を通らない)。置かないと購読を外す
  // たびに TypeError で落ちる
  globalThis.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
    unregisterListener: (event, eventId) => {
      listeners.set(
        event,
        (listeners.get(event) ?? []).filter((id) => id !== eventId),
      );
    },
  };
})();
