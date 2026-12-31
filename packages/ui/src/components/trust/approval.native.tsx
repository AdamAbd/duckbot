import { Check, X } from "lucide-react-native";
import { Pressable, View } from "react-native";
import { Icon, Text, cn } from "../../lib/rn";
import { CardActions, ThreadCard } from "../card/thread-card.native";
import { Badge } from "../ui/badge.native";
import { Button } from "../ui/button.native";
import { Spinner } from "../ui/spinner.native";
import type {
  ApprovalCardProps,
  ApprovalDetailsProps,
  ApprovalPendingProps,
  ApprovalResultProps,
  ApprovalStatus,
  DockedApprovalProps,
} from "./approval.types";

const EXPIRED_DESCRIPTION = "No answer in 24 hours, so the action did not run.";

function Sending({ status }: { status: ApprovalStatus }) {
  return (
    <View role="status" className="flex-row items-center gap-2">
      <Spinner className="size-4" />
      <Text className="text-muted-foreground">{status === "denying" ? "Denying…" : "Approving…"}</Text>
    </View>
  );
}

/** Status line of an Approval that waits for the User. The same words on each screen. */
export function ApprovalPending({ detail, className }: ApprovalPendingProps) {
  return (
    <Text className={cn("text-xs font-semibold text-warning", className)}>
      {["Needs your Approval", detail].filter(Boolean).join(" · ")}
    </Text>
  );
}

/** Every value of a request, never cut. The same rows in chat and on Desk. */
export function ApprovalDetails({ details }: ApprovalDetailsProps) {
  if (details.length === 0) return null;
  return (
    <View className="flex-col gap-1 rounded-surface border border-border bg-raised p-3 shadow-solid-raised">
      {details.map((d, i) =>
        d.code ? (
          <View key={`${i}:${d.label}`} className="flex-col gap-1">
            <Text className="text-muted-foreground">{d.label}:</Text>
            <Text selectable className="font-mono text-foreground">
              {d.value}
            </Text>
          </View>
        ) : (
          <Text key={`${i}:${d.label}`} className={i === 0 ? "text-foreground" : "text-muted-foreground"}>
            {d.label}: {d.value}
          </Text>
        ),
      )}
    </View>
  );
}

/**
 * Approval request rendered from server data: what, where it goes, `Approve` and `Deny`.
 * It never shows itself approved: after a tap the parent sets `approving`/`denying` and,
 * once `ApprovalStore` answers, replaces the card with `ApprovalResult`.
 */
export function ApprovalCard({
  title,
  icon,
  description,
  details,
  status,
  expiredDescription = EXPIRED_DESCRIPTION,
  error,
  onApprove,
  onDeny,
  className,
}: ApprovalCardProps) {
  const expired = status === "expired";
  const busy = status === "approving" || status === "denying";
  return (
    <ThreadCard className={cn("gap-0 rounded-2xl bg-subtle p-1 shadow-none", className)}>
      <View className="flex flex-col gap-1 px-3 pt-2.5 pb-3">
        <View className="flex flex-row items-center gap-2">
          {icon}
          <Text className="min-w-0 flex-1 font-semibold">{title}</Text>
          {status === "pending" ? <ApprovalPending /> : null}
          {expired ? <Badge variant="secondary">Expired</Badge> : null}
        </View>
        <Text className="text-muted-foreground">{expired ? expiredDescription : description}</Text>
      </View>
      {details ? <ApprovalDetails details={details} /> : null}
      {error && !expired ? (
        <Text role="alert" className="px-3 pt-2 text-destructive">
          {error}
        </Text>
      ) : null}
      {busy ? (
        <View className="p-2">
          <Sending status={status} />
        </View>
      ) : null}
      {!expired && !busy ? (
        <CardActions
          className="p-2"
          primaryAction={{ label: "Approve", onAction: onApprove }}
          secondaryAction={{ label: "Deny", onAction: onDeny }}
        />
      ) : null}
    </ThreadCard>
  );
}

/** What an Approval Card turns into once the server answered: one muted line. */
export function ApprovalResult({ result, label, className }: ApprovalResultProps) {
  return (
    <View className={cn("min-h-5 flex-row items-start gap-1.5", className)}>
      <Icon as={result === "approved" ? Check : X} className="mt-0.5 shrink-0 text-muted-foreground" />
      <Text className="min-w-0 flex-1 text-muted-foreground">
        {label ?? (result === "approved" ? "You approved" : "You denied")}
      </Text>
    </View>
  );
}

/** Docks above the Composer when a pending Approval is out of view. Oldest item only. */
export function DockedApproval({
  meta,
  title,
  description,
  status = "pending",
  error,
  onShow,
  onApprove,
  onDeny,
  className,
}: DockedApprovalProps) {
  const busy = status === "approving" || status === "denying";
  return (
    <View
      className={cn(
        "w-full flex-row items-center gap-3 rounded-surface border border-border bg-card shadow-solid-card p-4",
        className,
      )}
    >
      <View className="min-w-0 flex-1 flex-col">
        {busy ? null : <ApprovalPending detail={meta} />}
        <Pressable role="button" onPress={onShow} className="self-start">
          <Text numberOfLines={1} className="font-medium">
            {title}
          </Text>
        </Pressable>
        <Text numberOfLines={1} className="text-muted-foreground">
          {description}
        </Text>
        {onApprove && onShow ? (
          <Pressable role="button" onPress={onShow} className="self-start">
            <Text className="text-muted-foreground underline">Show all values</Text>
          </Pressable>
        ) : null}
        {error ? (
          <Text role="alert" className="text-destructive">
            {error}
          </Text>
        ) : null}
      </View>
      {busy ? (
        <Sending status={status} />
      ) : (
        <View className="shrink-0 flex-row gap-2">
          {onApprove ? <Button onPress={onApprove}>Approve</Button> : <Button onPress={onShow}>Show</Button>}
          <Button variant="outline" onPress={onDeny}>
            Deny
          </Button>
        </View>
      )}
    </View>
  );
}
