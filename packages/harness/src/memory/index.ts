/**
 * Memory (M2): Profile, Profile Proposals, Activity Log, Long-term Memory (Vectorize behind
 * `MemoryIndex`), Memory Changelog with undo, Dreaming, export. Memory text is User content:
 * never log it. `BotAgent` wires these to its SQLite and to the `remember` tool.
 */
export const MEMORY_MILESTONE = "M2" as const;
export * from "./memory-store";
export * from "./vector-index";
export * from "./dreaming";
export * from "./tools";
