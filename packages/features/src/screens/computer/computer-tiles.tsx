import type { DetectedAgent, CodingAgent, ComputerColor } from "@duckbot/domain";
import { Box, Button, Icon, Text } from "@duckbot/ui";
import { ChevronRight, Plus } from "lucide-react";
import { Logo } from "../settings/parts";
import { AGENT_LOGOS, AGENT_NAMES, AGENT_ORDER } from "./bridge";
import { DesktopIllustration } from "./computer-art";
import { ComputerIcon } from "./name-color";

export function ComputerTile({
  name,
  cloud,
  color,
  agents,
  disabled,
  state,
  onOpen,
}: {
  name: string;
  cloud?: boolean;
  color?: ComputerColor;
  agents: DetectedAgent[];
  disabled?: CodingAgent[];
  state: string | null;
  onOpen: () => void;
}) {
  const installed = AGENT_ORDER.filter(
    (a) => !disabled?.includes(a) && agents.some((x) => x.installed && x.agent === a),
  );
  const status = state ?? (cloud ? "Running" : "Online now");
  const summary = state || !installed.length ? status : [status, ...installed.map((a) => AGENT_NAMES[a])].join(", ");
  return (
    <Button
      variant="ghost"
      className="h-auto min-h-16 w-full min-w-0 justify-start gap-3 rounded-none border-0 px-0 py-3 text-left focus-visible:ring-inset"
      aria-label={cloud ? "Instabox · " + name : name}
      aria-description={summary}
      title={summary}
      onClick={onOpen}
    >
      <ComputerIcon color={color} cloud={cloud} instabox={cloud} />
      <Box className="flex min-w-0 flex-1 flex-col">
        <Text as="span" className="truncate text-sm font-medium">
          {name}
        </Text>
        {state || !installed.length ? (
          <Text as="span" className="truncate text-sm font-normal text-muted-foreground">
            {summary}
          </Text>
        ) : (
          <Box className="flex h-5 flex-row items-center gap-2">
            {installed.map((agent) => (
              <Logo key={agent} app={AGENT_LOGOS[agent]} name={AGENT_NAMES[agent]} />
            ))}
          </Box>
        )}
      </Box>
      <Icon as={ChevronRight} className="size-4" />
    </Button>
  );
}

export function AddDesktop({ empty, onPair }: { empty: boolean; onPair: () => void }) {
  return empty ? (
    <Box className="flex min-h-[150px] flex-row overflow-hidden rounded-surface border border-border bg-card shadow-solid-card">
      <Box className="flex min-w-0 flex-1 flex-col items-start justify-center gap-0.5 p-[18px]">
        <Text className="text-sm font-medium">No Desktop yet</Text>
        <Text className="text-sm text-muted-foreground">Install Duck Bot there and sign in. It shows up here.</Text>
        <Button className="mt-3" size="sm" onClick={onPair}>
          Pair a Desktop
        </Button>
      </Box>
      <DesktopIllustration />
    </Box>
  ) : (
    <Button
      variant="outline"
      className="h-auto min-h-16 w-full justify-start gap-3 rounded-surface bg-card px-3.5 py-[11px] text-left whitespace-normal shadow-solid-card"
      onClick={onPair}
    >
      <Icon as={Plus} className="size-4" />
      <Box className="flex min-w-0 flex-1 flex-col">
        <Text as="span" className="text-sm font-medium">
          Add a desktop
        </Text>
        <Text as="span" className="text-sm font-normal text-muted-foreground">
          Install Duck Bot Desktop or the command line.
        </Text>
      </Box>
      <Icon as={ChevronRight} className="size-4" />
    </Button>
  );
}

export const tileGrid =
  "grid min-w-0 grid-cols-1 gap-x-6 *:border-divider max-md:[&>*:nth-child(n+2)]:border-t md:grid-cols-2 md:[&>*:nth-child(n+3)]:border-t";
