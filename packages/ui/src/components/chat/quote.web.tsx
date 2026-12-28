import { Reply, X } from "lucide-react";
import { cn } from "../../lib/cn";
import { Button } from "../ui/button";
import type { QuoteProps } from "./quote.types";

const LINE = "flex min-w-0 items-center gap-1.5 text-sm leading-5 text-muted-foreground";

/** **Quote**: what a message replies to. In the Composer (`onRemove`), or above a sent message. */
export function Quote({ text, authorName, onSelect, onRemove, disabled = false, className }: QuoteProps) {
  const line = (
    <>
      <Reply className="size-3.5 shrink-0" aria-hidden />
      <span className="sr-only">Reply to</span>
      <span className="truncate">
        {authorName ? <span className="font-medium">{`${authorName}: `}</span> : null}
        {text}
      </span>
    </>
  );
  if (onRemove) {
    return (
      <div data-slot="quote" className={cn("flex items-center gap-1 pl-1.5", className)}>
        <div className={cn(LINE, "flex-1")}>{line}</div>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Remove quote"
          disabled={disabled}
          onClick={onRemove}
          onKeyDown={(event) => {
            if (event.key === "Escape") onRemove();
          }}
        >
          <X />
        </Button>
      </div>
    );
  }
  const place = cn(LINE, "max-w-[min(478px,100%)] self-end", className);
  return onSelect ? (
    <button
      type="button"
      data-slot="quote"
      onClick={onSelect}
      className={cn(
        place,
        "focus-line cursor-pointer rounded-sm outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:min-h-11",
      )}
    >
      {line}
    </button>
  ) : (
    <div data-slot="quote" className={place}>
      {line}
    </div>
  );
}
