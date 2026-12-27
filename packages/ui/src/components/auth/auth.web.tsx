import { cn } from "../../lib/cn";
import { Eye, EyeOff, Mail } from "lucide-react";
import { useId, useState, type SubmitEvent } from "react";
import { AppLogo } from "../brand/app-logo";
import { BrandDuck, BrandMark } from "../brand/brand";
import { Button } from "../ui/button";
import { Field, FieldError, FieldGroup, FieldLabel, FieldSeparator } from "../ui/field";
import { Input } from "../ui/input";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "../ui/input-group";
import {
  BRAND_PROMISE,
  type AuthCardProps,
  type AuthEmailFormProps,
  type AuthFormProps,
  type AuthLayoutProps,
  type BrandPanelProps,
  type WelcomeActionsProps,
} from "./auth.types";

const DUCK_POSITION = {
  desktop: "left-[105px] top-[55px] w-[890px]",
  tablet: "left-[300px] top-[100px] w-[560px]",
  mobile: "left-[110px] top-[150px] w-[440px]",
} as const;

export function BrandPanel({ promise = BRAND_PROMISE, viewport = "desktop", className }: BrandPanelProps) {
  return (
    <div
      data-slot="brand-panel"
      className={cn("relative h-full w-full overflow-hidden bg-brand-duck-blue text-primary-foreground", className)}
    >
      <p
        className={cn(
          "relative z-10 font-serif",
          viewport === "mobile" ? "max-w-[288px] p-6 text-2xl/[30px]" : "max-w-[576px] px-12 pt-12 text-[32px]/10",
        )}
      >
        {promise}
      </p>
      <BrandDuck mirrored className={cn("absolute max-w-none", DUCK_POSITION[viewport])} />
    </div>
  );
}

function PasswordInput({ id, invalid, autoComplete }: { id: string; invalid: boolean; autoComplete: string }) {
  const [visible, setVisible] = useState(false);
  return (
    <InputGroup>
      <InputGroupInput
        id={id}
        name="password"
        type={visible ? "text" : "password"}
        autoComplete={autoComplete}
        required
        aria-invalid={invalid || undefined}
      />
      <InputGroupAddon align="inline-end">
        <InputGroupButton
          size="icon-xs"
          aria-label={visible ? "Hide password" : "Show password"}
          onClick={() => setVisible((v) => !v)}
        >
          {visible ? <EyeOff /> : <Eye />}
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  );
}

function EmailForm({
  mode,
  status = "idle",
  error,
  fieldErrors,
  onSubmit,
  onSwitch,
  locked = false,
}: AuthFormProps & { mode: "sign-in" | "sign-up"; locked?: boolean }) {
  const id = useId();
  const submitting = status === "submitting";
  const signUp = mode === "sign-up";
  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const read = (key: string) => {
      const v = data.get(key);
      return typeof v === "string" ? v : "";
    };
    onSubmit({ name: signUp ? read("name") : undefined, email: read("email"), password: read("password") });
  }
  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-6" noValidate={false}>
      <FieldGroup className="gap-4">
        {signUp ? (
          <Field data-invalid={Boolean(fieldErrors?.name) || undefined}>
            <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
            <Input id={`${id}-name`} name="name" autoComplete="name" required />
            {fieldErrors?.name ? <FieldError>{fieldErrors.name}</FieldError> : null}
          </Field>
        ) : null}
        <Field data-invalid={Boolean(fieldErrors?.email) || undefined}>
          <FieldLabel htmlFor={`${id}-email`}>Email</FieldLabel>
          <Input
            id={`${id}-email`}
            name="email"
            type="email"
            autoComplete="email"
            placeholder="name@email.com"
            required
            aria-invalid={Boolean(fieldErrors?.email) || undefined}
          />
          {fieldErrors?.email ? <FieldError>{fieldErrors.email}</FieldError> : null}
        </Field>
        <Field data-invalid={Boolean(fieldErrors?.password) || undefined}>
          <FieldLabel htmlFor={`${id}-password`}>Password</FieldLabel>
          <PasswordInput
            id={`${id}-password`}
            invalid={Boolean(fieldErrors?.password)}
            autoComplete={signUp ? "new-password" : "current-password"}
          />
          {fieldErrors?.password ? <FieldError>{fieldErrors.password}</FieldError> : null}
        </Field>
      </FieldGroup>
      <div className="flex flex-col gap-3">
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <Button
          type="submit"
          disabled={locked}
          loading={submitting}
          loadingLabel={signUp ? "Creating account…" : "Signing in…"}
          className="w-full"
        >
          {signUp ? "Create account" : "Sign in"}
        </Button>
        {onSwitch ? (
          <p className="text-center text-sm text-muted-foreground">
            {signUp ? "Already have an account? " : "Don't have an account? "}
            <button type="button" onClick={onSwitch} className="hover:text-foreground hover:underline">
              {signUp ? "Sign in" : "Sign up"}
            </button>
          </p>
        ) : null}
      </div>
    </form>
  );
}

export function AuthCard({ mode, onGoogle, onGitHub, pendingProvider, className, ...form }: AuthCardProps) {
  // Social buttons show only for providers the server enables (the app passes a handler).
  const social = Boolean(onGoogle ?? onGitHub);
  const locked = Boolean(pendingProvider) || form.status === "submitting";
  return (
    <div
      data-slot="auth-card"
      className={cn(
        "flex w-panel max-w-full flex-col gap-6 rounded-surface border border-border bg-card p-6 text-sm",
        className,
      )}
    >
      <h1 className="text-2xl font-semibold tracking-tight">
        {mode === "sign-up" ? "Create your Duck Bot account" : "Sign in to Duck Bot"}
      </h1>
      {social ? (
        <>
          <div className={cn("grid gap-3", onGoogle && onGitHub ? "grid-cols-2" : "grid-cols-1")}>
            {onGoogle ? (
              <Button
                variant="outline"
                onClick={onGoogle}
                disabled={locked}
                loading={pendingProvider === "google"}
                loadingLabel="Opening…"
              >
                <AppLogo app="google" />
                Google
              </Button>
            ) : null}
            {onGitHub ? (
              <Button
                variant="outline"
                onClick={onGitHub}
                disabled={locked}
                loading={pendingProvider === "github"}
                loadingLabel="Opening…"
              >
                <AppLogo app="github" />
                GitHub
              </Button>
            ) : null}
          </div>
          <FieldSeparator className="my-0">or</FieldSeparator>
        </>
      ) : null}
      <EmailForm mode={mode} {...form} locked={Boolean(pendingProvider)} />
    </div>
  );
}

export function AuthEmailForm({ mode, className, ...form }: AuthEmailFormProps) {
  return (
    <div data-slot="auth-email-form" className={cn("w-full px-4 pt-2 pb-8", className)}>
      <EmailForm mode={mode} {...form} />
    </div>
  );
}

export function WelcomeActions({ onGoogle, onGitHub, onEmail, pendingProvider, className }: WelcomeActionsProps) {
  return (
    <div data-slot="welcome-actions" className={cn("flex w-full flex-col gap-3 p-4", className)}>
      <Button
        variant="outline"
        size="lg"
        onClick={onGoogle}
        disabled={pendingProvider !== undefined}
        loading={pendingProvider === "google"}
        loadingLabel="Opening Google…"
      >
        <AppLogo app="google" />
        Continue with Google
      </Button>
      <Button
        variant="outline"
        size="lg"
        onClick={onGitHub}
        disabled={pendingProvider !== undefined}
        loading={pendingProvider === "github"}
        loadingLabel="Opening GitHub…"
      >
        <AppLogo app="github" />
        Continue with GitHub
      </Button>
      <Button variant="ghost" size="lg" onClick={onEmail} disabled={pendingProvider !== undefined}>
        <Mail aria-hidden />
        Continue with email
      </Button>
      <p className="px-4 pt-2 text-center text-sm text-muted-foreground">
        By continuing you agree to the Terms and Privacy Policy.
      </p>
    </div>
  );
}

export function AuthLayout({ children, brand, viewport = "desktop", className }: AuthLayoutProps) {
  if (viewport === "mobile") {
    return (
      <div data-slot="auth-layout" className={cn("flex min-h-svh flex-col bg-background", className)}>
        <div className="h-[600px] shrink-0">{brand ?? <BrandPanel viewport="mobile" />}</div>
        {children}
      </div>
    );
  }
  return (
    <div data-slot="auth-layout" className={cn("flex h-svh w-full bg-muted", className)}>
      <div className="h-full w-1/2 max-w-[720px] shrink-0">{brand ?? <BrandPanel />}</div>
      <div className="relative flex min-w-0 flex-1 flex-col">
        <div className="absolute top-8 left-10 flex items-center gap-2 text-sm font-medium">
          <BrandMark size={32} />
          Duck Bot
        </div>
        <div className="flex flex-1 items-center justify-center p-10">{children}</div>
      </div>
    </div>
  );
}
