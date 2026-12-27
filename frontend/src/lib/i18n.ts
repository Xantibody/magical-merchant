/**
 * The words that appear on screen. It holds Japanese and English only.
 *
 * No library was added. All that is needed is "hold two tables and return one of them":
 * no plural rules, no date format negotiation, and a sentence that takes a number is a
 * function. As with the theme (`theme.ts`), the choice is kept in localStorage, and
 * system follows the device setting.
 *
 * `t()` reads a signal. Called from JSX or inside createMemo, it is redrawn the moment the
 * language is switched, and the tracking is not cut even through a function that hands out
 * strings (`day-labels.ts` and the like).
 */

import { createSignal } from "solid-js";
import type { SyncIssue } from "./sync-status";

export type Locale = "ja" | "en";

/**
 * The byte difference between versions. `+1.2 KB` / `−340 B` / `±0`. The unit is spelled
 * the same in both languages, so one function is pointed at from both, not two tables.
 */
function sizeDelta(bytes: number): string {
  if (bytes === 0) {
    return "±0";
  }
  const sign = bytes > 0 ? "+" : "−";
  const size = Math.abs(bytes);
  return size < 1024 ? `${sign}${size} B` : `${sign}${(size / 1024).toFixed(1)} KB`;
}

/** The size itself. The oldest version shows this instead of a difference. `820 B` / `1.1 KB`. */
function sizeOf(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
}

/** The span in "committed M versions over N months". In days when a month is not full. */
interface Span {
  months: number;
  days: number;
}
/** The value kept in the settings. `system` follows the device's language. */
export type LocalePreference = Locale | "system";

const ja = {
  common: {
    save: "保存",
    saving: "保存中…",
    saved: "保存しました",
    delete: "削除",
    cancel: "キャンセル",
    back: "戻る",
    close: "閉じる",
    undo: "元に戻す",
    all: "すべて",
    tags: "タグ",
  },
  header: {
    searchPlaceholder: "検索・コマンド…",
    search: "検索",
    jumpToDate: "日付ジャンプ",
    sync: "同期",
    settings: "設定",
  },
  status: {
    label: "保存と同期",
    keys: "キー",
    ok: "保存・同期済み",
    busy: "保存・同期中…",
    failed: "失敗しました",
    saveFailed: "保存できませんでした",
  },
  theme: {
    system: "システム",
    light: "ライト",
    dark: "ダーク",
  },
  hints: {
    pill: (modifier: string) => `${modifier} を離すと消える · ? で一覧`,
  },
  library: {
    title: "ライブラリ",
    places: "場所",
    toggle: "一覧をしまう・出す",
    /** The compose button on a list: what it makes is the surface's own proper noun. */
    create: (name: string) => `${name} を作る`,
  },
  scrawl: {
    promote: "Note にする",
    promoteConfirm: "この記録を本文にした Note を作って開きます。Scrawl の記録は",
    promoteConfirmStrong: "そのまま残ります",
    promoteConfirmEnd: "。",
    promoteNo: "やめる",
    unlink: (title: string) => `「${title}」との関係を解除`,
    unlinked: "Note との関係を解除しました",
    unlinkFailed: "Note との関係を解除できませんでした",
    relinkFailed: "Note との関係を戻せませんでした",
    emptyToday: "今日はまだ何も記録していません。",
    emptyHintBelow: "下の欄に書くと、時刻とともにここに並びます。",
    actions: "この記録の操作",
    copy: "コピー",
    copied: "コピーしました",
    copyFailed: "コピーできませんでした",
    newest: "最新へ",
    deleted: (count: number) => `${count}件のエントリを削除しました`,
    /** The ones left, not the ones done: the reread list shows what went. */
    deleteFailed: (count: number) => `${count}件のエントリを削除できませんでした`,
    digestTitle: "今週",
    digestClose: "今週は閉じる",
    digestSummary: (days: number, count: number) => `${days}日で${count}件`,
    lastYear: "1年前の今日",
    lastYearOpen: "1年前の今日の記録を見る",
    selectHint: "消すエントリを選んでください",
    select: "選択",
    entryCount: (count: number) => `${count}件`,
    bulkDelete: "まとめて削除",
    selectedCount: (count: number) => `${count}件選択中`,
    selectionCleared: "一覧を読み直したので選択を解除しました",
    deleteCount: (count: number) => `削除 (${count}件)`,
  },
  capture: {
    label: "書き留める",
    send: "記録する",
    placeholder: "いま何を記録する？",
    hint: (modifier: string) => `# タグ · / 探す · ${modifier}↵ Note`,
    saveFailed: "記録を保存できませんでした。入力は残っています。",
    suggestLabel: "タグ候補",
    menuLabel: "メニュー",
    menuSearch: "探す",
    menuNote: "Note を作る",
    menuDate: "日付へ",
    newTag: (draft: string) => `+「#${draft}」を新規タグとして確定`,
  },
  browse: {
    title: "絞る",
    kind: "種類",
    period: "期間",
    thisMonth: "今月",
    thisWeek: "今週",
    clear: "絞り込みを外す",
    newestFirst: "新しい順",
    count: (count: number) => `${count}件`,
    empty: "この組み合わせの記録はありません",
    open: "開く",
    toDay: "その日へ",
    /** A one-line record. The title is the whole text, so there is no body to show below */
    noBody: "(本文なし — 1 行の記録)",
  },
  notes: {
    empty: "Note がありません",
    emptyHint: "新規から始めると、ここに並びます。",
    new: "新規",
    noSelection: "項目がありません",
    readOnly: "読み取り専用",
    /** The right panel's name. Upper case is CSS's job (`.list-pane-title`). */
    panel: "この Note",
    view: "表示",
    map: "マップ",
    examples: "記入例",
    /** Both live in the one frontmatter key `view`, so turning one on turns the other off. */
    details: "詳細",
    revert: "編集前に戻す",
    revertNeedsEdit: "この端末で編集するとここから戻せます",
    savedAt: (time: string) => `${time} に保存`,
    titlePlaceholder: "タイトル",
    bodyPlaceholder: "Note を書く…",
    untitled: "(空の Note)",
    deleted: "Note を削除しました",
    /** The delete runs after the undo grace, maybe on another note by then, so it names which. */
    deleteFailed: (title: string) => `「${title}」を削除できませんでした`,
    createFailed: "Note を作れませんでした",
    reverted: "編集前の内容に戻しました",
    revertFailed: "戻せませんでした",
    editedElsewhere:
      "別の場所で書き換えられたので読み直しました。入力した本文は「戻す」で呼び出せます",
    /**
     * When the write gave way but the reload never reached the screen (it could not be
     * read, or typing began before it arrived). What is on screen is still the typed body,
     * so saying "it was reloaded" makes people stop copying, believing they are looking at
     * the disk's version.
     */
    staleNotReloaded:
      "別の場所で書き換えられていたので保存できませんでした。ディスクの本文は読み直せず、画面にあるのは入力した本文のままです。この端末に控えましたが、別の場所へも写してください",
    brokenMeta:
      "この Note の先頭の記録が読めないので保存できません。入力した本文はこの端末に控えました。開き直せば「戻す」で画面に出せます",
    /**
     * The file itself cannot be read as text. What is broken is the contents, not the
     * leading record, so the wording is kept apart from `brokenMeta`: reopening it has
     * `read_note` refuse for the same reason, and there is no way to put the backup on
     * screen with "undo".
     */
    notTextNote:
      "この Note のファイルは文字として読めないので保存できません。入力した本文はこの端末に控えましたが、開き直しても読めないので、画面にあるうちに別の場所へ写してください",
    /** A missing Note loses its whole row, so it cannot be said that "undo" will bring it back. */
    missingNote:
      "この Note はもう在りません。保存できないので、入力した本文は画面にあるうちに別の場所へ写してください",
    shownFromBackup:
      "この端末に控えた本文を画面に出しました。この Note のディスクには書けないので、別の場所へ写してください",
    saveNotKept:
      "保存できず、この端末にも控えを残せませんでした。閉じると入力した本文は失われます。別の場所へ写してください",
    saveFailedKept: (title: string) =>
      `「${title}」を保存できませんでした。入力した本文はこの端末に控えました。保存が復旧してから、開き直して「戻す」で取り出してください`,
    /**
     * When it was Stale and no backup could be kept either. The body on screen has been
     * swapped for the disk's, so telling the user to "copy it while it is on screen" leaves
     * nothing to copy.
     */
    staleNotKept:
      "別の場所で書き換えられていたので保存できず、この端末にも控えを残せませんでした。入力した本文は失われました",
    /**
     * The wording for when the refused Note is not on screen. What is on screen is another
     * Note's body, so "copy it while it is on screen" does not land. It names which Note,
     * and says only where the backup is and whether it can be taken out now.
     */
    editedElsewhereAway: (title: string) =>
      `「${title}」は別の場所で書き換えられていたので保存できませんでした。入力した本文はこの端末に控えました。「${title}」を開き直して「戻す」を押せば画面に出せます`,
    missingNoteAway: (title: string) =>
      `「${title}」はもう在りません。入力した本文はこの端末に控えましたが、消えた Note を開く道が無いので、今は画面に出せません`,
    brokenMetaAway: (title: string) =>
      `「${title}」は先頭の記録が読めないので保存できません。入力した本文はこの端末に控えました。開き直して「戻す」で画面に出せます`,
    notTextNoteAway: (title: string) =>
      `「${title}」のファイルは文字として読めないので保存できません。入力した本文はこの端末に控えましたが、読めない Note を開く道が無いので、今は画面に出せません`,
    saveNotKeptAway: (title: string) =>
      `「${title}」は保存できず、この端末にも控えを残せませんでした。入力した本文は失われました`,
    /** A put-away app left typing that could not be written: the note moved on meanwhile. The copy is the restore point */
    draftParked: (title: string) =>
      `「${title}」に閉じる前に打った分がありましたが、その間に別の変更が入ったので控えに残しました。「編集前に戻す」で戻せます`,
    draftLost: (title: string) =>
      `「${title}」に閉じる前に打った分がありましたが、その間に別の変更が入り、控えにも残せませんでした`,
    loadFailed: "この Note を読めませんでした。書き換えないよう、本文は開いていません",
  },
  viewer: {
    write: "書く",
    done: "完了",
    tidy: "整える",
    pointedFrom: "ここを指す記録",
  },
  codex: {
    empty: "育てる文書がまだありません",
    emptyHint: "Note のパネルから Codex にするか、新規から始めます。",
    /** The right panel's first tab on a Codex. */
    panel: "この Codex",
    promote: "Codex にする",
    /** The second line under "Make a Codex" in the panel. What is gained, before any confirmation. */
    promoteSub: "版を刻める文書として育てる",
    promoted: "Codex にしました",
    promoteFailed: "Codex にできませんでした",
    createFailed: "Codex を作れませんでした",
    commit: "版を刻む",
    committed: (n: number) => `版 ${n} を刻みました`,
    commitFailed: "刻めませんでした",
    history: "履歴",
    draft: "下書き",
    restored: "この版に戻しました。戻す前の下書きは履歴にあります",
    /**
     * The restoring write went through, but the reload after it never reached the screen.
     * It cannot be called restored: what is on screen is the body from before the restore,
     * so the message goes as far as telling the user to reopen it.
     */
    restoredNotShown:
      "この版に戻しましたが、戻した本文を画面に出せませんでした。開き直してください",
    restoreFailed: "戻せませんでした",
    sameShort: "同じ内容",
    noVersions: "版なし",
    noVersionsHint: "まだ版がありません。いまの本文が最初の版になります。",
    close: "閉じる",
    /** "Version 4". The spine row, the meta line, and the description of the list's mark. */
    versionN: (n: number) => `版 ${n}`,
    /** "+312 B from version 4". The distance from the latest version. */
    deltaFromLatest: (n: number, delta: number) => `版 ${n} から ${sizeDelta(delta)}`,
    /** "Committed 4 versions over 9 months". The time since the first version and the count. */
    cadence: (count: number, span: Span): string => {
      if (span.months >= 1) {
        return `${span.months} か月で ${count} 回刻んだ`;
      }
      return span.days >= 1 ? `${span.days} 日で ${count} 回刻んだ` : `今日 ${count} 回刻んだ`;
    },
    /** "After 7 days". The toast right after a version is committed. */
    sinceDays: (days: number) => `${days} 日ぶり`,
    /** The description of the folded-corner page in the list. */
    pageMark: (count: number, dirty: boolean): string => {
      if (count === 0) {
        return "版なし";
      }
      return dirty ? `版 ${count} · 変更あり` : `版 ${count}`;
    },
    /** The second line of the draft row. Which number it becomes once committed. */
    nextVersion: (n: number) => `刻めば版 ${n}`,
    /** When the draft has not moved from the latest version. */
    sameAsVersion: (n: number) => `版 ${n} と同じ内容`,
    /** "First version · 2.1 KB". The second line of the oldest row. */
    firstVersion: (bytes: number) => `最初の版 · ${sizeOf(bytes)}`,
    /** The "restore version 3" shown under the selected version. */
    restoreN: (n: number) => `版 ${n} に戻す`,
    /** Inside the compare bar. It is narrow, so the line above says the version number. */
    restoreShort: "戻す",
    /** The foot of the panel while the history tab is open. */
    historyFoot: "版を押すと本文で比べる · Esc で閉じる",
    /** What compare mode calls itself. The compare bar and the dot's details show it. */
    comparing: (n: number) => `版 ${n} と比較中`,
    /** "3 lines added · 1 line removed". The lines moved between the chosen version and the draft. */
    lineDelta: (added: number, removed: number): string =>
      [added > 0 ? `${added} 行追加` : undefined, removed > 0 ? `${removed} 行削除` : undefined]
        .filter(Boolean)
        .join(" · "),
    sizeDelta,
    sizeOf,
    beforeRestore: "戻す前",
  },
  templates: {
    title: "テンプレート",
    manage: "テンプレートを管理",
    manageLink: "テンプレートを管理…",
    manageHint: "Note を作るときのテンプレートの作成・編集",
    fromTemplate: "テンプレートから",
    emptyNote: "空の Note",
    newNote: "新規 Note",
    new: "新規",
    empty: "テンプレートがありません",
    emptyHint: "新規から作ると、ここに並びます。",
    noSelection: "テンプレートを選んでください",
    nameLabel: "テンプレート名",
    namePlaceholder: "例: daily",
    nameRequired: "名前を入れると保存できます。名前は Note との紐付けに使われます",
    nameEmpty: "名前を入れてください",
    titleLabel: "Note のタイトル",
    titlePlaceholder: "タイトル",
    bodyLabel: "本文",
    rename: "名前を変更",
    renameNew: "新しい名前",
    renameWarn: (count: number) =>
      `このテンプレートから作った ${count} 件の Note との紐付けが切れます。Note 自体は残ります。`,
    renameNone: "このテンプレートから作った Note はまだありません。",
    renamed: (name: string) => `名前を「${name}」に変更しました`,
    renameFailed: "名前を変更できませんでした",
    more: "その他の操作",
    noteCount: (count: number) => `${count} 件`,
    bodyPlaceholder: "テンプレートの本文…",
    autoTags: "自動タグ",
    addTag: "タグを追加",
    removeTag: (tag: string) => `タグ ${tag} を外す`,
    insertVariable: "変数を挿入",
    varDate: "日付",
    varTime: "時刻",
    varWeekday: "曜日",
    varPrev: "前回の Note",
    varExample: "記入例",
    varDateHint: (example: string) => `例: ${example}（{{date:YYYY-MM}} で書式指定）`,
    varTimeHint: (example: string) => `例: ${example}`,
    varWeekdayHint: (example: string) => `例: ${example}`,
    varPrevHint: "前回の Note へのリンク。なければ行ごと消えます",
    varExampleHint: "次の空行か見出しまでが記入例。Note には書き出されません",
    varHint: "{{ と打つと変数の候補が出ます · 薄い行は記入例で、Note には書き出されません",
    insertInto: (field: string) => `${field}に挿入`,
    fieldTitle: "タイトル",
    fieldTag: "タグ",
    fieldBody: "本文",
    todayPreview: "今日作ると",
    editTab: "編集",
    previewOn: (monthDay: string, weekday: string) => `${monthDay}（${weekday}）に作成した場合`,
    previewUntitled: "無題",
    egDropped: (count: number) => `記入例 ${count} 行は Note に書き出されません`,
    prevDropped: "前回の Note がまだないので「前回」の行は省かれます",
    prevLink: (title: string) => `「前回」は ${title} へのリンクになります`,
    nameTaken: "同じ名前のテンプレートがあります",
    fileHint: "テンプレートは他の端末にも同期されます",
    deleted: "テンプレートを削除しました",
    unsaved: "未保存",
    discarded: "保存していない変更を破棄しました",
    discardDraft: "保存していない変更を破棄",
    saveFailed: "テンプレートを保存できませんでした",
    createFailed: "テンプレートから Note を作れませんでした",
    count: (count: number) => `${count}件`,
    backToList: "一覧に戻る",
  },
  tags: {
    /** The label over the meta line's suggestions. */
    suggestLabel: "使ったことのあるタグ",
    addNew: (q: string) => `「${q}」を新しく追加`,
    footHint: "本文の #タグ は本文側で編集 · ↑↓ Enter Esc",
    /** The `+ tag` at the end of the meta line. */
    /** The dashed chip in the phone's panel screen. */
    add: "追加",
    /** A tag that comes from the body's `#tag`. It cannot be removed from here. */
    fromBody: "本文の #タグ は本文側で編集",
  },
  meta: {
    unreadable: "メタデータを読み取れません",
    created: "作成",
    updated: "更新",
    environment: "環境",
    removeTag: (tag: string) => `タグ ${tag} を外す`,
    tagRemoved: (tag: string) => `タグ ${tag} を外しました`,
    addTag: "タグを追加",
    saveFailed: "保存できませんでした",
    os: "OS",
    battery: "バッテリー",
    charging: "充電中",
    network: "ネットワーク",
    hostname: "ホスト名",
    location: "位置",
    locale: "ロケール",
    source: "書いたツール",
    sourceApp: "アプリ",
    sourceCli: "CLI",
    sourceMcp: "MCP",
    sourceWidget: "ウィジェット",
    sourceImport: "取り込み",
    wifi: "Wi-Fi",
    ethernet: "有線",
    mobile: "モバイル回線",
    offline: "オフライン",
  },
  sync: {
    synced: "すべて同期済み",
    syncing: "同期中…",
    notSyncing: "同期していません",
    failed: "同期に失敗しました",
    offline: "オフライン",
    offlineBody: "書いたものはこの端末にあります。つながったら同期します。",
    noKey: "同期の鍵が使えません",
    localOnly:
      "書いたものはこの端末の中だけに残ります。他の端末と揃えたいときだけ設定してください。",
    noKeyBody: "同期が止まっています。設定でバケットにつなぎ直すと再開します。",
    reconnect: "つなぎ直す",
    /** How far a long sync has come, on the line at the top and in the details */
    reading: (done: number, total: number) => `同期しています ${done} / ${total}`,
    lastSync: (when: string) => `最終同期 ${when}`,
    autoSync: "保存時に自動同期",
    syncOnStart: "起動時に同期",
    retry: "再試行",
    now: "今すぐ同期",
    openSettings: "設定を開く",
    notConfigured: "同期は未設定です。設定でバケットにつないでください",
    configCorrupt: "同期設定のファイルが壊れています。上書きしないよう保存を止めました",
    // By the kind core refuses with. Only what the reader can do something about: any other
    // refusal is shown in core's own words (syncErrorText in `sync-status.ts`)
    reasons: {
      badBucketUrl:
        "バケットの URL ではありません。https:// で始まり、バケットの名前で終わるものを貼ってください",
      badConnectionCode:
        "接続コードではないか、途中で切れています。つないである端末でコピーし直してください",
      notAuthenticated:
        "バケットが鍵を断りました。アクセスキー ID とシークレット、このバケットに書ける鍵かを確かめてください",
      noBucket: "その名前のバケットがありません。URL を確かめてください",
      clockSkew: "この端末の時計がずれています。日付と時刻を合わせてください",
      conditionIgnored:
        "この保存先は、すでにあるファイルへの上書きを断れません (If-None-Match に対応していません)。2 台の書き込みを守れないので使えません",
      tooOld: "もっと新しい版のアプリが書いたバケットです。この端末のアプリを更新してください",
      settingsFixed:
        "同期の設定ファイルは読み取り専用です。Nix の設定など、書いた側で変えてください",
    },
    justNow: "たった今",
    minutesAgo: (minutes: number) => `${minutes}分前`,
    hoursAgo: (hours: number) => `${hours}時間前`,
    daysAgo: (days: number) => `${days}日前`,
    // The report after one sync finishes. The core returns only the kind and the material,
    // so the sentence is made here (describeSyncResult in `sync-status.ts`)
    result: {
      upToDate: "すべて同期済み",
      synced: (parts: string) => `同期しました ${parts}`,
      conflictsSaved: (count: number) => `競合${count}件を控えに保存しました`,
      failed: (count: number, first: string) => `${count} 件が失敗 — ${first}`,
      issue: (issue: SyncIssue) => {
        switch (issue.kind) {
          case "unsafe_key": {
            return `${issue.key}: 安全でない名前なので送りませんでした`;
          }
          case "missing_local_file": {
            return `${issue.key}: 送る直前に見つかりませんでした`;
          }
          case "read_failed": {
            return `${issue.key}: 読めませんでした (${issue.detail})`;
          }
          case "write_failed": {
            return `${issue.key}: 書けませんでした (${issue.detail})`;
          }
          case "decode_failed": {
            return `${issue.key}: 受け取った中身を戻せませんでした (${issue.detail})`;
          }
          case "delete_failed": {
            return `${issue.key}: 消せませんでした (${issue.detail})`;
          }
          case "delete_skipped_changed": {
            return `${issue.key}: 同期中に書き換わったので消さずに残しました`;
          }
          case "download_skipped_changed": {
            return `${issue.key}: 同期中に書き換わったので上書きせずに残しました`;
          }
        }
      },
    },
  },
  settings: {
    title: "設定",
    // The three page titles, the nav subtitles and the page leads. A nav row becomes the page's head
    pages: {
      general: {
        title: "一般",
        hint: "言語 · テーマ",
        lead: "この端末だけの設定。",
      },
      records: {
        title: "記録",
        hint: "テンプレート · 特殊文字",
        lead: "Note の雛形と、本文に出る画像。",
      },
      sync: {
        title: "同期",
        // The page has only two rows, so the title alone is enough
        hint: "",
        lead: "自分のバケットに記録を置いて、端末どうしを揃える。Cloudflare R2 など、S3 互換のもの。",
      },
    },

    connectionCode: "接続コード",
    connectionCodeDesc: "2 台目から。つないである端末のこの画面で作った 1 行",
    bucket: "バケット",
    bucketDesc: "1 台目はこちら。R2 の画面に出る値を貼る",
    bucketFixedDesc: "行き先は設定ファイルが決めている。この端末に足すのは鍵だけ",
    bucketUrl: "バケットの URL",
    region: "リージョン",
    keyId: "アクセスキー ID",
    secret: "シークレットアクセスキー",
    secretHeld: "空のままなら、この端末にあるものを使う",
    connect: "つなぐ",
    connecting: "つないでいます…",
    connected: "つながっています",
    connectedMessage: "つながりました",
    connectFailed: (reason: string) => `つなげませんでした: ${reason}`,
    changeConnection: "変更",
    makeConnectionCode: "接続コードを作る",
    copyConnectionCode: "コピー",
    connectionCodeCopied: "コピーしました",
    connectionCodeHint:
      "ほかの端末の「接続コード」に貼ると、同じバケットにつながります。鍵が入っているので、自分の端末にだけ渡してください。",
    disconnect: "切断",
    disconnectHold: "長押しで切断",
    disconnectedMessage: "切断しました。記録はこの端末にもバケットにも残っています",
    disconnectFailed: (reason: string) => `切断できませんでした: ${reason}`,
    theme: "テーマ",
    themeDesc: "システムは端末の設定に従う",
    language: "言語",
    languageDesc: "表示に使う言語",
    languageSystem: "システム",
    languageJa: "日本語",
    languageEn: "English",
    startFullscreen: "起動時に全画面",
    startFullscreenHint: "次回の起動から反映されます",
    glyphs: "特殊文字",
    glyphsHint:
      "画像を登録すると、本文に :名前: と書いた場所にその画像が出ます。PNG か SVG、256 KB まで。",
    glyphsEmpty: "まだ登録がありません",
    addGlyph: "画像を追加",
    addGlyphsFolder: "フォルダから追加",
    glyphsFolderHint:
      "フォルダを選ぶと、中の PNG と SVG をファイル名の名前で登録します。同じ名前は上書きされます。data/glyphs/ に直接置いたファイルも読み込まれます。",
    glyphsImported: (saved: number, skipped: number) =>
      skipped > 0 ? `${saved} 件を登録(${skipped} 件はスキップ)` : `${saved} 件を登録しました`,
    glyphName: "名前",
    glyphNameHint: "小文字の英数字と _ + - だけ、32 文字まで",
    glyphUnsupported: "PNG か SVG の画像を選んでください",
    deleteGlyph: (name: string) => `:${name}: を削除`,
    glyphDeleted: "特殊文字を削除しました",
    glyphSaved: (name: string) => `:${name}: を登録しました`,
    glyphSaveFailed: (reason: string) => `登録できませんでした: ${reason}`,
    // The only place that names the build on the device. The number is the tauri.conf.json
    // value `getVersion()` returns, and it matches the release tag
    versionLine: (version: string) => `Magical Merchant ${version}`,
  },
  search: {
    placeholder: "探す",
    close: "閉じる",
    // AIDEV-NOTE: the handoff's name for the Scrawl kind on this chip. Only the japanese table
    // has it, and only here; the proper noun stays everywhere else, including the english table
    kindScrawl: "一行",
    today: "今日",
    thisWeek: "今週",
    yearAgo: "1 年前の今日",
    records: "記録",
    places: "移動",
    empty: "見つかりません。条件を一つ外してみてください。",
    capped: (count: number) => `${count} 件まで`,
  },
  palette: {
    dialogLabel: "検索・コマンド",
    commands: "コマンド",
    dates: "日付",
    recentNotes: "最近の Note",
    empty: "一致するものがありません",
    count: (count: number) => `${count}件`,
    // To the right of the input. How many hits there are across all the kinds together
    hitCount: (count: number) => `${count} 件`,
    // The key badges shown at the foot and on the selected row. The symbols are the keys themselves, so they are not translated
    hintMove: "選ぶ",
    hintOpen: "開く",
    hintClose: "閉じる",
    newNote: "新規 Note",
    openScrawl: "Scrawl を開く",
    openNotes: "Note を開く",
    openCodex: "Codex を開く",
    openBrowse: "タグで絞る",
    openSettings: "設定を開く",
    openTemplates: "テンプレートを開く",
    scopeTag: (tag: string) => `#${tag} で絞り込み`,
    removeScope: "絞り込みを外す",
    // The argument is the scope text laid out as "#a #b" (scopeLabel). One sentence covers any number of tags
    emptyScoped: (scope: string) => `${scope} の中に一致するものがありません`,
  },
  editor: {
    table: "表",
    insertTable: "表を挿入",
    rowBefore: "上に行を追加",
    rowAfter: "下に行を追加",
    deleteRow: "行を削除",
    columnBefore: "左に列を追加",
    columnAfter: "右に列を追加",
    deleteColumn: "列を削除",
    left: "左揃え",
    center: "中央揃え",
    right: "右揃え",
    exitTable: "表から抜ける",
    deleteTable: "表を削除",
    undo: "元に戻す",
    copyCode: "コードをコピー",
    language: "言語",
    diagramFailed: "図を描画できません",
    exitBlock: "ブロックから抜ける",
    bulletList: "箇条書き",
    orderedList: "番号付きリスト",
    taskList: "チェックリスト",
    outdent: "インデントを戻す",
    indent: "インデント",
    // A link target can be a Note or a Codex. It says "record", the same word as the backlink text
    noteLink: "記録へのリンク",
    codeBlock: "コードブロック",
    closeKeyboard: "キーボードを閉じる",
    /** The phone's formatting bar above the keyboard, as a screen reader announces it */
    toolbar: "書式",
    /** The box that edits a link's address (Milkdown's link tooltip) */
    linkPlaceholder: "リンクを貼り付け…",
    linkConfirm: "確定 ⏎",
  },
  preview: {
    zoom: "拡大",
    zoomIn: "大きく",
    zoomOut: "小さく",
    fit: "全体表示",
    zoomHint: "ホイールでズーム / ドラッグで移動 / Esc で閉じる",
    saveSvg: "SVG で保存",
    savePng: "PNG で保存",
    exportFailed: "図を保存できませんでした",
  },
  firstRun: {
    title: "同期はあとからでも設定できます",
    body: "設定しなければ、書いたものはこの端末の中だけに残ります。それで困らないなら、このまま使い始めて構いません。",
    hint: "もう同期している端末があるなら、その設定画面で作った接続コードを貼ってください。",
    connect: "つなぐ",
    firstDevice: "1 台目を設定する",
    later: "あとで",
  },
  calendar: {
    prevMonth: "前の月",
    nextMonth: "次の月",
    /** The week starts on Monday. A weekday heading has only one character of width */
    weekdays: ["月", "火", "水", "木", "金", "土", "日"],
    monthTitle: (year: number, month: number) => `${year}年${month + 1}月`,
    monthDay: (month: number, day: number) => `${month}月${day}日`,
  },
  day: {
    today: "今日",
    yesterday: "昨日",
    noDate: "日付なし",
    thisWeek: "今週",
    lastWeek: "先週",
    earlier: "それ以前",
    weekdays: ["日曜日", "月曜日", "火曜日", "水曜日", "木曜日", "金曜日", "土曜日"],
    /** The calendar date shown on a day group's heading. */
    monthDay: (month: number, day: number) => `${month}月${day}日`,
    /** A Note's creation date. This is the only place that says the year as well. */
    fullDate: (year: number, month: number, day: number) => `${year}年${month}月${day}日`,
  },
  palm: {
    /** The way into search: the shelf's row, the foot of a list, the button on Scrawl's field. */
    search: "探す",
    /** The thin line the bar folds to while reading. Pressing it brings the bar back. */
    unfold: "下の操作を戻す",
    /** The surface's today on the place pill (92). */
    today: (count: number) => `今日 ${count}件`,
    /** 68: one line into Scrawl over whatever is open, from a held Scrawl on the pill. */
    jot: "Scrawl に 1 行",
    jotSent: "Scrawl に記録しました",
    /** 36: the line just sent can be taken back for a few seconds. */
    takeBack: "取り消す",
    takenBack: "記録を取り消しました",
    takeBackFailed: "取り消せませんでした",
    /** 96: what a held button says before it fills. */
    holdDelete: "押し続けて削除",
    holdPromote: "押し続けて Codex に",
    /** The same, behind a row, where half a row has room for one word (25). */
    holdShort: "長押し",
    /** A row's hidden actions, a mark and one short word each (25). */
    rowToNote: "Note に",
    rowToCodex: "Codex に",
    /** 85: the page alone. */
    paper: "紙だけ",
    paperHint: "2 本指で 2 回たたくと戻ります",
    paperBack: "操作を戻す",
    /** 88: a linked note lifted over the one being read. */
    peekOpen: "開く",
    peekClose: "閉じる",
    peekMissing: "このリンク先は見つかりません",
    /** 22: the thumb at Scrawl's right edge. */
    scrub: "日付をたどる",
    fromTemplate: "テンプレートから",
    emptyCodex: "空の Codex",
    /** The sheet's grip (29). */
    grip: "引き上げると広がります",
    /** A wide window's grip on the note's left edge: the list tucked under it, or brought back. */
    listTuck: "一覧をしまう",
    listOut: "一覧を出す",
  },
  /** The reach: everything at the thumb, and the app reached from outside it. */
  reach: {
    /** The phone sheet's foot row: "back to before this edit" in one word. */
    revertShort: "戻す",
    /** The ring a held pill or + blooms into, as a screen reader names it. */
    ring: "ここから",
    ringHint: "押したまま滑らせて選ぶ",
    /** The fan let go where it was pressed: it now waits for a tap. */
    ringTap: "押して選ぶ · 外を押すと閉じる",
    newNote: "Note を作る",
    newCodex: "Codex を作る",
    /** Slid along the pill onto a place while the ring is up: that place's list (93's hold). */
    placeList: (place: string) => `${place} の一覧`,
    /** The line on Scrawl itself: the field is right there. */
    writeHere: "ここに書く",
    /** 7: the + carried onto a row, and the page. */
    dragPlus: "引いて Note の上に置くと、その末尾に書き足す",
    dropOnNote: (title: string) => `「${title}」の末尾に書く`,
    dragPencil: "引いて本文に置くと、その場所から書く",
    dropInPage: "ここから書く",
    /** The foot of a list: how many there are, said beside its name. */
    count: (count: number) => `${count}件`,
    /** 71: the tags beside the field while a line is typed, pressed to add. */
    addTag: (tag: string) => `#${tag} を足す`,
    /** 5: send slid up or held. Letting go on send still sends; the pill over it makes a Note. */
    asNote: "Note にする",
    sendRelease: "離すと送る · 上へ滑らせると Note に",
    sendKeep: "ここで離すと送らずに残す",
    /** 38, 67: the window the OS key floats over any app. */
    captureHint: (key: string) => `${key} で送る · Esc で閉じる（書きかけは残ります）`,
    captureStandIn: "OS の入力窓（ブラウザではここに浮かべて見せています）",
    captureLast: (time: string) => `${time} に送りました`,
    /** A line that came in from outside the window, said by the window. */
    capturedWindow: "入力窓から 1 行 記録しました",
    capturedLink: "リンクから 1 行 記録しました",
    /** Settings: the ways in from outside the app. */
    outsideTitle: "アプリの外から",
    outsideKey: "どこからでも 1 行",
    outsideKeySub: (key: string) => `${key} で入力窓、もう一度押すと送る`,
    outsideTry: "試す",
    outsideLink: "Spotlight・ショートカット",
    outsideLinkSub: "ショートカットの「URL を開く」に渡すと、開かずに 1 行",
    copyLink: "リンクをコピー",
    linkCopied: "リンクをコピーしました",
    copyFailed: "コピーできませんでした",
    tryLink: "リンクを開いてみる",
    tryLinkText: "Spotlight から試しに 1 行",
    phoneOnly: "Android ではアイコンの長押しと「共有」から",
    phoneOnlySub: "Scrawl に 1 行・新しい Note、ほかのアプリの文字を Scrawl へ",
    mock: "ブラウザでは模擬",
  },
};

export type Messages = typeof ja;

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const SHORT_MONTHS = MONTHS.map((month) => month.slice(0, 3));

const en: Messages = {
  common: {
    save: "Save",
    saving: "Saving…",
    saved: "Saved",
    delete: "Delete",
    cancel: "Cancel",
    back: "Back",
    close: "Close",
    undo: "Undo",
    all: "All",
    tags: "Tags",
  },
  header: {
    searchPlaceholder: "Search or run a command…",
    search: "Search",
    jumpToDate: "Jump to a date",
    sync: "Sync",
    settings: "Settings",
  },
  status: {
    label: "Save and sync",
    keys: "Keys",
    ok: "Saved and synced",
    busy: "Saving and syncing…",
    failed: "Something failed",
    saveFailed: "Could not save",
  },
  theme: {
    system: "System",
    light: "Light",
    dark: "Dark",
  },
  hints: {
    pill: (modifier: string) => `Let go of ${modifier} to hide · ? for the list`,
  },
  library: {
    title: "Library",
    places: "Places",
    toggle: "Tuck the list away or bring it back",
    create: (name: string) => `New ${name}`,
  },
  scrawl: {
    promote: "Make a Note",
    promoteConfirm: "It makes a Note from this record and opens it. The record ",
    promoteConfirmStrong: "stays in Scrawl",
    promoteConfirmEnd: ".",
    promoteNo: "Not now",
    unlink: (title: string) => `Unlink “${title}”`,
    unlinked: "Note unlinked from this day",
    unlinkFailed: "Could not unlink the Note",
    relinkFailed: "Could not link the Note back",
    emptyToday: "Nothing recorded today yet.",
    emptyHintBelow: "Write in the field below and it lands here with the time.",
    actions: "Actions for this record",
    copy: "Copy",
    copied: "Copied",
    copyFailed: "Could not copy",
    newest: "Back to the newest",
    deleted: (count: number) => `Deleted ${count} ${count === 1 ? "entry" : "entries"}`,
    deleteFailed: (count: number) =>
      `Could not delete ${count} ${count === 1 ? "entry" : "entries"}`,
    digestTitle: "This week",
    digestClose: "Hide until next week",
    digestSummary: (days: number, count: number) =>
      `${count} ${count === 1 ? "record" : "records"} over ${days} ${days === 1 ? "day" : "days"}`,
    lastYear: "A year ago today",
    lastYearOpen: "See this day a year ago",
    selectHint: "Choose the entries to delete",
    select: "Select",
    entryCount: (count: number) => `${count}`,
    bulkDelete: "Delete several",
    selectedCount: (count: number) => `${count} selected`,
    selectionCleared: "The list was reloaded, so the selection was cleared",
    deleteCount: (count: number) => `Delete (${count})`,
  },
  capture: {
    label: "Jot down",
    send: "Send",
    placeholder: "What's on your mind?",
    hint: (modifier: string) => `# tag · / search · ${modifier}↵ Note`,
    saveFailed: "Could not save the entry. Your text is still here.",
    suggestLabel: "Tag suggestions",
    menuLabel: "Menu",
    menuSearch: "Search",
    menuNote: "New Note",
    menuDate: "Go to date",
    newTag: (draft: string) => `+ Use “#${draft}” as a new tag`,
  },
  browse: {
    title: "Filter",
    kind: "Kind",
    period: "Period",
    thisMonth: "This month",
    thisWeek: "This week",
    clear: "Clear the filters",
    newestFirst: "Newest first",
    count: (count: number) => `${count} ${count === 1 ? "record" : "records"}`,
    empty: "Nothing recorded with this combination",
    open: "Open",
    toDay: "Go to that day",
    noBody: "(no body — a one-line record)",
  },
  notes: {
    empty: "No Notes yet",
    emptyHint: "Start one with New and it lands here.",
    new: "New",
    noSelection: "Nothing to show",
    readOnly: "Read-only",
    panel: "This Note",
    view: "View",
    map: "Map",
    examples: "Examples",
    details: "Details",
    revert: "Back to before this edit",
    revertNeedsEdit: "Edit on this device and you can step back here",
    savedAt: (time: string) => `Saved at ${time}`,
    titlePlaceholder: "Title",
    bodyPlaceholder: "Write a Note…",
    untitled: "(empty Note)",
    deleted: "Note deleted",
    deleteFailed: (title: string) => `Could not delete "${title}"`,
    createFailed: "Could not create a Note",
    reverted: "Restored the body from before the edit",
    revertFailed: "Could not restore it",
    editedElsewhere:
      "This Note was changed elsewhere and has been reloaded. Revert brings your text back",
    staleNotReloaded:
      "It was changed elsewhere, so it was not saved. The copy on disk could not be reloaded, so what is on screen is still your own text. It is kept on this device, but copy it somewhere else as well",
    brokenMeta:
      "This Note's frontmatter cannot be read, so it was not saved. Your text is kept on this device — reopen the Note and Revert puts it back on screen",
    notTextNote:
      "This Note's file is not readable text, so it was not saved. Your text is kept on this device, but reopening the Note cannot read it — copy your text somewhere else while it is still on screen",
    missingNote:
      "This Note no longer exists, so it cannot be saved. Copy your text somewhere else while it is still on screen",
    shownFromBackup:
      "The copy kept on this device is back on screen. It cannot be written to this Note, so copy it somewhere else",
    saveNotKept:
      "It could not be saved, and no copy could be kept on this device either. Closing this loses your text — copy it somewhere else",
    saveFailedKept: (title: string) =>
      `"${title}" could not be saved. Your text is kept on this device. Once saving works again, reopen the Note and use Revert to retrieve it`,
    staleNotKept:
      "It was changed elsewhere, so it was not saved, and no copy could be kept on this device either. Your text is gone",
    editedElsewhereAway: (title: string) =>
      `"${title}" was changed elsewhere, so it was not saved. Your text is kept on this device — reopen "${title}" and Revert puts it back on screen`,
    missingNoteAway: (title: string) =>
      `"${title}" no longer exists. Your text is kept on this device, but a deleted Note cannot be opened, so it cannot be put on screen yet`,
    brokenMetaAway: (title: string) =>
      `"${title}" cannot be saved because its frontmatter cannot be read. Your text is kept on this device — reopen it and Revert puts it back on screen`,
    notTextNoteAway: (title: string) =>
      `"${title}" cannot be saved because its file is not readable text. Your text is kept on this device, but a Note that cannot be read cannot be opened, so it cannot be put on screen yet`,
    saveNotKeptAway: (title: string) =>
      `"${title}" could not be saved, and no copy could be kept on this device either. Your text is gone`,
    draftParked: (title: string) =>
      `"${title}" had typing from before the app was put away. It was changed elsewhere since, so that typing is kept on this device: Revert puts it back`,
    draftLost: (title: string) =>
      `"${title}" had typing from before the app was put away, but it was changed elsewhere since and no copy could be kept`,
    loadFailed: "This Note could not be read, so its body stays closed rather than be overwritten",
  },
  viewer: {
    write: "Write",
    done: "Done",
    tidy: "Tidy",
    pointedFrom: "Pointing here",
  },
  codex: {
    empty: "Nothing is growing yet",
    emptyHint: "Turn a Note into a Codex from its panel, or start one with New.",
    panel: "This Codex",
    promote: "Make a Codex",
    promoteSub: "Grow it as a document you commit versions of",
    promoted: "Made a Codex",
    promoteFailed: "Could not make it a Codex",
    createFailed: "Could not create a Codex",
    commit: "Commit a version",
    committed: (n: number) => `Committed version ${n}`,
    commitFailed: "Could not commit it",
    history: "History",
    draft: "Draft",
    restored: "Restored this version. The draft from before is in the history",
    restoredNotShown:
      "Restored this version, but its body could not be put on screen. Please reopen the Codex",
    restoreFailed: "Could not restore it",
    sameShort: "same",
    noVersions: "No versions",
    noVersionsHint: "No versions yet. The current text becomes the first one.",
    close: "Close",
    versionN: (n: number) => `v${n}`,
    deltaFromLatest: (n: number, delta: number) => `${sizeDelta(delta)} since v${n}`,
    cadence: (count: number, span: Span): string => {
      const versions = `${count} version${count === 1 ? "" : "s"}`;
      if (span.months >= 1) {
        return `${versions} in ${span.months} month${span.months === 1 ? "" : "s"}`;
      }
      return span.days >= 1
        ? `${versions} in ${span.days} day${span.days === 1 ? "" : "s"}`
        : `${versions} today`;
    },
    sinceDays: (days: number) => `after ${days} day${days === 1 ? "" : "s"}`,
    pageMark: (count: number, dirty: boolean): string => {
      if (count === 0) {
        return "No versions";
      }
      const versions = `${count} version${count === 1 ? "" : "s"}`;
      return dirty ? `${versions} · changed` : versions;
    },
    nextVersion: (n: number) => `commit and it is v${n}`,
    sameAsVersion: (n: number) => `same as v${n}`,
    firstVersion: (bytes: number) => `first version · ${sizeOf(bytes)}`,
    restoreN: (n: number) => `Restore v${n}`,
    restoreShort: "Restore",
    historyFoot: "Press a version to compare it in the body · Esc closes",
    comparing: (n: number) => `Comparing with v${n}`,
    lineDelta: (added: number, removed: number): string =>
      [
        added > 0 ? `${added} line${added === 1 ? "" : "s"} added` : undefined,
        removed > 0 ? `${removed} line${removed === 1 ? "" : "s"} removed` : undefined,
      ]
        .filter(Boolean)
        .join(" · "),
    sizeDelta,
    sizeOf,
    beforeRestore: "before restore",
  },
  templates: {
    title: "Templates",
    manage: "Manage templates",
    manageLink: "Manage templates…",
    manageHint: "Create and edit the templates you start Notes from",
    fromTemplate: "From a template",
    emptyNote: "Empty Note",
    newNote: "New Note",
    new: "New",
    empty: "No templates yet",
    emptyHint: "Create one with New and it lands here.",
    noSelection: "Choose a template",
    nameLabel: "Template name",
    namePlaceholder: "e.g. daily",
    nameRequired: "Name it to save. The name is what links it to the Notes made from it",
    nameEmpty: "Enter a name",
    titleLabel: "Note title",
    titlePlaceholder: "Title",
    bodyLabel: "Body",
    rename: "Rename",
    renameNew: "New name",
    renameWarn: (count: number) =>
      count === 1
        ? "The 1 Note made from this template loses its link to it. The Note itself stays."
        : `The ${count} Notes made from this template lose their link to it. The Notes themselves stay.`,
    renameNone: "No Note has been made from this template yet.",
    renamed: (name: string) => `Renamed to “${name}”`,
    renameFailed: "Could not rename the template",
    more: "More actions",
    noteCount: (count: number) => (count === 1 ? "1 Note" : `${count} Notes`),
    bodyPlaceholder: "Write the template…",
    autoTags: "Auto tags",
    addTag: "Add a tag",
    removeTag: (tag: string) => `Remove the tag ${tag}`,
    insertVariable: "Insert a variable",
    varDate: "date",
    varTime: "time",
    varWeekday: "weekday",
    varPrev: "previous Note",
    varExample: "example",
    varDateHint: (example: string) => `e.g. ${example} ({{date:YYYY-MM}} sets the format)`,
    varTimeHint: (example: string) => `e.g. ${example}`,
    varWeekdayHint: (example: string) => `e.g. ${example}`,
    varPrevHint: "A link to the previous Note. Without one, the whole line goes",
    varExampleHint:
      "Up to the next blank line or heading is an example, never written into the Note",
    varHint:
      "Type {{ for the variables · Faint lines are examples and are not written into the Note",
    insertInto: (field: string) => `Insert into ${field}`,
    fieldTitle: "title",
    fieldTag: "tag",
    fieldBody: "body",
    todayPreview: "Made today",
    editTab: "Edit",
    previewOn: (monthDay: string, weekday: string) => `If made on ${weekday} ${monthDay}`,
    previewUntitled: "Untitled",
    egDropped: (count: number) =>
      count === 1
        ? "1 example line is not written into the Note"
        : `${count} example lines are not written into the Note`,
    prevDropped: "No previous Note yet, so the “previous” line is left out",
    prevLink: (title: string) => `“Previous” links to ${title}`,
    nameTaken: "A template with this name already exists",
    fileHint: "Templates sync to your other devices",
    deleted: "Template deleted",
    unsaved: "Unsaved",
    discarded: "Discarded the unsaved changes",
    discardDraft: "Discard the unsaved changes",
    saveFailed: "Could not save the template",
    createFailed: "Could not create a Note from this template",
    count: (count: number) => `${count}`,
    backToList: "Back to the list",
  },
  tags: {
    suggestLabel: "Tags you have used",
    addNew: (q: string) => `Add “${q}” as new`,
    footHint: "Edit #tags in the body itself · ↑↓ Enter Esc",
    add: "Add",
    fromBody: "Edit #tags in the body itself",
  },
  meta: {
    unreadable: "Cannot read the metadata",
    created: "Created",
    updated: "Updated",
    environment: "Surroundings",
    removeTag: (tag: string) => `Remove the tag ${tag}`,
    tagRemoved: (tag: string) => `Removed the tag ${tag}`,
    addTag: "Add a tag",
    saveFailed: "Could not save it",
    os: "OS",
    battery: "Battery",
    charging: "charging",
    network: "Network",
    hostname: "Hostname",
    location: "Location",
    locale: "Locale",
    source: "Written with",
    sourceApp: "App",
    sourceCli: "CLI",
    sourceMcp: "MCP",
    sourceWidget: "Widget",
    sourceImport: "Import",
    wifi: "Wi-Fi",
    ethernet: "Ethernet",
    mobile: "Mobile data",
    offline: "Offline",
  },
  sync: {
    synced: "Everything is synced",
    syncing: "Syncing…",
    notSyncing: "Not syncing",
    failed: "Sync failed",
    offline: "Offline",
    offlineBody: "What you wrote is on this device. It syncs once the server can be reached.",
    noKey: "The sync key does not work",
    localOnly:
      "Everything you write stays on this device. Set this up only when you want other devices to match.",
    noKeyBody: "Sync has stopped. Connect the bucket again in settings to resume.",
    reconnect: "Connect again",
    reading: (done: number, total: number) => `Syncing ${done} / ${total}`,
    lastSync: (when: string) => `Last synced ${when}`,
    autoSync: "Sync automatically on save",
    syncOnStart: "Sync when the app opens",
    retry: "Try again",
    now: "Sync now",
    openSettings: "Open settings",
    notConfigured: "Sync is not set up. Connect a bucket in settings",
    configCorrupt: "The sync settings file is damaged. Saving is blocked so it is not overwritten",
    reasons: {
      badBucketUrl:
        "This is not a bucket's URL. Paste the one that starts with https:// and ends with the bucket's name",
      badConnectionCode:
        "This is not a connection code, or not all of it. Copy it again on a connected device",
      notAuthenticated:
        "The bucket refused the key. Check the access key ID, the secret, and that the key may write to this bucket",
      noBucket: "There is no bucket with that name. Check the URL",
      clockSkew: "This device's clock is off. Set the date and time",
      conditionIgnored:
        "This storage cannot refuse to overwrite a file that exists (no If-None-Match), so it cannot keep two devices' writes apart",
      tooOld: "A newer version of the app wrote to this bucket. Update the app on this device",
      settingsFixed:
        "The sync settings file is read-only. Change it where it is written, such as in your Nix configuration",
    },
    justNow: "just now",
    minutesAgo: (minutes: number) => `${minutes} min ago`,
    hoursAgo: (hours: number) => `${hours} h ago`,
    daysAgo: (days: number) => `${days} d ago`,
    result: {
      upToDate: "Already up to date",
      synced: (parts: string) => `Synced ${parts}`,
      conflictsSaved: (count: number) => `${count} conflict(s) saved as copies`,
      failed: (count: number, first: string) => `${count} item(s) failed — ${first}`,
      issue: (issue: SyncIssue) => {
        switch (issue.kind) {
          case "unsafe_key": {
            return `${issue.key}: unsafe name, not synced`;
          }
          case "missing_local_file": {
            return `${issue.key}: gone by the time it was sent`;
          }
          case "read_failed": {
            return `${issue.key}: could not be read (${issue.detail})`;
          }
          case "write_failed": {
            return `${issue.key}: could not be written (${issue.detail})`;
          }
          case "decode_failed": {
            return `${issue.key}: what arrived could not be decoded (${issue.detail})`;
          }
          case "delete_failed": {
            return `${issue.key}: could not be deleted (${issue.detail})`;
          }
          case "delete_skipped_changed": {
            return `${issue.key}: changed during the sync, so it was kept`;
          }
          case "download_skipped_changed": {
            return `${issue.key}: changed during the sync, so it was kept instead of overwritten`;
          }
        }
      },
    },
  },
  settings: {
    title: "Settings",
    pages: {
      general: {
        title: "General",
        hint: "Language · Theme",
        lead: "Settings for this device alone.",
      },
      records: {
        title: "Records",
        hint: "Templates · Glyphs",
        lead: "Note templates, and the images a body can show.",
      },
      sync: {
        title: "Sync",
        hint: "",
        lead: "Keep your records in a bucket of your own, and your devices match. Cloudflare R2 or anything else that speaks S3.",
      },
    },

    connectionCode: "Connection code",
    connectionCodeDesc: "From the second device on: the line made here on a connected one",
    bucket: "Bucket",
    bucketDesc: "For the first device: the values R2 shows you",
    bucketFixedDesc: "The settings file says where to sync. Only the key is added on this device",
    bucketUrl: "Bucket URL",
    region: "Region",
    keyId: "Access key ID",
    secret: "Secret access key",
    secretHeld: "Leave empty to use the one on this device",
    connect: "Connect",
    connecting: "Connecting…",
    connected: "Connected",
    connectedMessage: "Connected",
    connectFailed: (reason: string) => `Could not connect: ${reason}`,
    changeConnection: "Change",
    makeConnectionCode: "Make a connection code",
    copyConnectionCode: "Copy",
    connectionCodeCopied: "Copied",
    connectionCodeHint:
      "Paste it into Connection code on another device to use the same bucket. It holds the key, so give it to your own devices only.",
    disconnect: "Disconnect",
    disconnectHold: "Hold to disconnect",
    disconnectedMessage: "Disconnected. Your records stay on this device and in the bucket",
    disconnectFailed: (reason: string) => `Could not disconnect: ${reason}`,
    theme: "Theme",
    themeDesc: "System follows the device setting",
    language: "Language",
    languageDesc: "The language the app is shown in",
    languageSystem: "System",
    languageJa: "日本語",
    languageEn: "English",
    startFullscreen: "Start in fullscreen",
    startFullscreenHint: "Applies from the next launch",
    glyphs: "Glyphs",
    glyphsHint:
      "Register an image and write :name: in a Note or a Scrawl entry to show it there. PNG or SVG, up to 256 KB.",
    glyphsEmpty: "Nothing registered yet",
    addGlyph: "Add an image",
    addGlyphsFolder: "Add a folder",
    glyphsFolderHint:
      "Choosing a folder registers every PNG and SVG in it under its file name; an existing name is overwritten. Files placed straight into data/glyphs/ are picked up too.",
    glyphsImported: (saved: number, skipped: number) =>
      skipped > 0 ? `Registered ${saved} (skipped ${skipped})` : `Registered ${saved}`,
    glyphName: "Name",
    glyphNameHint: "Lowercase letters, digits, _ + - only; up to 32 characters",
    glyphUnsupported: "Choose a PNG or SVG image",
    deleteGlyph: (name: string) => `Delete :${name}:`,
    glyphDeleted: "Glyph deleted",
    glyphSaved: (name: string) => `Registered :${name}:`,
    glyphSaveFailed: (reason: string) => `Could not register it: ${reason}`,
    versionLine: (version: string) => `Magical Merchant ${version}`,
  },
  search: {
    placeholder: "Search",
    close: "Close",
    kindScrawl: "Scrawl",
    today: "Today",
    thisWeek: "This week",
    yearAgo: "A year ago today",
    records: "Records",
    places: "Go to",
    empty: "Nothing found. Try removing one condition.",
    capped: (count: number) => `First ${count}`,
  },
  palette: {
    dialogLabel: "Search and commands",
    commands: "Commands",
    dates: "Dates",
    recentNotes: "Recent Notes",
    empty: "Nothing matches",
    count: (count: number) => `${count}`,
    hitCount: (count: number) => `${count} hits`,
    hintMove: "Move",
    hintOpen: "Open",
    hintClose: "Close",
    newNote: "New Note",
    openScrawl: "Open Scrawl",
    openNotes: "Open Note",
    openCodex: "Open Codex",
    openBrowse: "Filter by tag",
    openSettings: "Open Settings",
    openTemplates: "Open Templates",
    scopeTag: (tag: string) => `Scoped to #${tag}`,
    removeScope: "Remove the scope",
    emptyScoped: (scope: string) => `Nothing in ${scope} matches`,
  },
  editor: {
    table: "Table",
    insertTable: "Insert table",
    rowBefore: "Insert row above",
    rowAfter: "Insert row below",
    deleteRow: "Delete row",
    columnBefore: "Insert column left",
    columnAfter: "Insert column right",
    deleteColumn: "Delete column",
    left: "Left",
    center: "Center",
    right: "Right",
    exitTable: "Exit table",
    deleteTable: "Delete table",
    undo: "Undo",
    copyCode: "Copy the code",
    language: "Language",
    diagramFailed: "Cannot draw this diagram",
    exitBlock: "Leave the block",
    bulletList: "Bulleted list",
    orderedList: "Numbered list",
    taskList: "Checklist",
    outdent: "Outdent",
    indent: "Indent",
    noteLink: "Link to a record",
    codeBlock: "Code block",
    closeKeyboard: "Close the keyboard",
    toolbar: "Markdown formatting",
    linkPlaceholder: "Paste link...",
    linkConfirm: "Confirm ⏎",
  },
  preview: {
    zoom: "Zoom",
    zoomIn: "Zoom in",
    zoomOut: "Zoom out",
    fit: "Fit",
    zoomHint: "Scroll to zoom / drag to pan / Esc to close",
    saveSvg: "Save as SVG",
    savePng: "Save as PNG",
    exportFailed: "Could not save the diagram",
  },
  firstRun: {
    title: "You can set up sync later",
    body: "Without it, everything you write stays on this device. If that is fine, start writing as you are.",
    hint: "If another device syncs already, paste the connection code made in its settings.",
    connect: "Connect",
    firstDevice: "Set up the first device",
    later: "Later",
  },
  calendar: {
    prevMonth: "Previous month",
    nextMonth: "Next month",
    weekdays: ["M", "T", "W", "T", "F", "S", "S"],
    monthTitle: (year: number, month: number) => `${MONTHS[month] ?? String(month + 1)} ${year}`,
    monthDay: (month: number, day: number) => `${SHORT_MONTHS[month - 1] ?? month} ${day}`,
  },
  day: {
    today: "Today",
    yesterday: "Yesterday",
    noDate: "No date",
    thisWeek: "This week",
    lastWeek: "Last week",
    earlier: "Earlier",
    weekdays: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
    monthDay: (month: number, day: number) => `${SHORT_MONTHS[month - 1] ?? month} ${day}`,
    fullDate: (year: number, month: number, day: number) =>
      `${SHORT_MONTHS[month - 1] ?? month} ${day}, ${year}`,
  },
  palm: {
    search: "Search",
    unfold: "Bring the controls back",
    today: (count: number) => `${count} today`,
    jot: "A line to Scrawl",
    jotSent: "Written to Scrawl",
    takeBack: "Take back",
    takenBack: "Line taken back",
    takeBackFailed: "Could not take it back",
    holdDelete: "Hold to delete",
    holdPromote: "Hold to make a Codex",
    holdShort: "Hold",
    rowToNote: "To Note",
    rowToCodex: "To Codex",
    paper: "Page only",
    paperHint: "Tap twice with two fingers to bring the controls back",
    paperBack: "Bring the controls back",
    peekOpen: "Open",
    peekClose: "Close",
    peekMissing: "This link leads nowhere",
    scrub: "Travel through the days",
    fromTemplate: "From a template",
    emptyCodex: "Empty Codex",
    grip: "Pull up to see more",
    listTuck: "Tuck the list away",
    listOut: "Bring the list back",
  },
  reach: {
    revertShort: "Revert",
    ring: "From here",
    ringHint: "Hold and slide to choose",
    ringTap: "Tap one · tap outside to close",
    newNote: "New Note",
    newCodex: "New Codex",
    placeList: (place: string) => `${place} list`,
    writeHere: "Write here",
    dragPlus: "Drag onto a Note to add to its end",
    dropOnNote: (title: string) => `Add to the end of “${title}”`,
    dragPencil: "Drag into the page to write from that spot",
    dropInPage: "Write from here",
    count: (count: number) => `${count}`,
    addTag: (tag: string) => `Add #${tag}`,
    asNote: "Make it a Note",
    sendRelease: "Let go to send · slide up to make it a Note",
    sendKeep: "Let go here to keep the line",
    captureHint: (key: string) => `${key} sends · Esc closes (the draft stays)`,
    captureStandIn: "The OS window (the browser floats it here instead)",
    captureLast: (time: string) => `Sent at ${time}`,
    capturedWindow: "A line came in from the floating window",
    capturedLink: "A line came in from a link",
    outsideTitle: "From outside the app",
    outsideKey: "A line from anywhere",
    outsideKeySub: (key: string) => `${key} floats the window; press it again to send`,
    outsideTry: "Try it",
    outsideLink: "Spotlight and Shortcuts",
    outsideLinkSub: "Give it to a Shortcut's Open URL to write a line without opening the app",
    copyLink: "Copy the link",
    linkCopied: "Link copied",
    copyFailed: "Could not copy",
    tryLink: "Open the link",
    tryLinkText: "A line from Spotlight, to try",
    phoneOnly: "On Android: hold the icon, or Share",
    phoneOnlySub: "A line to Scrawl, a new Note, or another app's text into Scrawl",
    mock: "Simulated in the browser",
  },
};

export const messages: Record<Locale, Messages> = { ja, en };

const STORAGE_KEY = "locale";

function isPreference(value: unknown): value is LocalePreference {
  return value === "system" || value === "ja" || value === "en";
}

export function readStoredLocale(): LocalePreference {
  const saved = localStorage.getItem(STORAGE_KEY);
  return isPreference(saved) ? saved : "system";
}

/**
 * The language actually used. A device in a language that is not held falls to English:
 * with Japanese as the default, someone who cannot read it would have to look for the
 * language in a settings screen they cannot read.
 */
export function resolveLocale(preference: LocalePreference, systemLanguage: string): Locale {
  if (preference !== "system") {
    return preference;
  }
  return systemLanguage.toLowerCase().startsWith("ja") ? "ja" : "en";
}

const [locale, setResolved] = createSignal<Locale>(
  resolveLocale(readStoredLocale(), globalThis.navigator?.language ?? "en"),
);

export { locale };

// index.html ships with `lang="ja"`. It is rewritten the moment the language is decided,
// so that the screen reader and the Japanese line breaking do not disagree with it
document.documentElement.lang = locale();

/** The table of words in use now. Called from JSX, it is redrawn when the language switches. */
export function t(): Messages {
  return messages[locale()];
}

/** Switch the display only. Keeping it as a setting is `applyLocale`. */
export function setLocale(next: Locale): void {
  setResolved(next);
  document.documentElement.lang = next;
}

export function applyLocale(preference: LocalePreference): void {
  setLocale(resolveLocale(preference, globalThis.navigator?.language ?? "en"));
  localStorage.setItem(STORAGE_KEY, preference);
}
