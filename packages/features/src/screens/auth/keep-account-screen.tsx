import { ACCOUNT_REMOVED_SOON, ApiError, useKeepAccount, useSignOut } from "@duckbot/data";
import { AuthLayout, Drawer, DrawerContent, KeepAccountForm, PLATFORM, WelcomeActions, toast } from "@duckbot/ui";
import { useRef, useState } from "react";
import { dayOf } from "../../app/account-deletion";
import { useNavigation } from "../../navigation";
import { errorMessage } from "../settings/parts";

/**
 * `Keep your account?` (K14, mobile K15). The route guard shows it in place of each page while the account is in
 * deletion. After `Keep account` the page of the address opens. `Log out` changes nothing in the account.
 */
export function KeepAccountScreen({ finalDate }: { finalDate: string }) {
  const nav = useNavigation();
  const keepAccount = useKeepAccount();
  const signOut = useSignOut();
  const [pending, setPending] = useState<"keep" | "log-out" | null>(null);
  // The clock of the device can be wrong. The server decides.
  const [refused, setRefused] = useState(false);
  // A second click can come before React locks the buttons.
  const busy = useRef(false);

  const run = async (kind: "keep" | "log-out", work: () => Promise<unknown>) => {
    if (busy.current) return;
    busy.current = true;
    setPending(kind);
    try {
      await work();
    } catch (error) {
      if (error instanceof ApiError && error.details.reason === ACCOUNT_REMOVED_SOON) setRefused(true);
      // A toast, because a text above the buttons would move them.
      else toast.error(errorMessage(error));
    }
    busy.current = false;
    setPending(null);
  };

  const form = (
    <KeepAccountForm
      date={dayOf(finalDate)}
      ended={refused || Date.parse(finalDate) <= Date.now()}
      pending={pending}
      onKeep={() => void run("keep", keepAccount)}
      onLogOut={() =>
        void run("log-out", async () => {
          await signOut.mutateAsync();
          nav.navigate("/sign-in", { replace: true });
        })
      }
    />
  );
  if ((PLATFORM as string) !== "native") return <AuthLayout>{form}</AuthLayout>;
  return (
    <AuthLayout viewport="mobile">
      <WelcomeActions locked onEmail={() => {}} />
      {/* The User must decide, so the drawer does not close. */}
      <Drawer open onOpenChange={() => {}}>
        <DrawerContent>{form}</DrawerContent>
      </Drawer>
    </AuthLayout>
  );
}
