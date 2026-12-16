import type { ReactNode } from "react";
import type { ActionProps } from "../../lib/types";

export type SettingsTab = "account" | "models" | "apps" | "skills" | "vault" | "computers" | "usage";

/** Global settings modal (880×828): nav left, page right. */
export interface SettingsModalProps {
  showIndex?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tab: SettingsTab;
  onTabChange: (tab: SettingsTab) => void;
  /** Override the page title (default: the tab name). Drill-in pages set their own title. */
  title?: string;
  /** Override the page description (default: Figma copy per tab). */
  description?: string;
  /** Shows a back button before the title (drill-in pages). */
  onBack?: () => void;
  /** Header action, for example `Add secret` (Vault) or `Pair a Desktop` (Computers). */
  action?: ActionProps;
  /** `default` (primary) for review pages: `Install` (H7), `Connect` (H8), `Add` (H9). Default `outline`. */
  actionVariant?: "outline" | "default";
  children?: ReactNode;
  /**
   * Mobile Settings Sheet (M1) only: the second card has `Notifications` and `Log out`.
   * The sheet opens on the list; picking a row calls `onTabChange` and shows that page. Desktop ignores both.
   */
  onNotifications?: () => void;
  onLogOut?: () => void;
}

/** Copy from Figma for each tab. */
export const SETTINGS_TABS: readonly { value: SettingsTab; label: string; description: string }[] = [
  { value: "account", label: "Account", description: "Your sign-in and how Duck Bot shows time." },
  { value: "models", label: "Models", description: "How your Bots think. Uses your own keys." },
  { value: "apps", label: "Apps", description: "Apps your Bots can use. Each Bot picks its own." },
  { value: "skills", label: "Skills", description: "Skills teach your Bots how to do a task." },
  { value: "vault", label: "Vault", description: "Keys your Bots use. Bots never see the values." },
  { value: "computers", label: "Computers", description: "Where Bots run commands, Skills and coding agents." },
  { value: "usage", label: "Usage", description: "What your Bots used and what your coding agents have left." },
];
