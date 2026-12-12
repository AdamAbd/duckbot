/**
 * Tool registry (harness.md §1). Every tool declares an Action Class; the Policy Gate
 * (`permissions/policy-gate.ts`) runs around every call. Unregistered tools fail closed.
 *
 * Seam for other components: `registerToolProvider()` adds tools for every turn. The Memory
 * component registers `remember` / `recall` here; M3 registers Computer and Desktop tools.
 */
import type { ToolInfo } from "@duckbot/domain";
import type { HarnessTool, ToolProvider, ToolProviderContext } from "./types";

export type { HarnessTool, ToolProvider, ToolProviderContext, ToolRuntime } from "./types";

const providers = new Map<string, ToolProvider>();

/** Register (or replace) a named tool provider. Call at module load. */
export function registerToolProvider(name: string, provider: ToolProvider): void {
  providers.set(name, provider);
}

export function unregisterToolProvider(name: string): void {
  providers.delete(name);
}

/** Tools from every registered provider plus `extra`. Later names never replace earlier ones. */
export async function collectTools(ctx: ToolProviderContext, extra: HarnessTool[] = []): Promise<HarnessTool[]> {
  const out = new Map<string, HarnessTool>();
  for (const tool of extra) if (!out.has(tool.name)) out.set(tool.name, tool);
  for (const provider of providers.values()) {
    for (const tool of await provider(ctx)) if (!out.has(tool.name)) out.set(tool.name, tool);
  }
  return [...out.values()];
}

export function toolInfo(tool: HarnessTool): ToolInfo {
  return { name: tool.name, source: tool.source, actionClass: tool.actionClass, description: tool.description };
}

/** @deprecated M1 name kept for imports: use `collectTools`. */
export type ToolDefinition = Pick<HarnessTool, "name" | "actionClass">;
