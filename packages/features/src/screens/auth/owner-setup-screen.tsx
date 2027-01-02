import { ApiError, useApiClient, usePlatform } from "@duckbot/data";
import { AuthLayout, Button, Input } from "@duckbot/ui";
import { Brain, ChevronRight, Smartphone } from "lucide-react";
import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { NotFoundScreen } from "../../app/route-frame";

type Step = "loading" | "offline" | "missing" | "create" | "reset" | "ready" | "changed" | "created";

export function OwnerSetupScreen() {
  const api = useApiClient();
  const platform = usePlatform();
  const [step, setStep] = useState<Step>("loading");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (step !== "loading" || platform.kind !== "web") return;
    let active = true;
    void api.call("ownerStatus").then(
      (status) => {
        if (active) setStep(status.registered ? "reset" : "create");
      },
      (failure: unknown) => {
        if (active) setStep(failure instanceof ApiError && failure.status === 404 ? "missing" : "offline");
      },
    );
    return () => {
      active = false;
    };
  }, [api, step, platform.kind]);
  useEffect(() => {
    title.current?.focus();
  }, [step]);
  if (platform.kind !== "web" || step === "missing") return <NotFoundScreen />;

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked.current) return;
    const fields = new FormData(event.currentTarget);
    const field = (name: string) => {
      const value = fields.get(name);
      return typeof value === "string" ? value : "";
    };
    const email = field("email").trim();
    const password = field("password");
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      await api.call("setupOwner", {
        body: {
          code: field("code").trim(),
          password,
          ...(step === "create" ? { email, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone } : {}),
        },
      });
      if (step === "reset") {
        setStep("changed");
        return;
      }
      try {
        await api.signInEmail({ email, password });
        // The recovery key step belongs here when it is available.
        setStep("ready");
      } catch {
        setStep("created");
      }
    } catch (failure) {
      const status = failure instanceof ApiError ? failure.status : 0;
      setError(
        status === 429
          ? "Too many attempts. Run “npx duckbot code” for a new code."
          : status === 410
            ? "This code no longer works. Run “npx duckbot code” for a new one."
            : status === 400
              ? "Check the code, email and password."
              : "Couldn’t reach your server. Check your connection and try again.",
      );
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  const codeError = error.startsWith("This code") || error.startsWith("Too many");
  const heading = {
    loading: "Checking your server…",
    offline: "Couldn’t reach your server",
    create: "Set up your server",
    reset: "Set a new password",
    changed: "Password changed",
    ready: "Your server is ready",
    created: "Your account is ready",
  }[step];
  return (
    <AuthLayout>
      <div className="flex w-panel max-w-full flex-col gap-6 p-6 text-sm max-sm:px-0">
        <div className="space-y-2">
          <h1 tabIndex={-1} ref={title} className="text-2xl font-semibold tracking-tight outline-none">
            {heading}
          </h1>
          {step === "ready" ? (
            <p className="text-muted-foreground">Only you can sign in. New people can’t join.</p>
          ) : null}
          {step === "create" || step === "reset" ? (
            <p className="break-all text-muted-foreground">{globalThis.location?.host}</p>
          ) : null}
        </div>
        {step === "offline" ? <Button onClick={() => setStep("loading")}>Try again</Button> : null}
        {step === "create" || step === "reset" ? (
          <form method="post" className="flex flex-col gap-5" onSubmit={submit} aria-busy={busy}>
            {step === "reset" ? (
              <p>
                This server already has an owner. Run <code>npx duckbot code</code> in your terminal. Your email and
                data stay the same. All devices will sign out.
              </p>
            ) : null}
            <label className="grid gap-2">
              Setup code
              <Input
                required
                name="code"
                autoComplete="one-time-code"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={128}
                readOnly={busy}
                aria-invalid={codeError}
                aria-describedby={codeError ? "setup-error" : "setup-help"}
              />
            </label>
            {codeError ? (
              <p id="setup-error" role="alert" className="-mt-3 text-destructive">
                {error}
              </p>
            ) : null}
            {step === "create" ? (
              <label className="grid gap-2">
                Email
                <Input type="email" required name="email" autoComplete="username" maxLength={254} readOnly={busy} />
              </label>
            ) : null}
            <label className="grid gap-2">
              New password
              <Input
                type="password"
                required
                name="password"
                autoComplete="new-password"
                minLength={8}
                maxLength={128}
                placeholder="At least 8 characters"
                readOnly={busy}
              />
            </label>
            {error && !codeError ? (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            ) : null}
            <Button className="h-11" type="submit" disabled={busy}>
              {busy ? "Checking…" : step === "reset" ? "Set password" : "Continue"}
            </Button>
            <p id="setup-help" className="text-center text-muted-foreground">
              {step === "create" ? "The code is in your terminal. " : ""}
              {step === "reset" ? (
                <a href="/sign-in" className="underline">
                  Sign in
                </a>
              ) : null}
            </p>
          </form>
        ) : null}
        {step === "ready" ? (
          <>
            <div className="divide-y overflow-hidden rounded-xl border">
              <a
                href="/chat/chief-of-staff"
                className="flex items-center gap-3 p-3 hover:bg-muted focus-visible:outline-offset-[-3px]"
              >
                <Brain size={18} aria-hidden className="shrink-0" />
                <span className="grow">
                  <span className="font-medium">Add a Model key</span>
                  <span className="block text-muted-foreground">Your Bots need one to answer</span>
                </span>
                <ChevronRight size={16} aria-hidden />
              </a>
              <div className="flex items-center gap-3 p-3">
                <Smartphone size={18} aria-hidden className="shrink-0" />
                <p>
                  <span className="font-medium">Connect your phone</span>
                  <span className="block text-muted-foreground">
                    Open this server in your phone’s browser. The mobile app can’t connect yet.
                  </span>
                </p>
              </div>
            </div>
            <Button className="h-11" onClick={() => globalThis.location.assign("/")}>
              Open Duck Bot
            </Button>
          </>
        ) : null}
        {step === "created" || step === "changed" ? (
          <>
            <p>
              {step === "changed"
                ? "All devices are signed out. Use your email and new password."
                : "Sign in to finish setup."}
            </p>
            <Button onClick={() => globalThis.location.assign("/sign-in")}>Sign in</Button>
          </>
        ) : null}
      </div>
    </AuthLayout>
  );
}
