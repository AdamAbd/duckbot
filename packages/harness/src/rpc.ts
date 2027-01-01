import type { Agent } from "agents";

/** Agents 0.37 starts native async RPC methods on entry. Never retry a dispatched action here. */
export async function agentStub<T extends Agent>(namespace: DurableObjectNamespace<T>, name: string) {
  return namespace.getByName(name);
}
