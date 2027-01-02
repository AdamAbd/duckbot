import {
  ApiError,
  queryKeys,
  useBots,
  useChangeTelegramConnection,
  usePlatform,
  useTelegramSettings,
  useUpdateTelegramSettings,
} from "@duckbot/data";
import { TELEGRAM_TOKEN_ERROR, type TelegramSettingsView } from "@duckbot/domain";
import {
  ActionDialog,
  Alert,
  AlertDescription,
  AlertTitle,
  Box,
  Button,
  DuckAvatar,
  Icon,
  Input,
  Label,
  ListCard,
  ListRow,
  ListSection,
  QrCode,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Spinner,
  Switch,
  Text,
  toast,
} from "@duckbot/ui";
import { Bell, Check, KeyRound, ShieldCheck, TriangleAlert, UserRound } from "lucide-react";
import { useEffect, useState } from "react";
import { useCached, type SettingsPageProps } from "../settings-tab";
import { ConfirmDialog, errorMessage, RetryButton, saveOrToast } from "../parts";
import { botCharacter } from "../../bots/contacts";
import { NotificationsPage } from "./notifications";

const BOTFATHER_URL = "https://t.me/BotFather";

function connectedLabel(linkedAt: number): string {
  const linked = new Date(linkedAt);
  const now = new Date();
  const sameDay =
    linked.getFullYear() === now.getFullYear() &&
    linked.getMonth() === now.getMonth() &&
    linked.getDate() === now.getDate();
  if (sameDay) return "Connected today";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (
    linked.getFullYear() === yesterday.getFullYear() &&
    linked.getMonth() === yesterday.getMonth() &&
    linked.getDate() === yesterday.getDate()
  ) {
    return "Connected yesterday";
  }
  return `Connected ${linked.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`;
}

export function TelegramPageTitle() {
  const cached = useCached<TelegramSettingsView>(queryKeys.telegramSettings);
  return cached?.status === "connected" ? "Telegram" : "Notifications";
}

/**
 * Route handler for `?settings=notifications&view=telegram`.
 * Shows G93 Connected when linked; otherwise shows Notifications with the Connect Telegram dialog (G89-G92).
 */
export function TelegramRoutePage({ params, open }: SettingsPageProps) {
  const telegram = useTelegramSettings({ pollWhileWaiting: true });
  if (telegram.data?.status === "connected") {
    return <TelegramConnectedPage settings={telegram.data} open={open} />;
  }
  return (
    <>
      <NotificationsPage params={params} open={open} />
      <TelegramConnectDialog
        settings={telegram.data}
        loading={telegram.isPending}
        loadError={telegram.isError}
        onRetry={() => void telegram.refetch()}
        onClose={() => open({}, { replace: true })}
      />
    </>
  );
}

type ConnectStep = "privacy" | "token" | "link";

function TelegramConnectDialog({
  settings,
  loading,
  loadError,
  onRetry,
  onClose,
}: {
  settings: TelegramSettingsView | undefined;
  loading: boolean;
  loadError: boolean;
  onRetry: () => void;
  onClose: () => void;
}) {
  const platform = usePlatform();
  const change = useChangeTelegramConnection();
  const [step, setStep] = useState<ConnectStep>("privacy");
  const [token, setToken] = useState("");
  const [tokenError, setTokenError] = useState("");
  const [linkUrl, setLinkUrl] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    if (step !== "link" || !expiresAt) {
      setExpired(false);
      return;
    }
    const remaining = expiresAt - Date.now();
    if (remaining <= 0) {
      setExpired(true);
      return;
    }
    setExpired(false);
    const timer = setTimeout(() => setExpired(true), remaining);
    return () => clearTimeout(timer);
  }, [step, expiresAt]);

  // The code was used, but the account could not connect.
  const codeUsed = step === "link" && settings?.status === "waiting" && settings.linkExpiresAt === null;

  const close = () => {
    // Without a connected account, Duck Bot keeps no token.
    if (step === "link") change.mutate({ action: "disconnect" });
    setToken("");
    setTokenError("");
    setLinkUrl(null);
    setExpiresAt(null);
    onClose();
  };

  const submitToken = async () => {
    if (change.isPending) return;
    const trimmed = token.trim();
    if (!trimmed) {
      setTokenError(TELEGRAM_TOKEN_ERROR);
      return;
    }
    setTokenError("");
    try {
      const result = await change.mutateAsync({ action: "connect", token: trimmed });
      // Clear the token from component state immediately after a successful save.
      setToken("");
      setLinkUrl(result.linkUrl ?? null);
      setExpiresAt(result.settings.linkExpiresAt);
      setExpired(false);
      setStep("link");
    } catch (err) {
      // Keep the token text in the field so the User can fix a typo.
      setTokenError(err instanceof ApiError ? errorMessage(err) : "Could not reach Telegram. Try again.");
    }
  };

  const requestNewCode = async () => {
    if (change.isPending) return;
    try {
      const result = await change.mutateAsync({ action: "new-code" });
      setLinkUrl(result.linkUrl ?? null);
      setExpiresAt(result.settings.linkExpiresAt);
      setExpired(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? errorMessage(err) : "Could not get a new code. Try again.");
    }
  };

  if (step === "privacy") {
    const publicUrlMissing = settings !== undefined && !settings.publicUrlReady;
    return (
      <ActionDialog
        open
        onOpenChange={(next) => {
          if (!next) close();
        }}
        title="Connect Telegram"
        description="Telegram can read what you write there."
        primaryAction={{
          label: "Continue",
          disabled: loading || loadError || publicUrlMissing,
          onAction: () => {
            setTokenError("");
            setStep("token");
          },
        }}
      >
        <ListCard>
          <ListRow
            media={<Icon as={ShieldCheck} className="size-4" />}
            title="Payments, deletions and Vault"
            description="You answer these in Duck Bot only"
          />
          <ListRow
            media={<Icon as={UserRound} className="size-4" />}
            title="Only you can use it"
            description="Other people get no answer"
          />
        </ListCard>
        {publicUrlMissing ? (
          <Alert variant="warning">
            <Icon as={TriangleAlert} />
            <AlertTitle>Public HTTPS address required</AlertTitle>
            <AlertDescription>
              Set DUCKBOT_PUBLIC_URL to a public HTTPS address before Telegram can connect.
            </AlertDescription>
          </Alert>
        ) : loadError ? (
          <Box className="flex flex-row items-center justify-between gap-3">
            <Text className="text-sm text-destructive">Couldn’t load Telegram settings.</Text>
            <RetryButton onRetry={onRetry} />
          </Box>
        ) : null}
      </ActionDialog>
    );
  }

  if (step === "token") {
    return (
      <ActionDialog
        open
        onOpenChange={(next) => {
          if (!next) close();
        }}
        title="Make a Telegram bot"
        description="Open BotFather in Telegram, send /newbot, then paste the token."
        secondaryAction={{
          label: "Open BotFather",
          disabled: change.isPending,
          onAction: () => void platform.openExternal(BOTFATHER_URL),
        }}
        primaryAction={{
          label: "Continue",
          loading: change.isPending,
          loadingLabel: "Checking…",
          onAction: () => void submitToken(),
        }}
      >
        <Box className="flex flex-col gap-1.5">
          <Label htmlFor="telegram-bot-token">Token</Label>
          <Box className="relative flex flex-row items-center">
            <Icon as={KeyRound} className="pointer-events-none absolute left-3 size-4 text-muted-foreground" />
            <Input
              id="telegram-bot-token"
              type="password"
              autoComplete="off"
              autoFocus
              disabled={change.isPending}
              placeholder="123456:ABC…"
              aria-invalid={tokenError ? true : undefined}
              aria-describedby={tokenError ? "telegram-bot-token-error" : undefined}
              className={tokenError ? "border-destructive pl-9 focus-visible:ring-destructive/30" : "pl-9"}
              value={token}
              onChange={(e) => {
                setToken(e.target.value);
                if (tokenError) setTokenError("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void submitToken();
                }
              }}
            />
          </Box>
          {tokenError ? (
            <Box role="alert">
              <Text id="telegram-bot-token-error" className="text-sm text-destructive">
                {tokenError}
              </Text>
            </Box>
          ) : null}
        </Box>
      </ActionDialog>
    );
  }

  return (
    <ActionDialog
      open
      onOpenChange={(next) => {
        if (!next) close();
      }}
      title="Open it on your phone"
      description="Scan the code and tap Start."
      secondaryAction={{
        label: "Cancel",
        onAction: close,
      }}
      primaryAction={
        expired || codeUsed || !linkUrl
          ? {
              label: "New code",
              loading: change.isPending,
              loadingLabel: "Getting code…",
              onAction: () => void requestNewCode(),
            }
          : {
              label: "Open Telegram",
              onAction: () => void platform.openExternal(linkUrl),
            }
      }
    >
      <Box className="flex flex-col items-center gap-4 py-2">
        {!expired && !codeUsed && linkUrl ? (
          <>
            <QrCode value={linkUrl} size={184} label="QR code to open your Telegram bot" />
            <Box className="flex flex-row items-center gap-2 text-muted-foreground" role="status" aria-live="polite">
              <Spinner className="size-4" />
              <Text className="text-sm text-muted-foreground">Waiting for Telegram…</Text>
            </Box>
          </>
        ) : (
          <Box className="flex flex-col items-center gap-2 py-6 text-center" role="status" aria-live="polite">
            <Text className="text-sm font-medium">{codeUsed ? "This code did not work." : "This code expired."}</Text>
            <Text className="text-sm text-muted-foreground">Get a new code to link your Telegram account.</Text>
          </Box>
        )}
      </Box>
    </ActionDialog>
  );
}

/** Figma G93 · Connected (`?settings=notifications&view=telegram`). */
function TelegramConnectedPage({
  settings,
  open,
}: {
  settings: TelegramSettingsView;
  open: SettingsPageProps["open"];
}) {
  const bots = useBots();
  const update = useUpdateTelegramSettings();
  const change = useChangeTelegramConnection();
  const [disconnecting, setDisconnecting] = useState(false);

  const botList = bots.data ?? [];
  const activeBot = botList.find((b) => b.id === settings.answeringBotId) ?? botList[0];
  const accountTitle = settings.account?.username
    ? `@${settings.account.username}`
    : (settings.account?.firstName ?? "Telegram account");
  const accountDescription = settings.account ? connectedLabel(settings.account.linkedAt) : "Connected";

  const saveField = (patch: Parameters<typeof update.mutateAsync>[0]) =>
    saveOrToast({
      key: "telegram-settings",
      title: "Couldn’t save",
      description: () => "Your last choice is back.",
      save: () => update.mutateAsync(patch),
    });

  const confirmDisconnect = async () => {
    if (change.isPending) return;
    try {
      const result = await change.mutateAsync({ action: "disconnect" });
      setDisconnecting(false);
      if (result.webhookRemoved === false) {
        toast.warning("Telegram disconnected", {
          description: "Duck Bot could not remove the webhook at Telegram. Revoke the token in BotFather.",
        });
      }
      open({}, { replace: true });
    } catch (err) {
      toast.error(err instanceof ApiError ? errorMessage(err) : "Could not disconnect Telegram. Try again.");
    }
  };

  return (
    <Box className="flex flex-col gap-6">
      <ListSection
        legend="Account"
        items={[
          {
            id: "telegram-account",
            media: <Icon as={UserRound} className="size-4" />,
            title: accountTitle,
            description: accountDescription,
            actions: (
              <Button variant="outline" size="sm" onClick={() => setDisconnecting(true)}>
                Disconnect
              </Button>
            ),
          },
        ]}
      />

      <ListSection
        legend="In Telegram"
        items={[
          {
            id: "telegram-bot",
            media: activeBot ? (
              <DuckAvatar character={botCharacter(activeBot)} size={28} />
            ) : (
              <Skeleton className="size-7 rounded-full" />
            ),
            title: "Bot that answers",
            actions: (
              <Select
                value={settings.answeringBotId ?? activeBot?.id ?? ""}
                disabled={bots.isPending || botList.length === 0 || update.isPending}
                onValueChange={(botId) => {
                  if (botId && botId !== settings.answeringBotId) {
                    saveField({ answeringBotId: botId });
                  }
                }}
              >
                <SelectTrigger aria-label="Bot that answers" size="sm" className="min-w-32">
                  <SelectValue>{activeBot?.name ?? "Chief of Staff"}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {botList.map((bot) => (
                    <SelectItem key={bot.id} value={bot.id}>
                      {bot.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ),
          },
          {
            id: "telegram-approvals",
            media: <Icon as={Bell} className="size-4" />,
            title: "Send Approvals there",
            actions: (
              <Switch
                aria-label="Send Approvals there"
                checked={settings.sendApprovals}
                disabled={update.isPending}
                onCheckedChange={(checked: boolean) => saveField({ sendApprovals: checked })}
              />
            ),
          },
          {
            id: "telegram-finished-work",
            media: <Icon as={Check} className="size-4" />,
            title: "Send finished work there",
            actions: (
              <Switch
                aria-label="Send finished work there"
                checked={settings.sendFinishedWork}
                disabled={update.isPending}
                onCheckedChange={(checked: boolean) => saveField({ sendFinishedWork: checked })}
              />
            ),
          },
        ]}
      />

      <ConfirmDialog
        open={disconnecting}
        onOpenChange={setDisconnecting}
        title="Disconnect Telegram?"
        description="You can connect again any time. Your chats stay in Duck Bot."
        confirmLabel="Disconnect"
        pendingLabel="Disconnecting…"
        pending={change.isPending}
        onConfirm={() => void confirmDisconnect()}
      />
    </Box>
  );
}
