import { useApiClient, usePlatform } from "@duckbot/data";
import { receiveRecord, EmailDomain, type EmailConnection, type ConnectEmail } from "@duckbot/domain";
import { AppLogo, Box, Button, copyText, Icon, ListSection, Text, toast, useIsMobile } from "@duckbot/ui";
import { Check, CircleCheck, Clock, Copy, ExternalLink, Info } from "lucide-react";
import type { SettingsPageProps } from "../settings-tab";
import { useState } from "react";
import { ConfirmDialog, errorMessage, MaskedField, TextField, useMaskedValue } from "../parts";
import { FormDialog } from "../unsaved";

export function CopyEmail({ name, value }: { name: string; value: string }) {
  return (
    <Button
      variant="outline"
      size="icon-sm"
      aria-label={"Copy " + name}
      onClick={async () => {
        if (await copyText(value)) toast.success("Copied");
        else toast.error("Could not copy. Try again.");
      }}
    >
      <Icon as={Copy} />
    </Button>
  );
}

function Services({ connect }: { connect: () => void }) {
  const mobile = useIsMobile();
  return (
    <>
      <Text className="text-sm text-muted-foreground">
        Give your Bots their own email addresses. Connect a service to use your domain.
      </Text>
      <Box className={mobile ? "flex flex-col gap-3" : "flex flex-row items-start gap-3"}>
        {["Cloudflare Email", "Resend"].map((name, index) => {
          const first = index === 0;
          const lines = first
            ? [
                "Duck Bot adds the records for you",
                "Receiving is unlimited",
                "Needs a domain on Cloudflare",
                "Needs a paid plan to email anyone",
              ]
            : ["Works with any domain", "You add the records yourself", "Received email uses your limit too"];
          return (
            <Box
              key={name}
              className={
                "flex flex-col gap-3 rounded-surface border border-border p-4 " + (mobile ? "" : "min-w-0 flex-1")
              }
            >
              <Box className="flex flex-row items-center gap-2.5">
                {first ? <AppLogo app="cloudflare" size={20} /> : <AppLogo app="resend" size={20} />}
                <Text className="flex-1 text-sm font-medium">{name}</Text>
                {first ? (
                  <Text className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">Recommended</Text>
                ) : null}
              </Box>
              <Box className="flex flex-col gap-1.5">
                {lines.map((line, i) => (
                  <Box key={line} className="flex flex-row items-center gap-2">
                    <Icon as={i < (first ? 2 : 1) ? Check : Info} className="size-4 text-muted-foreground" />
                    <Text className="flex-1 text-sm text-muted-foreground">{line}</Text>
                  </Box>
                ))}
              </Box>
              <Button
                disabled={first}
                aria-label={"Connect " + name}
                variant={first ? "default" : "outline"}
                size="sm"
                onClick={first ? undefined : connect}
              >
                Connect
              </Button>
            </Box>
          );
        })}
      </Box>
    </>
  );
}

export function EmailService({
  connection,
  reload,
  adding,
  open,
}: {
  connection?: EmailConnection;
  reload: () => Promise<unknown>;
  adding: boolean;
  open: SettingsPageProps["open"];
}) {
  const api = useApiClient();
  const platform = usePlatform();
  const masked = useMaskedValue();
  const [domain, setDomain] = useState("");
  const [step, setStep] = useState<"domain" | "key">("domain");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [leaving, setLeaving] = useState(false);
  const mobile = useIsMobile();
  const change = async (input: ConnectEmail) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await api.changeEmailConnection(input);
      setStep("domain");
      await reload();
    } catch (e) {
      const message = errorMessage(e, "Could not connect to Resend. Try again.");
      if (input.action === "connect") setError(message);
      else toast.error(message);
    } finally {
      setBusy(false);
    }
  };
  const submit = () => {
    const parsed = EmailDomain.safeParse(domain);
    if (!parsed.success) return setError("Enter a domain such as mail.example.com.");
    if (step === "domain") {
      setError("");
      setStep("key");
      return;
    }
    const key = masked.take();
    if (!key) return setError("Enter a Full access key.");
    void change({ action: "connect", domain: parsed.data, key });
  };
  if (!connection || connection.status === "disconnected")
    return (
      <>
        {connection ? <Text>Resend is disconnected. Your Bots cannot send email.</Text> : null}
        <Services
          connect={() => {
            open({ add: "resend" });
            setError("");
          }}
        />
        {adding ? (
          <FormDialog
            title="Connect Resend"
            description={
              step === "key" ? "Duck Bot keeps the key in your Vault." : "Use a subdomain to keep your inbox separate."
            }
            unsaved={masked.typed || !!domain}
            onClose={() => {
              masked.take();
              setStep("domain");
              setDomain("");
            }}
            primaryAction={{ label: "Continue", loading: busy, loadingLabel: "Connecting…", onAction: submit }}
          >
            {step === "key" ? (
              <>
                <MaskedField
                  id="resend-key"
                  label="Full access key"
                  placeholder="re_••••••••••••••••"
                  masked={masked}
                  autoFocus
                  disabled={busy}
                  onEnter={submit}
                  error={error}
                />
                {error ? null : (
                  <Text className="text-sm text-muted-foreground">
                    Full access lets Bots read the email they receive.
                  </Text>
                )}
                <Button
                  variant="link"
                  size="sm"
                  className="self-start px-0"
                  onClick={() => void platform.openExternal("https://resend.com/api-keys")}
                >
                  Make a key at Resend
                  <Icon as={ExternalLink} className="size-3.5" />
                </Button>
              </>
            ) : (
              <TextField
                id="email-domain"
                label="Subdomain or domain"
                placeholder="mail.example.com"
                autoFocus
                error={error}
                value={domain}
                onChange={setDomain}
                onEnter={submit}
              />
            )}
          </FormDialog>
        ) : null}
      </>
    );
  const { status, records } = connection;
  const found = records.filter((r) => r.status === "verified").length;
  const section = (legend: string, rows: EmailConnection["records"]) => (
    <ListSection
      legend={legend}
      items={rows.map((r, i) => ({
        id: r.type + r.name + i,
        media:
          r.status === "verified" ? (
            <Icon as={CircleCheck} className="size-4 text-status-success-text" />
          ) : (
            <Icon as={Clock} className="size-4 text-muted-foreground" />
          ),
        title: r.name,
        description: (
          <Text as="span" className="break-all whitespace-pre-line text-sm text-muted-foreground">
            {r.type +
              " · " +
              (r.status === "verified" ? "Found" : "Waiting") +
              " · TTL " +
              r.ttl +
              (r.priority == null ? "" : " · Priority " + r.priority) +
              "\n" +
              r.value}
          </Text>
        ),
        actions: <CopyEmail name={r.type + " " + r.name} value={r.value} />,
      }))}
    />
  );
  const mx = records.filter(receiveRecord);
  const receive = mx.length ? (
    <>
      <Text className="text-sm text-muted-foreground">
        Keep the MX records of an existing inbox. Use a separate subdomain for your Bots.
      </Text>
      {section("Receive", mx)}
    </>
  ) : null;
  if (status === "verified")
    return (
      <>
        <ListSection
          items={[
            {
              id: "resend",
              title: "Resend",
              media: <AppLogo app="resend" size={20} />,
              description: connection.domain + (connection.receiving ? " · Sends and receives" : " · Sends email"),
              actions: (
                <Button variant="outline" size="sm" onClick={() => setLeaving(true)}>
                  Disconnect
                </Button>
              ),
            },
          ]}
        />
        {!connection.receiving ? (
          <>
            {receive}
            <Button
              variant="outline"
              size={mobile ? "action" : "default"}
              disabled={busy}
              onClick={() => void change({ action: "check" })}
            >
              Check again
            </Button>
          </>
        ) : null}
        <ConfirmDialog
          open={leaving}
          onOpenChange={setLeaving}
          title="Disconnect Resend?"
          description="Bots can't send or receive email until you connect a service again."
          confirmLabel="Disconnect"
          pendingLabel="Disconnecting…"
          pending={busy}
          onConfirm={() => void change({ action: "disconnect" })}
        />
      </>
    );
  const check = (
    <Button
      variant="outline"
      size={mobile ? "action" : "sm"}
      disabled={busy}
      onClick={() => void change({ action: "check" })}
    >
      Check again
    </Button>
  );
  return (
    <>
      <Box className="flex flex-row items-center gap-3">
        <AppLogo app="resend" size={24} />
        <Box className="min-w-0 flex-1">
          <Text className="text-sm font-medium">{connection.domain}</Text>
          <Text className="text-sm text-muted-foreground">
            {status === "failed"
              ? "Verification failed. Check the records and try again."
              : found + " of " + records.length + " records found"}
          </Text>
        </Box>
        {mobile ? null : check}
      </Box>
      <Text className="text-sm text-muted-foreground">
        Add these records where you bought your domain. It can take a few hours. You can close this page.
      </Text>
      {section(
        "Send",
        records.filter((r) => !receiveRecord(r)),
      )}
      {receive}
      {mobile ? check : null}
      <Button
        variant="outline"
        size={mobile ? "action" : "default"}
        disabled={busy}
        onClick={() => void change({ action: "disconnect" })}
      >
        Stop
      </Button>
    </>
  );
}
