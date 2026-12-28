import type { CodexOptions, ClaudeOptions, ModelRef, ModelVendor } from "@duckbot/domain";
import { Box, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Text } from "@duckbot/ui";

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
              effort: v === "haiku" ? undefined : (value?.effort ?? "medium"),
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
      {model !== "haiku" ? (
        <Box className="flex flex-row items-center justify-between">
          <Text className="text-sm font-medium">Reasoning</Text>
          <Select
            value={value?.effort ?? "medium"}
            disabled={disabled}
            onValueChange={(v: string) => onChange({ ...value, model, effort: v as ClaudeOptions["effort"] })}
          >
            <SelectTrigger aria-label="Claude reasoning" size="sm" className="rounded-control">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" align="end">
              {["Low", "Medium", "High"].map((m) => (
                <SelectItem key={m} value={m.toLowerCase()}>
                  {m}
                </SelectItem>
              ))}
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
            if (model !== value?.model) onChange({ ...value, model });
          }}
        />
      </Box>
      <Box className="flex flex-row items-center justify-between">
        <Text className="text-sm font-medium">Reasoning</Text>
        <Select
          disabled={disabled}
          value={value?.effort ?? "auto"}
          onValueChange={(v: string) =>
            onChange({ ...value, effort: v === "auto" ? undefined : (v as CodexOptions["effort"]) })
          }
        >
          <SelectTrigger size="sm" aria-label="Codex reasoning">
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper" align="end">
            <SelectItem value="auto">CLI default</SelectItem>
            {["Low", "Medium", "High"].map((m) => (
              <SelectItem key={m} value={m.toLowerCase()}>
                {m}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Box>
    </Box>
  );
}
