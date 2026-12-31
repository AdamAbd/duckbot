import * as React from "react";
import { Pressable, View } from "react-native";
import { TextClassContext, call, cn, textChildren, type BoxProps } from "../../lib/rn";

const TabsContext = React.createContext<{ value: string; setValue: (v: string) => void; variant: "default" | "line" }>({
  value: "",
  setValue: () => {},
  variant: "default",
});

function Tabs({
  className,
  value,
  defaultValue,
  onValueChange,
  children,
}: BoxProps & {
  value?: string;
  defaultValue?: string;
  onValueChange?: unknown;
  orientation?: "horizontal" | "vertical";
}) {
  const [inner, setInner] = React.useState(defaultValue ?? "");
  const current = typeof value === "string" ? value : inner;
  const ctx = React.useMemo(
    () => ({
      value: current,
      setValue: (v: string) => {
        setInner(v);
        call(onValueChange, v);
      },
      variant: "default" as const,
    }),
    [current, onValueChange],
  );
  return (
    <TabsContext.Provider value={ctx}>
      <View className={cn("gap-2", className)}>{children}</View>
    </TabsContext.Provider>
  );
}

/** Pill segmented control (`control` radius, grey track). */
function TabsList({ className, children, variant = "default" }: BoxProps & { variant?: "default" | "line" }) {
  const parent = React.useContext(TabsContext);
  return (
    <TabsContext.Provider value={{ ...parent, variant }}>
      <View
        role="tablist"
        className={cn(
          "min-h-12 flex-row items-center self-start px-[3px] py-[11px]",
          variant === "line" && "gap-1",
          className,
        )}
      >
        {variant === "default" ? (
          <View
            pointerEvents="none"
            className="absolute inset-x-0 inset-y-2 rounded-control bg-track shadow-solid-inset"
          />
        ) : null}
        {children}
      </View>
    </TabsContext.Provider>
  );
}

function TabsTrigger({ className, children, value, disabled }: BoxProps & { value: string; disabled?: boolean }) {
  const { value: current, setValue, variant } = React.useContext(TabsContext);
  const active = current === value;
  return (
    <TextClassContext.Provider value={cn("text-sm font-medium", active ? "text-foreground" : "text-muted-foreground")}>
      <Pressable
        role="tab"
        aria-selected={active}
        disabled={Boolean(disabled)}
        onPress={() => setValue(value)}
        // 26 px in the track, 48 dp for the finger.
        hitSlop={{ top: 11, bottom: 11 }}
        className={cn(
          "min-h-[26px] min-w-12 flex-row items-center justify-center gap-1.5 rounded-control border border-transparent px-2.5",
          active && variant === "default" && "border-border bg-raised-active shadow-solid-raised",
          active && variant === "line" && "border-b-foreground",
          Boolean(disabled) && "opacity-50",
          className,
        )}
      >
        {textChildren(children)}
      </Pressable>
    </TextClassContext.Provider>
  );
}

function TabsContent({ className, children, value }: BoxProps & { value: string }) {
  const { value: current } = React.useContext(TabsContext);
  if (current !== value) return null;
  return <View className={cn("flex-1", className)}>{textChildren(children)}</View>;
}

export { Tabs, TabsList, TabsTrigger, TabsContent };
