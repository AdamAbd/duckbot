import { useAccountDeletion, useDataDownload, useDeleteAccount } from "@duckbot/data";
import { ActionDialog, Box, Icon, ListCard, ListRow, PLATFORM, SectionHeader, Spinner, Text } from "@duckbot/ui";
import { KeyRound, MessageSquare, Repeat, Repeat2 } from "lucide-react";
import { useState } from "react";
import { dayOf, rememberDeletion } from "../../../app/account-deletion";
import { useFeaturesConfig } from "../../../app/config";
import { useConfirmIdentity } from "../confirm-identity";
import { TextField, errorMessage, failedToLoad } from "../parts";
import type { SettingsParams } from "../settings-tab";

const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/**
 * Settings → Account → `Delete account` (Figma 09.09 G64 to G65B, 09.12 M79 and M80). Step 1 says what goes away. Step 2
 * has the final date and needs the email of the account, which the server examines. The first step also asks the server
 * if `Confirm it's you` is necessary, so nobody types the email two times.
 */
export function DeleteAccountDialog({
  params,
  clear,
  onDownload,
  onClose,
  onDeleted,
}: {
  params: SettingsParams;
  /** Removes the parameters of the return from `Confirm it's you`. */
  clear: () => void;
  onDownload: () => void;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const { storage } = useFeaturesConfig();
  const deletion = useAccountDeletion();
  const file = useDataDownload();
  const deleteAccount = useDeleteAccount((finalDate) => rememberDeletion(storage, finalDate));
  const [step, setStep] = useState<1 | 2>(1);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Data from an earlier visit can be old, and new data would move the buttons.
  const data = deletion.isFetchedAfterMount ? deletion.data : undefined;
  // Without the state of the file, the User can still delete the account.
  const loaded = data !== undefined && (file.isFetchedAfterMount || failedToLoad(file));
  const confirm = useConfirmIdentity({
    page: "settings=account&data=delete",
    params,
    ready: loaded,
    clear,
    resume: (action) => {
      if (action === "delete") setStep(2);
    },
  });

  const remove = async () => {
    if (busy || !email.trim()) return;
    setBusy(true);
    setError(null);
    try {
      if (await confirm.run("delete", () => deleteAccount(email))) return onDeleted();
    } catch (problem) {
      setError(errorMessage(problem));
    }
    setBusy(false);
  };

  const dialog = (() => {
    if (!loaded)
      return failedToLoad(deletion)
        ? {
            title: "Delete your account?",
            error: "Couldn't load it. Check your connection.",
            primaryAction: { label: "Try again", onAction: () => void deletion.refetch() },
          }
        : { title: "Delete your account?", children: <Spinner /> };
    if (step === 2)
      return {
        danger: true,
        title: `Delete on ${dayOf(data.finalDate)}?`,
        description:
          "Your Bots stop and your devices are logged out now. Sign in before that date to keep your account.",
        children: (
          <TextField
            id="delete-account-email"
            label="Type your email to confirm"
            inputMode="email"
            value={email}
            autoFocus
            error={error}
            onChange={(next) => {
              setEmail(next);
              setError(null);
            }}
            onEnter={() => void remove()}
          />
        ),
        primaryAction: {
          label: "Delete account",
          disabled: !email.trim(),
          loading: busy,
          loadingLabel: "Deleting…",
          onAction: () => void remove(),
        },
      };
    return {
      title: "Delete your account?",
      description: "You have 7 days to change your mind.",
      children: (
        <Box className="flex flex-col gap-4 md:py-0.5">
          <Box className="flex flex-col gap-2">
            <SectionHeader title="What goes away" />
            <ListCard>
              <ListRow
                media={<Icon as={MessageSquare} className="size-4" />}
                title={`${count(data.bots, "Bot")} with ${data.bots === 1 ? "its" : "their"} chats and Memory`}
              />
              <ListRow
                media={<Icon as={(PLATFORM as string) === "native" ? Repeat2 : Repeat} className="size-4" />}
                title="Tasks, Routines and files"
              />
              {data.secrets > 0 ? (
                <ListRow media={<Icon as={KeyRound} className="size-4" />} title={count(data.secrets, "Secret")} />
              ) : null}
            </ListCard>
          </Box>
          <Text className="text-sm text-muted-foreground">
            Emails, code and files that Bots made in your apps and on your computers stay.
          </Text>
          {file.data?.status === "preparing" ? (
            <Text className="text-sm text-muted-foreground">
              Your file isn’t ready yet. Wait for it, because you can’t download it after you delete your account.
            </Text>
          ) : null}
        </Box>
      ),
      primaryAction: {
        label: "Continue",
        loading: confirm.checking === "delete",
        loadingLabel: "Checking…",
        onAction: () => void confirm.check("delete", () => setStep(2)),
      },
      secondaryAction: { label: "Download first", disabled: confirm.checking !== null, onAction: onDownload },
    };
  })();

  return (
    <>
      <ActionDialog wide open={!confirm.asking} onOpenChange={(open) => (open ? undefined : onClose())} {...dialog} />
      {confirm.dialog}
    </>
  );
}
