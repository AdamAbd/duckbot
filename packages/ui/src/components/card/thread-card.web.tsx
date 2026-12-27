import { cn } from "../../lib/cn";
import { Button } from "../ui/button";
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
    <div
      data-slot="thread-card"
      className={cn(
        "flex w-full flex-col gap-3 rounded-surface border border-border bg-card p-4 text-sm text-card-foreground",
        className,
      )}
    >
      {hasHeader ? (
        <div className="flex items-start gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            {meta ? <div className="text-muted-foreground">{meta}</div> : null}
            {title ? <div className="font-medium">{title}</div> : null}
            {description ? <div className="text-muted-foreground">{description}</div> : null}
          </div>
          {headerAside}
        </div>
      ) : null}
      {children}
      {footer ??
        (hasActions ? (
          <div className="flex items-center justify-end gap-2">
            {secondaryAction ? (
              <Button
                variant="outline"
                onClick={secondaryAction.onAction}
                disabled={secondaryAction.disabled}
                loading={secondaryAction.loading}
                loadingLabel={secondaryAction.loadingLabel}
              >
                {secondaryAction.label}
              </Button>
            ) : null}
            {primaryAction ? (
              <Button
                onClick={primaryAction.onAction}
                disabled={primaryAction.disabled}
                loading={primaryAction.loading}
                loadingLabel={primaryAction.loadingLabel}
              >
                {primaryAction.label}
              </Button>
            ) : null}
          </div>
        ) : null)}
    </div>
  );
}
