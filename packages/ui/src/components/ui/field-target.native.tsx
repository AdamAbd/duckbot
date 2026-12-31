import { createContext, useContext, useImperativeHandle, useRef, type ReactNode, type RefObject } from "react";
import { Platform, Pressable, TextInput, View, type TextInputProps } from "react-native";
import { cn } from "../../lib/rn";

type InputHandle = React.ComponentRef<typeof TextInput>;

/** The outer target fills the row. A flexible child would stretch vertically inside it. */
export function fieldFace(className?: string) {
  const classes = className?.split(" ");
  if (Platform.OS !== "android" || classes?.includes("h-12")) return className;
  return classes?.filter((name) => name !== "flex-1").join(" ");
}

const Target = createContext<RefObject<InputHandle | null> | null>(null);

/** Android ignores TextInput hitSlop. Only the exposed edges of this backing control receive taps. */
export function FieldTarget({
  children,
  className,
  disabled,
}: {
  children: ReactNode;
  className?: string;
  disabled?: boolean;
}) {
  const input = useRef<InputHandle>(null);
  const classes = className?.split(" ");
  if (Platform.OS !== "android" || classes?.includes("h-12")) return children;
  const compact = classes?.includes("h-8");
  return (
    <Target.Provider value={input}>
      <View
        className={cn(
          "min-h-12 justify-center",
          compact ? "-my-2" : classes?.includes("h-11") ? "-my-0.5" : "-my-1",
          classes?.includes("flex-1") && "flex-1",
        )}
      >
        <Pressable
          accessible={false}
          focusable={false}
          importantForAccessibility="no"
          disabled={disabled}
          onPress={() => input.current?.focus()}
          className="absolute inset-0"
        />
        {children}
      </View>
    </Target.Provider>
  );
}

export function FieldInput({ ref, ...props }: TextInputProps & { ref?: React.Ref<InputHandle> }) {
  const target = useContext(Target);
  const local = useRef<InputHandle>(null);
  const input = target ?? local;
  useImperativeHandle(ref, () => input.current!);
  return <TextInput ref={input} {...props} />;
}
