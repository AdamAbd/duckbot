import type { MessagePart } from "../components/chat/message-actions.types";

const PART = "p,pre,li,h1,h2,h3,h4,h5,h6,table";

/** The paragraphs, code blocks, list items and tables of a bubble, in reading order. */
export function messageParts(bubble: HTMLElement): HTMLElement[] {
  return [...bubble.querySelectorAll<HTMLElement>(PART)].filter((el) => {
    // A code block or a table is one part, also when it has more parts inside.
    if (el.parentElement?.closest("pre,table")) return false;
    // A list item with its own text is a part, also when a list is inside it.
    return el.matches("pre,table") || ![...el.children].some((child) => child.matches(PART));
  });
}

/** The smallest part under the pointer. */
export function partAt(bubble: HTMLElement, target: EventTarget | null): HTMLElement | null {
  return (
    messageParts(bubble)
      .filter((part) => target instanceof Node && part.contains(target))
      .at(-1) ?? null
  );
}

/** A copied File Name is only its name, without the icon. */
function plainFileNames(root: ParentNode) {
  for (const label of root.querySelectorAll("[data-file-name]")) label.replaceWith(label.textContent);
}

/** A code block gives only its code. Its language label and file name are not in `<code>`. */
export function readPart(part: HTMLElement): MessagePart {
  const code = part.matches("pre") ? part.querySelector("code") : null;
  if (code) {
    const pre = document.createElement("pre");
    pre.append(document.createElement("code"));
    pre.firstElementChild!.textContent = code.textContent;
    return { text: code.textContent, html: pre.outerHTML };
  }
  const copy = part.cloneNode(true) as HTMLElement;
  copy.removeAttribute("data-marked");
  plainFileNames(copy);
  // A list item is not valid HTML without its list.
  const html = part.matches("li") ? `<p>${copy.innerHTML}</p>` : copy.outerHTML;
  // `innerText` keeps the columns of a table and the line breaks. jsdom does not have it.
  return { text: (part.innerText ?? part.textContent).trim(), html };
}

/** The selected words, or `null` without a selection. */
export function readSelection(): { part: MessagePart; range: Range } | null {
  const selection = document.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
  const text = selection.toString();
  if (!text.trim()) return null;
  const range = selection.getRangeAt(0);
  const box = document.createElement("div");
  box.append(range.cloneContents());
  for (const bar of box.querySelectorAll('[data-slot="message-actions-bar"]')) bar.remove();
  plainFileNames(box);
  return { part: { text, html: box.innerHTML }, range };
}
