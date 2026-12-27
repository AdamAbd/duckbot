import type { ReactNode } from "react";

/** Text of the error beside each field. No text: the value is correct. */
export interface RequestSecretErrors {
  value?: string;
  extra?: string;
}

export interface RequestSecretCardProps {
  /** Line above the title, for example `DeskCardHeader`. */
  meta?: ReactNode;
  /** For example `Add your Anthropic key` or `Add GITHUB_TOKEN`. */
  title: string;
  /** Default: `Saved to your Vault. Chat, Memory and logs never see the value.` */
  description?: string;
  /** Default `Paste key`. */
  placeholder?: string;
  /**
   * Receives the value once, on Save. The caller sends it straight to the Vault API
   * (never into chat, Memory or logs) and then sets `status`.
   */
  onSave?: (value: string, extra: string) => void;
  /**
   * A second value that the User saves together with the Secret, for example an account ID. It is
   * not masked, and it stays in its field after Save.
   */
  extraField?: { label: string };
  /** Runs on Save. With an error, both values stay in their fields and `onSave` does not run. */
  check?: (value: string, extra: string) => RequestSecretErrors;
  /** Host that receives the Secret, from the server record. Shows `Used only with <host>`. */
  host?: string;
  /** Shows `Not now`. The caller cancels the request on the server and then replaces the card. */
  onCancel?: () => void;
  /**
   * `saving` and `cancelling` show a spinner and stop both buttons; `saved` shows the saved line;
   * `error` shows `message`.
   */
  status?: "idle" | "saving" | "cancelling" | "saved" | "error";
  message?: string;
  className?: string;
}
