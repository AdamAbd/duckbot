import type { TurnProblem } from "@duckbot/domain";

/**
 * A custom MCP server gave no result. `UserHub` throws it, and the Bot reads it after the Durable Object
 * RPC. Only the message of an error goes through RPC, so the message holds all of it.
 */
export type McpProblem = Extract<TurnProblem, { code: "mcp" }>;

const PREFIX = "[mcp_problem] ";

export class McpProblemError extends Error {
  /** `detail`: a sentence of `McpError`, without Secret values. */
  constructor(
    readonly problem: McpProblem,
    detail: string,
    cause?: unknown,
  ) {
    super(PREFIX + JSON.stringify({ problem, detail }), { cause });
    this.name = "McpProblemError";
  }
}

export function readMcpProblem(error: unknown): { problem: McpProblem; detail: string } | null {
  if (!(error instanceof Error) || !error.message.startsWith(PREFIX)) return null;
  return JSON.parse(error.message.slice(PREFIX.length)) as { problem: McpProblem; detail: string };
}

/** The result for the Model. */
export function mcpProblemText({ name, reason, resetsAt }: McpProblem, detail: string): string {
  const stop = "Do not call this server again in this turn. Tell the User.";
  if (reason === "sign-in") return `${name} did not connect: its sign-in expired. The User must reconnect it. ${stop}`;
  if (reason === "not-connected") return `${name} did not connect. ${detail} ${stop}`;
  return `${name} reached its limit. ${resetsAt ? `It works again at ${resetsAt}.` : "The server did not say when it works again."} ${stop}`;
}
