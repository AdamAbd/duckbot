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

/** Checks before the request. Each error shows below its field. */
export function checkAuthForm(mode: "sign-in" | "sign-up", values: AuthFormValues): AuthFieldErrors {
  const errors: AuthFieldErrors = {};
  const signUp = mode === "sign-up";
  if (signUp && !values.name?.trim()) errors.name = "Enter your name.";
  if (!/^[^\s@]+@[^\s@]+$/.test(values.email.trim())) errors.email = "Enter a valid email.";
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
  viewport?: Viewport;
  className?: string;
}
