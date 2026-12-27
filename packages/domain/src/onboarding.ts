import { z } from "zod";
import { CloudflareAccountId, ModelRef, ModelVendor } from "./brain";
import { Id } from "./ids";

/**
 * Chat-first onboarding (phase-1.md M1 "Onboarding", ADR 0008, Figma lane A).
 * A1 Sign up -> A2 How should I think? -> A3 Enter key -> A4 Key saved.
 * From M2, the A4 chip "Connect email & calendar" -> A5 Composio key -> A6 Sign in to Google.
 * Keys always go through a masked `request_secret` card straight into Vault.
 */
export const OnboardingStep = z.enum([
  "a2-choose-model",
  "a3-enter-key",
  "a4-key-saved",
  "a5-composio-key",
  "a6-google-sign-in",
  "done",
]);
export type OnboardingStep = z.infer<typeof OnboardingStep>;

export const SuggestionChip = z.object({
  id: z.enum(["connect-email-calendar", "plan-my-day", "what-can-you-do"]),
  label: z.string(),
});
export type SuggestionChip = z.infer<typeof SuggestionChip>;

/** At most three Suggestion Chips (ADR 0011). */
export const A4_CHIPS: ReadonlyArray<SuggestionChip> = [
  { id: "connect-email-calendar", label: "Connect email & calendar" },
  { id: "plan-my-day", label: "Plan my day" },
  { id: "what-can-you-do", label: "What can you do?" },
];

export const OnboardingState = z.object({
  step: OnboardingStep,
  /** Vendor and Model chosen on A2. */
  model: ModelRef.nullable(),
  /** Pending masked `request_secret` card for A3 (Model key) or A5 (Composio key). */
  secretRequestId: Id.nullable(),
  /** A4 chips (max 3). Empty after the User leaves A4. */
  chips: z.array(SuggestionChip).max(3),
  /** Google sign-in link on A6 (Composio, expires in 10 minutes). */
  connectLink: z.string().nullable(),
  connectLinkExpiresAt: z.string().nullable(),
});
export type OnboardingState = z.infer<typeof OnboardingState>;

export const OnboardingAction = z.discriminatedUnion("action", [
  /** A2: choose how the Bot thinks. Creates the A3 `request_secret` card for this vendor. */
  z.object({
    action: z.literal("choose-model"),
    vendor: ModelVendor,
    model: z.string().min(1).max(200),
    /** Only older apps send it. The A3 card asks for it now (`SaveSecretInput.accountId`). */
    accountId: CloudflareAccountId.optional(),
  }),
  /** A4 chip: opens the A5 `request_secret` card for the Composio BYOK Key. */
  z.object({ action: z.literal("connect-email-calendar") }),
  /** A6: get the Google sign-in link (Gmail + Calendar through Composio). */
  z.object({ action: z.literal("google-sign-in") }),
  /** Leave onboarding (any step after A4). */
  z.object({ action: z.literal("skip") }),
]);
export type OnboardingAction = z.infer<typeof OnboardingAction>;

/** Facts the state machine reads. All come from the server, never from the client. */
export interface OnboardingFacts {
  hasMainModel: boolean;
  hasModelKey: boolean;
  hasComposioKey: boolean;
  googleConnected: boolean;
  /** Stored progress: the furthest explicit step (A5/A6 are opt-in) or `done`. */
  stored: OnboardingStep | null;
  /** M2 shows the A4 "Connect email & calendar" chip; M1 hides it. */
  appsEnabled: boolean;
}

/** Derive the current step. A2/A3/A4 come from facts; A5, A6, and done are opt-in progress. */
export function onboardingStep(f: OnboardingFacts): OnboardingStep {
  if (f.stored === "done") return "done";
  if (!f.hasMainModel && f.stored !== "a3-enter-key") return "a2-choose-model";
  if (!f.hasModelKey || !f.hasMainModel) return "a3-enter-key";
  if (f.stored === "a5-composio-key") return f.hasComposioKey ? "a6-google-sign-in" : "a5-composio-key";
  if (f.stored === "a6-google-sign-in") return f.googleConnected ? "done" : "a6-google-sign-in";
  return "a4-key-saved";
}

export function onboardingChips(step: OnboardingStep, appsEnabled: boolean): SuggestionChip[] {
  if (step !== "a4-key-saved") return [];
  return A4_CHIPS.filter((c) => appsEnabled || c.id !== "connect-email-calendar").slice(0, 3);
}

export class OnboardingTransitionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OnboardingTransitionError";
  }
}

/** Which actions each step accepts. Anything else is a conflict. */
export function canApplyOnboardingAction(step: OnboardingStep, action: OnboardingAction["action"]): boolean {
  switch (action) {
    case "choose-model":
      return step === "a2-choose-model" || step === "a3-enter-key";
    case "connect-email-calendar":
      return step === "a4-key-saved" || step === "done";
    case "google-sign-in":
      return step === "a6-google-sign-in";
    case "skip":
      return step === "a4-key-saved" || step === "a5-composio-key" || step === "a6-google-sign-in";
  }
}
