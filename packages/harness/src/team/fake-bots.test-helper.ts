import type { StartSurfaceRunInput, StartSurfaceRunResult, SurfaceRunEvent } from "./surface";

/**
 * Test-only stand-in for member `BotAgent`s: each started Surface Run waits in a queue until
 * `drain()` answers it with the Bot's scripted reply. Budgets and pause are per Bot.
 */
export class FakeBots {
  readonly started: Array<{ botId: string; input: StartSurfaceRunInput; runId: string }> = [];
  private pending: Array<{ botId: string; input: StartSurfaceRunInput; runId: string }> = [];
  readonly budget = new Map<string, number>();
  readonly paused = new Set<string>();

  constructor(
    private readonly reply: (botId: string, input: StartSurfaceRunInput) => string,
    private readonly deliver: (event: SurfaceRunEvent) => Promise<void>,
  ) {}

  startRun = async (botId: string, input: StartSurfaceRunInput): Promise<StartSurfaceRunResult> => {
    const runId = input.runId ?? `run_${crypto.randomUUID()}`;
    if (this.paused.has(botId)) return { status: "paused", runId };
    const left = this.budget.get(botId);
    if (left !== undefined) {
      if (left <= 0) return { status: "run-limit", runId };
      this.budget.set(botId, left - 1);
    }
    const run = { botId, input, runId };
    this.started.push(run);
    this.pending.push(run);
    return { status: "started", runId };
  };

  repliesBy(botId: string): number {
    return this.started.filter((r) => r.botId === botId).length;
  }

  /** Answer every queued Run (and the Runs those answers start), in order. */
  async drain(max = 100): Promise<void> {
    for (let i = 0; i < max; i += 1) {
      const run = this.pending.shift();
      if (!run) return;
      await this.deliver({
        type: "ended",
        runId: run.runId,
        botId: run.botId,
        status: "done",
        text: this.reply(run.botId, run.input),
        failedSteps: 0,
      });
    }
    throw new Error("drain did not settle");
  }

  /** Take the next queued Run without answering it. */
  take(): { botId: string; input: StartSurfaceRunInput; runId: string } | undefined {
    return this.pending.shift();
  }
}
