import { cn } from "../../lib/cn";
import { Eye, EyeOff, Mail } from "lucide-react";
import { useId, useState, type ComponentProps, type SubmitEvent } from "react";
import { AppLogo } from "../brand/app-logo";
import { BrandDuck, BrandMark } from "../brand/brand";
import { Button } from "../ui/button";
import { Field, FieldError, FieldGroup, FieldLabel, FieldSeparator } from "../ui/field";
import { Input } from "../ui/input";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "../ui/input-group";
import {
  BRAND_PROMISE,
  KEEP_ACCOUNT_TEXT,
  RESET_PASSWORD_TEXT,
  checkAuthForm,
  checkResetPassword,
  type AuthCardProps,
  type AuthEmailFormProps,
  type AuthFieldErrors,
  type AuthFormProps,
  type AuthFormValues,
  type AuthLayoutProps,
  type BrandPanelProps,
  type KeepAccountFormProps,
  type ResetPasswordFormProps,
  type WelcomeActionsProps,
} from "./auth.types";

const DUCK_POSITION = {
  desktop: "left-[12.72%] top-[3.55%] w-[126.45%] max-xl:top-[90px] max-lg:top-[72px] max-lg:w-[140%]",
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
          viewport === "mobile"
            ? "max-w-[288px] p-6 text-2xl/[30px]"
            : "max-w-[676px] px-12 pt-12 text-[32px]/10 max-lg:px-7 max-lg:pt-7 max-lg:text-[26px]/8",
        )}
      >
        {promise}
      </p>
      <BrandDuck mirrored className={cn("absolute max-w-none", DUCK_POSITION[viewport])} />
    </div>
  );
}

/** Input attributes that connect a field with its error. */
const errorProps = (id: string, error: string | undefined) =>
  error ? { "aria-invalid": true, "aria-describedby": `${id}-error` } : {};

function PasswordInput({ id, error, signUp }: { id: string; error: string | undefined; signUp: boolean }) {
  const [visible, setVisible] = useState(false);
  return (
    <InputGroup>
      <InputGroupInput
        id={id}
        name="password"
        type={visible ? "text" : "password"}
        autoComplete={signUp ? "new-password" : "current-password"}
        placeholder={signUp ? "At least 8 characters" : "••••••••"}
        required
        {...errorProps(id, error)}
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

/** A quiet link in the forms. */
function TextButton({ className, ...props }: ComponentProps<"button">) {
  return (
    <button
      type="button"
      className={cn(
        "focus-line rounded-sm text-sm text-muted-foreground outline-none enabled:hover:text-foreground enabled:hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

function EmailForm({
  mode,
  status = "idle",
  error,
  fieldErrors,
  onSubmit,
  onSwitch,
  onForgot,
  locked = false,
}: AuthFormProps & { mode: "sign-in" | "sign-up"; locked?: boolean }) {
  const id = useId();
  const submitting = status === "submitting";
  const signUp = mode === "sign-up";
  const [formErrors, setFormErrors] = useState<AuthFieldErrors>({});
  const errors = { ...fieldErrors, ...formErrors };
  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || locked) return;
    const data = new FormData(event.currentTarget);
    const read = (key: string) => {
      const v = data.get(key);
      return typeof v === "string" ? v : "";
    };
    const values: AuthFormValues = {
      name: signUp ? read("name") : undefined,
      email: read("email"),
      password: read("password"),
    };
    const invalid = checkAuthForm(mode, values);
    setFormErrors(invalid);
    const first = (["name", "email", "password"] as const).find((key) => invalid[key]);
    if (first) event.currentTarget.querySelector<HTMLInputElement>(`input[name=${first}]`)?.focus();
    else onSubmit(values);
  }
  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-6" noValidate>
      <FieldGroup className="gap-4">
        {signUp ? (
          <Field data-invalid={Boolean(errors.name) || undefined}>
            <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
            <Input
              id={`${id}-name`}
              name="name"
              autoComplete="name"
              placeholder="Full name"
              required
              {...errorProps(`${id}-name`, errors.name)}
            />
            {errors.name ? <FieldError id={`${id}-name-error`}>{errors.name}</FieldError> : null}
          </Field>
        ) : null}
        <Field data-invalid={Boolean(errors.email) || undefined}>
          <FieldLabel htmlFor={`${id}-email`}>Email</FieldLabel>
          <Input
            id={`${id}-email`}
            name="email"
            type="email"
            autoComplete="email"
            placeholder="name@email.com"
            required
            {...errorProps(`${id}-email`, errors.email)}
          />
          {errors.email ? <FieldError id={`${id}-email-error`}>{errors.email}</FieldError> : null}
        </Field>
        <Field data-invalid={Boolean(errors.password) || undefined}>
          <FieldLabel htmlFor={`${id}-password`}>Password</FieldLabel>
          <PasswordInput id={`${id}-password`} error={errors.password} signUp={signUp} />
          {errors.password ? <FieldError id={`${id}-password-error`}>{errors.password}</FieldError> : null}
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
          loadingLabel={signUp ? "Creating…" : "Signing in…"}
          className="h-10 w-full"
        >
          {signUp ? "Create account" : "Sign in"}
        </Button>
        {onForgot && !signUp ? (
          <TextButton onClick={onForgot} disabled={submitting || locked} className="self-center">
            Forgot password?
          </TextButton>
        ) : null}
        {onSwitch ? (
          <p className="text-center text-sm text-muted-foreground">
            {signUp ? "Already have an account? " : "Don't have an account? "}
            <TextButton onClick={onSwitch} disabled={submitting || locked}>
              {signUp ? "Sign in" : "Sign up"}
            </TextButton>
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
      className={cn("flex w-panel max-w-full flex-col gap-6 rounded-surface bg-raised p-6 text-sm", className)}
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
                className="h-10"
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
                className="h-10"
              >
                <AppLogo app="github" />
                GitHub
              </Button>
            ) : null}
          </div>
          <FieldSeparator className="my-0 *:data-[slot=field-separator-content]:bg-raised">or</FieldSeparator>
        </>
      ) : null}
      <EmailForm mode={mode} {...form} locked={Boolean(pendingProvider)} />
    </div>
  );
}

/** One step of `/reset-password` (K5–K8), on the card of `AuthLayout`. */
export function ResetPasswordForm({
  view,
  email = "",
  status = "idle",
  error,
  onSubmit,
  onBack,
  className,
}: ResetPasswordFormProps) {
  const id = useId();
  const text = RESET_PASSWORD_TEXT[view];
  const submitting = status === "submitting";
  const [invalid, setInvalid] = useState<string>();
  const fieldError = view === "request" || view === "new-password" ? invalid : undefined;
  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    const field = event.currentTarget.querySelector("input");
    const value = field?.value ?? "";
    const problem = checkResetPassword(view, value);
    setInvalid(problem);
    if (problem) field?.focus();
    else onSubmit(value);
  }
  return (
    <form
      data-slot="reset-password"
      onSubmit={handleSubmit}
      className={cn("flex w-panel max-w-full flex-col gap-6 bg-raised p-6 text-sm", className)}
      noValidate
    >
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{text.title}</h1>
        <p className="wrap-anywhere text-muted-foreground">{text.description(email)}</p>
      </div>
      {view === "request" ? (
        <Field data-invalid={Boolean(fieldError) || undefined}>
          <FieldLabel htmlFor={id}>Email</FieldLabel>
          <Input
            id={id}
            name="email"
            type="email"
            autoComplete="email"
            placeholder="name@email.com"
            required
            {...errorProps(id, fieldError)}
          />
          {fieldError ? <FieldError id={`${id}-error`}>{fieldError}</FieldError> : null}
        </Field>
      ) : null}
      {view === "new-password" ? (
        <Field data-invalid={Boolean(fieldError) || undefined}>
          <FieldLabel htmlFor={id}>New password</FieldLabel>
          <PasswordInput id={id} error={fieldError} signUp />
          {fieldError ? <FieldError id={`${id}-error`}>{fieldError}</FieldError> : null}
        </Field>
      ) : null}
      <div className="flex flex-col gap-3">
        {error ? (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        ) : null}
        <Button type="submit" loading={submitting} loadingLabel={text.pending} className="h-10 w-full">
          {text.action}
        </Button>
        {onBack && view !== "new-password" ? (
          <TextButton onClick={onBack} className="self-center">
            Back to sign in
          </TextButton>
        ) : null}
      </div>
    </form>
  );
}

export function KeepAccountForm({
  date,
  ended = false,
  pending = null,
  onKeep,
  onLogOut,
  className,
}: KeepAccountFormProps) {
  const text = KEEP_ACCOUNT_TEXT;
  return (
    <div data-slot="keep-account" className={cn("flex w-panel max-w-full flex-col gap-6 p-6 text-sm", className)}>
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{text.title}</h1>
        <p className="text-muted-foreground">{text.description(date, ended)}</p>
      </div>
      <div className="flex flex-col gap-3">
        <Button
          onClick={onKeep}
          disabled={ended || pending === "log-out"}
          loading={pending === "keep"}
          loadingLabel={text.keeping}
          className="h-10 w-full"
        >
          {text.keep}
        </Button>
        <TextButton onClick={onLogOut} disabled={pending !== null} className="self-center">
          {text.logOut}
        </TextButton>
      </div>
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

export function WelcomeActions({
  onGoogle,
  onGitHub,
  onEmail,
  pendingProvider,
  locked = false,
  className,
}: WelcomeActionsProps) {
  const disabled = locked || pendingProvider !== undefined;
  return (
    <div data-slot="welcome-actions" className={cn("flex w-full flex-col gap-3 p-4", className)}>
      {onGoogle ? (
        <Button
          variant="outline"
          size="lg"
          onClick={onGoogle}
          disabled={disabled}
          loading={pendingProvider === "google"}
          loadingLabel="Opening Google…"
        >
          <AppLogo app="google" />
          Continue with Google
        </Button>
      ) : null}
      {onGitHub ? (
        <Button
          variant="outline"
          size="lg"
          onClick={onGitHub}
          disabled={disabled}
          loading={pendingProvider === "github"}
          loadingLabel="Opening GitHub…"
        >
          <AppLogo app="github" />
          Continue with GitHub
        </Button>
      ) : null}
      <Button variant="ghost" size="lg" onClick={onEmail} disabled={disabled}>
        <Mail aria-hidden />
        Continue with email
      </Button>
      <p className="px-4 pt-2 text-center text-sm text-muted-foreground">
        By continuing you agree to the Terms and Privacy Policy.
      </p>
    </div>
  );
}

export function AuthLayout({ children, brand, server, viewport = "desktop", className }: AuthLayoutProps) {
  if (viewport === "mobile") {
    return (
      <div data-slot="auth-layout" className={cn("flex min-h-svh flex-col bg-background", className)}>
        <div className="h-[600px] shrink-0">{brand ?? <BrandPanel viewport="mobile" />}</div>
        {children}
      </div>
    );
  }
  return (
    <div data-slot="auth-layout" className={cn("flex h-svh w-full gap-2 bg-sidebar p-2", className)}>
      {/* A narrow window has no space for the two sides. */}
      <div className="max-w-[720px] min-w-0 basis-1/2 overflow-hidden rounded-2xl max-md:hidden">
        {brand ?? <BrandPanel />}
      </div>
      <div className="flex min-w-0 grow basis-1/2 flex-col overflow-y-auto rounded-2xl bg-raised p-6 shadow-solid-card">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <BrandMark size={32} />
          Duck Bot
          {server}
        </div>
        {/* The bottom space has the height of the logo, so the form is in the center of the card. */}
        <div className="m-auto flex w-full justify-center pb-8">{children}</div>
      </div>
    </div>
  );
}
