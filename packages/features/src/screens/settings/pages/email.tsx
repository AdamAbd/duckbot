import { SettingsSkeleton } from "../settings-skeleton";
import { botCharacter } from "../../bots/contacts";
import { useBots, useEmailSettings, useUpdateEmailSettings } from "@duckbot/data";
import { EmailAddressText } from "@duckbot/domain";
import { Box, Button, ListSection, Text, toast } from "@duckbot/ui";
import type { SettingsPageProps } from "../settings-tab";
import { useEffect, useState } from "react";
import { LoadFailure } from "../../desk/load-failure";
import { CopyEmail, EmailService } from "./email-service";
import { Plus, Mail } from "lucide-react";
import { DuckAvatar, Icon } from "@duckbot/ui";
import { TextField, errorMessage, failedToLoad } from "../parts";
import { FormDialog } from "../unsaved";

export function EmailSection({ open, params }: SettingsPageProps) {
  const bots = useBots();
  const email = useEmailSettings();
  const update = useUpdateEmailSettings();
  const adding = params["add"] === "sender";
  const setup = params["show"] === "setup";
  const verified = email.data?.connection?.status === "verified";
  useEffect(() => {
    if (setup && verified) open({}, { replace: true });
  }, [open, setup, verified]);
  const [removing, setRemoving] = useState<string | null>(null);
  if (failedToLoad(email)) return <LoadFailure subject="your email settings" onRetry={() => email.refetch()} />;
  if (!email.data)
    return (
      <Box role="progressbar" aria-label="Loading" className="flex flex-col gap-5">
        <SettingsSkeleton
          sections={[
            { id: "service", rows: 1 },
            { id: "bots", rows: 3 },
            { id: "senders", rows: 2 },
          ]}
        />
      </Box>
    );
  const data = email.data;
  const extra = data.allowedSenders.filter((a) => a !== data.accountEmail);
  const remove = (address: string) => {
    setRemoving(address);
    update.mutate(
      { allowedSenders: extra.filter((a) => a !== address) },
      { onError: (e) => toast.error(errorMessage(e, "Could not remove this sender. Try again.")) },
    );
  };

  const pending = data.connection?.status === "waiting" || data.connection?.status === "failed";
  const service = (
    <EmailService
      connection={data.connection}
      adding={params["add"] === "resend"}
      open={open}
      reload={async () => {
        const next = await email.refetch();
        const state = next.data?.connection?.status;
        open(state === "waiting" || state === "failed" ? { show: "setup" } : {}, { replace: true });
      }}
    />
  );
  if (setup && pending) return <Box className="flex flex-col gap-5">{service}</Box>;
  return (
    <Box className="flex flex-col gap-5">
      {pending ? (
        <ListSection
          items={[
            {
              id: "setup",
              title: "Set up email",
              description:
                data.connection?.status === "failed"
                  ? "Verification failed. Check the records and try again."
                  : data.connection?.domain,
              onSelect: () => open({ show: "setup" }),
              chevron: true,
            },
          ]}
        />
      ) : (
        service
      )}
      {data.addresses.length ? (
        <ListSection
          legend="Bot addresses"
          items={data.addresses.map((a) => {
            const bot = bots.data?.find((item) => item.id === a.botId);
            return {
              media: bot ? <DuckAvatar character={botCharacter(bot)} size={32} /> : undefined,
              id: `addr-${a.botId}`,
              title: a.botName,
              actions: <CopyEmail name={a.address} value={a.address} />,
              description: (
                <Text as="span" className="break-all text-muted-foreground">
                  {a.address}
                </Text>
              ),
            };
          })}
        />
      ) : null}
      <ListSection
        legend="Who can email your Bots"
        action={
          <Button
            size="icon-sm"
            variant="outline"
            aria-label="Add a sender"
            disabled={update.isPending}
            onClick={() => {
              setRemoving(null);
              open({ add: "sender" });
            }}
          >
            <Icon as={Plus} />
          </Button>
        }
        items={[
          {
            id: "sender-account",
            media: <Icon as={Mail} />,
            title: data.accountEmail,
            description: "Your account email. Always allowed.",
          },
          ...extra.map((address) => ({
            id: `sender-${address}`,
            title: address,
            media: <Icon as={Mail} />,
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
          ...(data.dailyLimitReached
            ? [{ id: "limit", title: "Daily email limit reached", description: "Bots can send again tomorrow." }]
            : []),
        ]}
      />
      {adding ? (
        <AddSenderDialog
          onClose={() => open({}, { replace: true })}
          onAdd={async (address) => {
            await update.mutateAsync({ allowedSenders: [...extra, address] });
            open({}, { replace: true });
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
      title="Add a sender"
      description="This person can give work to your Bots by email."
      primaryAction={{ label: "Add", loading: pending, loadingLabel: "Adding…", onAction: () => void submit() }}
    >
      <TextField
        id="sender"
        label="Email address"
        placeholder="sam@example.com"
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
