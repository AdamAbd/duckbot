import { afterAll, beforeAll, describe, it } from "vite-plus/test";
import {
  keepsDraftAfterRefusal,
  keepsDraftOnStyleRollback,
  keepsPlaceAfterStop,
  sendsOnceAfterReconnect,
  showsErrorWithoutHistory,
  startsAboveTheComposer,
  type ChatStates,
} from "./chat-states";
import { Studio } from "./screens/studio";
import { startServers, type Servers } from "./servers";

/** The draft, the scroll position, and the reply stay in each state of a direct chat (#53). */

const COS = "chief-of-staff";

let servers: Servers;
let studio: Studio;
let t: ChatStates;

beforeAll(async () => {
  servers = await startServers({ webPort: 3161, emulatePort: 4161, fakePort: 4261 });
  studio = new Studio(servers, []);
  await studio.signUp();
  await studio.seedBots();
  await studio.ask("research-bot", "Hello");
  studio.signIn();
  const { browser, api } = studio;
  const go = (bot: string) => {
    // The router listens to `pushState`.
    browser.js(`(history.pushState({}, "", "/chat/${bot}"), true)`);
    browser.waitFor(
      `location.pathname === "/chat/${bot}" && !!document.querySelector('[contenteditable="true"]')`,
      60_000,
    );
  };
  t = { browser, api, bot: COS, other: "research-bot", go };
}, 240_000);

afterAll(() => {
  // This also stops the servers.
  if (studio) studio.close();
  else servers?.stop();
});

describe("chat states in Chrome", { timeout: 240_000 }, () => {
  it("starts a short chat directly above the Composer", () => startsAboveTheComposer(t));
  it("shows an error with Try again when the history does not load", () => showsErrorWithoutHistory(t, "code-bot"));
  it("keeps focus, the draft and the theme setting through style rollback", () => keepsDraftOnStyleRollback(t));
  it("keeps the draft after a refusal", () => keepsDraftAfterRefusal(t));
  it("sends a message one time after a lost connection", () => sendsOnceAfterReconnect(t));
  it("keeps the draft, the scroll position, and the part of the reply after Stop", () => keepsPlaceAfterStop(t));
});
