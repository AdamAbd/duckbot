import { ChatMessage } from "@duckbot/ui";
import type { LiveCallProps, LiveCallCardProps } from "./live-call.types";

/** Mobile does not start Live Calls yet. */
export function LiveCall(_props: LiveCallProps) {
  return null;
}

export function LiveCallCard({ text, call }: LiveCallCardProps) {
  return <ChatMessage sender="user" text={`Call ended · ${call.seconds} seconds\n${text}`} />;
}
