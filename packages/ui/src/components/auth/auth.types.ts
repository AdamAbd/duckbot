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

/** Shared props of the sign-in and sign-up forms. All errors come from the server as one short line. */
export interface AuthFormProps {
  status?: AuthStatus;
  /** Form-level error, for example `Wrong email or password.` */
  error?: string;
  /** Field errors from the server. */
  fieldErrors?: Partial<Record<keyof AuthFormValues, string>>;
  onSubmit: (values: AuthFormValues) => void;
  /** Switch between sign-in and sign-up. */
  onSwitch?: () => void;
}

/** Sign in / Sign up card (400): title, Google + GitHub, `or`, email form, switch line. */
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
  className?: string;
}

/** Split auth page: Brand Panel left (720), muted side right with logo and the centered 400 card. */
export interface AuthLayoutProps {
  children: ReactNode;
  brand?: ReactNode;
  viewport?: Viewport;
  className?: string;
}
