import { queryKeys, useApplyOnboarding, usePlatform } from "@duckbot/data";
import { KeyHelp } from "../settings/key-guide";
import { CloudflareAccountId, type ModelVendor, type OnboardingState } from "@duckbot/domain";
import {
  Box,
  Input,
  ChatMessage,
  ChatTurn,
  ChoiceListCard,
  SuggestionChips,
  ThreadCard,
  WorkedTrace,
  type MessageListItem,
} from "@duckbot/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "@duckbot/ui";
import { VENDOR_STARTER_MODELS, vendorLabel as providerName, VENDOR_BLURBS } from "../settings/catalog";
import { messageActions } from "./message-actions";
import { SavedRow, SecretRequestBlock } from "./secret-card";

/**
 * Chat-first onboarding transcript (Figma lane A, A2–A6). Driven only by the server onboarding
 * state; the transcript itself is not persisted, so the client draws it from the step.
 */

const VENDORS: ReadonlyArray<{ id: ModelVendor; label: string; description: string; model: string }> = [
  { id: "anthropic", label: "Anthropic", description: "Opus, Sonnet and Haiku", model: "claude-sonnet-5-5" },
  { id: "openai", label: "OpenAI", description: "GPT models", model: "gpt-5.5" },
  { id: "google", label: "Google", description: "Gemini models", model: "gemini-3-pro" },
  ...(["workers-ai", "vercel-ai-gateway"] as const).map((id) => ({
    id,
    label: providerName(id),
    description: VENDOR_BLURBS[id],
    model: VENDOR_STARTER_MODELS[id][0]!,
  })),
];

/** A4 chips as drawn in Figma. The server sends only which apps chip is allowed. */
export const A4_CHIP_LABELS = {
  connect: "Connect email & calendar",
  routine: "Pick a routine",
  chat: "Just chat",
} as const;

export function vendorLabel(vendor: string | undefined): string {
  return VENDORS.find((v) => v.id === vendor)?.label ?? "model";
}

/** An introduction message comes from the app, so it has no `Retry`. */
function botMessage(text: string) {
  return <ChatMessage sender="bot" text={text} actions={messageActions({ text })} />;
}

function botLine(id: string, text: string): MessageListItem {
  return { id, node: botMessage(text) };
}

function ChooseModel({ onChosen }: { onChosen: () => void }) {
  const apply = useApplyOnboarding();
  const [value, setValue] = useState<string>("anthropic");
  const [accountId, setAccountId] = useState("");
  const workers = value === "workers-ai";
  return (
    <Box className="flex flex-col gap-2">
      {workers ? (
        <>
          {" "}
          <KeyHelp service="workers-ai" />
          <Input
            aria-label="Cloudflare account ID"
            placeholder="Cloudflare account ID (32 characters)"
            value={accountId}
            onChange={(e: { target: { value: string } }) => setAccountId(e.target.value.trim().toLowerCase())}
          />
        </>
      ) : null}
      <ChoiceListCard
        title="Which model key do you have?"
        choices={VENDORS.map((v) => ({ id: v.id, label: v.label, description: v.description }))}
        value={value}
        onValueChange={setValue}
        primaryAction={{
          label: "Continue",
          loading: apply.isPending,
          loadingLabel: "Saving…",
          disabled: !value || (workers && !CloudflareAccountId.safeParse(accountId).success),
          onAction: () => {
            const vendor = VENDORS.find((v) => v.id === value);
            if (!vendor) return;
            apply.mutate(
              { action: "choose-model", vendor: vendor.id, model: vendor.model, ...(workers ? { accountId } : {}) },
              { onSuccess: onChosen, onError: () => toast.error("Couldn't save that. Try again.") },
            );
          },
        }}
      />
    </Box>
  );
}

function GoogleSignIn({ state }: { state: OnboardingState }) {
  const apply = useApplyOnboarding();
  const platform = usePlatform();
  return (
    <ThreadCard
      title="Sign in to Google"
      description="Google asks you to sign in. Duck Bot never sees your password."
      primaryAction={{
        label: "Sign in",
        loading: apply.isPending,
        loadingLabel: "Opening…",
        onAction: () =>
          apply.mutate(
            { action: "google-sign-in" },
            {
              onSuccess: (next) => {
                const link = next.connectLink ?? state.connectLink;
                if (link) void platform.openExternal(link);
              },
              onError: () => toast.error("Couldn't open Google. Try again."),
            },
          ),
      }}
    />
  );
}

export interface OnboardingHandlers {
  /** A4 `Pick a routine` / `Just chat`: leave onboarding (and maybe send a first message). */
  onChip: (chip: keyof typeof A4_CHIP_LABELS) => void;
  onScroll?: () => void;
}

/** Transcript items for the current onboarding step (empty when onboarding is done). */
export function useOnboardingItems(
  state: OnboardingState | undefined,
  botName: string,
  handlers: OnboardingHandlers,
): MessageListItem[] {
  const qc = useQueryClient();
  const refresh = () => void qc.invalidateQueries({ queryKey: queryKeys.onboarding });
  if (!state || state.step === "done") return [];
  const vendor = vendorLabel(state.model?.vendor);
  const intro: MessageListItem = {
    id: "onb-intro",
    node: (
      <ChatTurn>
        {botMessage(`Hi, I'm ${botName}. I keep an eye on your day and handle the busywork.`)}
        {botMessage("To think, I need a model key from you. Which provider do you use?")}
      </ChatTurn>
    ),
  };
  if (state.step === "a2-choose-model") {
    return [intro, { id: "onb-a2", node: <ChooseModel onChosen={refresh} /> }];
  }
  if (state.step === "a3-enter-key") {
    return [
      intro,
      { id: "onb-a3-user", node: <ChatMessage sender="user" text={vendor} /> },
      botLine("onb-a3-bot", `Great. Paste your ${vendor} key below. It goes to your Vault, and I never see it.`),
      ...(state.secretRequestId
        ? [
            {
              id: `onb-a3-${state.secretRequestId}`,
              node: (
                <SecretRequestBlock
                  requestId={state.secretRequestId}
                  title={`Add your ${vendor} key`}
                  description="Saved to your Vault. Chat, Memory and logs never see it."
                  savedTitle="Model key saved"
                  onAnswered={refresh}
                />
              ),
            },
          ]
        : []),
    ];
  }
  const keySaved: MessageListItem = { id: "onb-key-saved", node: <SavedRow title="Model key saved" /> };
  const ready = botLine("onb-ready", "Thanks, I'm ready. What should we start with?");
  if (state.step === "a4-key-saved") {
    const labels = [
      ...(state.chips.some((c) => c.id === "connect-email-calendar") ? [A4_CHIP_LABELS.connect] : []),
      A4_CHIP_LABELS.routine,
      A4_CHIP_LABELS.chat,
    ];
    return [
      intro,
      { id: "onb-a3-user", node: <ChatMessage sender="user" text={vendor} /> },
      botLine("onb-a3-bot", `Great. Paste your ${vendor} key below. It goes to your Vault, and I never see it.`),
      keySaved,
      ready,
      {
        id: "onb-chips",
        node: (
          <SuggestionChips
            suggestions={labels}
            onPick={(label) => {
              const chip = (Object.keys(A4_CHIP_LABELS) as (keyof typeof A4_CHIP_LABELS)[]).find(
                (k) => A4_CHIP_LABELS[k] === label,
              );
              if (chip) handlers.onChip(chip);
            }}
          />
        ),
      },
    ];
  }
  const connect: MessageListItem = {
    id: "onb-connect",
    node: <ChatMessage sender="user" text={A4_CHIP_LABELS.connect} />,
  };
  if (state.step === "a5-composio-key") {
    return [
      intro,
      keySaved,
      ready,
      connect,
      {
        id: "onb-a5",
        node: (
          <ChatTurn>
            <WorkedTrace
              state="working"
              steps={[{ id: "setup", label: "Setting up email and calendar", status: "running" }]}
              elapsedMs={0}
              label="Setting up email and calendar"
            />
            {state.secretRequestId ? (
              <SecretRequestBlock
                requestId={state.secretRequestId}
                title="Add your Composio key"
                description="Saved to your Vault. Chat, Memory and logs never see it."
                savedTitle="Composio key saved"
                onAnswered={refresh}
              />
            ) : null}
          </ChatTurn>
        ),
      },
    ];
  }
  // a6-google-sign-in
  return [
    intro,
    keySaved,
    ready,
    connect,
    { id: "onb-a6-saved", node: <SavedRow title="Composio key saved" /> },
    botLine(
      "onb-a6-bot",
      "Thanks. Now sign in to Google so I can read Gmail and Calendar. Sending always asks you first.",
    ),
    { id: "onb-a6", node: <GoogleSignIn state={state} /> },
  ];
}
