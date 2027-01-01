import { dayKey, hm, shortDay, useTimezone } from "../desk/shared";
import type { ReactNode } from "react";

const tones = {
  passed: "bg-green-500",
  failed: "bg-destructive",
  draft: "bg-warning",
  idle: "bg-muted-foreground",
};

export function BotStatus({ tone, children }: { tone: keyof typeof tones; children: ReactNode }) {
  return (
    <span
      className={
        "inline-flex shrink-0 items-center gap-1.5 align-middle " +
        (tone === "failed" ? "text-destructive" : tone === "draft" ? "text-warning" : "")
      }
    >
      <span aria-hidden className="grid size-2 place-items-center">
        <span className={"size-1.5 rounded-full " + tones[tone]} />
      </span>
      {children}
    </span>
  );
}

export function testTime(at: string, zone: string, now: Date, capital: boolean) {
  const day = dayKey(at, zone);
  const label = day === dayKey(now, zone) ? (capital ? "Today" : "today") : shortDay(day);
  return label + " at " + hm(at, zone);
}

export function useTestTime(at?: string, capital = false) {
  const zone = useTimezone();
  return at ? testTime(at, zone, new Date(), capital) : "";
}
