import { cn } from "../../lib/cn";
import { FileCode } from "lucide-react";
import { WorkedTrace } from "../chat/worked-trace";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { CodeBlock, CodeBlockContent, CodeBlockHeader, CodeBlockLine, CodeBlockTitle } from "../ui/code-block";
import { Separator } from "../ui/separator";
import type { CodingAgentRunProps, DiffLineKind, SurfaceOutputProps } from "./run.types";

const LINE_VARIANT = { context: "default", added: "added", removed: "removed" } as const satisfies Record<
  DiffLineKind,
  "default" | "added" | "removed"
>;

export function CodingAgentRun({
  agent,
  mode,
  state,
  steps,
  elapsedMs,
  place,
  file,
  diff,
  output,
  onOpenRun,
  className,
}: CodingAgentRunProps) {
  return (
    <div data-slot="coding-agent-run" className={cn("flex w-full flex-col gap-3", className)}>
      <WorkedTrace
        state={state}
        steps={steps}
        elapsedMs={elapsedMs}
        actor={{ kind: "agent", name: agent.name, logo: agent.logo }}
        mode={mode}
      >
        {!diff?.length && output && output.length > 0 ? (
          <CodeBlock aria-label={`${agent.name} output`}>
            <CodeBlockContent>
              {output.map((line, i) => (
                <CodeBlockLine key={i}>{line}</CodeBlockLine>
              ))}
            </CodeBlockContent>
          </CodeBlock>
        ) : null}
      </WorkedTrace>
      {place ? <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{place}</p> : null}
      {diff && diff.length > 0 ? (
        <CodeBlock>
          {file ? (
            <CodeBlockHeader>
              <CodeBlockTitle>
                <FileCode className="size-4" aria-hidden />
                {file}
              </CodeBlockTitle>
            </CodeBlockHeader>
          ) : null}
          <CodeBlockContent>
            {diff.map((line, i) => (
              <CodeBlockLine key={i} variant={LINE_VARIANT[line.kind]}>
                {line.text}
              </CodeBlockLine>
            ))}
          </CodeBlockContent>
        </CodeBlock>
      ) : null}
      {onOpenRun ? (
        <div>
          <Button variant="outline" onClick={onOpenRun}>
            Open Run
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function SurfaceOutput({ metrics, items, secondaryAction, primaryAction, className }: SurfaceOutputProps) {
  return (
    <div data-slot="surface-output" className={cn("flex w-full flex-col gap-3 text-sm", className)}>
      <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${metrics.length}, minmax(0, 1fr))` }}>
        {metrics.map((m) => (
          <div key={m.label} className="flex flex-col gap-1 rounded-surface border border-border bg-card p-4">
            <span className="text-muted-foreground">{m.label}</span>
            <span className="text-2xl font-semibold tracking-tight">{m.value}</span>
          </div>
        ))}
      </div>
      {items && items.length > 0 ? (
        <div className="flex flex-col rounded-surface border border-border bg-card px-4 py-1.5">
          {items.map((item, i) => (
            <div key={item.id}>
              {i > 0 ? <Separator /> : null}
              <div className="flex h-9 items-center gap-2">
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {item.badge ? <Badge variant="outline">{item.badge}</Badge> : null}
              </div>
            </div>
          ))}
        </div>
      ) : null}
      {secondaryAction || primaryAction ? (
        <div className="flex justify-end gap-2">
          {secondaryAction ? (
            <Button
              variant="outline"
              onClick={secondaryAction.onAction}
              disabled={secondaryAction.disabled}
              loading={secondaryAction.loading}
              loadingLabel={secondaryAction.loadingLabel}
            >
              {secondaryAction.label}
            </Button>
          ) : null}
          {primaryAction ? (
            <Button
              onClick={primaryAction.onAction}
              disabled={primaryAction.disabled}
              loading={primaryAction.loading}
              loadingLabel={primaryAction.loadingLabel}
            >
              {primaryAction.label}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
