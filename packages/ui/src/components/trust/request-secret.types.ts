export interface RequestSecretCardProps {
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
  onSave?: (value: string) => void;
  /** `saving` shows a spinner; `saved` shows the saved line; `error` shows `message`. */
  status?: "idle" | "saving" | "saved" | "error";
  message?: string;
  className?: string;
}
