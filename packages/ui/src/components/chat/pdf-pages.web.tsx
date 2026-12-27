/// <reference path="../../assets.d.ts" />
import { useEffect, useRef, useState } from "react";
import { Spinner } from "../ui/spinner";

/** Each page is a canvas in memory. */
const MAX_PAGES = 20;
const WIDTH = 640;

/**
 * Draws the pages of a PDF on canvases with PDF.js (Mozilla). It draws only: scripts, forms and links in the
 * file do nothing. The viewer of the browser is not possible: the Desktop app permits no frames.
 */
export function PdfPages({
  data,
  onPage,
  onFail,
}: {
  data: Uint8Array;
  /** The page in view. */
  onPage: (page: number, total: number) => void;
  onFail: () => void;
}) {
  const pages = useRef<HTMLDivElement>(null);
  const total = useRef(0);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(0);
  const live = useRef({ onPage, onFail });
  live.current = { onPage, onFail };

  useEffect(() => {
    const target = pages.current;
    if (!target) return;
    let stopped = false;
    let stop = () => {};
    const draw = async () => {
      const [pdfjs, worker] = await Promise.all([
        import("pdfjs-dist/legacy/build/pdf.mjs"),
        import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"),
      ]);
      if (stopped) return;
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      // The worker takes the bytes away, so it gets a copy.
      const task = pdfjs.getDocument({ data: data.slice(), enableXfa: false });
      stop = () => void task.destroy();
      const pdf = await task.promise;
      total.current = pdf.numPages;
      setMore(Math.max(0, pdf.numPages - MAX_PAGES));
      live.current.onPage(1, pdf.numPages);
      for (let n = 1; n <= Math.min(pdf.numPages, MAX_PAGES) && !stopped; n += 1) {
        const page = await pdf.getPage(n);
        const width = page.getViewport({ scale: 1 }).width;
        const viewport = page.getViewport({ scale: (WIDTH / width) * Math.min(window.devicePixelRatio || 1, 2) });
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        canvas.className = "h-auto w-full rounded-surface border bg-white";
        canvas.setAttribute("role", "img");
        canvas.setAttribute("aria-label", `Page ${n}`);
        await page.render({ canvas, viewport }).promise;
        if (stopped) return;
        target.append(canvas);
        setLoading(false);
      }
    };
    draw().catch(() => {
      if (!stopped) live.current.onFail();
    });
    return () => {
      stopped = true;
      stop();
      target.replaceChildren();
    };
  }, [data]);

  return (
    <div
      className="min-h-0 flex-1 overflow-y-auto px-6 pb-6"
      onScroll={(e) => {
        if (total.current === 0) return;
        const view = e.currentTarget.getBoundingClientRect();
        const middle = view.top + view.height / 2;
        const passed = [...(pages.current?.children ?? [])].filter((p) => p.getBoundingClientRect().top <= middle);
        onPage(Math.max(1, passed.length), total.current);
      }}
    >
      {loading ? <Spinner className="mx-auto my-16" /> : null}
      <div ref={pages} data-slot="pdf-pages" className="mx-auto flex max-w-[512px] flex-col gap-4" />
      {more > 0 ? (
        <p className="pt-4 text-center text-sm text-muted-foreground">
          The preview shows the first {MAX_PAGES} pages.
        </p>
      ) : null}
    </div>
  );
}
