import * as Clipboard from "expo-clipboard";
import { CheckIcon, CopyIcon } from "lucide-react-native";
import * as React from "react";
import { ScrollView, View, type ViewProps } from "react-native";
import { Icon, Text, TextClassContext, call, cn, textChildren, type BoxProps } from "../../lib/rn";
import { Button } from "./button.native";
import type { CodeBlockLineVariant, CodeBlockProps, CodeBlockVariant } from "./code-block.types";

const VariantContext = React.createContext<CodeBlockVariant>("default");

function CodeBlock({ className, children, variant = "default", ...props }: CodeBlockProps) {
  return (
    <VariantContext.Provider value={variant}>
      <View
        className={cn(
          "relative w-full min-w-0 flex-col overflow-hidden rounded-surface border",
          variant === "destructive"
            ? "border-alpha-destructive-15 bg-alpha-destructive-10"
            : "border-alpha-foreground-5 bg-muted",
          className,
        )}
        {...(props as ViewProps)}
      >
        <TextClassContext.Provider value={variant === "destructive" ? "text-destructive" : undefined}>
          {children}
        </TextClassContext.Provider>
      </View>
    </VariantContext.Provider>
  );
}

function CodeBlockHeader({ className, children }: BoxProps) {
  return (
    <View className={cn("min-w-0 flex-row items-center gap-2 px-4 pt-4", className)}>
      {textChildren(children, "text-muted-foreground")}
    </View>
  );
}

function CodeBlockTitle({ className, children }: BoxProps) {
  return (
    <Text numberOfLines={1} className={cn("min-w-0 shrink font-medium", className)}>
      {children}
    </Text>
  );
}

function CodeBlockActions({ className, children }: BoxProps) {
  return <View className={cn("-my-1 ml-auto -mr-1.5 flex-row items-center gap-1", className)}>{children}</View>;
}

function CodeBlockCopyButton({
  className,
  value,
  onClick,
  onPress,
}: BoxProps & { value?: string; onClick?: unknown; onPress?: unknown }) {
  const [copied, setCopied] = React.useState(false);
  React.useEffect(() => {
    if (!copied) return;
    const timeout = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timeout);
  }, [copied]);
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      aria-label={copied ? "Copied" : "Copy"}
      className={className}
      onPress={(event: unknown) => {
        call(onClick, event);
        call(onPress, event);
        void Clipboard.setStringAsync(value ?? "").then(() => setCopied(true));
      }}
    >
      <Icon as={copied ? CheckIcon : CopyIcon} className="text-muted-foreground" />
    </Button>
  );
}

const NumberedContext = React.createContext<{ numbered: boolean; start: number }>({ numbered: false, start: 1 });

function CodeBlockContent({
  className,
  children,
  wrap = false,
  lineNumbers = false,
  startLine = 1,
}: BoxProps & { wrap?: boolean; lineNumbers?: boolean; startLine?: number }) {
  const lines =
    typeof children === "string"
      ? children
          .replace(/\n$/, "")
          .split("\n")
          .map((line, index) => (
            <CodeBlockLine key={index} lineNumber={lineNumbers ? startLine + index : undefined}>
              {line}
            </CodeBlockLine>
          ))
      : children;
  const body = (
    <NumberedContext.Provider value={{ numbered: lineNumbers, start: startLine }}>
      <View className={cn("min-w-full px-4 py-4", className)}>{lines}</View>
    </NumberedContext.Provider>
  );
  return wrap ? (
    body
  ) : (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} className="grow-0">
      {body}
    </ScrollView>
  );
}

const LINE: Record<CodeBlockLineVariant, string> = {
  default: "",
  added: "bg-alpha-foreground-5",
  removed: "bg-alpha-destructive-10",
  highlighted: "bg-alpha-foreground-5",
};

function CodeBlockLine({
  className,
  children,
  variant = "default",
  lineNumber,
}: BoxProps & { variant?: CodeBlockLineVariant; lineNumber?: number }) {
  const sign = variant === "added" ? "+" : variant === "removed" ? "−" : "";
  return (
    <View className={cn("relative -mx-4 flex-row gap-3 px-4", LINE[variant], className)}>
      {sign !== "" && (
        <Text
          className={cn(
            "absolute left-1 font-mono text-sm",
            variant === "removed" ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {sign}
        </Text>
      )}
      {lineNumber !== undefined && (
        <Text className="min-w-6 text-right font-mono text-muted-foreground">{lineNumber}</Text>
      )}
      <Text selectable className="font-mono leading-[22.75px]">
        {children === undefined || children === null || children === "" ? " " : children}
      </Text>
    </View>
  );
}

function CodeBlockFooter({ className, children }: BoxProps) {
  return (
    <View className={cn("min-w-0 flex-row items-center gap-2 px-4 pb-4", className)}>
      {textChildren(children, "text-muted-foreground")}
    </View>
  );
}

export {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockFooter,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
};
