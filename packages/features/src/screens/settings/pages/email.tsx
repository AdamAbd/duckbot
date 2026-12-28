import { useEmailSettings, useUpdateEmailSettings } from "@duckbot/data";
import { EmailAddressText } from "@duckbot/domain";
import { Box, Button, ListSection, Text, toast } from "@duckbot/ui";
import { useState } from "react";
import { LoadFailure } from "../../desk/load-failure";
import { TextField, errorMessage, failedToLoad } from "../parts";
import { FormDialog } from "../unsaved";

/**
 * M8 Settings > Account > Email: each Bot's address and the senders whose mail a Bot accepts.
 * The account email is always allowed. Hidden until the owner turns Email on (`EMAIL_DOMAIN`).
 */
export function EmailSection() {
  const email = useEmailSettings();
  const update = useUpdateEmailSettings();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  if (failedToLoad(email)) return <LoadFailure subject="your email settings" onRetry={() => email.refetch()} />;
  if (!email.data?.configured) return null;
  const data = email.data;
  const extra = data.allowedSenders.filter((a) => a !== data.accountEmail);
  const remove = (address: string) => {
    setRemoving(address);
    update.mutate(
      { allowedSenders: extra.filter((a) => a !== address) },
      { onError: (e) => toast.error(errorMessage(e, "Could not remove this sender. Try again.")) },
    );
  };

  return (
    <Box className="flex flex-col gap-3">
      <ListSection
        legend="Email"
        items={data.addresses.map((a) => ({
          id: `addr-${a.botId}`,
          title: a.botName,
          description: (
            <Text as="span" className="break-all text-muted-foreground">
              {a.address}
            </Text>
          ),
        }))}
      />
      <ListSection
        items={[
          {
            id: "sender-account",
            title: data.accountEmail,
            description: "Your account email. Always allowed.",
          },
          ...extra.map((address) => ({
            id: `sender-${address}`,
            title: address,
            actions: (
              <Button
                variant="outline"
                size="sm"
                disabled={update.isPending}
                loading={update.isPending && removing === address}
                loadingLabel="Removing…"
                onClick={() => remove(address)}
              >
                Remove
              </Button>
            ),
          })),
          {
            id: "sender-add",
            title: "Allowed senders",
            description: "Mail from these addresses can give your Bots work.",
            actions: (
              <Button
                variant="outline"
                size="sm"
                // Each request sends the full list, so only one can wait.
                disabled={update.isPending}
                onClick={() => {
                  setRemoving(null);
                  setAdding(true);
                }}
              >
                Add sender
              </Button>
            ),
          },
          ...(data.dailyLimitReached
            ? [{ id: "limit", title: "Daily email limit reached", description: "Bots can send again tomorrow." }]
            : []),
        ]}
      />
      {adding ? (
        <AddSenderDialog
          onClose={() => setAdding(false)}
          onAdd={async (address) => {
            await update.mutateAsync({ allowedSenders: [...extra, address] });
            setAdding(false);
          }}
        />
      ) : null}
    </Box>
  );
}

function AddSenderDialog({ onClose, onAdd }: { onClose: () => void; onAdd: (address: string) => Promise<void> }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const submit = async () => {
    if (pending) return;
    const parsed = EmailAddressText.safeParse(value);
    if (!parsed.success) {
      setError("Enter an email address.");
      return;
    }
    setPending(true);
    try {
      await onAdd(parsed.data);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPending(false);
    }
  };
  return (
    <FormDialog
      unsaved={value !== ""}
      onClose={onClose}
      title="Add sender"
      description="Your Bots accept work from this address."
      primaryAction={{ label: "Add", loading: pending, loadingLabel: "Adding…", onAction: () => void submit() }}
    >
      <TextField
        id="sender"
        label="Email"
        autoFocus
        value={value}
        error={error}
        onChange={(next) => {
          setValue(next);
          setError(null);
        }}
        onEnter={() => void submit()}
      />
    </FormDialog>
  );
}
