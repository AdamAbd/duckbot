import type { ReactNode } from "react";
import type { Viewport } from "../../lib/types";

export const BRAND_PROMISE = "A small team of ducks that keeps working while you’re away.";

/** Brand side of the auth page: brand-blue panel, mirrored duck, one Georgia promise line (32 px exception). */
export interface BrandPanelProps {
  promise?: string;
  viewport?: "desktop" | "tablet" | "mobile";
  className?: string;
}

export type AuthStatus = "idle" | "submitting";

export interface AuthFormValues {
  name?: string;
  email: string;
  password: string;
}

/** One short line for each field with a problem. */
export type AuthFieldErrors = Partial<Record<keyof AuthFormValues, string>>;

/** The server uses the same minimum. */
const MIN_PASSWORD = 8;
const MAX_PASSWORD = 128;

const emailError = (email: string) => (/^[^\s@]+@[^\s@]+$/.test(email.trim()) ? undefined : "Enter a valid email.");

/** Checks before the request. Each error shows below its field. */
export function checkAuthForm(mode: "sign-in" | "sign-up", values: AuthFormValues): AuthFieldErrors {
  const errors: AuthFieldErrors = {};
  const signUp = mode === "sign-up";
  if (signUp && !values.name?.trim()) errors.name = "Enter your name.";
  const email = emailError(values.email);
  if (email) errors.email = email;
  if (!values.password) errors.password = "Enter your password.";
  else if (signUp && values.password.length < MIN_PASSWORD) errors.password = "Use at least 8 characters.";
  return errors;
}

/** Shared props of the sign-in and sign-up forms. Errors of the server are one short line. */
export interface AuthFormProps {
  status?: AuthStatus;
  /** Form-level error, for example `Incorrect email or password. Try again.` */
  error?: string;
  /** Field errors from the server. */
  fieldErrors?: AuthFieldErrors;
  onSubmit: (values: AuthFormValues) => void;
  /** Switch between sign-in and sign-up. */
  onSwitch?: () => void;
  /** `Forgot password?` on sign-in. Without it, the link does not show: the server cannot send email. */
  onForgot?: () => void;
}

/** Sign in / Sign up form (400) on the solid card of `AuthLayout`: title, Google + GitHub, `or`, email form, switch line. */
export interface AuthCardProps extends AuthFormProps {
  mode: "sign-in" | "sign-up";
  onGoogle?: () => void;
  onGitHub?: () => void;
  /** Which OAuth provider is redirecting now. */
  pendingProvider?: "google" | "github";
  className?: string;
}

/** Email form shown inside the mobile auth drawer (390). */
export interface AuthEmailFormProps extends AuthFormProps {
  mode: "sign-in" | "sign-up";
  className?: string;
}

/** Mobile auth front: Continue with Google / GitHub / email, terms line. */
export interface WelcomeActionsProps {
  onGoogle?: () => void;
  onGitHub?: () => void;
  onEmail?: () => void;
  /** Google or GitHub sign-in waits for the server. */
  pendingProvider?: "google" | "github";
  /** The email form waits for the server. */
  locked?: boolean;
  className?: string;
}

/** Split auth page: Brand Panel left, one solid card right with the logo and the centered 400 form. */
export interface AuthLayoutProps {
  children: ReactNode;
  brand?: ReactNode;
  server?: ReactNode;
  viewport?: Viewport;
  className?: string;
}

/** `Keep your account?` (Figma K14, mobile K15): the only page of an account that the User deleted. */
export interface KeepAccountFormProps {
  /** The final date, for example `31 December`. */
  date: string;
  /** The final date is here, so `Keep account` is off. It stays in its place. */
  ended?: boolean;
  /** The work after a click. Both actions are locked. */
  pending?: "keep" | "log-out" | null;
  onKeep: () => void;
  onLogOut: () => void;
  className?: string;
}

export const KEEP_ACCOUNT_TEXT = {
  title: "Keep your account?",
  description: (date: string, ended: boolean) =>
    ended
      ? `The time to keep it ended on ${date}. Duck Bot deletes it now, and your Bots stay stopped.`
      : `Duck Bot deletes it on ${date}. Your Bots are stopped until you decide.`,
  keep: "Keep account",
  keeping: "Opening…",
  logOut: "Log out",
};

/** The steps of `/reset-password` (K5–K8): ask, sent, choose a password, and a used or old link. */
export type ResetPasswordView = "request" | "sent" | "new-password" | "expired";

export interface ResetPasswordFormProps {
  view: ResetPasswordView;
  /** The email of the request, for `sent`. */
  email?: string;
  status?: AuthStatus;
  /** One short line from the server. */
  error?: string;
  /** The email in `request`, the password in `new-password`, else an empty text. */
  onSubmit: (value: string) => void;
  /** `Back to sign in`. `new-password` does not show it. */
  onBack?: () => void;
  className?: string;
}

export const RESET_PASSWORD_TEXT: Record<
  ResetPasswordView,
  { title: string; description: (email: string) => string; action: string; pending: string }
> = {
  request: {
    title: "Reset your password",
    description: () => "Enter your email. We send you a link.",
    action: "Send link",
    pending: "Sending…",
  },
  sent: {
    title: "Check your email",
    // The same text for each email, so nobody finds out who has an account.
    description: (email) => `If ${email} has an account, the link is there. It works for 1 hour.`,
    action: "Send again",
    pending: "Sending…",
  },
  "new-password": {
    title: "Choose a new password",
    description: () => "Your other devices are logged out, and Coding Agents must connect again.",
    action: "Save password",
    pending: "Saving…",
  },
  expired: {
    title: "This link has expired",
    description: () => "A link works one time and for 1 hour. Ask for a new one.",
    action: "Send a new link",
    pending: "Sending…",
  },
};

/** The check of the one field before the request. */
export function checkResetPassword(view: ResetPasswordView, value: string): string | undefined {
  if (view === "request") return emailError(value);
  if (view !== "new-password") return undefined;
  if (value.length < MIN_PASSWORD) return "Use at least 8 characters.";
  return value.length > MAX_PASSWORD ? `Use ${MAX_PASSWORD} characters or fewer.` : undefined;
}
