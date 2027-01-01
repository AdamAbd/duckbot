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
  const image = document.createElement("img");
  image.alt = "";
  image.draggable = false;
  image.style.cssText = "display:block;width:100%;height:100%";
  const fallback = () => {
    slot.replaceChildren();
    slot.style.cssText += ";color:black;text-align:center;font:12px/14px sans-serif";
    slot.dataset.letter = logoLetter(logo);
  };
  image.onerror = fallback;
  slot.append(image);
  const svg = figmaLogo(logo);
  if (svg) image.src = svg;
  else
    void loadLogo(logo).then((src) => {
      if (src) image.src = src;
      else fallback();
    }, fallback);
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
