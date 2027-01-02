import { ApiError, useApiClient, usePasswordRecovery, usePlatform, useSignIn, useSignUp } from "@duckbot/data";
import { AuthCard, AuthLayout, PLATFORM, type AuthFieldErrors, type AuthFormValues } from "@duckbot/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useDeletionNotice } from "../../app/account-deletion";
import { useFeaturesConfig } from "../../app/config";
import { safeRedirect } from "../../app/session";
import { useNavigation } from "../../navigation";
import { pageOAuthQuery } from "../control-plane/raw-search";
import { WelcomeScreen } from "./welcome-screen";

type Mode = "sign-in" | "sign-up";
type Provider = "google" | "github";

/** One short line from the server answer. Never echoes the password. */
export function authErrorText(mode: Mode, error: unknown): { error?: string; fieldErrors?: AuthFieldErrors } {
  const message = error instanceof ApiError ? error.message.toLowerCase() : "";
  if (mode === "sign-up") {
    if (message.includes("exist")) return { fieldErrors: { email: "That email already has an account." } };
    if (message.includes("password") && (message.includes("short") || message.includes("least")))
      return { fieldErrors: { password: "Use at least 8 characters." } };
    if (message.includes("email")) return { fieldErrors: { email: "Enter a valid email." } };
    return { error: "Couldn't create your account. Try again." };
  }
  // The server says how long to wait.
  if (error instanceof ApiError && error.status === 429) return { error: error.message };
  if (error instanceof ApiError && (error.status === 401 || error.status === 400 || error.status === 403))
    return { error: "Incorrect email or password. Try again." };
  return { error: "Couldn't sign in. Try again." };
}

/** Sign-in and sign-up logic shared by the web card (K1/A1) and the mobile Welcome (K2–K4). */
export function useAuthController(mode: Mode) {
  const nav = useNavigation();
  const qc = useQueryClient();
  const api = useApiClient();
  const platform = usePlatform();
  const config = useFeaturesConfig();
  const signIn = useSignIn();
  const signUp = useSignUp();
  const mutation = mode === "sign-in" ? signIn : signUp;
  const [pendingProvider, setPendingProvider] = useState<Provider>();
  const [socialError, setSocialError] = useState<string>();
  const [oauth, setOauth] = useState<{ pending: boolean; error?: unknown }>({ pending: false });
  const redirect = safeRedirect(nav.search["redirect"]);

  // One request at a time. A second click can come before React locks the buttons.
  const busy = useRef(false);
  const release = () => {
    busy.current = false;
  };

  // Web: Back from Google or GitHub can show this page again as it was, with its locked buttons.
  useEffect(() => {
    if (platform.kind !== "web") return;
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      busy.current = false;
      setPendingProvider(undefined);
    };
    globalThis.addEventListener("pageshow", onPageShow);
    return () => globalThis.removeEventListener("pageshow", onPageShow);
  }, [platform]);

  const submit = (values: AuthFormValues) => {
    if (busy.current) return;
    busy.current = true;
    setSocialError(undefined);
    // After a success the form stays locked until the next page opens.
    const done = { onSuccess: () => nav.navigate(redirect ?? "/", { replace: true }), onError: release };
    // M7: an MCP Control Plane sign-in continues the agent's authorization (consent, or the agent).
    // It calls the client directly: the sign-in hook refreshes the session first, and the guest
    // guard would then send the User home before the authorization could continue.
    const oauthQuery = mode === "sign-in" ? pageOAuthQuery(nav.search) : undefined;
    if (oauthQuery) {
      setOauth({ pending: true });
      api
        .signInEmail({ email: values.email.trim(), password: values.password, oauthQuery })
        .then((res) => {
          const url = res?.url ?? "/";
          const inPlace = config.openInPlace;
          if (inPlace) inPlace(url.startsWith("/") ? new URL(url, globalThis.location?.href).toString() : url);
          else if (url.startsWith("/")) nav.navigate(url, { replace: true });
          else void platform.openExternal(url);
        })
        .catch((error: unknown) => {
          release();
          setOauth({ pending: false, error });
        });
      return;
    }
    if (mode === "sign-in") signIn.mutate({ email: values.email.trim(), password: values.password }, done);
    else
      signUp.mutate({ name: (values.name ?? "").trim(), email: values.email.trim(), password: values.password }, done);
  };

  const social = (provider: Provider) => async () => {
    if (busy.current) return;
    busy.current = true;
    const unlock = () => {
      release();
      setPendingProvider(undefined);
    };
    setPendingProvider(provider);
    setSocialError(undefined);
    try {
      if (config.signInWithProvider) {
        // Mobile: the auth session returns here with the token already stored.
        const ok = await config.signInWithProvider(provider);
        if (ok) {
          await qc.invalidateQueries();
          nav.navigate(redirect ?? "/", { replace: true });
        }
        unlock();
      } else if (platform.kind === "web") {
        const res = await api.signInSocial(provider, redirect ?? "/");
        if (!res.url) throw new Error("no url");
        (config.openInPlace ?? ((url: string) => void platform.openExternal(url)))(res.url);
      } else {
        // Desktop and mobile finish through the `duckbot://auth/callback` deep link (app-level).
        await platform.openExternal(
          api.desktopSignInUrl(
            provider,
            Array.from(crypto.getRandomValues(new Uint8Array(24)), (byte) => byte.toString(16).padStart(2, "0")).join(
              "",
            ),
            platform.kind === "desktop" ? "desktop" : undefined,
          ),
        );
        unlock();
      }
    } catch {
      unlock();
      setSocialError(`Couldn't open ${provider === "google" ? "Google" : "GitHub"}. Try again.`);
    }
  };

  const recovery = usePasswordRecovery();
  const enabled = recovery?.owner ? [] : config.socialProviders;
  const failed = mutation.error ?? oauth.error;
  const errors = failed ? authErrorText(mode, failed) : {};
  const canReset = recovery?.available;
  const switchTo = mode === "sign-in" ? "/sign-up" : "/sign-in";
  return {
    mode,
    owner: recovery?.owner,
    status: mutation.isPending || mutation.isSuccess || oauth.pending ? ("submitting" as const) : ("idle" as const),
    error: socialError ?? errors.error,
    fieldErrors: errors.fieldErrors,
    submit,
    /** `search` keeps extra query keys (mobile keeps its email drawer open with `?email=1`). */
    switchMode: (search: Record<string, string> = {}) =>
      nav.navigate({ pathname: switchTo, search: { ...(redirect ? { redirect } : {}), ...search } }),
    onForgot: canReset ? () => nav.navigate("/reset-password") : undefined,
    onGoogle: enabled.includes("google") ? social("google") : undefined,
    onGitHub: enabled.includes("github") ? social("github") : undefined,
    pendingProvider,
  };
}

function AuthScreen({ mode }: { mode: Mode }) {
  const config = useFeaturesConfig();
  useDeletionNotice(config.storage);
  const auth = useAuthController(mode);
  // Mobile draws a different composition (K2–K4): Welcome actions with the email form in a drawer.
  if ((PLATFORM as string) === "native") return <WelcomeScreen auth={auth} />;
  return (
    <AuthLayout server={config.authServer?.(auth.status === "submitting" || !!auth.pendingProvider)}>
      <div className="flex w-panel max-w-full flex-col">
        <AuthCard
          mode={mode}
          status={auth.status}
          error={auth.error}
          fieldErrors={auth.fieldErrors}
          onSubmit={auth.submit}
          onSwitch={auth.owner ? undefined : () => auth.switchMode()}
          onForgot={auth.onForgot}
          onGoogle={auth.onGoogle}
          onGitHub={auth.onGitHub}
          pendingProvider={auth.pendingProvider}
        />
        {auth.owner ? (
          <p className="px-6 text-sm text-muted-foreground">
            Forgot your password? Run <code>npx duckbot code</code> and open{" "}
            <a className="underline" href="/setup">
              Setup
            </a>
            .
          </p>
        ) : null}
      </div>
    </AuthLayout>
  );
}

export type AuthController = ReturnType<typeof useAuthController>;

/** K1 · Sign in (`/sign-in`). */
export function SignInScreen() {
  return <AuthScreen mode="sign-in" />;
}

/** A1 · Sign up (`/sign-up`). */
export function SignUpScreen() {
  return <AuthScreen mode="sign-up" />;
}
