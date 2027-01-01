import { cn } from "../../lib/cn";
import { ArrowDown, FileText, Globe } from "lucide-react";
import { DuckAvatar } from "../brand/duck-avatar";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import type {
  ChatDividerProps,
  ConnectionNoticeProps,
  GroupBarProps,
  JumpButtonProps,
  RepliesDividerProps,
  ReplySummaryProps,
  SourcesProps,
  SuggestionChipsProps,
} from "./chat-notices.types";

function Rule({
  label,
  strong,
  className,
  slot,
}: {
  label: string;
  strong?: boolean;
  className?: string;
  slot: string;
}) {
  return (
    <div
      data-slot={slot}
      role="separator"
      aria-label={label}
      className={cn("flex h-5 w-full items-center gap-3 text-sm", className)}
    >
      <span className="h-px flex-1 bg-border" />
      <span className={strong ? "text-foreground" : "text-muted-foreground"}>{label}</span>
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}

/** System divider (`Code Bot joined`, `Today`) or the `New since you left` divider. */
export function ChatDivider({ kind = "system", label, className }: ChatDividerProps) {
  return (
    <Rule
      slot="chat-divider"
      label={label ?? (kind === "new" ? "New since you left" : "")}
      strong={kind === "new"}
      className={className}
    />
  );
}

/** Inside a Thread, between the opening post and its replies. Line, label, nothing on the right. */
export function RepliesDivider({ label, className }: RepliesDividerProps) {
  return (
    <div
      data-slot="replies-divider"
      className={cn("flex h-5 w-full items-center gap-3 text-sm text-muted-foreground", className)}
    >
      <span>{label}</span>
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}

/** Under a Channel post: who replied, count, last reply time. Opens the Thread. */
export function ReplySummary({ botOpening, characters, replies, lastReply, onOpen }: ReplySummaryProps) {
  return (
    <button
      type="button"
      data-slot="reply-summary"
      onClick={onOpen}
      className={cn(
        "flex min-h-5 flex-wrap w-fit items-center gap-2 rounded-control text-sm outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50",
        botOpening ? "pl-10" : "pl-3",
      )}
    >
      <span className="flex gap-0.5">
        {characters.map((c, i) => (
          <DuckAvatar key={`${c}-${i}`} character={c} size={16} />
        ))}
      </span>
      <span className="font-medium">{replies}</span>
      <span className="text-muted-foreground">{lastReply}</span>
    </button>
  );
}

/** One muted line 8 px above the Composer while offline. The Composer stays usable. */
export function ConnectionNotice({ label = "Connection lost. Reconnecting…", className }: ConnectionNoticeProps) {
  return (
    <div
      data-slot="connection-notice"
      role="status"
      className={cn("flex h-5 items-center justify-center gap-1.5 text-sm text-muted-foreground", className)}
    >
      <Spinner className="size-4" aria-hidden />
      {label}
    </div>
  );
}

/** Floats 16 px above the Composer when the User scrolled up and a new reply came. */
export function JumpButton({ onJump, className, label = "New reply" }: JumpButtonProps) {
  return (
    <Button variant="outline" size="sm" onClick={onJump} className={className}>
      <ArrowDown data-icon="inline-start" />
      {label}
    </Button>
  );
}

/** Where an answer came from: up to 3 Outline badges, then `+N`. */
export function Sources({ sources, max = 3, onOpen, className }: SourcesProps) {
  const shown = sources.slice(0, max);
  const rest = sources.length - shown.length;
  return (
    <div data-slot="sources" className={cn("flex flex-wrap items-center gap-1.5", className)}>
      {shown.map((source) => (
        <Badge
          key={source.id}
          variant="outline"
          render={
            <a
              href={source.href}
              target={source.href ? "_blank" : undefined}
              rel="noopener noreferrer"
              onClick={onOpen ? (e) => (e.preventDefault(), onOpen(source)) : undefined}
              className="cursor-pointer"
            />
          }
        >
          {source.kind === "web" ? <Globe data-icon="inline-start" /> : <FileText data-icon="inline-start" />}
          {source.label}
        </Badge>
      ))}
      {rest > 0 ? <Badge variant="outline">+{rest}</Badge> : null}
    </div>
  );
}

/** Up to three small Outline buttons under the Bot introduction. Never a scroll row. */
export function SuggestionChips({ suggestions, onPick, className }: SuggestionChipsProps) {
  return (
    <div data-slot="suggestion-chips" className={cn("flex flex-wrap gap-2", className)}>
      {suggestions.slice(0, 3).map((s) => (
        <Button key={s} variant="outline" size="sm" onClick={() => onPick?.(s)}>
          {s}
        </Button>
      ))}
    </div>
  );
}

/** Group conversation header: member ducks, names and round counter. */
export function GroupBar({ characters, members, round, className }: GroupBarProps) {
  return (
    <div data-slot="group-bar" className={cn("flex h-5 w-full items-center gap-2 text-sm", className)}>
      <span className="flex gap-1">
        {characters.map((c, i) => (
          <DuckAvatar key={`${c}-${i}`} character={c} size={16} />
        ))}
      </span>
      <span className="min-w-0 flex-1 truncate text-muted-foreground">{members}</span>
      {round ? (
        <Badge variant="outline" className="px-2">
          {round}
        </Badge>
      ) : null}
    </div>
  );
}
