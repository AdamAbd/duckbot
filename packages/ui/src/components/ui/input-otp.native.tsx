import { Minus } from "lucide-react-native";
import * as React from "react";
import { Pressable, TextInput, View } from "react-native";
import { AUTOFILL, COLOR, Text, call, cn, type BoxProps } from "../../lib/rn";

interface OtpState {
  value: string;
  focused: boolean;
  maxLength: number;
  focus: () => void;
}
const OtpContext = React.createContext<OtpState>({ value: "", focused: false, maxLength: 6, focus: () => {} });

/** One hidden `TextInput` drives the slots (same API as `input-otp` on web). */
function InputOTP({
  className,
  containerClassName,
  children,
  maxLength = 6,
  stripSeparators = false,
  value,
  defaultValue,
  onChange,
  onComplete,
  disabled,
  ...props
}: BoxProps & {
  containerClassName?: string;
  maxLength?: number;
  stripSeparators?: boolean;
  value?: string;
  defaultValue?: string;
  onChange?: unknown;
  onComplete?: unknown;
  disabled?: boolean;
}) {
  const ref = React.useRef<React.ComponentRef<typeof TextInput>>(null);
  const [inner, setInner] = React.useState(defaultValue ?? "");
  const [focused, setFocused] = React.useState(false);
  const current = typeof value === "string" ? value : inner;
  const pattern = typeof props.pattern === "string" ? new RegExp(props.pattern) : null;
  const state = React.useMemo(
    () => ({ value: current, focused, maxLength, focus: () => ref.current?.focus() }),
    [current, focused, maxLength],
  );
  return (
    <OtpContext.Provider value={state}>
      <Pressable
        disabled={Boolean(disabled)}
        onPress={state.focus}
        className={cn("min-h-12 flex-row items-center gap-2", containerClassName, Boolean(disabled) && "opacity-50")}
      >
        {children}
        <TextInput
          importantForAutofill={AUTOFILL}
          accessibilityLabel={typeof props["aria-label"] === "string" ? props["aria-label"] : undefined}
          ref={ref}
          value={current}
          editable={!disabled}
          maxLength={stripSeparators ? maxLength + 1 : maxLength}
          autoFocus={Boolean(props.autoFocus)}
          onSubmitEditing={() => call(props.onSubmitEditing)}
          autoCapitalize="characters"
          autoCorrect={false}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChangeText={(raw) => {
            const text = stripSeparators ? raw.replace(/[\s-]/g, "").slice(0, maxLength) : raw;
            const next = pattern ? Array.from(text, (c) => (pattern.test(c) ? c : "")).join("") : text;
            setInner(next);
            call(onChange, next);
            if (next.length === maxLength) call(onComplete, next);
          }}
          className={cn("absolute inset-0 opacity-0", className)}
          caretHidden
        />
      </Pressable>
    </OtpContext.Provider>
  );
}

/** Slots in a group share borders; the first and last get the pill ends. */
function InputOTPGroup({ className, children }: BoxProps) {
  const list = React.Children.toArray(children).filter(React.isValidElement);
  return (
    <View className={cn("flex-row items-center", className)}>
      {list.map((child, i) =>
        React.cloneElement(child as React.ReactElement<{ edge?: string }>, {
          edge: list.length === 1 ? "both" : i === 0 ? "first" : i === list.length - 1 ? "last" : "middle",
        }),
      )}
    </View>
  );
}

function InputOTPSlot({ className, index, edge = "middle" }: BoxProps & { index: number; edge?: string }) {
  const { value, focused, maxLength } = React.useContext(OtpContext);
  const char = value[index];
  const active = focused && index === Math.min(value.length, maxLength - 1);
  return (
    <View
      className={cn(
        "size-9 items-center justify-center border-y border-r border-input",
        (edge === "first" || edge === "both") && "rounded-l-control border-l",
        (edge === "last" || edge === "both") && "rounded-r-control",
        active && "border-ring",
        className,
      )}
    >
      {char ? <Text className="font-medium">{char}</Text> : active ? <View className="h-4 w-px bg-foreground" /> : null}
    </View>
  );
}

function InputOTPSeparator() {
  return (
    <View role="separator" className="items-center">
      <Minus size={16} color={COLOR.mutedForeground} />
    </View>
  );
}

export { InputOTP, InputOTPGroup, InputOTPSlot, InputOTPSeparator };
