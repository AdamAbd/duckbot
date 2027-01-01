import { DAY_MS } from "@duckbot/domain";
import { logEvent } from "./observability/log";

type Job = "continueComputerRemoval" | "syncApprovalOnDesk" | "retrySecretAnswer";
type State = { alarm: string; attempt: number; since: number; reported: boolean };

/** The callback payload stays compatible with old alarms. Each job owns one durable retry record. */
export class BackgroundRetry {
  private readonly key: string;
  constructor(
    private readonly storage: DurableObjectStorage,
    private readonly job: Job,
    id: string,
    private readonly cancel: (id: string) => Promise<unknown>,
  ) {
    this.key = `retry:${job}:${id}`;
  }

  get pending() {
    return this.storage.kv.get<State>(this.key);
  }

  /** A legacy job has a scheduled callback but no retry record. Keep its first alarm. */
  async recover(
    alarms: { callback: string; id: string; payload: unknown }[],
    field: "requestId" | "approvalId",
    id: string,
  ) {
    const matches = alarms.filter(
      (a) => a.callback === this.job && (a.payload as Record<string, unknown> | null)?.[field] === id,
    );
    const state = this.pending;
    const saved = matches.find((a) => a.id === state?.alarm) ?? matches[0];
    if (!saved) {
      if (state) this.storage.kv.delete(this.key);
      return false;
    }
    this.storage.kv.put(this.key, { attempt: 0, since: Date.now(), reported: false, ...state, alarm: saved.id });
    for (const a of matches) if (a !== saved) await this.cancel(a.id);
    return true;
  }

  async next(schedule: (seconds: number) => Promise<{ id: string }>) {
    const previous = this.pending;
    const attempt = previous?.attempt ?? 0;
    const initial = this.job === "continueComputerRemoval" ? 15 : 30;
    const seconds = Math.min(3600, initial * 2 ** attempt);
    const delay = Math.min(3600, seconds + Math.floor(Math.random() * seconds * 0.1));
    const alarm = await schedule(delay);
    // Two copies of an Approval can fail while the scheduler waits. Only the first keeps its alarm.
    if (this.pending?.alarm !== previous?.alarm) {
      await this.cancel(alarm.id);
      return;
    }
    this.storage.kv.put(this.key, {
      alarm: alarm.id,
      attempt: attempt + 1,
      since: previous?.since ?? Date.now(),
      reported: previous?.reported ?? false,
    });
  }

  failed() {
    const state = this.pending;
    if (!state || state.reported || Date.now() - state.since < DAY_MS) return;
    this.storage.kv.put(this.key, { ...state, reported: true });
    logEvent("error", "background.retry_pending", { kind: this.job, attempt: state.attempt });
  }

  async finish() {
    const state = this.pending;
    if (!state) return;
    await this.cancel(state.alarm);
    if (this.pending?.alarm === state.alarm) this.storage.kv.delete(this.key);
  }
}
