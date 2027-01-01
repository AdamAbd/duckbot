import { Extension } from "@tiptap/core";
import { Plugin } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { appAt } from "../../lib/app-mentions";
import { figmaLogo, loadLogo, logoLetter } from "../../lib/app-logos";
import type { AppLogoName } from "../../lib/types";

/** Both editors use the same DOM. Never take an image URL from pasted HTML. */
export function mentionIcon(logo: AppLogoName) {
  const slot = document.createElement("span");
  slot.dataset.appLogo = logo;
  slot.setAttribute("aria-hidden", "true");
  slot.style.cssText =
    "display:inline-block;width:14px;height:14px;vertical-align:-2px;margin-right:4px;background:white;border-radius:3px;overflow:hidden";
  slot.style.cssText += ";color:black;text-align:center;font:12px/14px sans-serif;background-size:contain";
  slot.dataset.letter = logoLetter(logo);
  // Keep replaced elements out of the editable text. Android can copy their object characters on Undo.
  const image = new Image();
  image.onload = () => {
    slot.style.backgroundImage = `url("${image.src}")`;
    delete slot.dataset.letter;
  };
  const svg = figmaLogo(logo);
  if (svg) image.src = svg;
  else
    void loadLogo(logo)
      .then((src) => {
        if (src) image.src = src;
      })
      .catch(() => {
        // The initial stays in the slot when the local chunk is unavailable.
      });
  return slot;
}

/** Drafts and Edit start as Markdown. Decorations leave the document and Undo history unchanged. */
export const draftAppLogos = Extension.create({
  name: "draftAppLogos",
  addProseMirrorPlugins: () => [
    new Plugin({
      props: {
        decorations({ doc }) {
          const decorations: Decoration[] = [];
          doc.descendants((node, pos, parent) => {
            if (
              !node.isText ||
              parent?.type.spec.code ||
              node.marks.some((m) => m.type.spec.code || m.type.name === "link")
            )
              return;
            const text = node.text!;
            for (const match of text.matchAll(/@/g)) {
              const app = appAt(text, match.index);
              if (!app) continue;
              const start = pos + match.index;
              decorations.push(Decoration.widget(start, () => mentionIcon(app.logo), { side: -1, key: app.toolkit }));
            }
          });
          return DecorationSet.create(doc, decorations);
        },
      },
    }),
  ],
});
