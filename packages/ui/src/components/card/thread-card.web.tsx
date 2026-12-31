import { cn } from "../../lib/cn";
import { Button } from "../ui/button";
import type { ActionProps } from "../../lib/types";
import type { ButtonVariant } from "../ui/button.types";
import type { CardActionsProps, ThreadCardProps } from "./thread-card.types";

function ActionButton({ action, variant }: { action: ActionProps; variant: ButtonVariant }) {
  return (
    <Button
      variant={variant}
      onClick={action.onAction}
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
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      {primaryAction ? <ActionButton action={primaryAction} variant={quiet ? "outline" : "default"} /> : null}
      {secondaryAction ? <ActionButton action={secondaryAction} variant={quiet ? "ghost" : "outline"} /> : null}
    </div>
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
    <div
      data-slot="thread-card"
      className={cn(
        "flex w-full flex-col border border-border text-sm text-card-foreground",
        framed ? "gap-0 rounded-2xl bg-subtle p-1 shadow-none" : "gap-3 rounded-surface bg-card p-4 shadow-solid-card",
        className,
      )}
    >
      {hasHeader ? (
        <div className="flex items-start gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            {meta ? <div className="text-muted-foreground">{meta}</div> : null}
            {title ? (
              <div className={titleSize === "lg" ? "text-base font-semibold" : "font-medium"}>{title}</div>
            ) : null}
            {description ? <div className="text-muted-foreground">{description}</div> : null}
          </div>
          {headerAside}
        </div>
      ) : null}
      {children}
      {footer ?? <CardActions primaryAction={primaryAction} secondaryAction={secondaryAction} quiet={quietActions} />}
    </div>
  );
}
