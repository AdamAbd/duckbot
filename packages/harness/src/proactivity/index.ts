/**
 * Proactivity (M2): Routines, Triggers, Heartbeat, Dreaming schedule, Run budgets, Missed Runs,
 * `mark_reported`, Desk items. Scheduling rules are pure functions in @duckbot/domain
 * (`nextRoutineRun`, `nextHeartbeat`, `nextDreamingRun`, `planCatchUp`); the `BotAgent` callbacks
 * `fireRoutine`, `heartbeat`, and `dream` are the entry points (names are fixed).
 */
export const PROACTIVITY_CALLBACKS = ["fireRoutine", "heartbeat", "dream"] as const;
export * from "./engine";
export * from "./tools";
