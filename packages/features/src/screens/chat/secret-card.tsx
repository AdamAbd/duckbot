import { KeyHelp } from "../settings/key-guide";
import { ApiError, queryKeys, useSaveSecret, useSecretRequest } from "@duckbot/data";
import { Item, ItemContent, ItemDescription, ItemMedia, ItemTitle, RequestSecretCard, Skeleton } from "@duckbot/ui";
import { useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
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
 * React state, chat messages, Memory, or logs.
 */
export function SecretRequestBlock({
  requestId,
  title,
  description,
  savedTitle,
  onSaved,
}: {
  requestId: string;
  title?: string;
  description?: string;
  /** Compact saved row (onboarding). Default: the Secret name with `Saved to your Vault`. */
  savedTitle?: string;
  onSaved?: () => void;
}) {
  const qc = useQueryClient();
  const request = useSecretRequest(requestId);
  const save = useSaveSecret();
  const req = request.data;
  if (!req) return request.isPending ? <Skeleton className="h-24 w-full rounded-surface" /> : null;
  if (req.status === "saved") {
    return savedTitle ? (
      <SavedRow title={savedTitle} />
    ) : (
      <SavedRow title={req.name} description="Saved to your Vault" />
    );
  }
  if (req.status === "cancelled") return <SavedRow title={req.name} description="Not added" />;
  const service = req.kind === "composio-key" ? "composio" : req.kind === "instabox-key" ? "instabox" : req.vendor;
  return (
    <>
      {service ? <KeyHelp service={service} /> : null}
      <RequestSecretCard
        title={title ?? `Add ${req.name}`}
        {...(description ? { description } : {})}
        status={save.isPending ? "saving" : save.isError ? "error" : "idle"}
        {...(save.isError
          ? {
              message:
                save.error instanceof ApiError && save.error.status < 500
                  ? save.error.message
                  : "Couldn't save. Try again.",
            }
          : {})}
        onSave={(value) =>
          save.mutate(
            { name: req.name, kind: req.kind, vendor: req.vendor, binding: req.binding, value, requestId: req.id },
            {
              onSuccess: async () => {
                await qc.invalidateQueries({ queryKey: queryKeys.secretRequest(req.id) });
                if (!savedTitle) toast("Saved to your Vault");
                onSaved?.();
              },
            },
          )
        }
      />
    </>
  );
}
