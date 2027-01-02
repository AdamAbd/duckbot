import { ActionDialog, Button, CallPanel } from "@duckbot/ui";
import { MessageSquare, Mic, ShieldCheck } from "lucide-react";
import { useLiveCall, useLiveCallCard } from "./use-live-call";
import type { LiveCallProps, LiveCallCardProps } from "./live-call.types";

export function LiveCall(props: LiveCallProps) {
  const { name, character } = props;
  const call = useLiveCall(props);
  const { active, joining, start, end } = call;
  if (!active)
    return (
      <ActionDialog
        open
        wide
        title={"Talk with " + name}
        onOpenChange={(open) => {
          if (!open) end();
        }}
        description="You hear an AI voice. OpenAI gets the sound, tool descriptions and tool results."
        primaryAction={{
          label: "Start",
          loading: joining,
          loadingLabel: "Connecting…",
          cancelWhileLoading: true,
          onAction: start,
        }}
        secondaryAction={{ label: "Not now", onAction: end }}
      >
        <div className="divide-y rounded-surface border px-3.5 text-sm font-medium shadow-sm">
          <div className="flex items-center gap-3 py-3.5">
            <MessageSquare className="size-4 shrink-0" />
            The words are saved in this chat
          </div>
          <div className="flex items-center gap-3 py-3.5">
            <Mic className="size-4 shrink-0" />
            The sound is not saved
          </div>
          <div className="flex items-center gap-3 py-3.5">
            <ShieldCheck className="size-4 shrink-0" />
            Approvals need a tap
          </div>
        </div>
      </ActionDialog>
    );
  return <CallPanel name={name} character={character} {...call} />;
}

export function LiveCallCard(props: LiveCallCardProps) {
  const { open, busy, words, read, summary } = useLiveCallCard(props);
  return (
    <div className="w-full rounded-surface border bg-card p-1 text-sm shadow-sm">
      <div className="flex flex-col gap-1 px-3 py-2.5">
        <p className="font-medium">Call ended</p>
        <p className="truncate text-muted-foreground">{summary}</p>
      </div>
      <div className="p-2">
        <Button size="sm" aria-expanded={open} disabled={busy} onClick={() => void read()}>
          {open ? "Hide the words" : "Read the words"}
        </Button>
      </div>
      {open ? (
        <div className="max-h-[50vh] overflow-auto whitespace-pre-wrap px-3 pb-3 [overflow-wrap:anywhere]">{words}</div>
      ) : null}
    </div>
  );
}
