import { cn } from "../../lib/cn";
import { Bell } from "lucide-react";
import { BrandMark } from "../brand/brand";
import type { ActionProps } from "../../lib/types";
import { DuckAvatar } from "../brand/duck-avatar";
import { Button } from "../ui/button";
import type { BrowserPermissionPromptProps, NotificationKind, NotificationPreviewProps } from "./notification.types";

const DEFAULT_ACTIONS = {
  "approval-needed": ["Deny", "Approve"],
  "secret-needed": ["Open"],
  "missed-run": ["Skip", "Run now"],
  "run-started": ["Stop"],
} as const satisfies Record<NotificationKind, readonly string[]>;

function Actions({ actions }: { actions: ActionProps[] }) {
  if (actions.length === 0) return null;
  const single = actions.length === 1;
  return (
    <div className="flex justify-end gap-2">
      {actions.slice(0, 2).map((a, i) => (
        <Button
          key={a.label}
          variant={i === 0 && !single ? "outline" : a.label === "Stop" ? "outline" : "default"}
          onClick={a.onAction}
          disabled={a.disabled}
          loading={a.loading}
          loadingLabel={a.loadingLabel}
        >
          {a.label}
        </Button>
      ))}
    </div>
  );
}

export function NotificationPreview({
  surface,
  kind,
  bot,
  character,
  body,
  time = "now",
  actions,
  className,
}: NotificationPreviewProps) {
  const resolved =
    surface === "desktop-native" || (kind === "run-started" && surface !== "desktop-native-phase-2")
      ? []
      : (actions ?? DEFAULT_ACTIONS[kind].map((label) => ({ label })));
  const frame = cn(
    "flex w-mobile-content max-w-full flex-col gap-3 rounded-surface border border-border bg-card p-4 text-sm shadow-lg",
    className,
  );
  if (surface === "mobile-push") {
    return (
      <div data-slot="notification" data-surface={surface} className={frame}>
        <div className="flex items-center gap-2 text-muted-foreground">
          <DuckAvatar character={character} size={16} />
          <span className="flex-1">Duck Bot</span>
          <span>{time}</span>
        </div>
        <div className="flex flex-col gap-0.5">
          <span className="font-medium">{bot}</span>
          <span>{body}</span>
        </div>
        <Actions actions={resolved} />
      </div>
    );
  }
  return (
    <div data-slot="notification" data-surface={surface} className={frame}>
      <div className="flex items-start gap-3">
        <BrandMark size={32} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex items-center gap-2">
            <span className="flex-1 truncate font-medium">{bot}</span>
            <span className="text-muted-foreground">{time}</span>
          </div>
          {surface === "web-push" ? <span className="text-muted-foreground">Chrome · duckbot.app</span> : null}
          <span>{body}</span>
        </div>
      </div>
      <Actions actions={resolved} />
    </div>
  );
}

export function BrowserPermissionPrompt({
  origin = "duckbot.app",
  onBlock,
  onAllow,
  className,
}: BrowserPermissionPromptProps) {
  return (
    <div
      data-slot="browser-permission-prompt"
      className={cn(
        "flex w-popover flex-col gap-3 rounded-surface border border-border bg-card p-4 text-sm shadow-lg",
        className,
      )}
    >
      <p className="text-muted-foreground">{origin} wants to</p>
      <p className="flex items-center gap-2">
        <Bell className="size-4" aria-hidden />
        Show notifications
      </p>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onBlock}>
          Block
        </Button>
        <Button onClick={onAllow}>Allow</Button>
      </div>
    </div>
  );
}
