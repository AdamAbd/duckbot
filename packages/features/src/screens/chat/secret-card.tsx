import { KeyHelp } from "../settings/key-guide";
import { ACCOUNT_ID_ERROR, CloudflareAccountId, SaveSecretInput } from "@duckbot/domain";
import { ApiError, useCancelSecretRequest, useSaveSecret, useSecretRequest } from "@duckbot/data";
import {
  Box,
  Item,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
  PLATFORM,
  RequestSecretCard,
  Skeleton,
  ThreadCard,
} from "@duckbot/ui";
import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { toast } from "@duckbot/ui";

/** One quiet saved row (Figma A4 `Model key saved`, C6 `LINEAR_API_KEY · Saved to your Vault`). */
export function SavedRow({ title, description }: { title: string; description?: string }) {
  const web = (PLATFORM as string) === "web" && description;
  return (
    <Item
      className={web ? "shadow-solid-card" : undefined}
      variant="outline"
      size={description ? "sm" : "xs"}
      data-testid="secret-saved"
    >
      {description ? null : (
        <ItemMedia>
          <Check className="size-4 text-muted-foreground" aria-hidden />
        </ItemMedia>
      )}
      <ItemContent className={web ? "gap-0" : undefined}>
        <ItemTitle className={web ? "leading-5 font-semibold" : undefined}>{title}</ItemTitle>
        {description ? (
          <ItemDescription className={web ? "leading-5" : undefined}>{description}</ItemDescription>
        ) : null}
      </ItemContent>
    </Item>
  );
}

/** Workers AI needs two values (D0102B). The card accepts a pasted value with spaces around it. */
const cleanAccountId = (text: string) => text.trim().toLowerCase();
function checkWorkersAI(value: string, accountId: string) {
  const token = value.trim();
  return {
    ...(CloudflareAccountId.safeParse(cleanAccountId(accountId)).success ? {} : { extra: ACCOUNT_ID_ERROR }),
    ...(!token
      ? { value: "Paste the API token." }
      : /\s/.test(token) || !SaveSecretInput.shape.value.safeParse(token).success
        ? { value: "Check the API token and paste it again." }
        : {}),
  };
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
  const workersAI = req.kind === "model-key" && req.vendor === "workers-ai";
  const failed = save.isError ? save.error : cancel.isError ? cancel.error : null;
  return (
    <>
      {service ? (
        <Box className="flex min-h-12 flex-col items-start justify-center md:min-h-0">
          <KeyHelp service={service} />
        </Box>
      ) : null}
      <RequestSecretCard
        meta={meta}
        title={title ?? `Add ${req.name}`}
        {...(description ? { description } : {})}
        host={req.binding.host}
        {...(workersAI ? { extraField: { label: "Account ID" }, placeholder: "API token", check: checkWorkersAI } : {})}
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
        onSave={(value, accountId) => {
          cancel.reset();
          save.mutate(
            {
              name: req.name,
              kind: req.kind,
              vendor: req.vendor,
              binding: req.binding,
              requestId: req.id,
              value: workersAI ? value.trim() : value,
              ...(workersAI ? { accountId: cleanAccountId(accountId) } : {}),
            },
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
