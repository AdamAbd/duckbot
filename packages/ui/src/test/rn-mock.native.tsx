/**
 * Test doubles for native render tests (`*.native.test.tsx`, jsdom). React Native host
 * components become DOM elements so Testing Library can query and click them:
 * View → div, Text → span, Pressable → button (`onPress` on click), TextInput → textarea.
 * `className` stays on the element, so tests can also check the Uniwind classes.
 */
import * as React from "react";

type Props = Record<string, unknown> & { children?: React.ReactNode };

function dom(tag: string, map?: (props: Props) => Props) {
  return function Host({ children, ...props }: Props) {
    const p = map ? map(props) : props;
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(p)) {
      if (
        key === "className" ||
        key === "role" ||
        key === "id" ||
        key === "style" ||
        key.startsWith("aria-") ||
        key.startsWith("data-")
      )
        out[key] = value;
      else if (key === "accessibilityLabel") out["aria-label"] = value;
      else if (
        key === "onClick" ||
        key === "onChange" ||
        key === "onBlur" ||
        key === "disabled" ||
        key === "value" ||
        key === "placeholder"
      )
        out[key] = value;
    }
    if (typeof out.style !== "object" || Array.isArray(out.style)) delete out.style;
    return React.createElement(tag, out, children as React.ReactNode);
  };
}

const press = (props: Props): Props => ({
  ...props,
  onClick: props.disabled ? undefined : (props.onPress as (() => void) | undefined),
});

export const View = dom("div");
export const Text = dom("span", (props) => ({
  ...press(props),
  "data-selectable": props.selectable ? "true" : undefined,
}));
export const Pressable = dom("button", press);
export const TouchableOpacity = Pressable;
export const ScrollView = React.forwardRef(function ScrollView(
  { children, contentContainerClassName, ...props }: Props,
  ref,
) {
  React.useImperativeHandle(ref, () => ({ scrollTo: () => {}, scrollToEnd: () => {} }));
  return dom("div")({
    ...props,
    "data-horizontal": props.horizontal ? "true" : undefined,
    children: dom("div")({ className: contentContainerClassName, children }),
  });
});
export const KeyboardAvoidingView = View;
export const Image = dom("img", (p) => ({ ...p, "aria-label": p.accessibilityLabel }));
export const ActivityIndicator = dom("span", (p) => ({ ...p, role: "progressbar" }));
export const TextInput = React.forwardRef(function TextInput(props: Props, ref) {
  React.useImperativeHandle(ref, () => ({ focus: () => {}, blur: () => {} }));
  return dom("textarea", (p) => ({
    ...p,
    disabled: p.editable === false,
    onBlur: (e: { target: { value: string } }) =>
      (p.onEndEditing as ((event: unknown) => void) | undefined)?.({ nativeEvent: { text: e.target.value } }),
    onChange: (e: { target: { value: string } }) =>
      (p.onChangeText as ((v: string) => void) | undefined)?.(e.target.value),
  }))(props);
});
export function Modal({ visible, children }: Props) {
  return visible ? <div role="dialog">{children}</div> : null;
}
export const Linking = {
  openURL: async () => true,
  addEventListener: () => ({ remove: () => {} }),
  getInitialURL: async () => null,
};
export const Platform = { OS: "android", select: <T,>(o: { android?: T; default?: T }) => o.android ?? o.default };
export const PanResponder = { create: () => ({ panHandlers: {} }) };
export const StyleSheet = { create: <T,>(s: T) => s, flatten: (s: unknown) => s, hairlineWidth: 1 };
export const Dimensions = { get: () => ({ width: 393, height: 873 }) };
export function useWindowDimensions() {
  return { width: 393, height: 873 };
}
export type GestureResponderEvent = unknown;

/** Motion stays still in tests: values are plain numbers, animations finish at once. */
class AnimatedValue {
  constructor(public value: number) {}
  setValue(v: number) {
    this.value = v;
  }
  interpolate() {
    return this;
  }
}
const animation = {
  start: (done?: (r: { finished: boolean }) => void) => done?.({ finished: true }),
  stop: () => {},
  reset: () => {},
};
export const Animated = {
  Value: AnimatedValue,
  View: dom("div"),
  Text: dom("span"),
  timing: () => animation,
  spring: () => animation,
  loop: () => animation,
  sequence: () => animation,
  parallel: () => animation,
  add: (a: unknown) => a,
  multiply: (a: unknown) => a,
};
export const Easing = {
  inOut: (e: unknown) => e,
  ease: (t: number) => t,
  linear: (t: number) => t,
  out: (e: unknown) => e,
  in: (e: unknown) => e,
};
export const AccessibilityInfo = {
  isReduceMotionEnabled: async () => true,
  announceForAccessibility: () => {},
  addEventListener: () => ({ remove: () => {} }),
};
