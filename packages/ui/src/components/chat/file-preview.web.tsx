import { Download } from "lucide-react";
import { useState } from "react";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";
import { Spinner } from "../ui/spinner";
import type { FilePreviewProps } from "./attachment-tile.types";
import { PdfPages } from "./pdf-pages";

function Failure({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-sm">
      {message}
      {onRetry ? (
        <Button variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </div>
  );
}

function Content({
  content,
  name,
  onRetry,
  onPage,
}: Pick<FilePreviewProps, "content" | "name" | "onRetry"> & {
  onPage: (label: string) => void;
}) {
  const [broken, setBroken] = useState(false);
  if (broken) return <Failure message="This file can't be shown." />;
  switch (content.kind) {
    case "loading":
      return (
        <div className="flex flex-1 items-center justify-center">
          <Spinner />
        </div>
      );
    case "error":
      return <Failure message={content.message} onRetry={onRetry} />;
    case "image":
      return (
        <div className="flex min-h-0 flex-1 items-center justify-center px-6 pb-6">
          <img
            src={content.src}
            alt={name}
            onError={() => setBroken(true)}
            className="max-h-full max-w-full rounded-surface object-contain"
          />
        </div>
      );
    case "text":
      return (
        // Plain text: Markdown, HTML and links in the file stay text.
        <div tabIndex={0} role="document" aria-label={name} className="min-h-0 flex-1 overflow-auto px-6 pb-6">
          <pre className="font-mono text-sm break-words whitespace-pre-wrap">{content.text}</pre>
          {content.cut ? (
            <p className="pt-4 text-sm text-muted-foreground">The preview shows only the first part.</p>
          ) : null}
        </div>
      );
    case "pdf":
      return (
        <PdfPages
          data={content.data}
          onPage={(page, total) => onPage(`Page ${page} of ${total}`)}
          onFail={() => setBroken(true)}
        />
      );
  }
}

/** The preview of one file (B31). Esc, the overlay and × close it. */
export function FilePreview({ open, onOpenChange, name, meta, content, onDownload, onRetry }: FilePreviewProps) {
  const [page, setPage] = useState("");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-slot="file-preview"
        className="flex h-[min(804px,calc(100dvh-4rem))] w-[720px] flex-col gap-0 overflow-hidden bg-background p-0 sm:max-w-[min(720px,calc(100%-2rem))]"
      >
        <header className="flex shrink-0 items-center gap-2 py-5 pr-14 pl-6">
          <div className="min-w-0 flex-1">
            <DialogTitle className="truncate text-sm">{name}</DialogTitle>
            <DialogDescription className="text-xs">{[meta, page].filter(Boolean).join(" · ")}</DialogDescription>
          </div>
          {onDownload ? (
            <Button variant="ghost" size="icon-sm" aria-label={`Download ${name}`} onClick={onDownload}>
              <Download />
            </Button>
          ) : null}
        </header>
        <Content content={content} name={name} onRetry={onRetry} onPage={setPage} />
      </DialogContent>
    </Dialog>
  );
}
