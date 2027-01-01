import { Copy, Download, RefreshCw, type LucideIcon } from "lucide-react";
import { useRef } from "react";
import { useOnShow } from "../../hooks/use-on-show";
import { cn } from "../../lib/cn";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import { pictureFrame, type ChatPictureProps, type ChatPicturesProps } from "./chat-picture.types";

function Action({
  label,
  name,
  icon: Icon,
  onAction,
}: {
  label: string;
  name: string;
  icon: LucideIcon;
  onAction: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`${label}: ${name}`}
            className="size-8 pointer-coarse:size-11"
            onClick={onAction}
          />
        }
      >
        <Icon />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function ChatPicture({
  name,
  width,
  height,
  small = false,
  src,
  doing,
  lost,
  note,
  problem,
  onShow,
  onOpen,
  onDownload,
  onCopy,
  onAgain,
  onStop,
}: ChatPictureProps) {
  const frame = useRef<HTMLDivElement>(null);
  useOnShow(frame, onShow);
  const box = pictureFrame({ width, height, small });
  return (
    <figure
      data-slot="chat-picture"
      className={cn("flex max-w-full min-w-0 flex-col gap-4", small ? "w-[calc(50%_-_4px)]" : "w-[280px] sm:w-[360px]")}
    >
      <div
        ref={frame}
        style={{ width: box.width, aspectRatio: `${box.width} / ${box.height}` }}
        className={cn("relative max-w-full overflow-hidden bg-track", small ? "rounded-xl" : "rounded-2xl")}
      >
        {src ? (
          <img src={src} alt={name} className={cn("size-full object-contain", doing && "opacity-40")} />
        ) : lost ? (
          <span className="flex size-full items-center justify-center p-2 text-center text-sm text-muted-foreground">
            {lost}
          </span>
        ) : null}
        {onOpen && (src || lost) && !doing ? (
          <button
            type="button"
            aria-label={`Open ${name}`}
            onClick={onOpen}
            className="absolute inset-0 cursor-pointer rounded-[inherit] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
          />
        ) : null}
        {doing ? (
          <span
            role="status"
            className="absolute bottom-4 left-4 flex max-w-[calc(100%-2rem)] items-center gap-2 text-sm text-muted-foreground [&_svg]:text-foreground"
          >
            <Spinner role="presentation" aria-label={undefined} />
            {doing}
          </span>
        ) : null}
      </div>
      {/* This row has its height from the start, so nothing moves when its buttons come. */}
      <figcaption className="flex flex-wrap items-center gap-0.5">
        <div className="flex min-h-8 items-center gap-1 pointer-coarse:min-h-11">
          {onDownload ? <Action label="Download" name={name} icon={Download} onAction={onDownload} /> : null}
          {onCopy ? <Action label="Copy" name={name} icon={Copy} onAction={onCopy} /> : null}
          {onAgain ? <Action label="Make again" name={name} icon={RefreshCw} onAction={onAgain} /> : null}
          {onStop ? (
            <Button variant="ghost" size="sm" aria-label={`Stop: ${name}`} onClick={onStop}>
              Stop
            </Button>
          ) : null}
        </div>
        {note ? (
          <span className={cn("min-w-0 px-1.5 text-xs wrap-anywhere text-muted-foreground", small && "basis-full")}>
            {note}
          </span>
        ) : null}
      </figcaption>
      {problem ? (
        <p role="alert" className="px-1.5 text-xs text-destructive">
          {problem}
        </p>
      ) : null}
    </figure>
  );
}

export function ChatPictures({ children }: ChatPicturesProps) {
  return (
    <div data-slot="chat-pictures" className="flex w-full max-w-[480px] flex-wrap items-start gap-2">
      {children}
    </div>
  );
}
