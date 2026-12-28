import type { BotAgent } from "../bot/bot-agent";
import { errorFields, logEvent } from "../observability/log";
import { retryStop, type StartSurfaceRunInput, type StartSurfaceRunResult } from "../team/surface";

/** Longest wait of a deletion for the Bots and their computers. A Run that ends later finds no conversation. */
export const STOP_LIMIT_MS = 10_000;

interface SurfaceWorkPorts {
  kind: "group" | "channel";
  id: () => string;
  bot(botId: string): Promise<Pick<BotAgent, "startSurfaceRun" | "stopSurfaceRun" | "stopSurfaceWork">>;
  /** Keeps the Durable Object awake. */
  keepAlive(work: () => Promise<unknown>): Promise<unknown>;
}

/** The calls of one Group or Channel that start and stop work in its Bots. A deletion waits for them. */
export class SurfaceWork {
  private closing = false;
  private readonly calls = new Set<Promise<unknown>>();

  constructor(private readonly p: SurfaceWorkPorts) {}

  start(botId: string, input: StartSurfaceRunInput & { runId: string }): Promise<StartSurfaceRunResult> {
    return this.track(async () => {
      const bot = await this.p.bot(botId);
      try {
        return await bot.startSurfaceRun(input);
      } finally {
        // The deletion came before the Run existed. After it, the engine has no data that tells it to stop this Run.
        if (this.closing) this.stopRun(botId, input.runId);
      }
    });
  }

  stopRun(botId: string, runId: string): void {
    this.background(botId, async () => (await this.p.bot(botId)).stopSurfaceRun(runId));
  }

  /** Stop all work for this conversation, also the work that these Bots handed to other Bots. */
  stopAll(botIds: readonly string[]): void {
    for (const botId of botIds)
      this.background(botId, async () => (await this.p.bot(botId)).stopSurfaceWork(this.p.kind, this.p.id()));
  }

  /**
   * First step of a deletion. `close` closes the conversation and calls `stopAll`. A Run that starts from now on
   * stops at once. Returns when all calls ended, or after `STOP_LIMIT_MS`: a Bot that does not answer must not
   * block a deletion.
   */
  async stopForDeletion(close: () => void): Promise<void> {
    this.closing = true;
    close();
    await this.settled();
  }

  /** The User uses the conversation again after a deletion that failed. */
  open(): void {
    this.closing = false;
  }

  private async settled(): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<"late">((resolve) => {
      timer = setTimeout(() => resolve("late"), STOP_LIMIT_MS);
    });
    while (this.calls.size > 0) {
      if ((await Promise.race([Promise.allSettled(this.calls), limit])) !== "late") continue;
      logEvent("warn", `${this.p.kind}.stop_late`, { id: this.p.id(), count: this.calls.size });
      break;
    }
    clearTimeout(timer);
  }

  private background(botId: string, work: () => Promise<unknown>): void {
    void this.track(() => this.p.keepAlive(() => retryStop(work))).catch((error: unknown) =>
      logEvent("warn", `${this.p.kind}.stop_failed`, { id: this.p.id(), botId, ...errorFields(error) }),
    );
  }

  private track<T>(work: () => Promise<T>): Promise<T> {
    const call = work().finally(() => this.calls.delete(call));
    this.calls.add(call);
    return call;
  }
}
