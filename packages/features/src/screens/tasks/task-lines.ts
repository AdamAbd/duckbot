import { ApiError } from "@duckbot/data";
import type { Bot, Task, TaskStatus, TaskView } from "@duckbot/domain";
import { isLeaseActive, leaseHolderName, leaseLine } from "@duckbot/domain";
import { toast } from "@duckbot/ui";
import { Circle, CircleAlert, CircleCheck, LoaderCircle } from "lucide-react";

/** Plain lines of a Kanban card and the Task detail (M7). Never money. */

/** Bots, Coding Agents, and expired Leases change Tasks in the background. */
export const REFRESH_MS = 10_000;

/** The sentence of the server, or `fallback` when no answer came (no network, lost answer). */
export function taskActionError(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message || fallback : fallback;
}

/** A move that did not work. The card is back in its column before this shows. */
export function showMoveError(error: Error): void {
  const status = error instanceof ApiError ? error.status : 0;
  toast.error("Could not move this Task", {
    description:
      status === 404
        ? "It is no longer available."
        : status >= 400 && status < 500
          ? "It stays in its original column."
          : // The answer can be lost after the server moved the Task. The refresh shows the real column.
            "Check your connection, then try again.",
  });
}

/** Shown only for an open Approval of the server (`task.approval`), never from Bot text. */
export const NEEDS_APPROVAL = "Needs your Approval";

export const STATUS_LABELS: Record<TaskStatus, string> = {
  todo: "To do",
  in_progress: "In progress",
  blocked: "Blocked",
  done: "Done",
};

export const STATUS_ICONS = { todo: Circle, in_progress: LoaderCircle, blocked: CircleAlert, done: CircleCheck };

export const STATUSES: ReadonlyArray<TaskStatus> = ["todo", "in_progress", "blocked", "done"];

/** `From you`, `From Research Bot`, `From a routine`. */
export function originLine(task: Pick<Task, "origin">, botName: (id: string) => string | undefined): string {
  switch (task.origin.kind) {
    case "user":
      return "From you";
    case "routine":
      return "From a routine";
    case "bot": {
      const name = botName(task.origin.botId);
      return name ? `From ${name}` : "From a Bot";
    }
  }
}

/** `PR #42` for a GitHub pull request, else the host name. */
export function linkLabel(link: string): string {
  try {
    const url = new URL(link);
    const pr = /\/pull\/(\d+)/.exec(url.pathname);
    if (pr) return `PR #${pr[1]}`;
    return url.host;
  } catch {
    return "Link";
  }
}

/** Dependencies that are not done yet. A deleted Task (not in `byId`) blocks nothing. */
export function openDependencies(task: Pick<Task, "dependsOn">, byId: ReadonlyMap<string, TaskView>): number {
  return task.dependsOn.filter((id) => (byId.get(id)?.status ?? "done") !== "done").length;
}

/** `Research Bot · until 10:32`, or `No one`. */
export function claimLine(task: Pick<Task, "lease">, now: Date, hm: (d: Date) => string): string {
  if (!task.lease || !isLeaseActive(task.lease, now)) return "No one";
  return `${leaseHolderName(task.lease)} · until ${hm(new Date(task.lease.expiresAt))}`;
}

/** Muted meta lines of a card: waits on, Thread, PR. */
export function cardMeta(
  task: TaskView,
  byId: ReadonlyMap<string, TaskView>,
  channelName: (slug: string) => string,
): string[] {
  const lines: string[] = [];
  const open = openDependencies(task, byId);
  if (open > 0) lines.push(`Waits on ${open} ${open === 1 ? "task" : "tasks"}`);
  if (task.thread) lines.push(`#${channelName(task.thread.channelSlug)} thread`);
  if (task.link) {
    const label = linkLabel(task.link);
    if (label !== task.detailLine) lines.push(label);
  }
  return lines;
}

export function cardLease(task: Pick<Task, "lease">, now: Date, hm: (d: Date) => string): string {
  return leaseLine(task.lease, now, hm);
}

export function botNameOf(bots: ReadonlyMap<string, Pick<Bot, "name">>) {
  return (id: string) => bots.get(id)?.name;
}
