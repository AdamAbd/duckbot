import type { Bot, Task, TaskStatus, TaskView } from "@duckbot/domain";
import { leaseLine } from "@duckbot/domain";

/** Plain lines of a Kanban card and the Task detail (M7). Never money. */

export const STATUS_LABELS: Record<TaskStatus, string> = {
  todo: "To do",
  in_progress: "In progress",
  blocked: "Blocked",
  done: "Done",
};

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

/** Dependencies that are not done yet. */
export function openDependencies(task: Pick<Task, "dependsOn">, byId: ReadonlyMap<string, TaskView>): number {
  return task.dependsOn.filter((id) => byId.get(id)?.status !== "done").length;
}

/** Muted meta lines of a card: waits on, Thread, PR. */
export function cardMeta(task: TaskView, byId: ReadonlyMap<string, TaskView>): string[] {
  const lines: string[] = [];
  const open = openDependencies(task, byId);
  if (open > 0) lines.push(`Waits on ${open} ${open === 1 ? "task" : "tasks"}`);
  if (task.thread) lines.push(`#${task.thread.channelSlug} thread`);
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
