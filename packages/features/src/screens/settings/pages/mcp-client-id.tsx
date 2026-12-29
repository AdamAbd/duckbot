import { usePlatform } from "@duckbot/data";
import { McpClientInput, type McpClientRequest } from "@duckbot/domain";
import { Box, Button, Icon, ListSection, Text, copyText, toast } from "@duckbot/ui";
import { ExternalLink } from "lucide-react";
import { useCallback, useState } from "react";
import { hostOf } from "../catalog";
import { MaskedField, TextField, useMaskedValue } from "../parts";

/** The request of a vendor for a client ID. `again`: the User answered one, and the server asks once more. */
export function useClientIdRequest() {
  const [state, setState] = useState<{ request: McpClientRequest; again: boolean } | null>(null);
  const ask = useCallback(
    (request: McpClientRequest) => setState((before) => ({ request, again: before !== null })),
    [],
  );
  const close = useCallback(() => setState(null), []);
  return { state, ask, close };
}

/**
 * Asks for the OAuth client that the User made at the vendor. The secret goes out one time and never
 * comes back. The link is one of Duck Bot, never one of the server.
 */
export function ClientIdForm({
  name,
  asked,
  pending,
  onSubmit,
}: {
  name: string;
  asked: ReturnType<typeof useClientIdRequest>;
  pending: boolean;
  onSubmit: (client: McpClientInput) => void;
}) {
  const platform = usePlatform();
  const masked = useMaskedValue();
  const [id, setId] = useState("");
  const [error, setError] = useState<{ id?: string; secret?: string }>({});
  /** The last request took a secret from the field. After an error the field is empty. */
  const [took, setTook] = useState(false);
  if (!asked.state) return null;
  const { request, again } = asked.state;
  const { callbackUrl, clientPage, issuer } = request;
  const submit = () => {
    if (pending) return;
    const shape = McpClientInput.shape;
    const clientId = shape.id.safeParse(id.trim());
    const typed = masked.read().trim();
    const secret = typed ? shape.secret.safeParse(typed) : undefined;
    if (!clientId.success) return setError({ id: "Enter the client ID, without spaces." });
    if (secret && !secret.success) return setError({ secret: "Enter the client secret, without spaces." });
    if (took && !secret) {
      setTook(false);
      return setError({ secret: "Paste the secret again, or continue without it." });
    }
    setError({});
    setTook(secret !== undefined);
    masked.take();
    onSubmit({ id: clientId.data, ...(secret?.data ? { secret: secret.data } : {}), issuer });
  };
  const copy = async () => {
    if (await copyText(callbackUrl)) toast.success("Callback address copied");
    else toast.error("Could not copy the address. Select it and copy it.");
  };
  return (
    <Box className="flex flex-col gap-4">
      <Box className="flex flex-col items-start gap-1">
        <Text className="text-sm font-medium">{`${name} needs a client ID`}</Text>
        <Text className="text-sm text-muted-foreground">
          {clientPage
            ? `Create an OAuth app at ${name} with the callback address below. Then copy its client ID here.`
            : `Create an OAuth app in the developer settings of ${name}, with the callback address below. Then copy its client ID here.`}
        </Text>
        {clientPage ? (
          <Button variant="link" size="sm" onClick={() => void platform.openExternal(clientPage)}>
            {`Open ${hostOf(clientPage)}`}
            <Icon as={ExternalLink} className="size-3.5" />
          </Button>
        ) : null}
      </Box>
      <ListSection
        legend="For the vendor"
        items={[
          {
            id: "callback",
            title: "Callback address",
            description: <Text className="text-sm break-all text-muted-foreground select-text">{callbackUrl}</Text>,
            actions: (
              <Button variant="outline" size="sm" aria-label="Copy callback address" onClick={() => void copy()}>
                Copy
              </Button>
            ),
          },
        ]}
      />
      <TextField
        id="mcp-client-id"
        label="Client ID"
        value={id}
        error={error.id ?? null}
        onChange={setId}
        onEnter={submit}
      />
      <MaskedField
        id="mcp-client-secret"
        label="Client secret (optional)"
        placeholder="Paste the secret"
        masked={masked}
        disabled={pending}
        error={error.secret ?? null}
        onEnter={submit}
      />
      <Text className="text-sm text-muted-foreground">
        {`Duck Bot encrypts the secret, uses it only for the sign-in at ${hostOf(issuer)}, and never shows it again.`}
      </Text>
      {again ? (
        <Text className="text-sm text-destructive">
          {`The sign-in is now at ${hostOf(issuer)}. If this is correct, enter the client ID again.`}
        </Text>
      ) : null}
      <Button
        size="sm"
        className="self-start"
        disabled={!id.trim()}
        loading={pending}
        loadingLabel="Connecting…"
        onClick={submit}
      >
        Continue
      </Button>
    </Box>
  );
}
