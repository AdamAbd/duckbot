import * as React from "react";
import { PanResponder, View, type LayoutChangeEvent } from "react-native";
import { call, cn, type BoxProps } from "../../lib/rn";

/** Radix-like: `value` / `defaultValue` arrays, `onValueChange(values)`. One or two thumbs. */
function Slider({
  className,
  value,
  defaultValue,
  onValueChange,
  onValueCommit,
  min = 0,
  max = 100,
  step = 1,
  disabled,
}: BoxProps & {
  value?: number[];
  defaultValue?: number[];
  onValueChange?: unknown;
  onValueCommit?: unknown;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
}) {
  const [inner, setInner] = React.useState<number[]>(defaultValue ?? [min]);
  const values = value ?? inner;
  const width = React.useRef(0);
  const active = React.useRef(0);
  const latest = React.useRef(values);
  latest.current = values;
  const toValue = (x: number) => {
    const raw = min + (Math.max(0, Math.min(x, width.current)) / Math.max(1, width.current)) * (max - min);
    return Math.round(raw / step) * step;
  };
  const update = (x: number) => {
    const next = [...latest.current];
    next[active.current] = toValue(x);
    setInner(next);
    call(onValueChange, next);
  };
  const responder = React.useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => !disabled,
        onMoveShouldSetPanResponder: () => !disabled,
        onPanResponderGrant: (e) => {
          const x = e.nativeEvent.locationX;
          const v = toValue(x);
          const vals = latest.current;
          active.current = vals.length > 1 && Math.abs((vals[1] ?? 0) - v) < Math.abs((vals[0] ?? 0) - v) ? 1 : 0;
          update(x);
        },
        onPanResponderMove: (e) => update(e.nativeEvent.locationX),
        onPanResponderRelease: () => call(onValueCommit, latest.current),
      }),
    [disabled, min, max, step],
  );
  const pct = (v: number) => ((v - min) / Math.max(1, max - min)) * 100;
  const lo = values.length > 1 ? pct(Math.min(...values)) : 0;
  const hi = pct(Math.max(...values));
  return (
    <View
      {...responder.panHandlers}
      onLayout={(e: LayoutChangeEvent) => (width.current = e.nativeEvent.layout.width)}
      className={cn("h-6 w-full justify-center", Boolean(disabled) && "opacity-50", className)}
    >
      <View className="h-1 w-full overflow-hidden rounded-full bg-muted">
        <View className="absolute h-full bg-primary" style={{ left: `${lo}%`, width: `${hi - lo}%` }} />
      </View>
      {values.map((v, i) => (
        <View
          key={i}
          pointerEvents="none"
          className="absolute size-4 rounded-full border border-primary bg-background"
          style={{ left: `${pct(v)}%`, marginLeft: -8 }}
        />
      ))}
    </View>
  );
}

export { Slider };
