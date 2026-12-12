import * as React from "react";
import { View, type ViewProps } from "react-native";
import { TextClassContext, cn, createBox, textChildren, type BoxProps } from "../../lib/rn";
import type { MessageProps } from "./message.types";

const AlignContext = React.createContext<"start" | "end">("start");

const MessageGroup = createBox("min-w-0 flex-col gap-2");

function Message({ className, children, align = "start", ...props }: MessageProps & { align?: "start" | "end" }) {
  return (
    <AlignContext.Provider value={align}>
      <View
        className={cn("relative w-full min-w-0 gap-2", align === "end" ? "flex-row-reverse" : "flex-row", className)}
        {...(props as ViewProps)}
      >
        {children}
      </View>
    </AlignContext.Provider>
  );
}

const MessageAvatar = createBox(
  "min-w-8 shrink-0 items-center justify-center self-end overflow-hidden rounded-full bg-muted",
);

function MessageContent({ className, children, ...props }: BoxProps) {
  const align = React.useContext(AlignContext);
  return (
    <View
      className={cn(
        "w-full min-w-0 flex-1 flex-col gap-2.5",
        align === "end" ? "items-end" : "items-stretch",
        className,
      )}
      {...(props as ViewProps)}
    >
      {textChildren(children)}
    </View>
  );
}

function MessageRow({ className, children, ...props }: BoxProps) {
  const align = React.useContext(AlignContext);
  return (
    <View
      className={cn("max-w-full min-w-0 flex-row items-center px-3", align === "end" ? "justify-end" : "", className)}
      {...(props as ViewProps)}
    >
      <TextClassContext.Provider value="font-medium text-muted-foreground">
        {textChildren(children)}
      </TextClassContext.Provider>
    </View>
  );
}

const MessageHeader = MessageRow;
const MessageFooter = MessageRow;

export { Message, MessageAvatar, MessageContent, MessageFooter, MessageGroup, MessageHeader };
