import { Copy, Download, X } from "lucide-react";
import { useState, type CSSProperties } from "react";
import { Button } from "../ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";
import { Skeleton } from "../ui/skeleton";
import { Spinner } from "../ui/spinner";
import type { FilePreviewProps } from "./attachment-tile.types";
import { PdfPages } from "./pdf-pages";

function Failure({ message, onRetry }: { message: string; onRetry?: (() => void) | undefined }) {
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

/** The space of a large picture: its own size, but not larger than the page. */
function frame({ width, height }: NonNullable<FilePreviewProps["picture"]>): CSSProperties {
  const [w, h] = width && height ? [width, height] : [1020, 680];
  return {
    aspectRatio: `${w} / ${h}`,
    width: `min(${w}px, 1020px, 100vw - 2rem, (100dvh - 8rem) * ${w / h})`,
  };
}

/** A picture, large (B44). Esc, × and the dark page close it. */
function LargePicture({
  open,
  onOpenChange,
  name,
  meta,
  content,
  picture = {},
  onDownload,
  onCopy,
  onRetry,
}: FilePreviewProps) {
  const [broken, setBroken] = useState(false);
  const failure = broken ? "This picture can't be shown." : content.kind === "error" ? content.message : null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-slot="file-preview"
        showCloseButton={false}
        // A small picture has a lot of dark page around it. A press there closes, as on the overlay of a dialog.
        onClick={(event) => {
          if (event.target === event.currentTarget) onOpenChange(false);
        }}
        className="inset-0 flex size-full max-w-none translate-x-0 translate-y-0 items-center justify-center rounded-none bg-black/75 p-0 shadow-none ring-0 sm:max-w-none data-closed:zoom-out-100 data-open:zoom-in-100"
      >
        <DialogTitle className="sr-only">{name}</DialogTitle>
        <DialogDescription className="sr-only">{meta}</DialogDescription>
        {failure === null ? (
          <div data-slot="large-picture" style={frame(picture)} className="overflow-hidden rounded-2xl">
            {content.kind === "image" ? (
              <img src={content.src} alt={name} onError={() => setBroken(true)} className="size-full object-contain" />
            ) : (
              <Skeleton role="status" aria-label={`Loading ${name}`} className="size-full rounded-none" />
            )}
          </div>
        ) : (
          <div className="flex max-w-[calc(100%-2rem)] rounded-2xl bg-background text-foreground">
            <Failure message={failure} onRetry={broken ? undefined : onRetry} />
          </div>
        )}
        <div className="absolute top-4 right-4 flex gap-2 sm:right-6">
          {onCopy && failure === null ? (
            <Button variant="outline" size="icon-sm" className={ROUND} aria-label={`Copy ${name}`} onClick={onCopy}>
              <Copy />
            </Button>
          ) : null}
          {onDownload ? (
            <Button
              variant="outline"
              size="icon-sm"
              className={ROUND}
              aria-label={`Download ${name}`}
              onClick={onDownload}
            >
              <Download />
            </Button>
          ) : null}
          <DialogClose render={<Button variant="outline" size="icon-sm" className={ROUND} aria-label="Close" />}>
            <X />
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const ROUND = "size-8 rounded-full";

/** The preview of one file (B31). Esc, the overlay and × close it. */
export function FilePreview(props: FilePreviewProps) {
  return props.picture ? <LargePicture {...props} /> : <DocumentPreview {...props} />;
}

function DocumentPreview({ open, onOpenChange, name, meta, content, onDownload, onRetry }: FilePreviewProps) {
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
