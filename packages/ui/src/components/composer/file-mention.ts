import { Extension, type Editor } from "@tiptap/core";
import Mention from "@tiptap/extension-mention";
import type { Fragment, Node } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState, type Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { fileNameToken, leadingFileName } from "./file-names";
import { appLogo } from "../../lib/app-logos";
import { mentionIcon } from "./app-mention";
import { mentionMarkdown } from "./filter";

interface MentionAttrs {
  id?: string;
  label?: string;
  mentionSuggestionChar?: string;
  file?: boolean;
}

/** Puts the selected row of the picker in the text. */
export type PickCommand = (item: { id: string; label: string; file: boolean }) => void;

const SVG = "http://www.w3.org/2000/svg";
/** `FileText` of lucide. */
const FILE_ICON = [
  "M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z",
  "M14 2v5a1 1 0 0 0 1 1h5",
  "M10 9H8",
  "M16 13H8",
  "M16 17H8",
];

/** `@` and `/` of the Composer. With `file`, the mention is a File Name: an icon and the name, without `@`. */
export const ComposerMention = Mention.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      file: {
        default: false,
        parseHTML: (element: HTMLElement) => element.hasAttribute("data-file"),
        renderHTML: (attrs: MentionAttrs) => (attrs.file ? { "data-file": "", title: attrs.label } : {}),
      },
    };
  },
  markdownTokenizer: {
    name: "mention",
    level: "inline",
    start: (src: string) => src.indexOf("[[file:"),
    tokenize: (src: string) => {
      const found = leadingFileName(src);
      return found ? { type: "mention", raw: found.raw, id: found.id, label: found.name } : undefined;
    },
  },
  parseMarkdown: (token, helpers) =>
    helpers.createNode("mention", { id: token.id as string, label: token.label as string, file: true }),
  renderMarkdown: (node: { attrs?: MentionAttrs }) =>
    node.attrs?.file
      ? fileNameToken({ id: node.attrs.id ?? "", name: node.attrs.label ?? "" })
      : mentionMarkdown(node.attrs),
}).configure({
  HTMLAttributes: { class: "db-mention" },
  deleteTriggerWithBackspace: true,
  renderText: ({ node, suggestion }) =>
    node.attrs.file ? node.attrs.label : `${suggestion?.char ?? "@"}${node.attrs.label ?? node.attrs.id}`,
  renderHTML: ({ options, node, suggestion }) => {
    const trigger = suggestion?.char ?? "@";
    const logo = !node.attrs.file && trigger === "@" && appLogo(node.attrs.id);
    if (logo) return ["span", options.HTMLAttributes, mentionIcon(logo), `@${node.attrs.label ?? node.attrs.id}`];
    return node.attrs.file
      ? [
          "span",
          options.HTMLAttributes,
          [
            `${SVG} svg`,
            {
              viewBox: "0 0 24 24",
              width: "14",
              height: "14",
              fill: "none",
              stroke: "currentColor",
              "stroke-width": "2",
              "stroke-linecap": "round",
              "stroke-linejoin": "round",
              "aria-hidden": "true",
              style: "display:inline;vertical-align:-2px;margin-right:4px",
            },
            ...FILE_ICON.map((d) => [`${SVG} path`, { d }] as const),
          ],
          ["bdi", {}, node.attrs.label],
        ]
      : ["span", options.HTMLAttributes, `${suggestion?.char ?? "@"}${node.attrs.label ?? node.attrs.id}`];
  },
});

/** What went away with a removed file, in the order of the text. `pos` follows the edits of the User. */
interface RemovedName {
  id: string;
  pos: number;
  content: Fragment;
}

const fileNamesKey = new PluginKey<readonly RemovedName[]>("fileNames");

const isFileName = (node: Node) => node.type.name === "mention" && Boolean(node.attrs.file);

function unknownNames(state: EditorState, known: ReadonlySet<string>) {
  const found: { node: Node; pos: number }[] = [];
  state.doc.descendants((node, pos) => {
    if (isFileName(node) && !known.has(String(node.attrs.id))) found.push({ node, pos });
  });
  return found;
}

/** The Composer changed the File Names because the files changed. A locked text permits this change. */
export const isFileNameChange = (tr: Transaction) => tr.getMeta(fileNamesKey) !== undefined;

/**
 * Remembers the names of removed files. A name of a file that is not in this message can also come from the
 * clipboard or from Undo of the text: it becomes plain text.
 */
export function fileNamesExtension(known: () => ReadonlySet<string>) {
  return Extension.create({
    name: "fileNames",
    addProseMirrorPlugins: () => [
      new Plugin<readonly RemovedName[]>({
        key: fileNamesKey,
        state: {
          init: () => [],
          apply: (tr, removed) =>
            (tr.getMeta(fileNamesKey) as readonly RemovedName[] | undefined) ??
            (tr.docChanged ? removed.map((r) => ({ ...r, pos: tr.mapping.map(r.pos, -1) })) : removed),
        },
        appendTransaction: (trs, _before, state) => {
          if (!trs.some((tr) => tr.docChanged)) return null;
          const names = unknownNames(state, known());
          if (names.length === 0) return null;
          const { tr } = state;
          for (const { node, pos } of names.reverse())
            tr.replaceWith(pos, pos + node.nodeSize, state.schema.text(String(node.attrs.label), node.marks));
          return tr;
        },
      }),
    ],
  });
}

/** Removes the names of files that are gone, and puts back the names of files that returned. */
export function syncFileNames(editor: Editor, known: ReadonlySet<string>): void {
  const { state } = editor;
  const { tr } = state;
  let removed = [...(fileNamesKey.getState(state) ?? [])];

  for (const { node, pos } of unknownNames(state, known)) {
    let from = tr.mapping.map(pos);
    let to = from + node.nodeSize;
    const before = tr.doc.resolve(from).nodeBefore;
    const after = tr.doc.resolve(to).nodeAfter;
    // One space stays where the name was between two spaces.
    const spaceBefore = !before || Boolean(before.text?.endsWith(" "));
    if (spaceBefore && after?.text?.startsWith(" ")) to += 1;
    else if (!after && before?.text?.endsWith(" ")) from -= 1;
    const name = { id: String(node.attrs.id), pos: from, content: tr.doc.slice(from, to).content };
    const at = removed.filter((r) => r.pos <= from).length;
    tr.delete(from, to);
    const map = tr.mapping.maps.at(-1)!;
    removed = removed.map((r) => ({ ...r, pos: map.map(r.pos, -1) }));
    removed.splice(at, 0, name);
  }

  for (const name of removed.filter((r) => known.has(r.id))) {
    const index = removed.findIndex((r) => r.id === name.id && r.content === name.content);
    const [{ pos, content }] = removed.splice(index, 1) as [RemovedName];
    const $pos = tr.doc.resolve(pos);
    if (!$pos.parent.canReplace($pos.index(), $pos.index(), content)) continue;
    tr.insert(pos, content);
    const map = tr.mapping.maps.at(-1)!;
    removed = removed.map((r, i) => ({ ...r, pos: map.map(r.pos, i < index ? -1 : 1) }));
  }

  if (!tr.docChanged) return;
  // Undo of the text must not bring back the name without its file.
  editor.view.dispatch(tr.setMeta(fileNamesKey, removed).setMeta("addToHistory", false));
}

/** `false` in a code block, which has only plain text. */
export function canMention(state: EditorState, pos: number): boolean {
  const { parent } = state.doc.resolve(pos);
  return parent.inlineContent && Boolean(parent.type.contentMatch.matchType(state.schema.nodes.mention!));
}

/** The User dropped a tile on the text: the same result as `@`. */
export function dropFileName(view: EditorView, event: DragEvent, file: { id: string; label: string }): void {
  const { state } = view;
  const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
  if (pos === undefined || !canMention(state, pos)) return;
  const $pos = state.doc.resolve(pos);
  const mention = state.schema.nodes.mention!.create({ ...file, mentionSuggestionChar: "@", file: true });
  const { nodeBefore: before, nodeAfter: after } = $pos;
  const { tr, schema } = state;
  const nodes = [
    ...(before && !/\s$/.test(before.text ?? "") ? [schema.text(" ")] : []),
    mention,
    ...(/^\s/.test(after?.text ?? "") ? [] : [schema.text(" ")]),
  ];
  view.dispatch(tr.insert(pos, nodes));
  view.focus();
}
