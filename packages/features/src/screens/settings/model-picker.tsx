import type { Effort, ModelRef, ModelVendor, VendorEntry } from "@duckbot/domain";
import { EFFORT_LABELS, Effort as EffortSchema } from "@duckbot/domain";
import {
  Box,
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
  disabled,
}: {
  /** Accessible name, for example `Main model`. */
  label: string;
  value: ModelRef | null;
  vendors: VendorEntry[];
  onChange: (value: ModelRef | null) => void;
  /** Adds a first option that means "no own value": `Same as main`, `None`, or `Default`. */
  emptyOption?: { value: typeof DEFAULT_VALUE | typeof NONE_VALUE; label: string };
  disabled?: boolean;
}) {
  const current = value ? encodeModel(value) : (emptyOption?.value ?? "");
  // Keep the current model listed even when its vendor turned it off.
  const listed = new Set(vendors.flatMap((v) => v.models.filter((m) => m.enabled).map((m) => `${v.vendor}::${m.id}`)));
  return (
    <Select
      value={current}
      disabled={disabled}
      onValueChange={(v: string) => onChange(v === DEFAULT_VALUE || v === NONE_VALUE ? null : decodeModel(v))}
    >
      <SelectTrigger size="sm" aria-label={label} className="rounded-control">
        <SelectValue placeholder="Choose a model">
          {value ? (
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
        {value && !listed.has(current) ? <SelectItem value={current}>{modelLabel(value.model)}</SelectItem> : null}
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
