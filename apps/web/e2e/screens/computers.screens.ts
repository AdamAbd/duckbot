import { mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FakeDaemon, makeGitRepo } from "@duckbot/harness/testing";
import { afterAll, beforeAll, describe, it } from "vite-plus/test";
import { startM3Servers, type M3Servers } from "../m3-servers";
import { COS, Studio, hasText, until } from "./studio";

/** Computers and Coding Agents, Usage. A fake Desktop and a fake Instabox answer. */

const INSTABOX_KEY = "ibk_sample_0001";
const settings = (query: string) => `/chat/${COS}?settings=${query}`;
/** A fixed name, because the pictures show the folder. */
const folder = join(tmpdir(), "duckbot-screens", "shop");
let s: Studio;
let servers: M3Servers;
let daemon: FakeDaemon | undefined;

beforeAll(async () => {
  servers = await startM3Servers({
    webPort: 3204,
    emulatePort: 4204,
    fakePort: 4304,
    instaboxPort: 4404,
    instaboxKey: INSTABOX_KEY,
  });
  s = new Studio(servers, ["06-computers-and-coding-agents", "18-usage"]);
  await s.signUp();
  await s.seedBots();
  s.signIn();
});
afterAll(() => {
  daemon?.close();
  s?.close();
});

describe("Computers and Coding Agents", () => {
  it("saves the empty page and Pairing", async () => {
    await s.shoot("06-computers-and-coding-agents", "computers-empty", {
      path: settings("computers"),
      ready: hasText("Use command line"),
    });
    await s.shoot("06-computers-and-coding-agents", "pair-desktop", {
      path: settings("computers&pair=desktop"),
      ready: hasText("Pair a Desktop"),
    });
  });

  it("saves a Desktop, a cloud Computer, a Coding Agent Run, and Usage, and has every picture", async () => {
    rmSync(folder, { recursive: true, force: true });
    mkdirSync(folder, { recursive: true });
    const repo = makeGitRepo(folder);
    daemon = new FakeDaemon({ folders: [{ path: repo, name: "shop" }], childEnv: { FAKE_CLI_DELAY_MS: "20" } });
    const { code, pairingId } = await daemon.startPairing(servers.webUrl);
    await s.api.confirmDesktopPairing(code);
    const desktopId = await daemon.pollPairing(servers.webUrl, pairingId);
    await daemon.connect(servers.webUrl);
    await until(async () => (await s.api.getComputers()).desktops.some((d) => d.folders.length === 1));
    await s.api.detectDesktopAgents(desktopId);
    daemon.usage("claude-code", 42, 20);
    await until(async () => (await s.api.getUsage()).codingAgents.snapshots[0]);
    await s.api.saveSecret({
      name: "INSTABOX_API_KEY",
      kind: "instabox-key",
      vendor: null,
      binding: { host: new URL(servers.instaboxUrl).host, header: "x-api-key", scheme: "" },
      value: INSTABOX_KEY,
    });
    await s.api.computerAction("create");
    await s.shoot("06-computers-and-coding-agents", "computers", {
      path: settings("computers"),
      ready: `${hasText("MacBook Pro")} && !!document.querySelector('button[aria-label^="Instabox · duckbot-"]')`,
    });

    // Before the Codex chat: after it, this page cannot load at the baseline.
    await s.shoot("18-usage", "usage", { path: settings("usage"), ready: hasText("Claude Code") });

    await s.api.updateBotSettings(COS, { execution: "desktop", desktopId, workingFolder: repo });
    await s.api.setBotBrain(COS, { agent: "codex" });
    // The other policies wait for an Approval before a Coding Agent Run.
    await s.api.updatePolicy(COS, { preset: "act-freely" });
    await s.ask(COS, "Check the project");
    await s.shoot("06-computers-and-coding-agents", "coding-run", {
      path: `/chat/${COS}`,
      ready: hasText("Planning the change"),
    });

    daemon.close();
    await s.api.saveSecret({
      name: "INSTABOX_API_KEY",
      kind: "instabox-key",
      vendor: null,
      binding: { host: new URL(servers.instaboxUrl).host, header: "x-api-key", scheme: "" },
      value: "ibk_old_sample_0002",
    });
    await until(async () => (await s.api.getComputers()).desktops.every((d) => d.presence === "offline"));
    await s.shoot("06-computers-and-coding-agents", "computers-problems", {
      path: settings("computers"),
      ready: `${hasText("Offline since")} && ${hasText("Key was rejected")}`,
    });
    s.expectComplete();
  });
});
