import { View } from "react-native";
import { TextClassContext, cn, textChildren } from "../../lib/rn";
import { Button } from "../ui/button.native";
import type { ActionProps } from "../../lib/types";
import type { ButtonVariant } from "../ui/button.types";
import type { CardActionsProps, ThreadCardProps } from "./thread-card.types";

function ActionButton({ action, variant }: { action: ActionProps; variant: ButtonVariant }) {
  return (
    <Button
      variant={variant}
      onPress={action.onAction}
      disabled={action.disabled}
      loading={action.loading}
      loadingLabel={action.loadingLabel}
    >
      {action.label}
    </Button>
  );
}

/** The buttons of a card in chat or on Desk. */
export function CardActions({ primaryAction, secondaryAction, quiet = false, className }: CardActionsProps) {
  if (!primaryAction && !secondaryAction) return null;
  return (
    <View className={cn("flex-row flex-wrap items-center gap-2", className)}>
      {primaryAction ? <ActionButton action={primaryAction} variant={quiet ? "outline" : "default"} /> : null}
      {secondaryAction ? <ActionButton action={secondaryAction} variant={quiet ? "ghost" : "outline"} /> : null}
    </View>
  );
}

/** In-thread card frame shared by Approval, Request Secret, Plan, Error, Choice List and Form cards. */
export function ThreadCard({
  framed = false,
  title,
  description,
  meta,
  children,
  secondaryAction,
  primaryAction,
  quietActions,
  titleSize = "default",
  footer,
  headerAside,
  className,
}: ThreadCardProps) {
  const hasHeader = Boolean(title ?? description ?? meta ?? headerAside);
  return (
    <View
      className={cn(
        "w-full flex-col border border-border",
        framed ? "gap-0 rounded-2xl bg-subtle p-1 shadow-none" : "gap-3 rounded-surface bg-card p-4 shadow-solid-card",
        className,
      )}
    >
      {hasHeader ? (
        <View className="flex-row items-start gap-3">
          <View className="min-w-0 flex-1 flex-col gap-1">
            {meta ? textChildren(meta, "text-muted-foreground") : null}
            {title
              ? textChildren(
                  title,
                  cn("text-card-foreground", titleSize === "lg" ? "text-base font-semibold" : "font-medium"),
                )
              : null}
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
      {footer ?? <CardActions primaryAction={primaryAction} secondaryAction={secondaryAction} quiet={quietActions} />}
    </View>
  );
}
