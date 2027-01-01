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
        (tag === "textarea" && key === "ref") ||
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
        key === "onPointerDown" ||
        key === "onContextMenu" ||
        key === "onSelect" ||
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

/** A right click stands for press and hold. */
const press = (props: Props): Props => ({
  ...props,
  onPointerDown: props.disabled ? undefined : props.onPressIn,
  onContextMenu: props.disabled ? undefined : (props.onLongPress as (() => void) | undefined),
  onClick: props.disabled ? undefined : (props.onPress as (() => void) | undefined),
});

const Host = dom("div");
/** jsdom has no layout, so each view measures the same. */
const layout = { measureInWindow: (done: (...rect: number[]) => void) => done(16, 100, 200, 60) };
export function View({ ref, ...props }: Props) {
  React.useImperativeHandle(ref as React.Ref<typeof layout>, () => layout);
  return <Host {...props} />;
}
export const Text = dom("span", (props) => ({
  ...press(props),
  "data-selectable": props.selectable ? "true" : undefined,
}));
export const Pressable = dom("button", (props) => ({
  ...press(props),
  // React Native gives aria-label priority over accessibilityLabel.
  accessibilityLabel: props["aria-label"] ?? props.accessibilityLabel,
}));
export const TouchableOpacity = Pressable;
/** The width of a view with pages: jsdom has no layout. */
export const PAGE_WIDTH = 390;
export const ScrollView = React.forwardRef(function ScrollView(
  { children, contentContainerClassName, ...props }: Props,
  ref,
) {
  const paging = Boolean(props.pagingEnabled);
  const pager = React.useRef<HTMLDivElement>(null);
  const onLayout = props.onLayout as ((event: unknown) => void) | undefined;
  React.useImperativeHandle(ref, () => ({
    scrollTo: ({ x }: { x?: number }) => {
      if (paging && pager.current && x !== undefined) pager.current.scrollLeft = x;
    },
    scrollToEnd: () => {},
  }));
  React.useLayoutEffect(() => {
    if (paging) onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width: PAGE_WIDTH, height: 600 } } });
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- one layout, when it mounts
  }, []);
  const content = dom("div")({ className: contentContainerClassName, children });
  if (paging)
    return (
      <div
        ref={pager}
        className={props.className as string}
        data-horizontal="true"
        data-testid="pager"
        onScroll={(e) =>
          ((props.onScroll ?? props.onMomentumScrollEnd) as ((event: unknown) => void) | undefined)?.({
            nativeEvent: { contentOffset: { x: e.currentTarget.scrollLeft, y: 0 } },
          })
        }
      >
        {content}
      </div>
    );
  return dom("div")({
    ...props,
    "data-horizontal": props.horizontal ? "true" : undefined,
    children: content,
  });
});
export const FlatList = (props: Props) => {
  const { data, renderItem, keyExtractor, ListEmptyComponent } = props as unknown as {
    data: unknown[];
    renderItem: (row: { item: unknown }) => React.ReactNode;
    keyExtractor: (item: unknown) => string;
    ListEmptyComponent?: React.ReactNode;
  };
  if (data.length === 0) return <>{ListEmptyComponent}</>;
  return data.map((item) => <React.Fragment key={keyExtractor(item)}>{renderItem({ item })}</React.Fragment>);
};
export const KeyboardAvoidingView = dom("div", ({ enabled, ...props }) => ({
  ...props,
  "data-avoids-keyboard": enabled !== false,
}));
export const Image = dom("img", (p) => ({ ...p, "aria-label": p.accessibilityLabel }));
export const ActivityIndicator = dom("span", (p) => ({ ...p, role: "progressbar" }));
export const TextInput = React.forwardRef(function TextInput(props: Props, ref) {
  return dom("textarea", (p) => ({
    ...p,
    ref,
    disabled: p.editable === false,
    onSelect: (e: { target: { selectionStart: number; selectionEnd: number } }) =>
      (p.onSelectionChange as ((event: unknown) => void) | undefined)?.({
        nativeEvent: { selection: { start: e.target.selectionStart, end: e.target.selectionEnd } },
      }),
    onBlur: (e: { target: { value: string } }) =>
      (p.onEndEditing as ((event: unknown) => void) | undefined)?.({ nativeEvent: { text: e.target.value } }),
    onChange: (e: { target: { value: string } }) =>
      (p.onChangeText as ((v: string) => void) | undefined)?.(e.target.value),
  }))(props);
});
/** Focus stands for the native show event. Escape stands for Android Back. */
export function Modal({ visible, children, onRequestClose, onShow }: Props) {
  if (!visible) return null;
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    (onRequestClose as (() => void) | undefined)?.();
  };
  return (
    <div role="dialog" onKeyDown={onKeyDown} onFocus={onShow as (() => void) | undefined}>
      {children}
    </div>
  );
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
