import { Check, LoaderCircle, Mic, TriangleAlert, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "../ui/button";
import type { ComposerDictation } from "./composer.types";

const STATUS = {
  starting: "Starting the microphone…",
  saving: "Saving the recording…",
  writing: "Writing your words…",
} as const;

const STEP_MS = 100;
/** More than the widest Composer can show. */
const MAX_BARS = 160;

const clock = (ms: number) => {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

/** The wave and the time. It has its own timer, so that only this part paints again. */
function Wave({ startedAt, level }: { startedAt: number; level: () => number }) {
  const [bars, setBars] = useState<readonly number[]>([]);
  const live = useRef(level);
  live.current = level;
  useEffect(() => {
    const timer = setInterval(() => setBars((all) => [...all, live.current()].slice(-MAX_BARS)), STEP_MS);
    return () => clearInterval(timer);
  }, []);
  return (
    <>
      <div aria-hidden className="flex h-6 min-w-0 flex-1 items-center justify-end gap-[3px] overflow-hidden px-2.5">
        {bars.map((bar, i) => (
          <span
            key={i}
            className="w-[3px] shrink-0 rounded-full bg-foreground"
            style={{ height: `${Math.round(3 + 21 * Math.min(1, bar))}px` }}
          />
        ))}
      </div>
      <span role="timer" className="shrink-0 text-sm text-muted-foreground tabular-nums">
        {clock(Date.now() - startedAt)}
      </span>
    </>
  );
}

/** Speak to type (Figma 21.04 B51, B52, B54, B55): the pill in the place of the Composer. */
export function DictationBar({ dictation }: { dictation: ComposerDictation }) {
  const { state, note, onCancel } = dictation;
  const bar = useRef<HTMLDivElement>(null);
  // The editor is hidden, so the keyboard continues on the main button. A line that shows after a reload takes no focus.
  const before = useRef<string | undefined>(undefined);
  useEffect(() => {
    const first = before.current === undefined;
    before.current = state;
    if (first && state === "line") return;
    const buttons = [...(bar.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
    (buttons.find((b) => b.dataset.main !== undefined) ?? buttons[0])?.focus();
  }, [state]);
  const cancel = (
    <Button variant="ghost" size="icon-sm" aria-label={state === "line" ? "Close" : "Cancel"} onClick={onCancel}>
      <X />
    </Button>
  );
  return (
    <div className="flex w-full flex-col gap-1.5">
      {note ? <p className="px-4 text-center text-xs text-muted-foreground">{note}</p> : null}
      <div
        ref={bar}
        role="group"
        aria-label="Speak to type"
        data-slot="dictation"
        data-state={state}
        className="flex min-h-12 w-full items-center gap-2 rounded-control border border-input bg-background p-2 text-sm shadow-md"
      >
        {state === "line" ? (
          <>
            {dictation.icon === "alert" ? (
              <TriangleAlert className="ml-1.5 size-4 shrink-0" aria-hidden />
            ) : (
              <Mic className="ml-1.5 size-4 shrink-0" aria-hidden />
            )}
            <span role="alert" className="min-w-0 flex-1">
              {dictation.text}
            </span>
            {dictation.action ? (
              <Button variant="outline" size="sm" data-main="" onClick={dictation.action.onAction}>
                {dictation.action.label}
              </Button>
            ) : null}
            {cancel}
          </>
        ) : (
          <>
            {cancel}
            {state === "recording" ? (
              <Wave startedAt={dictation.startedAt} level={dictation.level} />
            ) : (
              <span role="status" className="flex min-w-0 flex-1 items-center gap-3 pl-2 text-muted-foreground">
                <LoaderCircle
                  className="size-4 shrink-0 animate-spin text-foreground motion-reduce:animate-none"
                  aria-hidden
                />
                {STATUS[state]}
              </span>
            )}
            {state === "recording" ? (
              <Button
                size="icon-sm"
                aria-label="Write my words"
                data-main=""
                onClick={dictation.onDone}
                className="rounded-control"
              >
                <Check />
              </Button>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
