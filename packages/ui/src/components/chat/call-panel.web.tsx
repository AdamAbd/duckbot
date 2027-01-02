import { MessageSquare, Mic, MicOff, X } from "lucide-react";
import { DuckAvatar } from "../brand/duck-avatar";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import type { CallPanelProps } from "./call-panel.types";
const bars = [4, 24, 9, 6, 11, 16, 20, 26, 13, 7, 15, 5, 10, 28, 14, 21, 8, 5, 11, 6];

export function CallPanel({
  name,
  character,
  state,
  level,
  thinking,
  again,
  waiting,
  muted,
  toggleMute,
  captions,
  caption,
  toggleCaptions,
  seconds,
  end,
}: CallPanelProps) {
  return (
    <div className="w-full max-w-chat-column rounded-4xl bg-card px-3 py-4 text-sm shadow-md ring-1 ring-border md:px-4">
      {captions ? (
        <div aria-live="polite" className="mb-3 max-h-32 overflow-auto whitespace-pre-wrap">
          {caption}
        </div>
      ) : null}
      <div className="flex items-center gap-2 md:gap-4">
        <DuckAvatar character={character} size={48} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p role="status" className="font-medium">
            {state}
          </p>
          <p className="text-muted-foreground">
            {again ? (
              "The call stays open for a minute"
            ) : waiting ? (
              "Tap Approve or Deny"
            ) : (
              <>
                {name} · {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
              </>
            )}
          </p>
        </div>
        {again ? (
          <Spinner className="hidden size-6 md:block" />
        ) : (
          <div aria-hidden className="hidden items-center gap-[3px] md:flex">
            {bars.map((height, i) => (
              <span
                key={i}
                className="w-[3px] rounded-full bg-foreground"
                style={{
                  height: waiting || muted || thinking ? 3 : Math.min(28, height * (1 + level)),
                }}
              />
            ))}
          </div>
        )}
        <Button
          disabled={again}
          variant={muted ? "default" : "outline"}
          size="icon-lg"
          aria-label={muted ? "Unmute" : "Mute"}
          onClick={toggleMute}
        >
          {muted ? <MicOff /> : <Mic />}
        </Button>
        <Button variant="outline" size="icon-lg" aria-label="Captions" aria-pressed={captions} onClick={toggleCaptions}>
          <MessageSquare />
        </Button>
        <Button variant="danger" size="icon-lg" aria-label="End call" onClick={end}>
          <X />
        </Button>
      </div>
    </div>
  );
}
