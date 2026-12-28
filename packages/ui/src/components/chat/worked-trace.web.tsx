import { cn } from "../../lib/cn";
import { ChevronDown, ChevronRight, CircleAlert } from "lucide-react";
import { useState } from "react";
import { AppLogo } from "../brand/app-logo";
import { DuckAvatar } from "../brand/duck-avatar";
import { CodeBlock, CodeBlockContent, CodeBlockCopyButton } from "../ui/code-block";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../ui/collapsible";
import { Spinner } from "../ui/spinner";
import { workedTraceLabel } from "./mapping";
import type { TraceActor } from "./model";
import type { WorkRowProps, WorkedTraceProps } from "./worked-trace.types";

function Actor({ actor }: { actor: TraceActor }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      {actor.kind === "bot" ? <DuckAvatar character={actor.character} size={16} /> : <AppLogo app={actor.logo} />}
      <span className="min-w-0 truncate">{actor.name} ·</span>
    </span>
  );
}

function Thinking({ text }: { text: string }) {
  return <p className="line-clamp-3 border-l border-border pl-3 text-sm text-muted-foreground">{text}</p>;
}

function IO({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm text-muted-foreground">{label}</span>
      <CodeBlock className="bg-muted">
        <div className="absolute top-2 right-2">
          <CodeBlockCopyButton value={value} />
        </div>
        <CodeBlockContent className="py-3 pr-12 text-sm">{value}</CodeBlockContent>
      </CodeBlock>
    </div>
  );
}

/**
 * One step line of a Worked Trace ("Work Row"). Failed steps are destructive with `circle-alert`.
 * In Advanced Mode a step opens to show its input and output.
 */
export function WorkRow({ step, mode = "simple" }: WorkRowProps) {
  const [open, setOpen] = useState(false);
  const failed = step.status === "error";
  const line = (
    <span
      data-slot="work-row"
      data-status={step.status}
      className={cn(
        "flex min-h-5 items-center gap-2 text-sm text-muted-foreground",
        failed && "text-destructive",
        step.status === "pending" && "opacity-60",
      )}
    >
      {failed ? <CircleAlert className="size-4 shrink-0" aria-hidden /> : null}
      {step.status === "running" ? <Spinner className="size-4 shrink-0" aria-hidden /> : null}
      <span className="min-w-0 truncate">{step.label}</span>
    </span>
  );
  const canOpen = mode === "advanced" && Boolean(step.input ?? step.output);
  if (!canOpen) return line;
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="flex flex-col gap-3">
      <CollapsibleTrigger className="flex w-fit items-center gap-1 rounded-control text-left outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
        {line}
        {open ? (
          <ChevronDown className="size-4 text-muted-foreground" aria-hidden />
        ) : (
          <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
        )}
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col gap-3">
        {step.input ? <IO label="Input" value={step.input} /> : null}
        {step.output ? <IO label="Output" value={step.output} /> : null}
      </CollapsibleContent>
    </Collapsible>
  );
}

/**
 * Worked Trace: the one quiet row per Bot work turn (chat.md).
 * Working shows only the current step and elapsed time, never thinking text.
 * Done/Stopped fold; a click opens the steps. Failed stays open and its failed steps never fold away.
 */
export function WorkedTrace({
  state,
  steps,
  elapsedMs,
  thinkingAfter,
  children,
  actor,
  mode = "simple",
  label,
  open,
  defaultOpen,
  onOpenChange,
  className,
}: WorkedTraceProps) {
  const [innerOpen, setInnerOpen] = useState<boolean>();
  // The same row works first and can fail later, so the state decides until the User does.
  const isOpen = open ?? innerOpen ?? defaultOpen ?? state === "failed";
  const setOpen = (next: boolean) => {
    setInnerOpen(next);
    onOpenChange?.(next);
  };
  const text = label ?? workedTraceLabel({ state, steps, elapsedMs });

  if (state === "working" && actor?.kind !== "agent") {
    return (
      <div
        data-slot="worked-trace"
        data-state="working"
        role="status"
        className={cn("flex items-center gap-2 text-sm text-muted-foreground", className)}
      >
        <Spinner className="size-4 shrink-0" aria-hidden />
        {actor ? <Actor actor={actor} /> : null}
        <span className="min-w-0 truncate shimmer motion-reduce:shimmer-none">{text}</span>
      </div>
    );
  }

  const advanced = mode === "advanced";
  const failedSteps = steps.filter((s) => s.status === "error");
  return (
    <Collapsible
      data-slot="worked-trace"
      data-state={state}
      open={isOpen}
      onOpenChange={setOpen}
      className={cn("flex flex-col gap-2", className)}
    >
      <CollapsibleTrigger className="flex w-fit items-center gap-1 rounded-control text-left text-sm text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
        {state === "working" ? <Spinner className="size-4" /> : null}
        {actor ? <Actor actor={actor} /> : null}
        <span>{text}</span>
        {isOpen ? <ChevronDown className="size-4" aria-hidden /> : <ChevronRight className="size-4" aria-hidden />}
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col gap-2">
        {steps.map((step) => (
          <div key={step.id} className="flex flex-col gap-2">
            {advanced && step.thinkingBefore ? <Thinking text={step.thinkingBefore} /> : null}
            <WorkRow step={step} mode={mode} />
          </div>
        ))}
        {advanced && thinkingAfter ? <Thinking text={thinkingAfter} /> : null}
        {children}
      </CollapsibleContent>
      {!isOpen && failedSteps.length > 0 ? (
        <div className="flex flex-col gap-2">
          {failedSteps.map((step) => (
            <WorkRow key={step.id} step={step} />
          ))}
        </div>
      ) : null}
    </Collapsible>
  );
}
