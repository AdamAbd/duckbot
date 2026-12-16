import type { CodexOptions, ClaudeOptions, Effort, ModelRef, ModelVendor, VendorEntry } from "@duckbot/domain";
import { CodingAgent, CODING_AGENT_LABELS, EFFORT_LABELS, Effort as EffortSchema } from "@duckbot/domain";
import {
  Box,
  Input,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
  Text,
} from "@duckbot/ui";
import { Fragment } from "react";
import { MODEL_LOGOS, modelLabel, vendorLabel } from "./catalog";
import { Logo } from "./parts";

/** `vendor::model` — Select values must be strings. */
export function encodeModel(ref: ModelRef): string {
  return `${ref.vendor}::${ref.model}`;
}

export function decodeModel(value: string): ModelRef | null {
  const i = value.indexOf("::");
  if (i <= 0) return null;
  return { vendor: value.slice(0, i) as ModelVendor, model: value.slice(i + 2) };
}

/** Special picker values: use the global default (Bot Brain) or leave the slot empty. */
export const DEFAULT_VALUE = "__default";
export const NONE_VALUE = "__none";

export function ModelPicker({
  label,
  value,
  vendors,
  onChange,
  emptyOption,
  agent,
  onAgent,
  disabled,
}: {
  /** Accessible name, for example `Main model`. */
  label: string;
  value: ModelRef | null;
  vendors: VendorEntry[];
  onChange: (value: ModelRef | null) => void;
  /** Adds a first option that means "no own value": `Same as main`, `None`, or `Default`. */
  emptyOption?: { value: typeof DEFAULT_VALUE | typeof NONE_VALUE; label: string };
  agent?: CodingAgent;
  onAgent?: (agent: CodingAgent) => void;
  disabled?: boolean;
}) {
  const current = agent ? "agent:" + agent : value ? encodeModel(value) : (emptyOption?.value ?? "");
  // Keep the current model listed even when its vendor turned it off.
  const listed = new Set(vendors.flatMap((v) => v.models.filter((m) => m.enabled).map((m) => `${v.vendor}::${m.id}`)));
  return (
    <Select
      value={current}
      disabled={disabled}
      onValueChange={(v: string) => {
        if (v.startsWith("agent:") && onAgent) onAgent(CodingAgent.parse(v.slice(6)));
        else onChange(v === DEFAULT_VALUE || v === NONE_VALUE ? null : decodeModel(v));
      }}
    >
      <SelectTrigger size="sm" aria-label={label} className="rounded-control">
        <SelectValue placeholder="Choose a model">
          {agent ? (
            CODING_AGENT_LABELS[agent]
          ) : value ? (
            <Box className="flex flex-row items-center gap-1.5">
              <Logo app={MODEL_LOGOS[value.vendor] ?? null} name={vendorLabel(value.vendor)} />
              <Text as="span">{modelLabel(value.model)}</Text>
            </Box>
          ) : (
            emptyOption?.label
          )}
        </SelectValue>
      </SelectTrigger>
      <SelectContent position="popper" align="end" className="min-w-64">
        {emptyOption ? (
          <>
            <SelectItem value={emptyOption.value}>{emptyOption.label}</SelectItem>
            <SelectSeparator />
          </>
        ) : null}
        {onAgent ? (
          <SelectGroup>
            <SelectLabel>Coding Agents</SelectLabel>
            {CodingAgent.options.map((a) => (
              <SelectItem key={a} value={"agent:" + a}>
                {CODING_AGENT_LABELS[a]}
              </SelectItem>
            ))}
            <SelectSeparator />
          </SelectGroup>
        ) : null}
        {!agent && value && !listed.has(current) ? (
          <SelectItem value={current}>{modelLabel(value.model)}</SelectItem>
        ) : null}
        {vendors.map((v, i) => {
          const models = v.models.filter((m) => m.enabled);
          if (models.length === 0) return null;
          return (
            <Fragment key={v.vendor}>
              {i > 0 ? <SelectSeparator /> : null}
              <SelectGroup>
                <SelectLabel>{v.label}</SelectLabel>
                {models.map((m) => (
                  <SelectItem key={m.id} value={`${v.vendor}::${m.id}`} disabled={!v.hasKey}>
                    <Logo app={MODEL_LOGOS[v.vendor] ?? null} name={v.label} />
                    {v.hasKey ? modelLabel(m.id) : `${modelLabel(m.id)} · Key missing`}
                  </SelectItem>
                ))}
              </SelectGroup>
            </Fragment>
          );
        })}
      </SelectContent>
    </Select>
  );
}

export function EffortSelect({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: Effort;
  onChange: (value: Effort) => void;
  disabled?: boolean;
}) {
  return (
    <Select value={value} onValueChange={(v: string) => onChange(v as Effort)} disabled={disabled}>
      <SelectTrigger size="sm" aria-label={label} className="rounded-control">
        <SelectValue>{EFFORT_LABELS[value]}</SelectValue>
      </SelectTrigger>
      <SelectContent position="popper" align="end">
        {EffortSchema.options.map((e) => (
          <SelectItem key={e} value={e}>
            {EFFORT_LABELS[e]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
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
