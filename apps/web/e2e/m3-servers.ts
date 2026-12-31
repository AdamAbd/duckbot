import { createFakeInstabox, type FakeInstabox } from "@duckbot/harness/testing";
import { allocatePort, startServers, type Servers } from "./servers";

/**
 * M3 E2E servers: the shared `servers.ts` start (process groups, dynamic ports, prebuilt preview,
 * one retry) plus a fake Instabox API (`INSTABOX_API_URL`). No real Instabox machine is created or changed.
 */

export interface M3Servers extends Servers {
  instaboxUrl: string;
  instabox: FakeInstabox;
}

export async function startM3Servers({
  syntheticScreen = false,
  emulate = false,
  webPort = 3103,
  emulatePort = 4117,
  fakePort = 4196,
  instaboxPort: requestedInstaboxPort = 4197,
  instaboxKey = "ibk_e2e_0001",
} = {}): Promise<M3Servers> {
  const instaboxPort = process.env["DUCKBOT_E2E_DYNAMIC_PORTS"] !== "0" ? await allocatePort() : requestedInstaboxPort;
  const instabox = createFakeInstabox({ apiKey: instaboxKey, extraEnv: { FAKE_CLI_DELAY_MS: "20" } });
  const instaboxUrl = `http://localhost:${instaboxPort}`;
  const servers = await startServers({
    webPort,
    emulatePort,
    fakePort,
    emulate,
    env: { INSTABOX_API_URL: instaboxUrl, SYNTHETIC_SCREEN: syntheticScreen ? "on" : "" },
    extraServers: [{ port: instaboxPort, handle: (r) => instabox.handle(r) }],
  });
  return { ...servers, instaboxUrl, instabox };
}
