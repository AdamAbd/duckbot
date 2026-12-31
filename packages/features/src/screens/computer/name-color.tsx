import { InstaboxMark } from "./computer-art";
import { useEditComputer } from "@duckbot/data";
import { ComputerColor, ComputerName, type ComputersView } from "@duckbot/domain";
import { ActionDialog, Box, Button, COMPUTER_COLOR, Icon, Text } from "@duckbot/ui";
import { Check, Cloud, Laptop } from "lucide-react";
import { useState } from "react";
import { errorMessage, Logo, TextField } from "../settings/parts";
import { useUnsaved } from "../settings/unsaved";
import { agentComputers } from "./agent-computers";
import { AGENT_LOGOS, AGENT_NAMES } from "./bridge";
import { useOneClick } from "./one-click";

const label = (color: ComputerColor) => color.charAt(0).toUpperCase() + color.slice(1);

const glyphColor: Record<ComputerColor, string> = {
  violet: "text-violet-500",
  cyan: "text-cyan-600",
  orange: "text-orange-600",
  green: "text-green-600",
  pink: "text-pink-600",
  yellow: "text-yellow-700",
  blue: "text-blue-500",
  gray: "text-gray-500",
};

export function ComputerIcon({
  color,
  cloud = false,
  large = false,
  instabox = false,
}: {
  color: ComputerColor | undefined;
  cloud?: boolean;
  large?: boolean;
  instabox?: boolean;
}) {
  return (
    <Box
      className={`relative flex shrink-0 items-center justify-center rounded-full ${large ? "size-[60px]" : "size-10"} ${color ? "" : "bg-muted"}`}
    >
      {color ? <Box className={`absolute inset-0 rounded-full opacity-15 ${COMPUTER_COLOR[color]}`} /> : null}
      {instabox ? (
        <InstaboxMark large={large} />
      ) : (
        <Icon
          as={cloud ? Cloud : Laptop}
          className={`${large ? "size-7" : "size-5"} ${color ? glyphColor[color] : ""}`}
        />
      )}
    </Box>
  );
}

export function NameColorDialog({ id, view, onClose }: { id: string; view: ComputersView; onClose: () => void }) {
  const choices = agentComputers(view);
  const machine = choices.find((c) => c.id === id)!;
  const [name, setName] = useState(machine.name);
  const [color, setColor] = useState<ComputerColor>(
    () => machine.color ?? ComputerColor.options.find((c) => !choices.some((other) => other.color === c)) ?? "violet",
  );
  const edit = useEditComputer();
  const send = useOneClick(edit);
  const other = choices.find((c) => c.id !== id && c.color === color);
  const agent = machine.agents.find((a) => a.installed)?.agent;
  const cloud = machine.kind === "cloud";
  const valid = ComputerName.safeParse(name);
  const { leave, release, question } = useUnsaved(name !== machine.name || color !== machine.color);
  const finish = () => {
    release();
    onClose();
  };
  const save = () => {
    if (!valid.success || edit.isPending) return;
    send({ id, kind: cloud ? "computer" : "desktop", name: valid.data, color }, finish);
  };
  return (
    <ActionDialog
      open
      wide
      title="Name and color"
      description="You see this color in Models too."
      onOpenChange={(open) => {
        if (!open) leave(onClose);
      }}
      secondaryAction={null}
      error={edit.error ? errorMessage(edit.error) : null}
      primaryAction={{
        label: "Save",
        disabled: !valid.success,
        loading: edit.isPending,
        loadingLabel: "Saving…",
        onAction: save,
      }}
    >
      <Box className="flex flex-row items-center gap-3 rounded-xl border border-border p-3 shadow-solid-raised">
        <ComputerIcon cloud={cloud} color={color} />
        <Box className="flex min-w-0 flex-1 flex-col">
          <Text className="truncate text-sm font-medium">{name.trim() || machine.name}</Text>
          <Text className="text-sm text-muted-foreground">{machine.state ?? (cloud ? "Instabox" : "Online now")}</Text>
        </Box>
        {agent ? (
          <Box className="relative flex size-8 items-center justify-center rounded-full border border-border">
            <Logo app={AGENT_LOGOS[agent]} name={AGENT_NAMES[agent]} size={16} />
            <Box
              className={`absolute right-0 bottom-0 size-3 rounded-full border border-background ${COMPUTER_COLOR[color]}`}
            />
          </Box>
        ) : null}
      </Box>
      <TextField
        id="computer-name"
        label="Name"
        value={name}
        onChange={setName}
        onEnter={save}
        error={valid.success ? null : "Enter a name on one line with up to 80 characters."}
      />
      <Box className="flex flex-col gap-2">
        <Box className="flex flex-row justify-between">
          <Text className="text-sm font-medium">Color</Text>
          <Text className="text-sm text-muted-foreground">{label(color)}</Text>
        </Box>
        <Box className="flex flex-row justify-between" role="group" aria-label="Color">
          {ComputerColor.options.map((c) => (
            <Button
              key={c}
              size="icon-lg"
              variant="ghost"
              aria-label={label(c)}
              aria-pressed={color === c}
              className="shrink rounded-full"
              onClick={() => setColor(c)}
            >
              <Text
                as="span"
                className={`flex size-7 items-center justify-center rounded-full ${COMPUTER_COLOR[c]} ${color === c ? "ring-2 ring-foreground ring-offset-2 ring-offset-background" : ""}`}
              >
                {color === c ? <Icon as={Check} className="text-white" /> : null}
              </Text>
            </Button>
          ))}
        </Box>
        <Box role="status">
          {other ? (
            <Text className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
              {other.name} uses this color too.
            </Text>
          ) : null}
        </Box>
      </Box>
      {question}
    </ActionDialog>
  );
}
