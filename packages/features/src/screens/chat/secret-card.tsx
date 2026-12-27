import { KeyHelp } from "../settings/key-guide";
import { ApiError, useCancelSecretRequest, useSaveSecret, useSecretRequest } from "@duckbot/data";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
  RequestSecretCard,
  Skeleton,
  ThreadCard,
} from "@duckbot/ui";
import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { toast } from "@duckbot/ui";

/** One quiet saved row (Figma A4 `Model key saved`, C6 `LINEAR_API_KEY · Saved to your Vault`). */
export function SavedRow({ title, description }: { title: string; description?: string }) {
  return (
    <Item variant="outline" size={description ? "sm" : "xs"} data-testid="secret-saved">
      {description ? null : (
        <ItemMedia>
          <Check className="size-4 text-muted-foreground" aria-hidden />
        </ItemMedia>
      )}
      <ItemContent>
        <ItemTitle>{title}</ItemTitle>
        {description ? <ItemDescription>{description}</ItemDescription> : null}
      </ItemContent>
    </Item>
  );
}

/**
 * Masked `request_secret` card (lane C5/C6, onboarding A3/A5). The value goes once from the
 * input straight to `POST /api/vault/secrets` with the card's `requestId`; it never enters
 * React state, chat messages, Memory, or logs. The name, the host, and the status come only from
 * the server record, never from Model text.
 */
export function SecretRequestBlock({
  requestId,
  meta,
  title,
  description,
  savedTitle,
  poll,
  onAnswered,
}: {
  requestId: string;
  /** Desk: the header of a Desk card. */
  meta?: ReactNode;
  title?: string;
  description?: string;
  /** Compact saved row (onboarding). Default: the Secret name with `Saved to your Vault`. */
  savedTitle?: string;
  /** Desk has no Bot socket: look for an answer from another Surface. */
  poll?: boolean;
  /** After Save or `Not now`, when the server confirmed it. */
  onAnswered?: () => void;
}) {
  const request = useSecretRequest(requestId, { poll });
  const save = useSaveSecret();
  const cancel = useCancelSecretRequest();
  const req = request.data;
  if (!req) {
    // `isPaused`: the device is offline, so the request does not start.
    return request.isError || request.isPaused ? (
      <ThreadCard
        meta={meta}
        title="Could not load this Secret request"
        secondaryAction={{ label: "Try again", onAction: () => void request.refetch() }}
      />
    ) : (
      <Skeleton className="h-24 w-full rounded-surface" />
    );
  }
  if (req.status === "saved") {
    return savedTitle ? (
      <SavedRow title={savedTitle} />
    ) : (
      <SavedRow title={req.name} description="Saved to your Vault" />
    );
  }
  if (req.status === "cancelled") return <SavedRow title={req.name} description="Not added" />;
  const service = req.kind === "composio-key" ? "composio" : req.kind === "instabox-key" ? "instabox" : req.vendor;
  const failed = save.isError ? save.error : cancel.isError ? cancel.error : null;
  return (
    <>
      {service ? <KeyHelp service={service} /> : null}
      <RequestSecretCard
        meta={meta}
        title={title ?? `Add ${req.name}`}
        {...(description ? { description } : {})}
        host={req.binding.host}
        status={save.isPending ? "saving" : cancel.isPending ? "cancelling" : failed ? "error" : "idle"}
        {...(failed
          ? {
              message:
                failed instanceof ApiError && failed.status < 500
                  ? failed.message
                  : save.isError
                    ? "Couldn't save. Paste the key and try again."
                    : "Couldn't cancel. Try again.",
            }
          : {})}
        onCancel={() => {
          save.reset();
          cancel.mutate(req.id, { onSuccess: onAnswered });
        }}
        onSave={(value) => {
          cancel.reset();
          save.mutate(
            { name: req.name, kind: req.kind, vendor: req.vendor, binding: req.binding, value, requestId: req.id },
            {
              onSuccess: () => {
                if (!savedTitle) toast("Saved to your Vault");
                onAnswered?.();
              },
            },
          );
        }}
      />
    </>
  );
}
