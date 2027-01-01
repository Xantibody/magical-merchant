import { Plugin } from "@milkdown/kit/prose/state";
import { $prose } from "@milkdown/kit/utils";

/** What Markdown has a mark for. A paste that carries one of these is read by its tags. */
const SAYS_SOMETHING =
  "a[href], b, blockquote, code, del, em, h1, h2, h3, h4, h5, h6, hr, i, img, li, s, strong, table";

const FENCE = /^ {0,3}(?:`{3}|~{3})/mu;

/** Marks a line begins with, and pairs around words. */
const MARKDOWN = [
  FENCE,
  /^ {0,3}(?:#{1,6}|[-*+]|\d+[.)]|>)[ \t]\S/mu,
  /^\|.+\|[ \t]*$/mu,
  /`[^`\n]+`|\*\*[^*\n]+\*\*|~~[^~\n]+~~|\[[^\]\n]+\]\([^)\s]+\)/u,
];

/**
 * Whether `text` is Markdown source that `html` only wraps: a chat, a browser showing a file and
 * many editors put both on the clipboard, and the tags are a paragraph to a line or one span.
 */
function isWrappedMarkdown(text: string, html: string): boolean {
  if (!MARKDOWN.some((mark) => mark.test(text))) {
    return false;
  }
  const { body } = new DOMParser().parseFromString(html, "text/html");
  // A pre is code, unless the source in it has fences: then it is a whole file of Markdown
  return !body.querySelector(SAYS_SOMETHING) && (!body.querySelector("pre") || FENCE.test(text));
}

/**
 * Reads Markdown pasted from another app as Markdown.
 *
 * Milkdown goes by the HTML whenever there is any, so a fence or a `**` in it came in as plain
 * characters, was saved escaped, and the viewer drew the marks instead of what they mean. Here
 * such a paste is made again with the text alone, which Milkdown does parse.
 */
export const markdownPastePlugin = $prose(
  () =>
    new Plugin({
      props: {
        handlePaste(view, event) {
          const text = event.clipboardData?.getData("text/plain") ?? "";
          const html = event.clipboardData?.getData("text/html") ?? "";
          if (
            !html ||
            event.clipboardData?.getData("vscode-editor-data") ||
            view.state.selection.$from.parent.type.spec.code ||
            !isWrappedMarkdown(text, html)
          ) {
            return false;
          }
          const clipboardData = new DataTransfer();
          clipboardData.setData("text/plain", text);
          return view.pasteText(text, new ClipboardEvent("paste", { clipboardData }));
        },
      },
    }),
);
