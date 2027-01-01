import { tokens } from "@duckbot/tokens";
import { useUniwind } from "uniwind";
import { cva } from "class-variance-authority";
import { LucideProvider } from "lucide-react-native";
import { useEffect, type ReactNode } from "react";
import { AccessibilityInfo, Platform, Pressable, View, type PressableProps } from "react-native";
import { useButtonLoading } from "../../hooks/use-button-loading";
import { TextClassContext, cn, pressHandler, textChildren } from "../../lib/rn";
import {
  ACTION_VARIANT,
  type ButtonActionProps,
  type ButtonProps,
  type ButtonSize,
  type ButtonVariant,
} from "./button.types";
import { Spinner } from "./spinner.native";

const buttonVariants = cva("shrink-0 flex-row items-center justify-center rounded-control border border-transparent", {
  variants: {
    variant: {
      default: "border-primary-border bg-primary shadow-solid-primary active:opacity-80",
      outline: "border-border bg-raised shadow-solid-raised active:bg-accent",
      secondary: "border-border bg-raised shadow-solid-raised active:bg-accent",
      ghost: "active:bg-muted",
      destructive: "border-border bg-raised shadow-solid-raised active:bg-accent",
      danger: "border-destructive bg-destructive shadow-solid-primary active:opacity-80",
      link: "",
    },
    size: {
      default: "h-8 gap-1.5 px-2.5",
      xs: "h-6 gap-1 px-2",
      sm: "min-h-7 gap-1 px-2.5",
      lg: "h-9 gap-1.5 px-2.5",
      action: "min-h-11 gap-1.5 px-3",
      icon: "size-8",
      "icon-xs": "size-6",
      "icon-sm": "size-7",
      "icon-lg": "size-9",
    },
  },
  defaultVariants: { variant: "default", size: "default" },
});

const buttonTextVariants = cva("text-sm font-medium", {
  variants: {
    variant: {
      default: "text-primary-foreground",
      outline: "text-foreground",
      secondary: "text-secondary-foreground",
      ghost: "text-foreground",
      destructive: "text-destructive",
      danger: "text-destructive-foreground",
      link: "text-primary underline",
    },
  },
  defaultVariants: { variant: "default" },
});

const ICON_TOKEN = {
  default: "primaryForeground",
  outline: "foreground",
  secondary: "secondaryForeground",
  ghost: "foreground",
  destructive: "destructive",
  danger: "destructiveForeground",
  link: "primary",
} as const satisfies Record<ButtonVariant, keyof typeof tokens.color.light>;
const ICON_SIZE: Partial<Record<ButtonSize, number>> = { xs: 12, "icon-xs": 12, sm: 14, "icon-sm": 14 };

const RAISED = new Set<ButtonVariant>(["outline", "secondary", "destructive"]);

/** Visible height. The touch area is 48 dp high, and also 48 dp wide for an icon button. */
const HEIGHT: Record<ButtonSize, number> = {
  xs: 24,
  "icon-xs": 24,
  sm: 28,
  "icon-sm": 28,
  default: 32,
  icon: 32,
  lg: 36,
  "icon-lg": 36,
  action: 44,
};
function touchArea(size: ButtonSize, roundIcon: boolean) {
  const extra = (48 - (roundIcon ? 44 : HEIGHT[size])) / 2;
  // Short labels such as Undo also need space at the sides.
  const side = size.startsWith("icon") ? extra : 8;
  return { top: extra, bottom: extra, left: side, right: side };
}

/** The hidden label at rest keeps the button from getting narrower while it waits. */
function LabelStack({ rest, waiting }: { rest: ReactNode; waiting: ReactNode }) {
  const row = "flex-row items-center justify-center gap-1.5";
  return (
    <View className="shrink items-center justify-center">
      <View className={row}>{waiting}</View>
      <View aria-hidden className={cn(row, "h-0 overflow-hidden opacity-0")}>
        {rest}
      </View>
    </View>
  );
}

/** Same variants, sizes and Loading state as web. Accepts `onClick` (shared screens) and `onPress`. */
function Button({
  className,
  roundIcon = false,
  variant = "default",
  size = "default",
  children,
  disabled,
  loading,
  loadingLabel,
  onClick,
  onPress,
  ...props
}: ButtonProps & { roundIcon?: boolean }) {
  const { showing, press } = useButtonLoading(loading);
  const label = showing && loadingLabel ? loadingLabel : props["aria-label"];
  const dimmed = disabled && !loading;
  const grey = dimmed && size === "action";
  const run = pressHandler({ onClick, onPress });
  const icon = size.startsWith("icon");
  const announced = showing ? (loadingLabel ?? "Loading") : null;
  useEffect(() => {
    // A live region works only on Android.
    if (announced && Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(announced);
  }, [announced]);
  const { theme } = useUniwind();
  const colors = theme === "dark" ? tokens.color.dark : tokens.color.light;
  const iconColor = colors[ICON_TOKEN[variant]];
  // The fill stays behind Loading. Disabled actions use the flat track instead.
  const backgroundImage =
    variant === "default"
      ? `linear-gradient(to bottom, ${colors.primaryTop}, ${colors.primary})`
      : variant === "danger"
        ? "linear-gradient(to bottom, rgba(255,255,255,0.14), rgba(255,255,255,0))"
        : undefined;
  const spinner = <Spinner color={iconColor} />;
  let content = textChildren(children);
  if (icon) content = showing ? spinner : content;
  else if (showing && loadingLabel)
    content = (
      <LabelStack
        rest={content}
        waiting={
          <>
            {spinner}
            {textChildren(loadingLabel)}
          </>
        }
      />
    );
  else if (showing)
    content = (
      <>
        {spinner}
        {content}
      </>
    );
  return (
    <TextClassContext.Provider
      value={cn(
        buttonTextVariants({ variant }),
        roundIcon && "size-5",
        size === "action" && "shrink text-center",
        grey && "text-muted-foreground",
      )}
    >
      <LucideProvider size={roundIcon ? 20 : (ICON_SIZE[size] ?? 16)} color={iconColor} strokeWidth={2}>
        <Pressable
          role="button"
          disabled={disabled || loading}
          onPress={run ? (event) => void press(() => run(event)) : undefined}
          hitSlop={touchArea(size, roundIcon)}
          style={backgroundImage && !grey ? { backgroundImage } : undefined}
          className={cn(
            buttonVariants({ variant, size }),
            variant === "link" && "px-0",
            roundIcon && "size-11 rounded-full",
            props["aria-pressed"] === true && RAISED.has(variant) && "bg-accent shadow-none",
            dimmed && (grey ? "border-transparent bg-track shadow-none" : "opacity-50"),
            className,
          )}
          {...(typeof props["aria-pressed"] === "boolean" ? { "aria-selected": props["aria-pressed"] } : {})}
          {...(props as PressableProps)}
          aria-label={label}
          {...(loading === undefined ? {} : { "aria-busy": loading, accessibilityLiveRegion: "polite" as const })}
        >
          {content}
        </Pressable>
      </LucideProvider>
    </TextClassContext.Provider>
  );
}

/** The 44 px button of dialogs and mobile sheets. */
function ButtonAction({ tone = "primary", ...props }: ButtonActionProps) {
  return <Button variant={ACTION_VARIANT[tone]} size="action" {...props} />;
}

export { Button, ButtonAction, buttonTextVariants, buttonVariants };
