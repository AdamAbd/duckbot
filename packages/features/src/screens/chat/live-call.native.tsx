import { ActionDialog, Box, Button, CallPanel, Icon, Text } from "@duckbot/ui";
import { MessageSquare, Mic, ShieldCheck } from "lucide-react";
import type { LiveCallProps, LiveCallCardProps } from "./live-call.types";
import { useLiveCall, useLiveCallCard } from "./use-live-call";

export function LiveCall(props: LiveCallProps) {
  const call = useLiveCall(props);
  if (!call.active)
    return (
      <ActionDialog
        open
        wide
        title={"Talk with " + props.name}
        onOpenChange={(open) => {
          if (!open) call.end();
        }}
        description="You hear an AI voice. OpenAI gets the sound, tool descriptions and tool results."
        primaryAction={{
          label: "Start",
          loading: call.joining,
          loadingLabel: "Connecting…",
          cancelWhileLoading: true,
          onAction: call.start,
        }}
        secondaryAction={{ label: "Not now", onAction: call.end }}
      >
        <Box className="rounded-surface border border-border px-3.5">
          <Box className="flex-row items-center gap-3 py-3.5">
            <Icon as={MessageSquare} />
            <Text>The words are saved in this chat</Text>
          </Box>
          <Box className="flex-row items-center gap-3 border-y border-border py-3.5">
            <Icon as={Mic} />
            <Text>The sound is not saved</Text>
          </Box>
          <Box className="flex-row items-center gap-3 py-3.5">
            <Icon as={ShieldCheck} />
            <Text>Approvals need a tap</Text>
          </Box>
        </Box>
        <Text className="text-muted-foreground">Leaving the app or taking a phone call ends this call.</Text>
      </ActionDialog>
    );
  const approval = call.approvalId ? props.renderApproval?.(call.approvalId) : null;
  return (
    <CallPanel
      {...call}
      name={props.name}
      character={props.character}
      approval={approval?.card}
      approvalInView={approval?.inView}
    />
  );
}

export function LiveCallCard(props: LiveCallCardProps) {
  const { open, busy, words, read, summary } = useLiveCallCard(props);
  return (
    <Box className="w-full rounded-surface border border-border bg-card p-1 shadow-sm">
      <Box className="gap-1 px-3 py-2.5">
        <Text className="font-medium">Call ended</Text>
        <Text className="truncate text-muted-foreground">{summary}</Text>
      </Box>
      <Box className="items-start p-2">
        <Button size="sm" aria-expanded={open} disabled={busy} onClick={() => void read()}>
          {open ? "Hide the words" : "Read the words"}
        </Button>
      </Box>
      {open ? <Text className="px-3 pb-3">{words}</Text> : null}
    </Box>
  );
}
