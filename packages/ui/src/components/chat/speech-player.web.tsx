import { LoaderCircle, Pause, Play, TriangleAlert, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "../ui/button";
import { Progress } from "../ui/progress";
import { speechClock, speechPercent, type SpeechPlayerProps } from "./speech-player.types";

const STEP_MS = 250;
const DOING = { loading: "Preparing the audio", playing: "Reading aloud", paused: "Paused", failed: "" } as const;

/** The time and the bar. It has its own timer, so that only this part paints again. */
function Position({ playing, position }: { playing: boolean; position: SpeechPlayerProps["position"] }) {
  const [, paint] = useState(0);
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => paint((n) => n + 1), STEP_MS);
    return () => clearInterval(timer);
  }, [playing]);
  const now = position();
  const text = `${speechClock(now.at)} / ${speechClock(now.length)}`;
  return (
    <>
      <span className="shrink-0 text-muted-foreground tabular-nums">{text}</span>
      <Progress
        value={speechPercent(now)}
        aria-label="Position"
        aria-valuetext={text}
        className="col-span-2 [&>*]:transition-none"
      />
    </>
  );
}

/** Read aloud (Figma 21.03 B48–B50): the pill above the Composer. The voice is not a person, so it always says so. */
export function SpeechPlayer({
  state,
  note,
  problem,
  position,
  speed,
  disabled = false,
  onToggle,
  onSpeed,
  onRetry,
  onChoose,
  onClose,
}: SpeechPlayerProps) {
  const root = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  // At the end of the reply the player goes away. The keyboard then continues in the Composer.
  useLayoutEffect(() => {
    const player = root.current;
    return () => {
      if (!player?.contains(document.activeElement)) return;
      let area = player.parentElement;
      while (area && !area.querySelector('[data-slot="composer"]')) area = area.parentElement;
      const editor = area?.querySelector<HTMLElement>('[data-slot="composer"] [contenteditable="true"]');
      setTimeout(() => editor?.focus());
    };
  }, []);
  const failed = state === "failed";
  return (
    <div ref={root} className="@container flex w-full flex-col gap-1.5">
      {note ? <p className="px-4 text-center text-xs text-muted-foreground">{note}</p> : null}
      <div
        role="group"
        aria-label="Read aloud"
        data-slot="speech-player"
        data-state={state}
        className="flex min-h-12 w-full items-center gap-2 rounded-control border border-border bg-card px-2 py-1.5 text-sm shadow-solid-card data-[state=failed]:rounded-xl"
      >
        {failed ? (
          <>
            <TriangleAlert className="ml-1.5 size-4 shrink-0" aria-hidden />
            <span role="alert" className="min-w-0 flex-1">
              {problem}
            </span>
            {onRetry ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  // This button goes away, so the keyboard continues on `×`.
                  close.current?.focus();
                  onRetry();
                }}
              >
                Try again
              </Button>
            ) : null}
            {onChoose ? (
              <Button variant="outline" size="sm" onClick={onChoose}>
                Choose Model
              </Button>
            ) : null}
          </>
        ) : (
          <>
            {state === "loading" ? (
              <span className="flex size-7 shrink-0 items-center justify-center">
                <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
              </span>
            ) : (
              <Button
                size="icon-sm"
                className="size-8 shrink-0 rounded-control [&_svg]:fill-current"
                aria-label={state === "playing" ? "Pause" : "Play"}
                disabled={disabled}
                onClick={onToggle}
              >
                {state === "playing" ? <Pause /> : <Play />}
              </Button>
            )}
            <div className="grid min-w-0 flex-1 grid-cols-[1fr_auto] items-center gap-x-1 gap-y-1">
              <span role="status" className="min-w-0 font-medium">
                {/* A narrow Thread Panel or phone has room only for the last part. A screen reader gets both. */}
                <span className="sr-only @md:not-sr-only">{DOING[state]} · </span>
                AI voice
              </span>
              {state !== "loading" ? <Position playing={state === "playing"} position={position} /> : null}
            </div>
            <Button
              variant="outline"
              size="sm"
              className="shrink-0 tabular-nums"
              aria-label={`Speed ${speed}×`}
              onClick={onSpeed}
            >
              {speed}×
            </Button>
          </>
        )}
        <Button ref={close} variant="ghost" size="icon-sm" className="shrink-0" aria-label="Close" onClick={onClose}>
          <X />
        </Button>
      </div>
    </div>
  );
}
