import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Toaster } from "../src/index";
import "./gallery.css";
import { screens } from "./screens";
import { sections } from "./sections";

/**
 * Dev-only gallery. `/` lists every section; `/?s=<id>` renders one section; `/?screen=<id>` renders a
 * full 1440×900 screen for visual comparison with the Figma PNGs. Add `&dark` for the dark Theme.
 */
function Gallery() {
  const params = new URLSearchParams(window.location.search);
  const screen = params.get("screen");
  const only = params.get("s");
  document.documentElement.classList.toggle("dark", params.has("dark"));
  if (screen && screens[screen]) return <>{screens[screen].render()}</>;
  const shown = only ? sections.filter((s) => s.id === only) : sections;
  return (
    <div className="flex min-h-svh">
      {only ? null : (
        <nav className="sticky top-0 flex h-svh w-56 shrink-0 flex-col gap-1 overflow-y-auto border-r border-border bg-sidebar p-4 text-sm">
          <p className="pb-2 font-semibold">Duck Bot UI</p>
          <a href={params.has("dark") ? "/" : "/?dark"} className="rounded-control px-2 py-1 hover:bg-sidebar-accent">
            {params.has("dark") ? "Light" : "Dark"}
          </a>
          {sections.map((s) => (
            <a key={s.id} href={`#${s.id}`} className="rounded-control px-2 py-1 hover:bg-sidebar-accent">
              {s.title.split(":")[0]}
            </a>
          ))}
          <p className="pt-4 pb-2 font-semibold">Screens</p>
          {Object.entries(screens).map(([id, s]) => (
            <a key={id} href={`?screen=${id}`} className="rounded-control px-2 py-1 hover:bg-sidebar-accent">
              {s.title}
            </a>
          ))}
        </nav>
      )}
      <main className="flex min-w-0 flex-1 flex-col gap-16 p-10">
        {shown.map((s) => (
          <section key={s.id} id={s.id} className="flex flex-col gap-6">
            <h2 className="text-sm font-semibold">{s.title}</h2>
            {s.render()}
          </section>
        ))}
      </main>
    </div>
  );
}

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <StrictMode>
      <Gallery />
      <Toaster />
    </StrictMode>,
  );
}
