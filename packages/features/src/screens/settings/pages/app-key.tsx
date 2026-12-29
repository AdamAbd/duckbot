import { useAddMcpServer, usePlatform, useSecrets } from "@duckbot/data";
import { McpAppKeyInput, type AppCatalogItem, type McpServerInfo } from "@duckbot/domain";
import { Button, ListSection } from "@duckbot/ui";
import { useRef, useState } from "react";
import { KeyDialog } from "../key-guide";
import { errorMessage } from "../parts";

/**
 * Asks for the key of the User for one App. The server tests the key before it saves it, so an error here
 * means that nothing changed. A Secret that is in Vault for the same host is used only after a click.
 */
export function AppKeyDialog({
  app,
  appKey,
  server,
  add: isMore = false,
  several = false,
  onClose,
  onConnected,
}: {
  app: AppCatalogItem;
  appKey: { page: string; host: string };
  /** The connection that gets a new key. */
  server: McpServerInfo | undefined;
  /** Another account of the App. */
  add?: boolean;
  /** The App has more than one account, so the request says which one gets the key. */
  several?: boolean;
  onClose: () => void;
  onConnected: (server: string) => void;
}) {
  const platform = usePlatform();
  const secrets = useSecrets();
  const add = useAddMcpServer();
  const [invalid, setInvalid] = useState(false);
  const busy = useRef(false);
  const saved = (secrets.data ?? []).filter(
    (s) => s.available && (s.kind === "app" || s.kind === "tool") && s.binding.host === appKey.host,
  );
  const send = async (key: McpAppKeyInput) => {
    if (busy.current) return;
    busy.current = true;
    setInvalid(false);
    try {
      const answer = await add.mutateAsync({
        app: app.toolkit,
        signIn: platform.kind === "web" ? "web" : "app",
        key,
        ...(isMore ? { add: true as const } : {}),
        ...(server && several ? { server: server.id } : {}),
      });
      onClose();
      if ("status" in answer && !server) onConnected(answer.id);
    } catch {
      // The field shows the error of the mutation.
    } finally {
      busy.current = false;
    }
  };
  const missing = server?.status === "needs-sign-in";
  let title = `Connect ${app.name}`;
  let submitLabel = "Connect";
  if (server) {
    title = missing ? `Add the ${app.name} key` : `Replace the ${app.name} key`;
    submitLabel = missing ? "Add" : "Replace";
  }
  let error = add.error ? errorMessage(add.error) : null;
  if (invalid) error = "Enter the key, without spaces.";
  return (
    <KeyDialog
      service={{ name: app.name, page: appKey.page }}
      onClose={onClose}
      title={title}
      description="Duck Bot tests your key and saves it in Vault. Bots never see it."
      submitLabel={submitLabel}
      submittingLabel="Checking your key…"
      label={`${app.name} key`}
      placeholder="Paste your key"
      pending={add.isPending}
      error={error}
      onSubmit={(value) => {
        const key = McpAppKeyInput.safeParse({ value: value.trim() });
        if (key.success) void send(key.data);
        else setInvalid(true);
      }}
    >
      {saved.length > 0 ? (
        <ListSection
          legend="In your Vault"
          items={saved.map((s) => ({
            id: s.id,
            title: s.name,
            description: s.hint,
            actions: (
              <Button
                variant="outline"
                size="sm"
                aria-label={`Use ${s.name}`}
                disabled={add.isPending}
                onClick={() => void send({ secret: s.name })}
              >
                Use
              </Button>
            ),
          }))}
        />
      ) : null}
    </KeyDialog>
  );
}
