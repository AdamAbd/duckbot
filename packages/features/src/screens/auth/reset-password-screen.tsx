import { ApiError, clearSessionCache, useApiClient } from "@duckbot/data";
import {
  AuthLayout,
  Drawer,
  DrawerContent,
  Empty,
  PLATFORM,
  ResetPasswordForm,
  Spinner,
  WelcomeActions,
  toast,
  type ResetPasswordView,
} from "@duckbot/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useNavigation } from "../../navigation";
import { errorMessage } from "../settings/parts";

const isExpired = (error: unknown) => error instanceof ApiError && error.status === 410;

/**
 * `/reset-password` (K5–K8, mobile K9–K12). The link in the email has the token after `#`. The page keeps it only in
 * memory and removes it from the address bar and the history at once.
 */
export function ResetPasswordScreen() {
  const nav = useNavigation();
  const api = useApiClient();
  const qc = useQueryClient();
  const incoming = new URLSearchParams(nav.hash).get("token");
  const [token, setToken] = useState(incoming);
  const [view, setView] = useState<ResetPasswordView | "checking">(incoming ? "checking" : "request");
  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();
  // A second click can come before React locks the button.
  const busy = useRef(false);

  // Another link can open in the same tab.
  if (incoming && incoming !== token) {
    setToken(incoming);
    setView("checking");
    setError(undefined);
  }

  useEffect(() => {
    if (incoming) nav.navigate("/reset-password", { replace: true });
  }, [incoming, nav]);

  useEffect(() => {
    if (!token) return;
    let current = true;
    const show = (next: ResetPasswordView) => {
      if (current) setView(next);
    };
    api.checkPasswordReset(token).then(
      () => show("new-password"),
      // Without an answer the form shows. The server examines the link again.
      (problem: unknown) => show(isExpired(problem) ? "expired" : "new-password"),
    );
    return () => {
      current = false;
    };
  }, [api, token]);

  const toSignIn = (replace = false) =>
    nav.navigate(
      { pathname: "/sign-in", search: (PLATFORM as string) === "native" ? { email: "1" } : {} },
      { replace },
    );

  const run = async (work: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    setSending(true);
    setError(undefined);
    try {
      await work();
    } catch (problem) {
      if (isExpired(problem)) setView("expired");
      else setError(errorMessage(problem));
    }
    busy.current = false;
    setSending(false);
  };

  const submit = (value: string) => {
    if (view === "expired") {
      setError(undefined);
      return setView("request");
    }
    void run(async () => {
      if (view === "new-password") {
        await api.resetPassword({ token: token ?? "", newPassword: value });
        // The session of this browser ended too.
        clearSessionCache(qc);
        toast.success("Password saved", { description: "Sign in with your new password." });
        return toSignIn(true);
      }
      const address = view === "sent" ? email : value.trim();
      await api.requestPasswordReset(address);
      if (view === "sent") toast.success("Check your email again");
      setEmail(address);
      setView("sent");
    });
  };

  const form =
    view === "checking" ? (
      <Empty className="min-h-40">
        <Spinner />
      </Empty>
    ) : (
      <ResetPasswordForm
        view={view}
        email={email}
        status={sending ? "submitting" : "idle"}
        error={error}
        onSubmit={submit}
        onBack={() => toSignIn()}
      />
    );
  if ((PLATFORM as string) !== "native") return <AuthLayout>{form}</AuthLayout>;
  return (
    <AuthLayout viewport="mobile">
      <WelcomeActions onEmail={() => toSignIn()} />
      <Drawer
        open
        onOpenChange={(open) => {
          if (!open) toSignIn();
        }}
      >
        <DrawerContent>{form}</DrawerContent>
      </Drawer>
    </AuthLayout>
  );
}
