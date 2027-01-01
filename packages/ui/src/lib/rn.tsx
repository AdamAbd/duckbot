/**
 * Shared helpers for `.native.tsx` components (React Native + Uniwind). Web files never import this.
 * Class names stay static strings so the Uniwind scanner keeps them (docs/architecture/monorepo.md).
 */
import { tokens } from "@duckbot/tokens";
import { cn as baseCn } from "./cn";
import type { LucideIcon, LucideProps } from "lucide-react-native";
import * as React from "react";
import {
  Text as RNText,
  View,
  type GestureResponderEvent,
  type TextProps as RNTextProps,
  type ViewProps,
} from "react-native";
import { SafeAreaView as RNSafeAreaView } from "react-native-safe-area-context";
import { useUniwind, withUniwind } from "uniwind";

const ROUNDED = /^rounded(?:-(t|b|l|r|s|e|tl|tr|bl|br|ss|se|es|ee))?(?:-(.+))?$/;

/**
 * `cn` plus one native fix: tailwind-merge does not know the radius tokens (`rounded-surface`,
 * `rounded-control`, `rounded-bubble`), so `cn("rounded-surface", "rounded-none")` kept both and
 * Uniwind applied the token (bordered list rows and attachment chips drew the wrong radius on
 * device). The last radius per side wins, like every other utility.
 */
export function cn(...inputs: Parameters<typeof baseCn>): string {
  const merged = baseCn(...inputs);
  if (!merged.includes("rounded")) return merged;
  const classes = merged.split(" ");
  const seen = new Set<string>();
  const keep: string[] = [];
  for (let i = classes.length - 1; i >= 0; i--) {
    const c = classes[i]!;
    const m = ROUNDED.exec(c);
    // Variant classes (`active:rounded-…`) never match: the pattern is anchored at `rounded`.
    if (m) {
      const side = m[1] ?? "all";
      if (seen.has(side)) continue;
      seen.add(side);
    }
    keep.push(c);
  }
  return keep.reverse().join(" ");
}

/**
 * `SafeAreaView` with `className`. Uniwind styles only `react-native` components by itself; a
 * third-party view without `withUniwind` silently drops its classes (no `flex-1`, no background).
 */
export const SafeAreaView = withUniwind(RNSafeAreaView);

/** Classes that a parent (Button, Badge, Toggle) gives to every nested `Text` and `Icon`. */
export const TextClassContext = React.createContext<string | undefined>(undefined);

export type TextProps = RNTextProps & { className?: string };

/** Body text: Geist 14/20, foreground. Parents add classes through `TextClassContext`. */
export function Text({ className, ...props }: TextProps) {
  const inherited = React.useContext(TextClassContext);
  return <RNText className={cn("font-sans text-sm text-foreground", inherited, className)} {...props} />;
}

/** Wraps string and number children in `Text`; leaves elements as they are. */
export function textChildren(children: React.ReactNode, className?: string): React.ReactNode {
  if (typeof children === "string" || typeof children === "number") {
    return <Text className={className}>{children}</Text>;
  }
  if (Array.isArray(children)) {
    if (children.every((c) => typeof c === "string" || typeof c === "number")) {
      return <Text className={className}>{children.join("")}</Text>;
    }
    // Mixed (icon + label): wrap each loose string so React Native never sees raw text in a View.
    return React.Children.map(children, (c) =>
      typeof c === "string" || typeof c === "number" ? <Text className={className}>{c}</Text> : c,
    );
  }
  return children;
}

function IconImpl({ as: Component, filled, ...props }: LucideProps & { as: LucideIcon; filled?: boolean | undefined }) {
  // `className` gives the color, so the fill is known only here.
  return <Component {...props} {...(filled && props.color ? { fill: props.color } : {})} />;
}

const StyledIcon = withUniwind(IconImpl, {
  size: { fromClassName: "className", styleProperty: "width" },
  color: { fromClassName: "className", styleProperty: "color" },
});

export interface IconProps extends LucideProps {
  as: LucideIcon;
  className?: string;
  /** Fills the shape with the icon color. */
  filled?: boolean | undefined;
}

/** Lucide icon with `className` colour and size (default 16, foreground, 1.5 px stroke like web). */
export function Icon({ as, className, strokeWidth = 2, ...props }: IconProps) {
  const inherited = React.useContext(TextClassContext);
  return (
    <StyledIcon
      as={as}
      strokeWidth={strokeWidth}
      className={cn("size-4 text-foreground", inherited, className)}
      {...props}
    />
  );
}

/** Any event handler from a shared contract (web passes DOM events, native passes RN events). */
export type AnyHandler = (...args: never[]) => unknown;

/** Web-style press props that shared screens may pass (`onClick`) next to React Native `onPress`. */
export interface PressProps {
  onPress?: AnyHandler | undefined;
  onClick?: AnyHandler | undefined;
}

export function pressHandler({ onPress, onClick }: PressProps) {
  if (!onPress && !onClick) return undefined;
  return (event: GestureResponderEvent) => {
    (onPress as ((e: unknown) => void) | undefined)?.(event);
    (onClick as ((e: unknown) => void) | undefined)?.(event);
  };
}

/** Calls a contract handler with one value (`onChange(event)` on web shape). */
export function call(handler: unknown, ...args: unknown[]): void {
  if (typeof handler === "function") (handler as (...a: unknown[]) => void)(...args);
}

/** `aria-invalid` of a contract: a boolean, or the text `true`. */
export function isInvalid(props: Record<string, unknown>): boolean {
  return String(props["aria-invalid"]) === "true";
}

/** `{ target: { value } }` for web-style `onChange` handlers on native inputs. */
export function changeEvent(value: string) {
  return { target: { value }, currentTarget: { value } };
}

/** Decodes a `data:image/svg+xml,` URI (Figma assets in `assets/*.gen.ts`) to SVG markup. */
export function svgFromDataUri(uri: string): string {
  const comma = uri.indexOf(",");
  const body = comma >= 0 ? uri.slice(comma + 1) : uri;
  return uri.slice(0, comma).endsWith(";base64") ? atob(body) : decodeURIComponent(body);
}

/** Light theme colours from @duckbot/tokens (dark is M8). For props that need a value, not a class. */
export { tokens };
export const COLOR = tokens.color.light;

export function usePlaceholderColor() {
  const { theme } = useUniwind();
  return theme === "dark" ? tokens.color.dark.mutedForeground : tokens.color.light.mutedForeground;
}

/** Props every simple native box accepts: contract props pass through to the `View`. */
export interface BoxProps {
  className?: string;
  children?: React.ReactNode;
  [prop: string]: unknown;
}

/**
 * A `View` with fixed classes. `textClass` styles string children and nested `Text` (CSS-like
 * inheritance through `TextClassContext`). Web-only props (`data-*`, `aria-*`) are dropped by RN.
 */
export function createBox(base: string, textClass?: string) {
  function Box({ className, children, ...props }: BoxProps) {
    const content = textChildren(children);
    return (
      <View className={cn(base, className)} {...(props as ViewProps)}>
        {textClass === undefined ? (
          content
        ) : (
          <TextClassContext.Provider value={textClass}>{content}</TextClassContext.Provider>
        )}
      </View>
    );
  }
  return Box;
}

/** A `Text` with fixed classes (titles, descriptions, labels). */
export function createText(base: string) {
  function StyledText({ className, children, ...props }: BoxProps) {
    return (
      <Text className={cn(base, className)} {...(props as RNTextProps)}>
        {children}
      </Text>
    );
  }
  return StyledText;
}

const svgCache = new Map<string, string>();

/** Cached `svgFromDataUri` (asset strings are large; decode each once). */
export function svgXml(uri: string): string {
  let xml = svgCache.get(uri);
  if (xml === undefined) {
    xml = svgFromDataUri(uri);
    svgCache.set(uri, xml);
  }
  return xml;
}

/**
 * Android autofill for text fields. On by default; device test builds turn it off with
 * `EXPO_PUBLIC_NO_AUTOFILL=1` (the system Autofill window takes focus and can show saved accounts).
 */
export const AUTOFILL: "auto" | "no" = process.env.EXPO_PUBLIC_NO_AUTOFILL === "1" ? "no" : "auto";
/** Spread last on a `TextInput`: with autofill off, an `autoComplete` hint must not turn it back on. */
export const NO_AUTOFILL: { autoComplete?: "off" } = AUTOFILL === "no" ? { autoComplete: "off" } : {};
