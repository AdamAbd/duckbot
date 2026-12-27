import { useEmailSettings, useUpdateEmailSettings } from "@duckbot/data";
import { EmailAddressText } from "@duckbot/domain";
import {
  Box,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldError,
  FieldLabel,
  Input,
  ListSection,
  Text,
  toast,
} from "@duckbot/ui";
import { useState } from "react";
import { errorMessage, submitOnEnter } from "../parts";

/**
 * M8 Settings > Account > Email: each Bot's address and the senders whose mail a Bot accepts.
 * The account email is always allowed. Hidden until the owner turns Email on (`EMAIL_DOMAIN`).
 */
export function EmailSection() {
  const email = useEmailSettings();
  const update = useUpdateEmailSettings();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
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
    // A request that started cannot stop, so the dialog waits for its answer.
    <Dialog open onOpenChange={(open: boolean) => (open || pending ? undefined : onClose())}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Add sender</DialogTitle>
          <DialogDescription>Your Bots accept work from this address.</DialogDescription>
        </DialogHeader>
        <Box className="flex flex-col gap-4">
          <Field data-invalid={error ? true : undefined}>
            <FieldLabel htmlFor="sender">Email</FieldLabel>
            <Input
              id="sender"
              autoFocus
              value={value}
              onChange={(e: { target: { value: string } }) => {
                setValue(e.target.value);
                setError(null);
              }}
              {...submitOnEnter(() => void submit())}
            />
            {error ? <FieldError>{error}</FieldError> : null}
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={() => void submit()} loading={pending} loadingLabel="Adding…">
              Add
            </Button>
          </DialogFooter>
        </Box>
      </DialogContent>
    </Dialog>
  );
}
