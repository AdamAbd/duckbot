import {
  claudeCapabilities,
  codexCapabilities,
  codingAgentEffort,
  Effort,
  EFFORT_LABELS,
  effortOf,
  type AgentOptions,
  type ClaudeOptions,
  type CodexOptions,
  type ModelRef,
  type ModelVendor,
} from "@duckbot/domain";
import {
  Box,
  Icon,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Text,
  ToggleGroup,
  ToggleGroupItem,
} from "@duckbot/ui";
import { Zap } from "lucide-react";

/** `vendor::model` — Select values must be strings. */
export function encodeModel(ref: ModelRef): string {
  return `${ref.vendor}::${ref.model}`;
}

export function decodeModel(value: string): ModelRef | null {
  const i = value.indexOf("::");
  if (i <= 0) return null;
  return { vendor: value.slice(0, i) as ModelVendor, model: value.slice(i + 2) };
}

/** Picker value: leave the slot empty. */
export const NONE_VALUE = "__none";

/** `Standard` or `Fast` (Figma 10.01 H3). Show it only for a Model that has Fast. */
export function SpeedControl({
  label,
  fast,
  onChange,
}: {
  label: string;
  fast: boolean;
  /** `undefined` is Standard. */
  onChange: (speed: "fast" | undefined) => void;
}) {
  return (
    <Box className="flex flex-col gap-2">
      <Text className="text-sm font-medium">Speed</Text>
      <ToggleGroup
        type="single"
        variant="track"
        aria-label={label}
        value={fast ? "fast" : "standard"}
        onValueChange={(next: string) => {
          if (next) onChange(next === "fast" ? "fast" : undefined);
        }}
        className="w-full"
      >
        <ToggleGroupItem value="standard" aria-label="Standard" className="min-w-0 flex-1 px-1">
          <Text as="span" className="text-sm">
            Standard
          </Text>
        </ToggleGroupItem>
        <ToggleGroupItem value="fast" aria-label="Fast" className="min-w-0 flex-1 gap-1 px-1">
          <Icon as={Zap} filled />
          <Text as="span" className="text-sm">
            Fast
          </Text>
        </ToggleGroupItem>
      </ToggleGroup>
      <Text className="text-sm text-muted-foreground">Fast can cost more.</Text>
    </Box>
  );
}

/** The levels of a Coding Agent. A level with the result of a lower one says so. */
function effortItems({ efforts, sameAs }: AgentOptions) {
  return efforts.map((e) => {
    const same = sameAs(e);
    return (
      <SelectItem key={e} value={e}>
        {same ? `${EFFORT_LABELS[e]}, same as ${EFFORT_LABELS[same]}` : EFFORT_LABELS[e]}
      </SelectItem>
    );
  });
}

export function ClaudeControls({
  value,
  disabled,
  onChange,
}: {
  value?: ClaudeOptions;
  disabled: boolean;
  onChange: (v: ClaudeOptions) => void;
}) {
  const model = value?.model ?? "sonnet";
  const options = claudeCapabilities(model);
  return (
    <Box className="flex flex-col gap-2">
      <Box className="flex flex-row items-center justify-between">
        <Text className="text-sm font-medium">Desktop login</Text>
        <Select
          value={value?.desktopAuth ?? "api_key"}
          disabled={disabled}
          onValueChange={(v: string) =>
            onChange({ ...value, model, desktopAuth: v === "local_login" ? "local_login" : "api_key" })
          }
        >
          <SelectTrigger aria-label="Claude Desktop login" size="sm" className="rounded-control">
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper" align="end">
            <SelectItem value="local_login">Claude Code CLI</SelectItem>
            <SelectItem value="api_key">API key</SelectItem>
          </SelectContent>
        </Select>
      </Box>
      <Box className="flex flex-row items-center justify-between">
        <Text className="text-sm font-medium">Claude model</Text>
        <Select
          value={model}
          disabled={disabled}
          onValueChange={(v: string) =>
            onChange({
              ...value,
              model: v as ClaudeOptions["model"],
              ...codingAgentEffort(v === "haiku" ? undefined : ((value && effortOf(value)) ?? "medium")),
            })
          }
        >
          <SelectTrigger aria-label="Claude model" size="sm" className="rounded-control">
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper" align="end">
            {["Sonnet", "Opus", "Haiku"].map((m) => (
              <SelectItem key={m} value={m.toLowerCase()}>
                {m}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Box>
      {options.efforts.length > 0 ? (
        <Box className="flex flex-row items-center justify-between">
          <Text className="text-sm font-medium">Reasoning</Text>
          <Select
            value={(value && effortOf(value)) ?? "medium"}
            disabled={disabled}
            onValueChange={(v: string) => onChange({ ...value, model, ...codingAgentEffort(Effort.parse(v)) })}
          >
            <SelectTrigger aria-label="Claude reasoning" size="sm" className="rounded-control">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" align="end">
              {effortItems(options)}
            </SelectContent>
          </Select>
        </Box>
      ) : null}
      <Text className="text-sm text-muted-foreground">
        {value?.desktopAuth === "local_login"
          ? "Desktop uses your Claude Code session for direct chat. Sign in with claude auth login on that Computer."
          : "Desktop uses your Anthropic API key from Models or Vault."}{" "}
        Instabox always uses its own ANTHROPIC_API_KEY.
      </Text>
    </Box>
  );
}

export function CodexControls({
  value,
  disabled,
  onChange,
}: {
  value?: CodexOptions;
  disabled: boolean;
  onChange: (v: CodexOptions) => void;
}) {
  const options = codexCapabilities(value?.model);
  const saved = value && effortOf(value);
  return (
    <Box className="flex flex-col gap-2">
      <Box className="flex flex-row items-center justify-between gap-2">
        <Text className="text-sm font-medium">Codex model</Text>
        <Input
          key={value?.model ?? "auto"}
          aria-label="Codex model ID"
          className="max-w-44"
          disabled={disabled}
          defaultValue={value?.model ?? ""}
          placeholder="CLI default"
          onBlur={(e: { currentTarget: { value: string } }) => {
            const model = e.currentTarget.value.trim() || undefined;
            if (model !== value?.model)
              onChange({ ...value, model, speed: codexCapabilities(model).fast ? value?.speed : undefined });
          }}
        />
      </Box>
      <Box className="flex flex-row items-center justify-between">
        <Text className="text-sm font-medium">Reasoning</Text>
        <Select
          disabled={disabled}
          value={(saved && options.levelFor(saved)) ?? "auto"}
          onValueChange={(v: string) =>
            onChange({ ...value, ...codingAgentEffort(v === "auto" ? undefined : Effort.parse(v)) })
          }
        >
          <SelectTrigger size="sm" aria-label="Codex reasoning">
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper" align="end">
            <SelectItem value="auto">CLI default</SelectItem>
            {effortItems(options)}
          </SelectContent>
        </Select>
      </Box>
      {options.fast ? (
        <SpeedControl
          label="Codex speed"
          fast={value?.speed === "fast"}
          onChange={(speed) => onChange({ ...value, speed })}
        />
      ) : null}
    </Box>
  );
}
