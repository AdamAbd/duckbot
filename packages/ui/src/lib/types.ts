/**
 * Shared plain-data types for @duckbot/ui prop contracts. Web (`.web.tsx`) and native
 * (`.native.tsx`) components use the same types. Never put server or SDK types here.
 */
import type { ReactNode } from "react";

/** The three drawn Duck Bot characters (Figma `Feature / Shell / Duck Avatar › Bot`). */
export type DuckCharacter = "chief-of-staff" | "code-bot" | "research-bot";

/** Bot Tint of the bubbles in Groups and Channels (tokens `tint/*`). */
export type BotTint = "chief-of-staff" | "research-bot" | "code-bot" | "blue" | "violet" | "pink" | "cyan" | "yellow";

/** Color of a Desktop or a Computer, saved in the account. */
export type ComputerColor = "violet" | "cyan" | "orange" | "green" | "pink" | "yellow" | "blue" | "gray";

/** App and vendor logos (Figma `icon/brand-*`). */
export type AppLogoName =
  | `app-${string}`
  | "anthropic"
  | "antigravity"
  | "opencode"
  | "claude"
  | "claude-code"
  | "resend"
  | "cloudflare"
  | "vercel"
  | "codex"
  | "elevenlabs"
  | "gemini"
  | "github"
  | "gmail"
  | "google"
  | "google-calendar"
  | "google-drive"
  | "google-sheets"
  | "hubspot"
  | "dropbox"
  | "supabase"
  | "asana"
  | "todoist"
  | "airtable"
  | "stripe"
  | "clickup"
  | "sentry"
  | "jira"
  | "trello"
  | "linear"
  | "notion"
  | "openai"
  | "openrouter"
  | "slack"
  | "telegram";

/** A Bot as the UI shows it: a name and a duck. */
export interface BotRef {
  name: string;
  character: DuckCharacter;
}

/** Desktop is the default. Mobile uses the 358 content width. */
export type Viewport = "desktop" | "mobile";

/** One action button. Cards show at most two (Outline, then primary). */
export interface ActionProps {
  label: string;
  onAction?: () => void;
  disabled?: boolean;
  /** The User waits for a server: see `loading` of `Button`. */
  loading?: boolean;
  /** For example `Connecting…`. */
  loadingLabel?: string;
}

export type Slot = ReactNode;
