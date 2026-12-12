import * as React from "react";
import { call, type BoxProps } from "../../lib/rn";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "./select.native";

interface OptionData {
  value: string;
  label: React.ReactNode;
  disabled?: boolean;
}

function collect(children: React.ReactNode): OptionData[] {
  const out: OptionData[] = [];
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement<{ value?: string; children?: React.ReactNode; disabled?: boolean }>(child)) return;
    if (child.type === NativeSelectOption) {
      out.push({ value: String(child.props.value ?? ""), label: child.props.children, disabled: child.props.disabled });
    } else if (child.type === NativeSelectOptGroup) {
      out.push(...collect(child.props.children));
    }
  });
  return out;
}

/** `<select>` on web; on native the same options open in the Select menu. */
function NativeSelect({
  className,
  children,
  value,
  defaultValue,
  onChange,
  onValueChange,
  size,
}: BoxProps & {
  value?: string;
  defaultValue?: string;
  onChange?: unknown;
  onValueChange?: unknown;
  size?: "default" | "sm";
}) {
  const options = collect(children);
  return (
    <Select
      value={value}
      defaultValue={defaultValue}
      onValueChange={(v: string) => {
        call(onValueChange, v);
        call(onChange, { target: { value: v } });
      }}
    >
      <SelectTrigger className={className} size={size}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {options.map((o) =>
            o.value === "" && !o.label ? null : (
              <SelectItem key={o.value} value={o.value} disabled={o.disabled}>
                {o.label}
              </SelectItem>
            ),
          )}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
function NativeSelectOption(_props: BoxProps & { value?: string; disabled?: boolean }) {
  return null;
}
function NativeSelectOptGroup({ label }: BoxProps & { label?: string }) {
  return label ? <SelectLabel>{label}</SelectLabel> : null;
}

export { NativeSelect, NativeSelectOptGroup, NativeSelectOption };
