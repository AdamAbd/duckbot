/**
 * F2 E2E stack: the shared `servers.ts` start (process groups, `--bypass-lock`, own Vite cache,
 * one retry) on F2's own ports, so the F2 suite can run next to the other suites.
 */
import { startServers, type Servers } from "./servers";

export type F2Servers = Servers;

export function startF2Servers({ webPort = 3102, emulatePort = 4116, fakePort = 4198 } = {}): Promise<F2Servers> {
  return startServers({ webPort, emulatePort, fakePort, emulate: true });
}
