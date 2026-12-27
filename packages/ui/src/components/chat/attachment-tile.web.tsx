import { Clock3, FileText, RotateCw, X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "../../lib/cn";
import {
  Attachment,
  AttachmentAction,
  AttachmentContent,
  AttachmentDescription,
  AttachmentTitle,
  AttachmentTrigger,
} from "../ui/attachment";
import { Skeleton } from "../ui/skeleton";
import { Spinner } from "../ui/spinner";
import type { AttachmentTileProps, AttachmentTilesProps } from "./attachment-tile.types";
import { attachmentNote, isPictureTile, tileAction, type ChatAttachmentData } from "./model";

const RADIUS = 9;
const LENGTH = 2 * Math.PI * RADIUS;

function ProgressRing({ value, label }: { value: number; label: string }) {
  return (
    <svg
      role="progressbar"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={100}
      viewBox="0 0 22 22"
      className="size-5.5 -rotate-90"
      fill="none"
      strokeWidth={2.5}
    >
      <circle cx={11} cy={11} r={RADIUS} className="stroke-border" />
      <circle
        cx={11}
        cy={11}
        r={RADIUS}
        className="stroke-foreground"
        strokeLinecap="round"
        strokeDasharray={LENGTH}
        strokeDashoffset={LENGTH * (1 - value / 100)}
      />
    </svg>
  );
}

function StateMark({ state, progress, name }: ChatAttachmentData): ReactNode {
  if (state === "uploading") {
    return progress === undefined ? <Spinner /> : <ProgressRing value={progress} label={`Uploading ${name}`} />;
  }
  if (state === "waiting") return <Clock3 className="size-4" aria-hidden />;
  if (state === "error") return <RotateCw className="size-4" aria-hidden />;
  return null;
}

/** Second line on a picture, where only a short text fits. */
function pictureNote({ state, progress }: ChatAttachmentData) {
  if (state === "uploading") return progress === undefined ? undefined : `${progress}%`;
  if (state === "waiting") return "Waiting";
  return state === "error" ? "Try again" : undefined;
}

export function AttachmentTile({ attachment, onOpen, onRetry, onRemove, onShow, className }: AttachmentTileProps) {
  const tile = useRef<HTMLDivElement>(null);
  const show = useRef(onShow);
  show.current = onShow;
  const waits = onShow !== undefined;
  useEffect(() => {
    const element = tile.current;
    if (!waits || !element) return;
    if (typeof IntersectionObserver === "undefined") {
      show.current?.();
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) show.current?.();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [waits]);

  const { name, src, state = "idle" } = attachment;
  const picture = isPictureTile(attachment);
  const failed = state === "error";
  const mark = <StateMark {...attachment} />;
  const marked = state === "uploading" || state === "waiting" || failed;
  const note = attachmentNote(attachment);
  const action = tileAction(attachment);
  const press = action === "retry" ? onRetry : action === "open" ? onOpen : undefined;
  return (
    <Attachment
      ref={tile}
      data-slot="attachment-tile"
      data-file-state={state}
      state={failed ? "error" : state === "uploading" ? "uploading" : "done"}
      title={picture ? name : undefined}
      className={cn(
        "h-16 flex-nowrap overflow-hidden bg-muted",
        picture ? "w-16 min-w-0" : "min-w-0 gap-2.5 px-2",
        failed && "bg-destructive/10",
        className,
      )}
    >
      {picture ? (
        <>
          {state === "loading" ? (
            <Skeleton role="status" aria-label={`Loading ${name}`} className="size-full rounded-none" />
          ) : (
            <img src={src} alt={name} className="size-full object-cover" />
          )}
          {marked ? (
            <span
              className={cn(
                "absolute inset-0 flex flex-col items-center justify-end gap-0.5 bg-background/80 pb-1.5 text-xs font-medium",
                failed && "text-destructive",
              )}
            >
              {mark}
              {pictureNote(attachment)}
            </span>
          ) : null}
        </>
      ) : (
        <>
          <span
            className={cn(
              "flex h-12 w-9 shrink-0 items-center justify-center rounded-sm border bg-background text-muted-foreground",
              failed && "border-destructive/30 text-destructive",
            )}
          >
            {marked ? mark : <FileText className="size-4" aria-hidden />}
          </span>
          <AttachmentContent className={cn("flex-initial", onRemove && "pr-5")}>
            <AttachmentTitle className="max-w-40 text-sm" title={name}>
              {name}
            </AttachmentTitle>
            {note ? (
              <AttachmentDescription className={cn("tabular-nums", failed && "text-destructive")}>
                {note}
              </AttachmentDescription>
            ) : null}
          </AttachmentContent>
        </>
      )}
      {press ? (
        <AttachmentTrigger
          type="button"
          aria-label={failed ? `Try to upload ${name} again` : `Open ${name}`}
          onClick={press}
          className="cursor-pointer rounded-surface focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        />
      ) : null}
      {onRemove ? (
        <AttachmentAction
          aria-label={`Remove ${name}`}
          onClick={onRemove}
          className="absolute top-1 right-1 z-20 size-5 rounded-full bg-background shadow-solid-raised hover:bg-accent [&_svg]:size-3"
        >
          <X />
        </AttachmentAction>
      ) : null}
    </Attachment>
  );
}

export function AttachmentTiles({ align = "start", children }: AttachmentTilesProps) {
  return (
    <div data-slot="attachment-tiles" className={cn("flex flex-wrap gap-2", align === "end" && "justify-end")}>
      {children}
    </div>
  );
}
