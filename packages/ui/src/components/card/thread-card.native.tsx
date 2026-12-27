import { View } from "react-native";
import { TextClassContext, cn, textChildren } from "../../lib/rn";
import { Button } from "../ui/button.native";
import type { ThreadCardProps } from "./thread-card.types";

/** In-thread card frame shared by Approval, Request Secret, Plan, Error, Choice List and Form cards. */
export function ThreadCard({
  title,
  description,
  meta,
  children,
  secondaryAction,
  primaryAction,
  footer,
  headerAside,
  className,
}: ThreadCardProps) {
  const hasHeader = Boolean(title ?? description ?? meta ?? headerAside);
  const hasActions = Boolean(secondaryAction ?? primaryAction);
  return (
    <View className={cn("w-full flex-col gap-3 rounded-surface border border-border bg-card p-4", className)}>
      {hasHeader ? (
        <View className="flex-row items-start gap-3">
          <View className="min-w-0 flex-1 flex-col gap-1">
            {meta ? textChildren(meta, "text-muted-foreground") : null}
            {title ? textChildren(title, "font-medium text-card-foreground") : null}
            {description ? (
              <TextClassContext.Provider value="text-muted-foreground">
                {textChildren(description)}
              </TextClassContext.Provider>
            ) : null}
          </View>
          {headerAside}
        </View>
      ) : null}
      {textChildren(children)}
      {footer ??
        (hasActions ? (
          <View className="flex-row items-center justify-end gap-2">
            {secondaryAction ? (
              <Button
                variant="outline"
                onPress={secondaryAction.onAction}
                disabled={secondaryAction.disabled}
                loading={secondaryAction.loading}
                loadingLabel={secondaryAction.loadingLabel}
              >
                {secondaryAction.label}
              </Button>
            ) : null}
            {primaryAction ? (
              <Button
                onPress={primaryAction.onAction}
                disabled={primaryAction.disabled}
                loading={primaryAction.loading}
                loadingLabel={primaryAction.loadingLabel}
              >
                {primaryAction.label}
              </Button>
            ) : null}
          </View>
        ) : null)}
    </View>
  );
}
