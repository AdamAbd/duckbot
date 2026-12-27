import { Eye, EyeOff, Mail } from "lucide-react-native";
import { useState } from "react";
import { Pressable, StatusBar, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon, Text, cn } from "../../lib/rn";
import { AppLogo } from "../brand/app-logo.native";
import { BrandDuck, BrandMark } from "../brand/brand.native";
import { Button } from "../ui/button.native";
import { Field, FieldError, FieldGroup, FieldLabel, FieldSeparator } from "../ui/field.native";
import { Input } from "../ui/input.native";
import {
  BRAND_PROMISE,
  checkAuthForm,
  type AuthCardProps,
  type AuthFormProps,
  type AuthEmailFormProps,
  type AuthFieldErrors,
  type AuthLayoutProps,
  type BrandPanelProps,
  type WelcomeActionsProps,
} from "./auth.types";

/** Brand panel: brand-blue, one serif promise line, the big mirrored duck (K2). */
export function BrandPanel({ promise = BRAND_PROMISE, viewport = "mobile", className }: BrandPanelProps) {
  return (
    <View className={cn("relative h-full w-full overflow-hidden bg-brand-duck-blue", className)}>
      <Text
        className={cn(
          "relative z-10 font-serif text-primary-foreground",
          viewport === "mobile"
            ? "max-w-[312px] p-6 text-2xl leading-[30px]"
            : "max-w-[576px] px-12 pt-12 text-[32px] leading-10",
        )}
      >
        {promise}
      </Text>
      {viewport === "mobile" ? (
        // Figma K2: the duck fills the space below the promise and scales with it, so it never goes behind the
        // text on a short phone. The SVG has 15% of empty space above the head; `top` removes it.
        <View className="min-h-0 flex-1">
          <View
            className="absolute right-0"
            style={{ top: "-24%", height: "160%", aspectRatio: 480 / 572, transform: [{ translateX: "39%" }] }}
          >
            <BrandDuck mirrored />
          </View>
        </View>
      ) : (
        <BrandDuck mirrored className="absolute top-[55px] left-[105px] w-[890px]" />
      )}
    </View>
  );
}

function PasswordInput({
  value,
  onChange,
  invalid,
  signUp,
}: {
  value: string;
  onChange: (v: string) => void;
  invalid: boolean;
  signUp: boolean;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <View className="relative justify-center">
      <Input
        type={visible ? "text" : "password"}
        value={value}
        onValueChange={onChange}
        autoComplete={signUp ? "new-password" : "current-password"}
        autoCapitalize="none"
        placeholder={signUp ? "At least 8 characters" : "••••••••"}
        aria-invalid={invalid || undefined}
        className="pr-10"
      />
      <Pressable
        role="button"
        aria-label={visible ? "Hide password" : "Show password"}
        onPress={() => setVisible((v) => !v)}
        className="absolute right-1.5 size-7 items-center justify-center rounded-control active:bg-muted"
      >
        <Icon as={visible ? EyeOff : Eye} className="text-muted-foreground" />
      </Pressable>
    </View>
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
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const submitting = status === "submitting";
  const signUp = mode === "sign-up";
  const [formErrors, setFormErrors] = useState<AuthFieldErrors>({});
  const errors = { ...fieldErrors, ...formErrors };
  const submit = () => {
    const values = { name: signUp ? name : undefined, email, password };
    const invalid = checkAuthForm(mode, values);
    setFormErrors(invalid);
    if (Object.keys(invalid).length === 0) onSubmit(values);
  };
  return (
    <View className="flex-col gap-6">
      <FieldGroup className="gap-4">
        {signUp ? (
          <Field data-invalid={Boolean(errors.name) || undefined}>
            <FieldLabel>Name</FieldLabel>
            <Input
              value={name}
              onValueChange={setName}
              autoComplete="name"
              placeholder="Full name"
              aria-invalid={Boolean(errors.name) || undefined}
            />
            {errors.name ? <FieldError>{errors.name}</FieldError> : null}
          </Field>
        ) : null}
        <Field data-invalid={Boolean(errors.email) || undefined}>
          <FieldLabel>Email</FieldLabel>
          <Input
            value={email}
            onValueChange={setEmail}
            type="email"
            autoComplete="email"
            placeholder="name@email.com"
            aria-invalid={Boolean(errors.email) || undefined}
          />
          {errors.email ? <FieldError>{errors.email}</FieldError> : null}
        </Field>
        <Field data-invalid={Boolean(errors.password) || undefined}>
          <FieldLabel>Password</FieldLabel>
          <PasswordInput value={password} onChange={setPassword} invalid={Boolean(errors.password)} signUp={signUp} />
          {errors.password ? <FieldError>{errors.password}</FieldError> : null}
        </Field>
      </FieldGroup>
      <View className="flex-col gap-3">
        {error ? (
          <Text role="alert" className="text-destructive">
            {error}
          </Text>
        ) : null}
        <Button
          onPress={submit}
          disabled={locked}
          loading={submitting}
          loadingLabel={signUp ? "Creating…" : "Signing in…"}
          size="lg"
          className="w-full"
        >
          {signUp ? "Create account" : "Sign in"}
        </Button>
        {onSwitch ? (
          <View className="flex-row justify-center">
            <Text className="text-muted-foreground">
              {signUp ? "Already have an account? " : "Don't have an account? "}
            </Text>
            <Pressable
              role="button"
              onPress={onSwitch}
              disabled={submitting || locked}
              hitSlop={14}
              className={cn((submitting || locked) && "opacity-50")}
            >
              <Text className="text-muted-foreground">{signUp ? "Sign in" : "Sign up"}</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    </View>
  );
}

export function AuthCard({ mode, onGoogle, onGitHub, pendingProvider, className, ...form }: AuthCardProps) {
  // Social buttons show only for providers the server enables (the app passes a handler).
  const social = Boolean(onGoogle ?? onGitHub);
  const locked = Boolean(pendingProvider) || form.status === "submitting";
  return (
    <View
      className={cn(
        "w-full max-w-panel flex-col gap-6 rounded-surface border border-border bg-raised p-6 shadow-solid-card",
        className,
      )}
    >
      <Text role="heading" className="text-2xl font-semibold tracking-tight">
        {mode === "sign-up" ? "Create your Duck Bot account" : "Sign in to Duck Bot"}
      </Text>
      {social ? (
        <>
          <View className="flex-row gap-3">
            {onGoogle ? (
              <Button
                variant="outline"
                onPress={onGoogle}
                disabled={locked}
                loading={pendingProvider === "google"}
                loadingLabel="Opening…"
                className="flex-1"
              >
                <AppLogo app="google" />
                Google
              </Button>
            ) : null}
            {onGitHub ? (
              <Button
                variant="outline"
                onPress={onGitHub}
                disabled={locked}
                loading={pendingProvider === "github"}
                loadingLabel="Opening…"
                className="flex-1"
              >
                <AppLogo app="github" />
                GitHub
              </Button>
            ) : null}
          </View>
          <FieldSeparator>or</FieldSeparator>
        </>
      ) : null}
      <EmailForm mode={mode} {...form} locked={Boolean(pendingProvider)} />
    </View>
  );
}

/** Email form inside the mobile auth drawer (K3/K4). */
export function AuthEmailForm({ mode, className, ...form }: AuthEmailFormProps) {
  return (
    <View className={cn("w-full px-4 pt-2 pb-8", className)}>
      <EmailForm mode={mode} {...form} />
    </View>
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
    <View className={cn("w-full flex-col gap-3 p-4", className)}>
      {/* A provider shows only when the server enables it (the app passes a handler). */}
      {onGoogle ? (
        <Button
          variant="outline"
          size="lg"
          onPress={onGoogle}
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
          onPress={onGitHub}
          disabled={disabled}
          loading={pendingProvider === "github"}
          loadingLabel="Opening GitHub…"
        >
          <AppLogo app="github" />
          Continue with GitHub
        </Button>
      ) : null}
      <Button variant="ghost" size="lg" onPress={onEmail} disabled={disabled}>
        <Icon as={Mail} />
        Continue with email
      </Button>
      <Text className="px-4 pt-2 text-center text-muted-foreground">
        By continuing you agree to the Terms and Privacy Policy.
      </Text>
    </View>
  );
}

/** Mobile (K2): brand panel on top (fills the space), actions on a muted sheet below. */
export function AuthLayout({ children, brand, viewport = "mobile", className }: AuthLayoutProps) {
  const insets = useSafeAreaInsets();
  if (viewport === "mobile") {
    // Edge to edge: the brand blue runs under the status bar (light icons), the sheet clears the gesture bar.
    return (
      <View className={cn("flex-1 flex-col bg-muted", className)} style={{ paddingBottom: insets.bottom }}>
        <StatusBar barStyle="light-content" />
        <View className="min-h-0 flex-1 bg-brand-duck-blue" style={{ paddingTop: insets.top }}>
          {brand ?? <BrandPanel viewport="mobile" />}
        </View>
        {children}
      </View>
    );
  }
  return (
    <View className={cn("flex-1 items-center justify-center bg-sidebar p-4", className)}>
      <View className="absolute top-8 left-6 flex-row items-center gap-2">
        <BrandMark size={32} />
        <Text className="font-medium">Duck Bot</Text>
      </View>
      {children}
    </View>
  );
}
